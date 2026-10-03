import { describe, expect, it } from "vitest";
import { parseCharacterPage, validateMeta } from "../src/main/prts.js";

describe("PRTS metadata parsing", () => {
  it("extracts the page-provided model id", () => {
    const html = `<h1 id="firstHeading">阿米娅(医疗)</h1><div id="spine-root" data-id="char_1037_amiya3"></div>`;
    expect(parseCharacterPage(html, "阿米娅(医疗)")).toEqual({
      title: "阿米娅(医疗)",
      internalId: "char_1037_amiya3",
    });
  });

  it("rejects asset hosts outside PRTS", () => {
    expect(() =>
      validateMeta({ prefix: "https://example.com/assets/", name: "x", skin: {} }),
    ).toThrow(/非 PRTS/);
  });
});

