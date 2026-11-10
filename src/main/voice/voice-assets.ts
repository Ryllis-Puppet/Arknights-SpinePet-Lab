import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, readdir, realpath, rename, unlink, stat } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fetchPrts } from "../fetcher.js";
import { commitJsonAtomically, readJsonFile } from "../manifest-store.js";
import { assertPrtsUrl } from "../prts.js";
import { voicePolicy } from "./voice-policy.js";
import { voiceClipUrl, type VoiceCatalog } from "./voice-source.js";
import type { AudioVerification } from "./audio-host.js";

export interface InstalledVoiceClip { id: string; resourceId: string; bytes: number; duration: number; mediaUrl: string }
export interface VoicePackage {
  characterId: string;
  locale: string;
  variant: string | null;
  status: "READY" | "PARTIAL" | "FAILED";
  total: number;
  clips: InstalledVoiceClip[];
}

const MAX_FILE = 20 * 1024 * 1024;
class UnsupportedMedia extends Error {}

/** Optional content-addressed store, independent from installed model generations. */
export class VoiceAssetStore {
  #tail: Promise<unknown> = Promise.resolve();
  #initialization: Promise<void> | undefined;
  readonly #activeJobs = new Set<string>();

  constructor(private readonly root: string, private readonly verify: (bytes: Uint8Array) => Promise<AudioVerification>,
    private readonly fetchResponse: (url: string, signal: AbortSignal) => Promise<Response> = fetchPrts) {}

  initialize(): Promise<void> { return this.#initialization ??= this.#cleanTemporaryFiles(); }

  async interruptedLocales(characterId: string, variant?: string): Promise<string[]> {
    await this.initialize();
    const locales = new Set<string>();
    for (const entry of await directoryEntries(join(this.root, "jobs"))) {
      if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/.test(entry.name) || this.#activeJobs.has(entry.name)) continue;
      const read = await readJsonFile(join(this.root, "jobs", entry.name));
      const job = read.status === "valid" ? read.value as Record<string, unknown> | null : null;
      if (!job || job.schemaVersion !== 1 || job.characterId !== characterId || job.variant !== (variant ?? null) || typeof job.locale !== "string"
        || !job.locale || job.locale.length > 100 || !(job.variant === null || typeof job.variant === "string")) continue;
      if (entry.name === this.#packageName(characterId, job.locale, job.variant ?? undefined)) locales.add(job.locale);
    }
    return [...locales];
  }

  async readResource(resourceId: string): Promise<Uint8Array> {
    if (!/^[a-f0-9]{64}$/.test(resourceId)) throw new Error("Invalid voice resource");
    const path = join(this.root, "content", resourceId);
    if ((await stat(path)).size > MAX_FILE) throw new Error("Voice cache exceeds size limit");
    const bytes = await readFile(path);
    if (!bytes.length || bytes.length > MAX_FILE || digest(bytes) !== resourceId) throw new Error("Voice cache integrity mismatch");
    return new Uint8Array(bytes);
  }

  async load(catalog: VoiceCatalog, locale: string, variant?: string): Promise<VoicePackage> {
    await this.initialize();
    const clips = catalog.clips.filter(clip => voicePolicy(clip.category, clip.condition).retain && voiceClipUrl(catalog, clip.id, locale, variant));
    const pack: VoicePackage = { characterId: catalog.characterId, locale, variant: variant ?? null, status: "FAILED", total: clips.length, clips: [] };
    const read = await readJsonFile(this.#manifest(catalog.characterId, locale, variant));
    if (read.status !== "valid") return pack;
    const existing = read.value as Partial<VoicePackage> | null;
    if (!existing || existing.characterId !== pack.characterId || existing.locale !== locale || existing.variant !== pack.variant || !Array.isArray(existing.clips)) return pack;
    for (const clip of clips) {
      const entry = existing.clips.find(entry => entry?.id === clip.id && entry.mediaUrl === voiceClipUrl(catalog, clip.id, locale, variant));
      if (!entry || !Number.isFinite(entry.duration) || entry.duration <= 0 || entry.duration > 180 || !Number.isSafeInteger(entry.bytes)) continue;
      try { const bytes = await this.readResource(entry.resourceId); if (bytes.length === entry.bytes) pack.clips.push({ ...entry }); } catch { /* Only missing or damaged references are repaired. */ }
    }
    pack.status = status(pack);
    return pack;
  }

  install(catalog: VoiceCatalog, locale: string, signal: AbortSignal, report: (pack: VoicePackage) => void, variant?: string): Promise<VoicePackage> {
    const operation = this.#tail.then(() => this.#install(catalog, locale, signal, report, variant));
    this.#tail = operation.catch(() => undefined);
    return operation;
  }

  async #install(catalog: VoiceCatalog, locale: string, signal: AbortSignal, report: (pack: VoicePackage) => void, variant?: string): Promise<VoicePackage> {
    await this.initialize();
    signal.throwIfAborted();
    const name = this.#packageName(catalog.characterId, locale, variant);
    const journal = join(this.root, "jobs", name);
    this.#activeJobs.add(name);
    try {
      await commitJsonAtomically(journal, { schemaVersion: 1, characterId: catalog.characterId, locale, variant: variant ?? null }, { signal });
      return await this.#installClips(catalog, locale, signal, report, variant);
    } finally {
      await unlink(journal).catch(error => { if (error.code !== "ENOENT") console.warn("[voice] job cleanup failed", error); });
      this.#activeJobs.delete(name);
    }
  }

  async #installClips(catalog: VoiceCatalog, locale: string, signal: AbortSignal, report: (pack: VoicePackage) => void, variant?: string): Promise<VoicePackage> {
    signal.throwIfAborted();
    const pack = await this.load(catalog, locale, variant);
    const publish = () => { pack.status = status(pack); report(structuredClone(pack)); };
    publish();
    for (const clip of catalog.clips) {
      signal.throwIfAborted();
      if (!voicePolicy(clip.category, clip.condition).retain || pack.clips.some(entry => entry.id === clip.id)) continue;
      const url = voiceClipUrl(catalog, clip.id, locale, variant);
      if (!url) continue;
      try {
        const bytes = await this.#download(url, signal);
        const info = await this.verify(bytes);
        signal.throwIfAborted();
        if (!Number.isFinite(info.duration) || info.duration <= 0 || info.duration > 180) throw new UnsupportedMedia("Unsupported duration");
        if (pack.clips.reduce((sum, entry) => sum + entry.bytes, 0) + bytes.length > 512 * 1024 * 1024) throw new UnsupportedMedia("Voice package budget exceeded");
        const resourceId = digest(bytes);
        await this.#commitContent(resourceId, bytes, signal);
        const next = { ...pack, clips: [...pack.clips, { id: clip.id, resourceId, bytes: bytes.length, duration: info.duration, mediaUrl: url }] };
        next.status = status(next);
        // A cancelled or failed reference commit never publishes an uncommitted clip.
        await commitJsonAtomically(this.#manifest(catalog.characterId, locale, variant), next, { signal });
        pack.clips = next.clips;
      } catch (error) {
        signal.throwIfAborted();
        console.warn("[voice] optional clip unavailable", catalog.characterId, clip.id, error instanceof Error ? error.message : "unknown");
      }
      publish();
    }
    publish();
    return structuredClone(pack);
  }

  async #download(url: string, parent: AbortSignal): Promise<Uint8Array> {
    assertPrtsUrl(url);
    for (let attempt = 0; ; attempt++) {
      const signal = AbortSignal.any([parent, AbortSignal.timeout(30_000)]);
      try {
        const response = await this.fetchResponse(url, signal);
        if (!response.ok) { if (response.status >= 400 && response.status < 500) throw new UnsupportedMedia(`HTTP ${response.status}`); throw new Error(`HTTP ${response.status}`); }
        const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
        if (!mime || (!mime.startsWith("audio/") && mime !== "application/octet-stream")) throw new UnsupportedMedia("Unsupported media type");
        if (Number(response.headers.get("content-length")) > MAX_FILE) throw new UnsupportedMedia("Audio too large");
        if (!response.body) throw new UnsupportedMedia("Empty audio");
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        try {
          while (true) {
            signal.throwIfAborted();
            const chunk = await reader.read();
            if (chunk.done) break;
            total += chunk.value.byteLength;
            if (total > MAX_FILE) throw new UnsupportedMedia("Audio too large");
            chunks.push(chunk.value);
          }
        } catch (error) { await reader.cancel().catch(() => {}); throw error; }
        finally { reader.releaseLock(); }
        if (!total) throw new UnsupportedMedia("Empty audio");
        const bytes = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        return bytes;
      } catch (error) {
        parent.throwIfAborted();
        if (error instanceof UnsupportedMedia || /HTTP 4\d\d/.test(String(error)) || attempt >= 2) throw error;
        await delay(attempt === 0 ? 1000 : 3000, undefined, { signal: parent });
      }
    }
  }

  async #commitContent(id: string, bytes: Uint8Array, signal: AbortSignal): Promise<void> {
    try { await this.readResource(id); return; } catch { /* Write only verified content. */ }
    const directory = join(this.root, "content");
    await mkdir(directory, { recursive: true });
    const temporary = join(directory, `.${id}.${randomUUID()}.tmp`);
    try {
      const handle = await open(temporary, "wx");
      try { await handle.writeFile(bytes, { signal }); await handle.sync(); } finally { await handle.close(); }
      signal.throwIfAborted();
      await rename(temporary, join(directory, id));
    } finally { await unlink(temporary).catch(() => {}); }
  }

  #manifest(characterId: string, locale: string, variant?: string): string {
    return join(this.root, "packages", this.#packageName(characterId, locale, variant));
  }

  #packageName(characterId: string, locale: string, variant?: string): string {
    return `${digest(Buffer.from(JSON.stringify([characterId, locale, variant ?? null])))}.json`;
  }

  async #cleanTemporaryFiles(): Promise<void> {
    const uuid = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
    for (const directory of ["content", "packages", "jobs"]) {
      const path = join(this.root, directory);
      try {
        const info = await lstat(path);
        if (!info.isDirectory() || info.isSymbolicLink()) continue;
        const child = relative(await realpath(this.root), await realpath(path));
        if (!child || child === ".." || child.startsWith("..\\") || child.startsWith("../") || isAbsolute(child)) continue;
      } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") continue; throw error; }
      const pattern = new RegExp(directory === "content" ? `^\\.[a-f0-9]{64}\\.${uuid}\\.tmp$` : `^\\.[a-f0-9]{64}\\.json\\.\\d+\\.${uuid}\\.tmp$`);
      for (const entry of await directoryEntries(path)) {
        // No recursion or symlink following: only our exact atomic-write names.
        if (entry.isFile() && pattern.test(entry.name)) await unlink(join(path, entry.name));
      }
    }
  }
}

async function directoryEntries(path: string) {
  try { return await readdir(path, { withFileTypes: true }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
}

function digest(bytes: Uint8Array): string { return createHash("sha256").update(bytes).digest("hex"); }
function status(pack: VoicePackage): VoicePackage["status"] { return pack.total > 0 && pack.clips.length === pack.total ? "READY" : pack.clips.length ? "PARTIAL" : "FAILED"; }
