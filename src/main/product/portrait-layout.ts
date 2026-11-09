import type { ModelIdentity } from "../types.js";
export interface PortraitLayout { scale: number; x: number; y: number }
/** Start at the user-selected 50%, centered in the frozen SVG/save coordinates. */
export const DEFAULT_PORTRAIT_LAYOUT:PortraitLayout={
  scale:.5,
  x:(640-630)*.5/226,
  y:(341.6-583)*.5/387.2,
};
export const portraitLayoutKey = (identity: ModelIdentity) => JSON.stringify([identity.characterId,identity.skinId]);
export function validPortraitLayout(value: unknown): value is PortraitLayout {
  if(!value || typeof value!=="object" || Array.isArray(value)) return false;
  const p=value as PortraitLayout;
  return Object.keys(p).length===3 && [p.scale,p.x,p.y].every(Number.isFinite) && p.scale>=.25 && p.scale<=3 && Math.abs(p.x)<=2 && Math.abs(p.y)<=2;
}
export function clampPortrait(p: PortraitLayout): PortraitLayout {
  return {scale:Math.max(.25,Math.min(3,p.scale)),x:Math.max(-2,Math.min(2,p.x)),y:Math.max(-2,Math.min(2,p.y))};
}
/** Anchor and translations are normalized to the fixed portrait window, relative to its center. */
export function zoomPortrait(p: PortraitLayout, scale: number, x=0, y=0): PortraitLayout {
  const next=Math.max(.25,Math.min(3,scale)), ratio=next/p.scale;
  return clampPortrait({scale:next,x:x-(x-p.x)*ratio,y:y-(y-p.y)*ratio});
}
