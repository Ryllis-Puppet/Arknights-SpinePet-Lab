import type { TextureAtlas } from "@pixi-spine/base";
import { parseSkeleton } from "../main/parse-skeleton";

export async function loadSkeleton(url: string, atlas: TextureAtlas) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Skeleton load failed: HTTP ${response.status}`);
  return parseSkeleton(new Uint8Array(await response.arrayBuffer()), atlas);
}
