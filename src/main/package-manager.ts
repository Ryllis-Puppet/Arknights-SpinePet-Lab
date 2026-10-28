import { readFile, mkdir } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { parseAtlasPages } from "./atlas.js";
import { downloadCached, fetchJson } from "./fetcher.js";
import { assertPrtsUrl, spineMetaUrl, validateMeta } from "./prts.js";
import { readSpineVersion } from "./spine-binary.js";
import {
  inspectedModelDescriptor,
  normalizePrtsCharacter,
  preferredModelKinds,
} from "./model-descriptor.js";
import { inspectAndExerciseRuntime } from "./runtime-validator.js";
import { validateManifest } from "./validator.js";
import { commitJsonAtomically, readJsonFile } from "./manifest-store.js";
import type {
  AssetFile,
  CharacterManifest,
  ModelDescriptor,
  ModelKind,
  ResolvedCharacter,
} from "./types.js";

export function selectModel(
  resolved: ResolvedCharacter,
  requestedSkin?: string,
  requestedKind?: ModelKind,
): ModelDescriptor {
  const skin = requestedSkin
    ? resolved.skins.find((candidate) =>
      candidate.name === requestedSkin || candidate.id === requestedSkin,
    )
    : resolved.skins.find((candidate) => candidate.name === "默认") ?? resolved.skins[0];
  if (!skin) {
    if (requestedSkin) throw new Error(`角色 ${resolved.name} 没有皮肤 ${requestedSkin}`);
    throw new Error("PRTS meta 没有任何皮肤");
  }

  const model = requestedKind
    ? skin.models.find((candidate) =>
      candidate.modelType === requestedKind
      || candidate.modelType.toLowerCase() === requestedKind.toLowerCase(),
    )
    : preferredModelKinds()
      .map((kind) => skin.models.find((candidate) =>
        candidate.modelType.toLowerCase() === kind.toLowerCase(),
      ))
      .find((candidate) => candidate !== undefined) ?? skin.models[0];
  if (!model) {
    if (requestedKind) throw new Error(`皮肤 ${skin.name} 没有模型 ${requestedKind}`);
    throw new Error(`皮肤 ${skin.name} 没有任何模型`);
  }
  return model;
}

export async function hydrateResolved(
  characterName: string,
  sourcePage: string,
  internalId: string,
  assetsRoot: string,
  signal?: AbortSignal,
): Promise<ResolvedCharacter> {
  signal?.throwIfAborted();
  const metaUrl = spineMetaUrl(internalId);
  const meta = validateMeta(await fetchJson(metaUrl, signal));
  signal?.throwIfAborted();
  return normalizePrtsCharacter(
    characterName,
    sourcePage,
    internalId,
    metaUrl,
    meta,
    assetsRoot,
  );
}

export async function downloadCharacter(
  resolved: ResolvedCharacter,
  assetsRoot: string,
  requestedSkin?: string,
  requestedKind?: ModelKind,
  options: { signal?: AbortSignal } = {},
): Promise<{
  manifest: CharacterManifest;
  manifestPath: string;
  cacheHits: number;
  model: ModelDescriptor;
}> {
  const { signal } = options;
  signal?.throwIfAborted();
  const selected = selectModel(resolved, requestedSkin, requestedKind);
  const baseUrl = new URL(`${selected.assetPath}.skel`, resolved.resourcePrefix).href;
  assertPrtsUrl(baseUrl);
  const root = resolve(assetsRoot);
  const modelDir = resolve(selected.localPackagePath);
  const fromAssetsRoot = relative(root, modelDir);
  if (!fromAssetsRoot || fromAssetsRoot.startsWith("..") || isAbsolute(fromAssetsRoot)) {
    throw new Error(`模型本地路径不在 assets root 内: ${selected.localPackagePath}`);
  }
  const stem = basename(selected.assetPath);
  const skeletonName = `${stem}.skel`;
  const atlasName = `${stem}.atlas`;
  const skeletonPath = join(modelDir, skeletonName);
  const atlasPath = join(modelDir, atlasName);
  const manifestPath = join(modelDir, "manifest.json");
  const files: AssetFile[] = [];
  let previous: CharacterManifest | undefined;
  const previousResult = await readJsonFile(manifestPath, signal);
  if (previousResult.status === "corrupt") {
    console.warn(`[cache] ignoring corrupt manifest ${manifestPath}: ${previousResult.error.message}`);
  } else if (previousResult.status === "valid") {
    previous = trustedCacheManifest(previousResult.value);
    if (!previous) {
      console.warn(`[cache] ignoring untrusted manifest ${manifestPath}: invalid structure or validation state`);
    }
  }
  const previousByUrl = new Map(previous?.files.map((file) => [file.sourceUrl, file]) ?? []);
  const downloadOptions = signal ? { signal } : {};
  let cacheHits = 0;

  await mkdir(modelDir, { recursive: true });
  for (const [url, path] of [
    [new URL(`${selected.assetPath}.skel`, resolved.resourcePrefix).href, skeletonPath],
    [new URL(`${selected.assetPath}.atlas`, resolved.resourcePrefix).href, atlasPath],
  ] as const) {
    const expected = previousByUrl.get(url);
    const info = await downloadCached(url, path, expected, downloadOptions);
    if (info.cacheHit) cacheHits++;
    files.push({ file: relative(modelDir, path), sourceUrl: url, bytes: info.bytes, sha256: info.sha256 });
  }

  signal?.throwIfAborted();
  const atlasText = await readFile(
    atlasPath,
    signal ? { encoding: "utf8", signal } : "utf8",
  );
  signal?.throwIfAborted();
  const textureNames = parseAtlasPages(atlasText);
  if (!textureNames.length) throw new Error("atlas 未声明任何 texture page");
  for (const textureName of textureNames) {
    if (textureName.includes("..") || /[\\/]/.test(textureName)) {
      throw new Error(`atlas texture page 路径非法: ${textureName}`);
    }
    const url = new URL(`${dirname(selected.assetPath).replace(/\\/g, "/")}/${textureName}`, resolved.resourcePrefix).href;
    assertPrtsUrl(url);
    const path = join(modelDir, textureName);
    const expected = previousByUrl.get(url);
    const info = await downloadCached(url, path, expected, downloadOptions);
    if (info.cacheHit) cacheHits++;
    files.push({ file: relative(modelDir, path), sourceUrl: url, bytes: info.bytes, sha256: info.sha256 });
  }

  signal?.throwIfAborted();
  const spineVersion = readSpineVersion(await readFile(
    skeletonPath,
    signal ? { signal } : undefined,
  ));
  signal?.throwIfAborted();
  const manifest: CharacterManifest = {
    schemaVersion: 2,
    characterName: resolved.name,
    internalId: resolved.id,
    source: "PRTS Wiki",
    sourcePage: resolved.sourcePage,
    spineMetaUrl: resolved.spineMetaUrl,
    skin: selected.skinName,
    skinId: selected.skinId,
    modelId: selected.id,
    modelType: selected.modelType,
    assetPath: selected.assetPath,
    localPackagePath: selected.localPackagePath,
    resourcePrefix: resolved.resourcePrefix,
    skeleton: skeletonName,
    atlas: atlasName,
    textures: textureNames,
    files,
    spineVersion,
    animations: [],
    validation: {
      status: "invalid",
      checkedAt: new Date().toISOString(),
      errors: [],
    },
  };
  const diagnostics = await inspectAndExerciseRuntime(manifest, modelDir, signal);
  const inspected = inspectedModelDescriptor(
    selected,
    diagnostics.spineVersion,
    diagnostics.animations.map(({ name, duration }) => ({ name, duration })),
  );
  manifest.animations = inspected.animations;
  manifest.capabilities = inspected.capabilities;
  const errors = await validateManifest(manifest, modelDir, signal);
  manifest.validation = {
    status: errors.length ? "invalid" : "valid",
    checkedAt: new Date().toISOString(),
    errors,
  };
  await commitJsonAtomically(manifestPath, manifest, signal ? { signal } : {});
  return { manifest, manifestPath, cacheHits, model: inspected };
}

function trustedCacheManifest(value: unknown): CharacterManifest | undefined {
  if (!value || typeof value !== "object") return undefined;
  const manifest = value as Partial<CharacterManifest>;
  if (manifest.validation?.status !== "valid" || !Array.isArray(manifest.files)) {
    return undefined;
  }
  const filesAreUsable = manifest.files.every((file) =>
    file
    && typeof file.file === "string"
    && typeof file.sourceUrl === "string"
    && Number.isSafeInteger(file.bytes)
    && file.bytes >= 0
    && typeof file.sha256 === "string"
    && /^[a-f\d]{64}$/i.test(file.sha256),
  );
  return filesAreUsable ? value as CharacterManifest : undefined;
}

