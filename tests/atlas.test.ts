import { describe, expect, it } from "vitest";
import { parseAtlasPages } from "../src/main/atlas.js";

describe("parseAtlasPages", () => {
  it("discovers every texture page rather than assuming one PNG", () => {
    const atlas = `page-a.png\nsize: 512,512\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\nregion\n  rotate: false\n  xy: 0, 0\n\npage-b.png\nsize: 256,256\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\nregion2\n  rotate: true\n  xy: 0, 0\n`;
    expect(parseAtlasPages(atlas)).toEqual(["page-a.png", "page-b.png"]);
  });
});

