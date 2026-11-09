import { expect, it } from "vitest";
import { visiblePixelBounds } from "../src/renderer/preview-visible-bounds.js";
it("sizes the character from visible pixels instead of transparent Spine attachments", () => {
  const pixels = new Uint8Array(100 * 100 * 4);
  for (let y = 40; y < 80; y++) for (let x = 30; x < 50; x++) pixels[(y * 100 + x) * 4 + 3] = 255;
  expect(visiblePixelBounds(pixels, 100, 100)).toEqual({ x: 30, y: 40, width: 20, height: 40 });
  expect(visiblePixelBounds(new Uint8Array(400), 10, 10)).toBeNull();
});
