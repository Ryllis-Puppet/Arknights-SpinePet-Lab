import { readFile, writeFile, mkdir } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { parseAtlasPages } from "./atlas.js";
import { downloadCached, fetchJson } from "./fetcher.js";
import { assertPrtsUrl, spineMetaUrl, validateMeta } from "./prts.js";
import { readSpineVersion } from "./spine-binary.js";
import { validateManifest } from "./validator.js";
import type {
  AssetFile,
  CharacterManifest,
  ModelKind,
  ResolvedCharacter,
} from "./types.js";

export function selectModel(
  resolved: ResolvedCharacter,
  requestedSkin = "默认",
  requestedKind: ModelKind = "基建",
) {
  const skinName = resolved.meta.skin[requestedSkin]
    ? requestedSkin
    : Object.keys(resolved.meta.skin)[0];
  if (!skinName) throw new Error("PRTS meta 没有任何皮肤");
  const models = resolved.meta.skin[skinName]!;
  const modelKind = models[requestedKind]
    ? requestedKind
    : Object.keys(models)[0];
  if (!modelKind) throw new Error(`皮肤 ${skinName} 没有任何模型`);
  return { skinName, modelKind, entry: models[modelKind]! };
}

export async function hydrateResolved(
  characterName: string,
  sourcePage: string,
  internalId: string,
): Promise<ResolvedCharacter> {
  const metaUrl = spineMetaUrl(internalId);
  const meta = validateMeta(await fetchJson(metaUrl));
  return {
    characterName,
    source: "PRTS Wiki",
    sourcePage,
    spineMetaUrl: metaUrl,
    internalId,
    meta,
  };
}

export async function downloadCharacter(
  resolved: ResolvedCharacter,
  assetsRoot: string,
  requestedSkin = "默认",
  requestedKind: ModelKind = "基建",
): Promise<{ manifest: CharacterManifest; manifestPath: string; cacheHits: number }> {
  const { skinName, modelKind, entry } = selectModel(
    resolved,
    requestedSkin,
    requestedKind,
  );
  const baseUrl = new URL(`${entry.file}.skel`, resolved.meta.prefix).href;
  assertPrtsUrl(baseUrl);
  const modelDir = join(assetsRoot, safeSegment(resolved.characterName), safeSegment(skinName), safeSegment(modelKind));
  const stem = basename(entry.file);
  const skeletonName = `${stem}.skel`;
  const atlasName = `${stem}.atlas`;
  const skeletonPath = join(modelDir, skeletonName);
  const atlasPath = join(modelDir, atlasName);
  const manifestPath = join(modelDir, "manifest.json");
  const files: AssetFile[] = [];
  let previous: CharacterManifest | undefined;
  try {
    previous = JSON.parse(await readFile(manifestPath, "utf8")) as CharacterManifest;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const previousByUrl = new Map(previous?.files.map((file) => [file.sourceUrl, file]) ?? []);
  let cacheHits = 0;

  await mkdir(modelDir, { recursive: true });
  for (const [url, path] of [
    [new URL(`${entry.file}.skel`, resolved.meta.prefix).href, skeletonPath],
    [new URL(`${entry.file}.atlas`, resolved.meta.prefix).href, atlasPath],
  ] as const) {
    const expected = previousByUrl.get(url);
    const info = await downloadCached(url, path, expected);
    if (info.cacheHit) cacheHits++;
    files.push({ file: relative(modelDir, path), sourceUrl: url, bytes: info.bytes, sha256: info.sha256 });
  }

  const atlasText = await readFile(atlasPath, "utf8");
  const textureNames = parseAtlasPages(atlasText);
  if (!textureNames.length) throw new Error("atlas 未声明任何 texture page");
  for (const textureName of textureNames) {
    if (textureName.includes("..") || /[\\/]/.test(textureName)) {
      throw new Error(`atlas texture page 路径非法: ${textureName}`);
    }
    const url = new URL(`${dirname(entry.file).replace(/\\/g, "/")}/${textureName}`, resolved.meta.prefix).href;
    assertPrtsUrl(url);
    const path = join(modelDir, textureName);
    const expected = previousByUrl.get(url);
    const info = await downloadCached(url, path, expected);
    if (info.cacheHit) cacheHits++;
    files.push({ file: relative(modelDir, path), sourceUrl: url, bytes: info.bytes, sha256: info.sha256 });
  }

  const spineVersion = readSpineVersion(await readFile(skeletonPath));
  const manifest: CharacterManifest = {
    schemaVersion: 1,
    characterName: resolved.characterName,
    internalId: resolved.internalId,
    source: "PRTS Wiki",
    sourcePage: resolved.sourcePage,
    spineMetaUrl: resolved.spineMetaUrl,
    skin: skinName,
    modelType: modelKind,
    resourcePrefix: resolved.meta.prefix,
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
  const errors = await validateManifest(manifest, modelDir);
  manifest.validation = {
    status: errors.length ? "invalid" : "valid",
    checkedAt: new Date().toISOString(),
    errors,
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { manifest, manifestPath, cacheHits };
}

function safeSegment(value: string): string {
  const segment = value.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  if (!segment || segment === "." || segment === "..") throw new Error(`非法路径段: ${value}`);
  return segment;
}

