import { dirname, join } from "node:path";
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
    safeSegment(characterName),
    safeSegment(skin),
    safeSegment(modelType),
    "manifest.json",
  );
}

export async function loadLocalCharacterPackage(manifestPath: string): Promise<{
  manifest: CharacterManifest;
  modelDir: string;
}> {
  const { manifest, errors } = await validateManifestFile(manifestPath);
  if (errors.length) {
    throw new Error(`本地角色包校验失败:\n${errors.map((error) => `- ${error}`).join("\n")}`);
  }
  if (!manifest.spineVersion?.startsWith("3.8.")) {
    throw new Error(`调试播放器只接受 Spine 3.8.x，实际为 ${manifest.spineVersion ?? "unknown"}`);
  }
  if (!manifest.textures.length) throw new Error("manifest 没有 texture pages");
  return { manifest, modelDir: dirname(manifestPath) };
}

function safeSegment(value: string): string {
  const segment = value.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  if (!segment || segment === "." || segment === "..") throw new Error(`非法路径段: ${value}`);
  return segment;
}
