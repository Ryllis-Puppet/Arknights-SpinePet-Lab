import { expect, it } from "vitest";
import { DEFAULT_PORTRAIT_LAYOUT, validPortraitLayout, zoomPortrait, portraitLayoutKey } from "../src/main/product/portrait-layout.js";
it("starts at 50 percent while keeping the image center aligned with the cassette", () => {
  const initial=DEFAULT_PORTRAIT_LAYOUT;
  expect(initial.scale).toBe(.5);
  expect(640+(630-640)*initial.scale+initial.x*226).toBeCloseTo(640);
  expect(341.6+(583-341.6)*initial.scale+initial.y*387.2).toBeCloseTo(341.6);
  expect(validPortraitLayout(initial)).toBe(true);
});
it("keeps the point under the cursor fixed while zooming and clamps zoom", () => {
  const before={scale:1,x:0,y:0}, after=zoomPortrait(before,2,.25,-.2);
  expect(after).toEqual({scale:2,x:-.25,y:.2});
  expect(zoomPortrait(before,100,0,0).scale).toBe(3);
});
it("isolates outfits, shares layouts across model variants, and rejects invalid IPC values", () => {
  expect(portraitLayoutKey({characterId:"A",skinId:"X",modelId:"1"})).toBe(portraitLayoutKey({characterId:"A",skinId:"X",modelId:"2"}));
  expect(portraitLayoutKey({characterId:"A",skinId:"Y",modelId:"1"})).not.toBe(portraitLayoutKey({characterId:"A",skinId:"X",modelId:"1"}));
  for(const value of [{scale:NaN,x:0,y:0},{scale:4,x:0,y:0},{scale:1,x:3,y:0},{scale:1,x:0,y:0,extra:true}]) expect(validPortraitLayout(value)).toBe(false);
});
