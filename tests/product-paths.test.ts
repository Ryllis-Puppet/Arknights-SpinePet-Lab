import { isAbsolute, join } from "node:path";
import { describe, expect, it } from "vitest";
import { productPathsFromUserData } from "../src/main/product/product-paths.js";

describe("product paths", () => {
  it("accepts an explicit controlled character package root without using legacy assets", () => {
    const userData = join(process.cwd(), ".cache", "product-user-data");
    const controlled = join(process.cwd(), ".cache", "installed-catalog");

    const paths = productPathsFromUserData(userData, { characterPackagesRoot: controlled });

    expect(paths.characterPackagesRoot).toBe(controlled);
    expect(isAbsolute(paths.characterPackagesRoot)).toBe(true);
    expect(paths.characterPackagesRoot).not.toContain(join("assets", "characters"));
  });
});
