import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readdir,
  rename,
  rm,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { commitJsonAtomically, readJsonFile } from "../manifest-store.js";
import type { AtomicCommitOptions } from "../manifest-store.js";
import { modelIdentityFromManifest } from "../model-descriptor.js";
import { inspectAndExerciseRuntime } from "../runtime-validator.js";
import type { CharacterManifest, ModelIdentity } from "../types.js";
import { validateManifestFile } from "../validator.js";

const STORE_DIRECTORY = ".gs";
const STAGING_DIRECTORY = "s";
const GENERATIONS_DIRECTORY = "g";
const POINTER_FILE = "committed.json";
const POINTER_VERSION = 1;
const activeInstallKeys = new Set<string>();

export interface CommittedGeneration {
  identity: ModelIdentity;
  generationId: string;
  manifestPath: string;
}

export interface GenerationStoreSnapshot {
  committed: CommittedGeneration[];
  issues: string[];
}

export interface GenerationPackageInspection {
  manifest: CharacterManifest;
  errors: string[];
}

export type GenerationPackageInspector = (
  manifestPath: string,
  signal?: AbortSignal,
) => Promise<GenerationPackageInspection>;

export type GenerationPointerCommit = (
  path: string,
  value: unknown,
  options?: AtomicCommitOptions,
) => Promise<void>;

export type GenerationWriter = (
  stagingDirectory: string,
  signal?: AbortSignal,
) => Promise<void>;

export interface GenerationInstallHooks {
  onVerifying?(): void;
  onCommitting?(): void;
}

export interface GenerationStoreOptions {
  characterPackagesRoot: string;
  inspectPackage?: GenerationPackageInspector;
  commitPointer?: GenerationPointerCommit;
}

interface GenerationPointerV1 {
  version: 1;
  identity: ModelIdentity;
  generationId: string;
}

export class GenerationStore {
  readonly #root: string;
  readonly #inspectPackage: GenerationPackageInspector;
  readonly #commitPointer: GenerationPointerCommit;

  constructor(options: GenerationStoreOptions) {
    this.#root = generationStoreRoot(options.characterPackagesRoot);
    this.#inspectPackage = options.inspectPackage ?? inspectGenerationPackage;
    this.#commitPointer = options.commitPointer ?? commitJsonAtomically;
  }

  async install(
    identity: ModelIdentity,
    populate: GenerationWriter,
    signal?: AbortSignal,
    hooks: GenerationInstallHooks = {},
  ): Promise<CommittedGeneration> {
    const stableIdentity = parseIdentity(identity);
    const key = `${this.#root.toLowerCase()}\0${identityKey(stableIdentity)}`;
    if (activeInstallKeys.has(key)) {
      throw new Error("该 ModelIdentity 的 generation 提交正在进行中");
    }
    activeInstallKeys.add(key);
    try {
      return await this.#install(stableIdentity, populate, signal, hooks);
    } finally {
      activeInstallKeys.delete(key);
    }
  }

  async scan(signal?: AbortSignal): Promise<GenerationStoreSnapshot> {
    signal?.throwIfAborted();
    try {
      const rootInfo = await lstat(this.#root);
      if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
        return { committed: [], issues: ["generation store root 不是可信目录"] };
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { committed: [], issues: [] };
      }
      throw error;
    }
    let entries;
    try {
      entries = await readdir(this.#root, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { committed: [], issues: [] };
      }
      throw error;
    }
    const committed: CommittedGeneration[] = [];
    const issues: string[] = [];
    entries.sort((left, right) => compareText(left.name, right.name));
    for (const entry of entries) {
      signal?.throwIfAborted();
      const identityDirectory = join(this.#root, entry.name);
      if (entry.isSymbolicLink()) {
        issues.push(`generation identity ${entry.name}: 符号链接不可信`);
        continue;
      }
      if (!entry.isDirectory()) {
        issues.push(`generation store 顶层条目 ${entry.name} 不是目录`);
        continue;
      }
      const resolved = await this.#resolveOne(entry.name, identityDirectory, signal);
      if (typeof resolved === "string") issues.push(resolved);
      else if (resolved) committed.push(resolved);
    }
    committed.sort((left, right) => compareText(identityKey(left.identity), identityKey(right.identity)));
    return { committed, issues };
  }

  async #install(
    identity: ModelIdentity,
    populate: GenerationWriter,
    signal?: AbortSignal,
    hooks: GenerationInstallHooks = {},
  ): Promise<CommittedGeneration> {
    signal?.throwIfAborted();
    await ensureRealDirectory(this.#root);
    const identityDirectory = join(this.#root, identityDirectoryName(identity));
    await ensureRealDirectory(identityDirectory);
    const stagingRoot = join(identityDirectory, STAGING_DIRECTORY);
    const generationsRoot = join(identityDirectory, GENERATIONS_DIRECTORY);
    await ensureRealDirectory(stagingRoot);
    await ensureRealDirectory(generationsRoot);
    const generationId = randomUUID().replaceAll("-", "");
    const stagingDirectory = join(stagingRoot, generationId);
    const generationDirectory = join(generationsRoot, generationId);
    await mkdir(stagingDirectory);
    let promoted = false;
    try {
      await populate(stagingDirectory, signal);
      signal?.throwIfAborted();
      hooks.onVerifying?.();
      await assertNoSymbolicLinks(stagingDirectory, signal);
      const manifestPath = join(stagingDirectory, "manifest.json");
      const manifest = await readTrustedManifest(manifestPath, stagingDirectory, signal);
      const manifestIdentity = modelIdentityFromManifest(manifest);
      if (!sameIdentity(identity, manifestIdentity)) {
        throw new Error("staged manifest 的 ModelIdentity 与安装目标不一致");
      }
      const inspected = await this.#inspectPackage(manifestPath, signal);
      if (inspected.errors.length) {
        throw new Error(`generation package 校验失败: ${inspected.errors.join("; ")}`);
      }
      const inspectedIdentity = modelIdentityFromManifest(inspected.manifest);
      if (!sameIdentity(identity, inspectedIdentity)) {
        throw new Error("校验后的 manifest ModelIdentity 与安装目标不一致");
      }
      signal?.throwIfAborted();
      hooks.onCommitting?.();
      await rename(stagingDirectory, generationDirectory);
      promoted = true;
      const pointer: GenerationPointerV1 = {
        version: POINTER_VERSION,
        identity,
        generationId,
      };
      await this.#commitPointer(
        join(identityDirectory, POINTER_FILE),
        pointer,
        {},
      );
      return {
        identity: { ...identity },
        generationId,
        manifestPath: join(generationDirectory, "manifest.json"),
      };
    } finally {
      if (!promoted) await rm(stagingDirectory, { recursive: true, force: true });
    }
  }

  async #resolveOne(
    directoryName: string,
    identityDirectory: string,
    signal?: AbortSignal,
  ): Promise<CommittedGeneration | string | undefined> {
    const pointerPath = join(identityDirectory, POINTER_FILE);
    try {
      const pointerInfo = await lstat(pointerPath);
      if (pointerInfo.isSymbolicLink() || !pointerInfo.isFile()) {
        return `generation identity ${directoryName}: committed pointer 不是可信文件`;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        const orphaned = await hasGenerationDirectories(join(
          identityDirectory,
          GENERATIONS_DIRECTORY,
        ));
        return orphaned
          ? `generation identity ${directoryName}: 存在未提交 generation，但缺少 committed pointer`
          : undefined;
      }
      throw error;
    }
    const loaded = await readJsonFile(pointerPath, signal);
    if (loaded.status === "missing") return `generation identity ${directoryName}: committed pointer 消失`;
    if (loaded.status === "corrupt") {
      return `generation identity ${directoryName}: committed pointer JSON 损坏`;
    }
    let pointer: GenerationPointerV1;
    try {
      pointer = parsePointer(loaded.value);
    } catch (error) {
      return `generation identity ${directoryName}: committed pointer 无效: ${errorMessage(error)}`;
    }
    if (identityDirectoryName(pointer.identity) !== directoryName) {
      return `generation identity ${directoryName}: committed pointer identity 与目录不匹配`;
    }
    const generationDirectory = join(
      identityDirectory,
      GENERATIONS_DIRECTORY,
      pointer.generationId,
    );
    try {
      await assertRealDirectory(generationDirectory);
      await assertNoSymbolicLinks(generationDirectory, signal);
      const manifestPath = join(generationDirectory, "manifest.json");
      const manifest = await readTrustedManifest(manifestPath, generationDirectory, signal);
      if (!sameIdentity(pointer.identity, modelIdentityFromManifest(manifest))) {
        return `generation identity ${directoryName}: committed manifest identity 不匹配`;
      }
      return {
        identity: { ...pointer.identity },
        generationId: pointer.generationId,
        manifestPath,
      };
    } catch (error) {
      signal?.throwIfAborted();
      return `generation identity ${directoryName}: committed generation 不可信: ${errorMessage(error)}`;
    }
  }
}

export function generationStoreRoot(characterPackagesRoot: string): string {
  return join(resolve(characterPackagesRoot), STORE_DIRECTORY);
}

async function inspectGenerationPackage(
  manifestPath: string,
  signal?: AbortSignal,
): Promise<GenerationPackageInspection> {
  const { manifest, errors } = await validateManifestFile(manifestPath, signal);
  if (errors.length) return { manifest, errors };
  try {
    await inspectAndExerciseRuntime(manifest, dirname(manifestPath), signal);
    return { manifest, errors: [] };
  } catch (error) {
    signal?.throwIfAborted();
    return { manifest, errors: [`runtime 校验失败: ${errorMessage(error)}`] };
  }
}

async function readTrustedManifest(
  manifestPath: string,
  packageRoot: string,
  signal?: AbortSignal,
): Promise<CharacterManifest> {
  const loaded = await readJsonFile(manifestPath, signal);
  if (loaded.status === "missing") throw new Error("manifest.json 不存在");
  if (loaded.status === "corrupt") throw new Error(`manifest JSON 无法解析: ${loaded.error.message}`);
  if (!loaded.value || typeof loaded.value !== "object" || Array.isArray(loaded.value)) {
    throw new Error("manifest 结构无效");
  }
  const manifest = loaded.value as CharacterManifest;
  const paths = [
    manifest.skeleton,
    manifest.atlas,
    ...(Array.isArray(manifest.textures) ? manifest.textures : []),
    ...(Array.isArray(manifest.files) ? manifest.files.map((file) => file?.file) : []),
  ];
  for (const value of paths) assertConfinedRelativePath(packageRoot, value);
  return manifest;
}

function assertConfinedRelativePath(root: string, value: unknown): void {
  if (typeof value !== "string" || value.length === 0 || isAbsolute(value)) {
    throw new Error("manifest 包含不可信的绝对或空资源路径");
  }
  const target = resolve(root, value);
  const fromRoot = relative(resolve(root), target);
  if (!fromRoot || fromRoot.startsWith(`..${sep}`) || fromRoot === ".." || isAbsolute(fromRoot)) {
    throw new Error(`manifest 资源路径逃逸 package root: ${value}`);
  }
}

async function assertNoSymbolicLinks(root: string, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    signal?.throwIfAborted();
    if (entry.isSymbolicLink()) throw new Error(`generation package 包含符号链接: ${entry.name}`);
    if (entry.isDirectory()) await assertNoSymbolicLinks(join(root, entry.name), signal);
  }
}

async function ensureRealDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
  await assertRealDirectory(path);
}

async function assertRealDirectory(path: string): Promise<void> {
  const info = await lstat(path);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error(`generation store 路径不是可信目录: ${path}`);
  }
}

async function hasGenerationDirectories(path: string): Promise<boolean> {
  try {
    return (await readdir(path, { withFileTypes: true })).some((entry) => entry.isDirectory());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

function parsePointer(value: unknown): GenerationPointerV1 {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("pointer 必须是对象");
  }
  const candidate = value as Partial<GenerationPointerV1>;
  if (candidate.version !== POINTER_VERSION) throw new Error("pointer schema version 不支持");
  const identity = parseIdentity(candidate.identity);
  if (typeof candidate.generationId !== "string"
    || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(candidate.generationId)) {
    throw new Error("generationId 不可信");
  }
  return { version: POINTER_VERSION, identity, generationId: candidate.generationId };
}

function parseIdentity(value: unknown): ModelIdentity {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("ModelIdentity 必须是对象");
  }
  const candidate = value as Partial<ModelIdentity>;
  if (!nonEmptyString(candidate.characterId)
    || !nonEmptyString(candidate.skinId)
    || !nonEmptyString(candidate.modelId)) {
    throw new Error("ModelIdentity 无效");
  }
  return {
    characterId: candidate.characterId,
    skinId: candidate.skinId,
    modelId: candidate.modelId,
  };
}

function identityDirectoryName(identity: ModelIdentity): string {
  return createHash("sha256").update(identityKey(identity)).digest("base64url");
}

function identityKey(identity: ModelIdentity): string {
  return JSON.stringify([identity.characterId, identity.skinId, identity.modelId]);
}

function sameIdentity(left: ModelIdentity, right: ModelIdentity): boolean {
  return identityKey(left) === identityKey(right);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
