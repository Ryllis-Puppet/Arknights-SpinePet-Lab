import { isAbsolute, join, resolve } from "node:path";

export interface ProductPaths {
  userDataRoot: string;
  settingsFile: string;
  characterPackagesRoot: string;
}

export function productPathsFromUserData(userDataRoot: string): ProductPaths {
  const root = resolve(userDataRoot);
  if (!isAbsolute(root)) throw new Error("Product userData root must be absolute");
  return {
    userDataRoot: root,
    settingsFile: join(root, "product-settings.json"),
    characterPackagesRoot: join(root, "character-packages"),
  };
}
