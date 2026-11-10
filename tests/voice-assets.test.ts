import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { VoiceAssetStore } from "../src/main/voice/voice-assets.js";
import { parseVoicePage } from "../src/main/voice/voice-source.js";

const catalog = parseVoicePage(`<div id="voice-data-root" data-voice-key="char_2015_dusk" data-voice-base="日语:voice/char_2015_dusk"><div class="voice-data-item" data-voice-index="2" data-place-type="HOME_SHOW" data-voice-filename="cn_002.wav"></div><div class="voice-data-item" data-voice-index="3" data-place-type="HOME_SHOW" data-voice-filename="cn_003.wav"></div><div class="voice-data-item" data-voice-index="25" data-place-type="BATTLE_SKILL_1" data-voice-filename="cn_025.wav"></div></div>`, "char_2015_dusk");

describe("optional verified voice assets", () => {
  it("keeps default and outfit packages distinct for the same character, locale and clip IDs", async () => {
    const root = await mkdtemp(join(tmpdir(), "voice-assets-outfit-"));
    try {
      const c = structuredClone(catalog);
      c.variants = [{ label: "主题", locales: c.locales.map(locale => ({ ...locale, sourceName: `${locale.name}(主题)`, path: `${locale.path}_theme` })) }];
      const store = new VoiceAssetStore(root, async () => ({ duration: 1, pcmBytes: 1 }), async url => new Response(new Uint8Array([73, 68, 51, url.includes("_theme") ? 2 : 1]), { headers: { "content-type": "audio/mpeg" } }));
      const base = await store.install(c, "日语", new AbortController().signal, () => {});
      const outfit = await store.install(c, "日语", new AbortController().signal, () => {}, "主题");
      expect(base.clips[0]!.resourceId).not.toBe(outfit.clips[0]!.resourceId);
      expect((await store.load(c, "日语")).clips).toEqual(base.clips);
      expect((await store.load(c, "日语", "主题")).clips).toEqual(outfit.clips);
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it("does not traverse a directory junction while cleaning abandoned temporary files", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "voice-assets-junction-"));
    const root = join(workspace, "voice"), outside = join(workspace, "other");
    try {
      await mkdir(root); await mkdir(outside);
      const name = `.${"a".repeat(64)}.11111111-2222-4333-8444-555555555555.tmp`;
      await writeFile(join(outside, name), "outside voice cache");
      await symlink(outside, join(root, "content"), "junction");
      const store = new VoiceAssetStore(root, async () => ({ duration: 1, pcmBytes: 1 }));
      await store.initialize();
      expect(await readFile(join(outside, name), "utf8")).toBe("outside voice cache");
    } finally { await rm(workspace, { recursive: true, force: true }); }
  });

  it("recovers an interrupted locale, removes only its own stale temporary files and downloads only missing clips", async () => {
    const root = await mkdtemp(join(tmpdir(), "voice-assets-"));
    const verify = async () => ({ duration: 1, pcmBytes: 1 });
    try {
      const initial = new VoiceAssetStore(root, verify, async url => url.includes("003") ? new Response(null, { status: 404 })
        : new Response(new Uint8Array([73, 68, 51]), { headers: { "content-type": "audio/mpeg" } }));
      const partial = await initial.install(catalog, "日语", new AbortController().signal, () => {});
      const key = createHash("sha256").update(JSON.stringify([catalog.characterId, "日语", null])).digest("hex");
      await mkdir(join(root, "jobs"), { recursive: true });
      await writeFile(join(root, "jobs", `${key}.json`), JSON.stringify({ schemaVersion: 1, characterId: catalog.characterId, locale: "日语", variant: null }));
      const uuid = "11111111-2222-4333-8444-555555555555";
      const contentTemp = `.${key}.${uuid}.tmp`, manifestTemp = `.${key}.json.123.${uuid}.tmp`;
      await writeFile(join(root, "content", contentTemp), "incomplete");
      await writeFile(join(root, "packages", manifestTemp), "incomplete");
      await writeFile(join(root, "content", "unrelated.tmp"), "keep");
      const requests: string[] = [];
      const resumed = new VoiceAssetStore(root, verify, async url => { requests.push(url); return new Response(new Uint8Array([73, 68, 51, 2]), { headers: { "content-type": "audio/mpeg" } }); });
      expect(await resumed.interruptedLocales(catalog.characterId)).toEqual(["日语"]);
      expect((await resumed.load(catalog, "日语")).clips).toEqual(partial.clips);
      expect(await readdir(join(root, "content"))).not.toContain(contentTemp);
      expect(await readdir(join(root, "packages"))).not.toContain(manifestTemp);
      expect(await readFile(join(root, "content", "unrelated.tmp"), "utf8")).toBe("keep");
      expect((await resumed.install(catalog, "日语", new AbortController().signal, () => {})).status).toBe("READY");
      expect(requests).toHaveLength(1); expect(requests[0]).toContain("003");
      expect(await resumed.interruptedLocales(catalog.characterId)).toEqual([]);
      expect(await readdir(join(root, "jobs"))).toEqual([]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it("persists a running job before fetching and clears it after normal cancellation", async () => {
    const root = await mkdtemp(join(tmpdir(), "voice-assets-"));
    const controller = new AbortController();
    let persistedJobs: string[] = [];
    try {
      const store = new VoiceAssetStore(root, async () => ({ duration: 1, pcmBytes: 1 }), async () => {
        persistedJobs = await readdir(join(root, "jobs")).catch(() => []);
        controller.abort(); throw controller.signal.reason;
      });
      await expect(store.install(catalog, "日语", controller.signal, () => {})).rejects.toThrow();
      expect(persistedJobs.filter(name => name.endsWith(".json"))).toHaveLength(1);
      expect(await readdir(join(root, "jobs"))).toEqual([]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it("filters excluded clips, commits playable files and reuses hash-verified offline cache", async () => {
    const root = await mkdtemp(join(tmpdir(), "voice-assets-"));
    let requests = 0, decodes = 0;
    try {
      const store = new VoiceAssetStore(root, async () => { decodes++; return { duration: 1, pcmBytes: 64000 }; }, async () => {
        requests++; return new Response(new Uint8Array([73, 68, 51, 1]), { headers: { "content-type": "audio/mpeg" } });
      });
      const pack = await store.install(catalog, "日语", new AbortController().signal, () => {});
      expect(pack.status).toBe("READY");
      expect(pack.clips).toHaveLength(2);
      expect(requests).toBe(2);
      expect(await store.readResource(pack.clips[0]!.resourceId)).toEqual(new Uint8Array([73, 68, 51, 1]));
      await store.install(catalog, "日语", new AbortController().signal, () => {});
      expect(requests).toBe(2);
      expect(decodes).toBe(2);
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it("publishes PARTIAL after one verified clip and does not discard it after another 404", async () => {
    const root = await mkdtemp(join(tmpdir(), "voice-assets-"));
    try {
      const statuses: string[] = [];
      const store = new VoiceAssetStore(root, async () => ({ duration: 1, pcmBytes: 10 }), async url => url.includes("003")
        ? new Response(null, { status: 404 }) : new Response(new Uint8Array([73, 68, 51]), { headers: { "content-type": "audio/mpeg" } }));
      const pack = await store.install(catalog, "日语", new AbortController().signal, value => statuses.push(value.status));
      expect(pack.status).toBe("PARTIAL");
      expect(pack.clips).toHaveLength(1);
      expect(statuses).toContain("PARTIAL");
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it("rejects HTML, oversized declarations and arbitrary resource IDs", async () => {
    const root = await mkdtemp(join(tmpdir(), "voice-assets-"));
    try {
      let verified = 0;
      const store = new VoiceAssetStore(root, async () => { verified++; return { duration: 1, pcmBytes: 1 }; }, async url => url.includes("002")
        ? new Response("<html>", { headers: { "content-type": "text/html" } })
        : new Response("x", { headers: { "content-type": "audio/mpeg", "content-length": "30000000" } }));
      expect((await store.install(catalog, "日语", new AbortController().signal, () => {})).status).toBe("FAILED");
      expect(verified).toBe(0);
      await expect(store.readResource("../../private")).rejects.toThrow();
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it("does not replace committed media on cancellation and detects corrupt cache content", async () => {
    const root = await mkdtemp(join(tmpdir(), "voice-assets-"));
    try {
      const store = new VoiceAssetStore(root, async () => ({ duration: 1, pcmBytes: 1 }), async () => new Response(new Uint8Array([73, 68, 51]), { headers: { "content-type": "audio/mpeg" } }));
      const pack = await store.install(catalog, "日语", new AbortController().signal, () => {});
      await writeFile(join(root, "content", pack.clips[0]!.resourceId), "corrupt");
      await expect(store.readResource(pack.clips[0]!.resourceId)).rejects.toThrow();
      const abort = new AbortController(); abort.abort();
      await expect(store.install(catalog, "日语", abort.signal, () => {})).rejects.toThrow();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
