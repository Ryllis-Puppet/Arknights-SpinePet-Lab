import { readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseAtlasPages } from "./atlas.js";
import { digestFile } from "./fetcher.js";
import { readSpineVersion } from "./spine-binary.js";
import { detectAnimationCapabilities } from "./animation-capabilities.js";
import { MAX_PNG_BYTES, validatePng } from "./png-validation.js";
import type { CharacterManifest } from "./types.js";

export async function validateManifest(
  manifest: CharacterManifest,
  modelDir: string,
  signal?: AbortSignal,
): Promise<string[]> {
  signal?.throwIfAborted();
  const errors: string[] = [];
  if (manifest.schemaVersion === 2) {
    for (const [field, value] of [
      ["skinId", manifest.skinId],
      ["modelId", manifest.modelId],
      ["assetPath", manifest.assetPath],
      ["localPackagePath", manifest.localPackagePath],
    ] as const) {
      if (!value) errors.push(`schema v2 缺少 ${field}`);
    }
    const animationNames = manifest.animations.map((animation) => animation.name);
    if (new Set(animationNames).size !== animationNames.length) {
      errors.push("animation descriptor 名称重复");
    }
    if (manifest.animations.some((animation) =>
      !animation.name || !Number.isFinite(animation.duration) || animation.duration < 0,
    )) {
      errors.push("animation descriptor 非法");
    }
    if (!manifest.capabilities) {
      errors.push("schema v2 缺少 capabilities");
    } else if (JSON.stringify(manifest.capabilities)
      !== JSON.stringify(detectAnimationCapabilities(manifest.animations))) {
      errors.push("capabilities 与 animation descriptors 不符");
    }
  }
  const declared = new Set(manifest.files.map((entry) => entry.file));
  for (const required of [manifest.skeleton, manifest.atlas, ...manifest.textures]) {
    if (!declared.has(required)) errors.push(`manifest.files 缺少 ${required}`);
  }
  for (const entry of manifest.files) {
    signal?.throwIfAborted();
    try {
      const actual = await digestFile(join(modelDir, entry.file), signal);
      if (actual.bytes !== entry.bytes) errors.push(`${entry.file} 大小不符`);
      if (actual.sha256 !== entry.sha256) errors.push(`${entry.file} SHA-256 不符`);
    } catch (error) {
      signal?.throwIfAborted();
      errors.push(`${entry.file} 无法读取: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const texture of manifest.textures) {
    signal?.throwIfAborted();
    try {
      if ((await stat(join(modelDir, texture))).size > MAX_PNG_BYTES) throw new Error("PNG 文件过大");
      const bytes = await readFile(join(modelDir, texture), signal ? { signal } : undefined);
      signal?.throwIfAborted();
      await validatePng(bytes, signal);
    } catch (error) {
      signal?.throwIfAborted();
      errors.push(`${texture} PNG 无法解码: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  try {
    signal?.throwIfAborted();
    const atlasPages = parseAtlasPages(await readFile(
      join(modelDir, manifest.atlas),
      { encoding: "utf8", signal },
    ));
    signal?.throwIfAborted();
    if (JSON.stringify(atlasPages) !== JSON.stringify(manifest.textures)) {
      errors.push("atlas texture pages 与 manifest 不符");
    }
  } catch (error) {
    signal?.throwIfAborted();
    errors.push(`atlas 无法解析: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    signal?.throwIfAborted();
    const actualVersion = readSpineVersion(await readFile(
      join(modelDir, manifest.skeleton),
      signal ? { signal } : undefined,
    ));
    signal?.throwIfAborted();
    if (!actualVersion) errors.push("无法识别 Spine 版本");
    else if (actualVersion !== manifest.spineVersion) {
      errors.push(`Spine 版本不符: manifest=${manifest.spineVersion ?? "null"}, actual=${actualVersion}`);
    }
    if (actualVersion && !actualVersion.startsWith("3.8")) {
      errors.push(`当前资源层只验收 Spine 3.8，实际为 ${actualVersion}`);
    }
  } catch (error) {
    signal?.throwIfAborted();
    errors.push(`skeleton 无法解析: ${error instanceof Error ? error.message : String(error)}`);
  }
  return errors;
}

export async function validateManifestFile(
  manifestPath: string,
  signal?: AbortSignal,
): Promise<{
  manifest: CharacterManifest;
  errors: string[];
}> {
  signal?.throwIfAborted();
  const manifest = JSON.parse(await readFile(
    manifestPath,
    signal ? { encoding: "utf8", signal } : "utf8",
  )) as CharacterManifest;
  signal?.throwIfAborted();
  const errors = await validateManifest(manifest, dirname(manifestPath), signal);
  return { manifest, errors };
}
