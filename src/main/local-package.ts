import { dirname, join } from "node:path";
import { safePathSegment } from "./model-descriptor.js";
import type { CharacterManifest, ModelKind } from "./types.js";
import { validateManifestFile } from "./validator.js";

export function localManifestPath(
  assetsRoot: string,
  characterName: string,
  skin = "默认",
  modelType: ModelKind = "基建",
): string {
  return join(
    assetsRoot,
    safePathSegment(characterName),
    safePathSegment(skin),
    safePathSegment(modelType),
    "manifest.json",
  );
}

export async function loadLocalCharacterPackage(
  manifestPath: string,
  signal?: AbortSignal,
): Promise<{
  manifest: CharacterManifest;
  modelDir: string;
}> {
  const { manifest, errors } = await validateManifestFile(manifestPath, signal);
  signal?.throwIfAborted();
  if (errors.length) {
    throw new Error(`本地角色包校验失败:\n${errors.map((error) => `- ${error}`).join("\n")}`);
  }
  if (!manifest.spineVersion?.startsWith("3.8.")) {
    throw new Error(`调试播放器只接受 Spine 3.8.x，实际为 ${manifest.spineVersion ?? "unknown"}`);
  }
  if (!manifest.textures.length) throw new Error("manifest 没有 texture pages");
  return { manifest, modelDir: dirname(manifestPath) };
}
