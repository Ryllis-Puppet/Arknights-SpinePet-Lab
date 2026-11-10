import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { loadLocalCharacterPackage } from "../local-package.js";
import { modelIdentityFromManifest } from "../model-descriptor.js";
import { inspectAndExerciseRuntime, type RuntimeDiagnostics } from "../runtime-validator.js";
import type { PreparedDesktopModel } from "../prepared-desktop-model.js";
import type { CharacterManifest, ModelIdentity, ModelKind } from "../types.js";
import { validateManifestFile } from "../validator.js";
import { readJsonFile } from "../manifest-store.js";
import { GenerationStore, type CommittedGeneration, type GenerationStoreSnapshot } from "./generation-store.js";

export type InstalledCatalogValidity = "VALID" | "INVALID";

export interface InstalledCatalogEntrySummary {
  id: string;
  identity: ModelIdentity | null;
  characterName: string;
  skinName: string;
  modelType: ModelKind;
  validity: InstalledCatalogValidity;
  launchable: boolean;
  errors: string[];
}

export interface InstalledCatalogSnapshot {
  entries: InstalledCatalogEntrySummary[];
  scanErrors: string[];
}

export interface InstalledPackageInspection {
  manifest: CharacterManifest;
  errors: string[];
}

export type InstalledPackageInspector = (
  manifestPath: string,
  signal?: AbortSignal,
) => Promise<InstalledPackageInspection>;

export interface InstalledCatalogOptions {
  characterPackagesRoot: string;
  inspectPackage?: InstalledPackageInspector;
  inspectRuntime?: typeof inspectAndExerciseRuntime;
  generationStore?: { scan(signal?: AbortSignal): Promise<GenerationStoreSnapshot> };
}

interface Candidate extends InstalledCatalogEntrySummary {
  sourceKey: string;
  manifestPath: string;
  source: "legacy" | "generation";
}

interface DiscoveredManifests {
  manifestPaths: string[];
  scanErrors: string[];
}

export class InstalledCatalog {
  readonly #root: string;
  readonly #inspectPackage: InstalledPackageInspector;
  readonly #inspectRuntime: typeof inspectAndExerciseRuntime;
  readonly #generationStore: { scan(signal?: AbortSignal): Promise<GenerationStoreSnapshot> };
  #launchableManifests = new Map<string, string>();
  #runtimeDiagnostics = new Map<string, RuntimeDiagnostics>();
  #runtimePending = new Map<string,Promise<RuntimeDiagnostics>>();
  #candidates: Candidate[] | null = null;
  #scanErrors: string[] = [];
  #updates: Promise<unknown> = Promise.resolve();

  constructor(options: InstalledCatalogOptions) {
    this.#root = resolve(options.characterPackagesRoot);
    this.#inspectPackage = options.inspectPackage ?? inspectInstalledPackage;
    this.#inspectRuntime = options.inspectRuntime ?? ((...args) => inspectAndExerciseRuntime(...args));
    this.#generationStore = options.generationStore ?? new GenerationStore({
      characterPackagesRoot: this.#root,
    });
  }

  async scan(signal?: AbortSignal): Promise<InstalledCatalogSnapshot> {
    return this.#enqueue(() => this.#scan(signal));
  }

  async #scan(signal?: AbortSignal): Promise<InstalledCatalogSnapshot> {
    const [discovered, generations] = await Promise.all([
      discoverManifests(this.#root, signal),
      this.#generationStore.scan(signal),
    ]);
    const candidates: Candidate[] = [];
    for (const manifestPath of discovered.manifestPaths) {
      signal?.throwIfAborted();
      candidates.push(await this.#scanOne(manifestPath, "legacy", signal));
    }
    for (const generation of generations.committed) {
      signal?.throwIfAborted();
      candidates.push(await this.#scanOne(generation.manifestPath, "generation", signal));
    }
    this.#candidates = candidates;
    this.#scanErrors = [...discovered.scanErrors, ...generations.issues]
      .map((error) => redactPath(error, this.#root));
    return this.#snapshot();
  }

  async refreshCommitted(committed: CommittedGeneration): Promise<InstalledCatalogSnapshot> {
    return this.#enqueue(async () => {
      if (!this.#candidates) return this.#scan();
      const candidate = await this.#scanOne(committed.manifestPath, "generation");
      if (!candidate.identity || identityKey(candidate.identity) !== identityKey(committed.identity)) {
        candidate.identity = { ...committed.identity };
        candidate.validity = "INVALID";
        candidate.launchable = false;
        candidate.errors.push("committed generation identity 与 manifest 不符");
      }
      this.#candidates = this.#candidates.filter(entry => !(entry.source === "generation"
        && entry.identity && identityKey(entry.identity) === identityKey(committed.identity)));
      this.#candidates.push(candidate);
      return this.#snapshot();
    });
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#updates.then(operation);
    this.#updates = result.catch(() => {});
    return result;
  }

  #snapshot(): InstalledCatalogSnapshot {
    const candidates = [...this.#candidates!].sort((left, right) => compareText(left.sourceKey, right.sourceKey));
    const deduplicated = deduplicate(candidates)
      .sort((left, right) => compareText(entrySortKey(left), entrySortKey(right)));
    this.#launchableManifests = new Map(deduplicated.flatMap((entry) => (
      entry.launchable && entry.identity
        ? [[identityKey(entry.identity), entry.manifestPath] as const]
        : []
    )));
    const entries = deduplicated.map(stripInternalFields);
    return {
      entries,
      scanErrors: [...this.#scanErrors],
    };
  }

  async prepareInstalled(
    identity: ModelIdentity,
    signal?: AbortSignal,
  ): Promise<PreparedDesktopModel> {
    const manifestPath = this.#launchableManifests.get(identityKey(identity));
    if (!manifestPath) {
      throw new Error("该模型不存在、校验失败或存在 identity 冲突，因此不可启动");
    }
    signal?.throwIfAborted();
    const localPackage = await loadLocalCharacterPackage(manifestPath, signal);
    const actualIdentity = modelIdentityFromManifest(localPackage.manifest);
    if (identityKey(actualIdentity) !== identityKey(identity)) {
      throw new Error("模型 manifest identity 在 catalog 扫描后发生变化");
    }
    // loadLocalCharacterPackage above still checks every file hash on every use.
    // Only the deterministic animation exercise is reused for the exact manifest.
    const validationKey=JSON.stringify([manifestPath,localPackage.manifest]);
    let diagnostics=this.#runtimeDiagnostics.get(validationKey);
    if(!diagnostics){
      let pending=this.#runtimePending.get(validationKey);
      if(!pending){
        // Shared deterministic work must not inherit one waiter's abort signal.
        pending=this.#inspectRuntime(localPackage.manifest,localPackage.modelDir)
          .finally(()=>this.#runtimePending.delete(validationKey));
        this.#runtimePending.set(validationKey,pending);
      }
      diagnostics=await pending;
    }
    signal?.throwIfAborted();
    this.#runtimeDiagnostics.delete(validationKey);
    this.#runtimeDiagnostics.set(validationKey,diagnostics);
    while(this.#runtimeDiagnostics.size>8)this.#runtimeDiagnostics.delete(this.#runtimeDiagnostics.keys().next().value!);
    return {
      request: {
        ...actualIdentity,
        characterName: localPackage.manifest.characterName,
        skinName: localPackage.manifest.skin,
        modelType: localPackage.manifest.modelType,
      },
      localPackage,
      diagnostics:structuredClone(diagnostics),
    };
  }

  async #scanOne(
    manifestPath: string,
    source: Candidate["source"],
    signal?: AbortSignal,
  ): Promise<Candidate> {
    const sourceKey = normalizedRelativePath(this.#root, manifestPath);
    const fallback = labelsFromPath(sourceKey);
    let json;
    try {
      json = await readJsonFile(manifestPath, signal);
    } catch (error) {
      signal?.throwIfAborted();
      return invalidCandidate(manifestPath, sourceKey, source, null, fallback, [
        redactPath(`manifest 无法读取: ${errorMessage(error)}`, this.#root),
      ]);
    }
    if (json.status !== "valid") {
      return invalidCandidate(manifestPath, sourceKey, source, null, fallback, [
        json.status === "corrupt"
          ? `manifest JSON 无法解析: ${json.error.message}`
          : "manifest 不存在",
      ]);
    }
    const parsed = manifestSummary(json.value);
    const labels = parsed?.labels ?? fallback;
    const identity = parsed?.identity ?? null;
    try {
      const inspected = await this.#inspectPackage(manifestPath, signal);
      const inspectedSummary = manifestSummary(inspected.manifest);
      const inspectedLabels = inspectedSummary?.labels ?? labels;
      const inspectedIdentity = inspectedSummary?.identity ?? identity;
      const errors = inspected.errors.map((error) => redactPath(error, this.#root));
      if (!inspectedSummary) errors.unshift("manifest 结构无效");
      if (errors.length || !inspectedIdentity) {
        if (!inspectedIdentity) errors.unshift("manifest 缺少可用 ModelIdentity");
        return invalidCandidate(
          manifestPath,
          sourceKey,
          source,
          inspectedIdentity,
          inspectedLabels,
          unique(errors),
        );
      }
      return {
        id: entryId(inspectedIdentity, sourceKey),
        identity: inspectedIdentity,
        ...inspectedLabels,
        validity: "VALID",
        launchable: true,
        errors: [],
        sourceKey,
        manifestPath,
        source,
      };
    } catch (error) {
      signal?.throwIfAborted();
      return invalidCandidate(manifestPath, sourceKey, source, identity, labels, [
        redactPath(errorMessage(error), this.#root),
      ]);
    }
  }
}

export async function inspectInstalledPackage(
  manifestPath: string,
  signal?: AbortSignal,
): Promise<InstalledPackageInspection> {
  const { manifest, errors } = await validateManifestFile(manifestPath, signal);
  if (errors.length) return { manifest, errors };
  try {
    await inspectAndExerciseRuntime(manifest, dirname(manifestPath), signal);
    return { manifest, errors: [] };
  } catch (error) {
    signal?.throwIfAborted();
    return {
      manifest,
      errors: [`runtime 校验失败: ${errorMessage(error)}`],
    };
  }
}

async function discoverManifests(root: string, signal?: AbortSignal): Promise<DiscoveredManifests> {
  const manifestPaths: string[] = [];
  const scanErrors: string[] = [];
  const visit = async (directory: string): Promise<void> => {
    signal?.throwIfAborted();
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      signal?.throwIfAborted();
      if (directory === root && (error as NodeJS.ErrnoException).code === "ENOENT") return;
      scanErrors.push(`目录扫描失败 ${normalizedRelativePath(root, directory)}: ${errorMessage(error)}`);
      return;
    }
    entries.sort((left, right) => compareText(left.name, right.name));
    for (const entry of entries) {
      signal?.throwIfAborted();
      if (entry.isSymbolicLink()) continue;
      const path = resolve(directory, entry.name);
      if (entry.isDirectory() && !ignoredDirectory(entry.name)) await visit(path);
      else if (entry.isFile() && entry.name === "manifest.json") manifestPaths.push(path);
    }
  };
  await visit(root);
  return { manifestPaths, scanErrors };
}

function ignoredDirectory(name: string): boolean {
  const normalized = name.toLowerCase();
  return normalized.startsWith(".")
    || normalized === "staging"
    || normalized.endsWith(".staging")
    || normalized.endsWith(".tmp");
}

function manifestSummary(value: unknown): {
  identity: ModelIdentity | null;
  labels: Pick<InstalledCatalogEntrySummary, "characterName" | "skinName" | "modelType">;
} | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const characterName = stringValue(record.characterName);
  const skinName = stringValue(record.skin);
  const modelType = stringValue(record.modelType);
  const internalId = stringValue(record.internalId);
  if (!characterName || !skinName || !modelType) return null;
  let identity: ModelIdentity | null = null;
  if (internalId) {
    identity = modelIdentityFromManifest({
      internalId,
      skin: skinName,
      ...(stringValue(record.skinId) ? { skinId: stringValue(record.skinId)! } : {}),
      modelType,
      ...(stringValue(record.modelId) ? { modelId: stringValue(record.modelId)! } : {}),
    });
  }
  return { identity, labels: { characterName, skinName, modelType } };
}

function labelsFromPath(sourceKey: string): Pick<
  InstalledCatalogEntrySummary,
  "characterName" | "skinName" | "modelType"
> {
  const segments = sourceKey.split("/");
  const modelIndex = Math.max(0, segments.length - 2);
  return {
    characterName: segments[modelIndex - 2] ?? "无法识别",
    skinName: segments[modelIndex - 1] ?? "无法识别",
    modelType: segments[modelIndex] ?? "无法识别",
  };
}

function invalidCandidate(
  manifestPath: string,
  sourceKey: string,
  source: Candidate["source"],
  identity: ModelIdentity | null,
  labels: Pick<InstalledCatalogEntrySummary, "characterName" | "skinName" | "modelType">,
  errors: string[],
): Candidate {
  return {
    id: entryId(identity, sourceKey),
    identity,
    ...labels,
    validity: "INVALID",
    launchable: false,
    errors: unique(errors),
    sourceKey,
    manifestPath,
    source,
  };
}

function deduplicate(candidates: Candidate[]): Candidate[] {
  const withoutIdentity: Candidate[] = [];
  const byIdentity = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    if (!candidate.identity) {
      withoutIdentity.push(candidate);
      continue;
    }
    const key = identityKey(candidate.identity);
    const group = byIdentity.get(key) ?? [];
    group.push(candidate);
    byIdentity.set(key, group);
  }
  const entries = [...withoutIdentity];
  for (const group of byIdentity.values()) {
    const first = group[0]!;
    if (group.length === 1) {
      entries.push(first);
      continue;
    }
    const committed = group.filter((entry) => entry.source === "generation");
    if (committed.length === 1) {
      entries.push(committed[0]!);
      continue;
    }
    entries.push({
      ...first,
      validity: "INVALID",
      launchable: false,
      errors: unique([
        ...group.flatMap((entry) => entry.errors),
        `发现 ${group.length} 个安装包使用相同 identity；等待 committed generation 明确选择`,
      ]),
    });
  }
  return entries;
}

function stripInternalFields(candidate: Candidate): InstalledCatalogEntrySummary {
  const {
    sourceKey: _sourceKey,
    manifestPath: _manifestPath,
    source: _source,
    ...summary
  } = candidate;
  return summary;
}

function entrySortKey(entry: Candidate): string {
  return entry.identity ? `0:${identityKey(entry.identity)}` : `1:${entry.sourceKey}`;
}

function identityKey(identity: ModelIdentity): string {
  return JSON.stringify([identity.characterId, identity.skinId, identity.modelId]);
}

function entryId(identity: ModelIdentity | null, sourceKey: string): string {
  const source = identity ? JSON.stringify([identityKey(identity),sourceKey]) : sourceKey;
  return `${identity ? "model" : "invalid"}:${createHash("sha256").update(source).digest("hex").slice(0, 24)}`;
}

function normalizedRelativePath(root: string, path: string): string {
  const value = relative(root, path).split(sep).join("/");
  return value || ".";
}

function redactPath(value: string, root: string): string {
  return [root, root.replaceAll("\\", "/")].reduce(
    (redacted, variant) => redacted.replace(new RegExp(escapeRegExp(variant), "gi"), "<catalog-root>"),
    value,
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
