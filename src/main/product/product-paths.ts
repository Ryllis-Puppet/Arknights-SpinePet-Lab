import { isAbsolute, join, resolve } from "node:path";

export interface ProductPaths {
  userDataRoot: string;
  settingsFile: string;
  characterPackagesRoot: string;
}

export interface ProductPathOverrides {
  characterPackagesRoot?: string;
}

export function productPathsFromUserData(
  userDataRoot: string,
  overrides: ProductPathOverrides = {},
): ProductPaths {
  const root = resolve(userDataRoot);
  if (!isAbsolute(root)) throw new Error("Product userData root must be absolute");
  if (overrides.characterPackagesRoot && !isAbsolute(overrides.characterPackagesRoot)) {
    throw new Error("Product character packages root must be absolute");
  }
  return {
    userDataRoot: root,
    settingsFile: join(root, "product-settings.json"),
    characterPackagesRoot: overrides.characterPackagesRoot
      ? resolve(overrides.characterPackagesRoot)
      : join(root, "character-packages"),
  };
}
