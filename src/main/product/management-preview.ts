import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { parseAtlasPages } from "../atlas.js";
import type { ModelIdentity } from "../types.js";
import type { InstalledCatalog } from "./installed-catalog.js";

export interface ManagementPreviewAssets {
  skeleton: Uint8Array;
  atlas: string;
  textures: Array<{ name: string; bytes: Uint8Array }>;
  animation: string | null;
}

/** Only catalog identities cross IPC. File names and roots come from a revalidated package. */
export async function loadManagementPreview(
  catalog: Pick<InstalledCatalog, "prepareInstalled">,
  identity: ModelIdentity,
): Promise<ManagementPreviewAssets> {
  try {
    const { localPackage: { manifest, modelDir } } = await catalog.prepareInstalled(identity);
    const root = await realpath(modelDir);
    let total = 0;
    const read = async (name: string): Promise<Uint8Array> => {
      if (isAbsolute(name) || name.includes(":") || name.includes("\\")
        || name.split("/").some((part) => !part || part === "." || part === "..")) {
        throw new Error("Unsafe asset name");
      }
      const target = await realpath(resolve(root, name));
      const rel = relative(root, target);
      if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error("Asset outside package");
      const entry = manifest.files.find((file) => file.file === name);
      const info = await stat(target);
      total += info.size;
      if (!entry || !info.isFile() || info.size !== entry.bytes || total > 64 * 1024 * 1024) {
        throw new Error("Invalid preview resource");
      }
      const bytes = await readFile(target);
      if (bytes.length !== entry.bytes || createHash("sha256").update(bytes).digest("hex") !== entry.sha256) {
        throw new Error("Preview resource changed");
      }
      return Uint8Array.from(bytes);
    };
    const atlas = new TextDecoder().decode(await read(manifest.atlas));
    if (JSON.stringify(parseAtlasPages(atlas)) !== JSON.stringify(manifest.textures)) {
      throw new Error("Atlas pages changed");
    }
    const skeleton = await read(manifest.skeleton);
    const textures: ManagementPreviewAssets["textures"] = [];
    for (const name of manifest.textures) textures.push({ name, bytes: await read(name) });
    return { skeleton, atlas, textures,
      animation: manifest.capabilities?.relax.animation ?? manifest.animations[0]?.name ?? null };
  } catch {
    // Never expose local filesystem paths or raw validation errors to the renderer.
    throw new Error("预览资源不可用，请重新选择模型或重试。");
  }
}
