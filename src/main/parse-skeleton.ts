import type { TextureAtlas } from "@pixi-spine/base";
import { AtlasAttachmentLoader, SkeletonBinary, SkeletonJson } from "@pixi-spine/runtime-3.8";

export function parseSkeleton(bytes: Uint8Array, atlas: TextureAtlas) {
  const loader = new AtlasAttachmentLoader(atlas);
  // PRTS serves both JSON and binary skeletons under the .skel extension.
  if (bytes[0] === 0x7b) {
    return new SkeletonJson(loader).readSkeletonData(new TextDecoder().decode(bytes));
  }
  return new SkeletonBinary(loader).readSkeletonData(bytes);
}
