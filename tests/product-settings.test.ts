import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { productPathsFromUserData } from "../src/main/product/product-paths.js";
import { ProductSettingsStore } from "../src/main/product/product-settings.js";

const created: string[] = [];

afterEach(async () => {
  await Promise.all(created.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function createStore(): Promise<{
  root: string;
  store: ProductSettingsStore;
  settingsFile: string;
}> {
  const cacheRoot = join(process.cwd(), ".cache");
  await mkdir(cacheRoot, { recursive: true });
  const root = await mkdtemp(join(cacheRoot, "product-settings-"));
  created.push(root);
  const paths = productPathsFromUserData(root);
  return { root, store: new ProductSettingsStore(paths), settingsFile: paths.settingsFile };
}

describe("ProductSettingsStore", () => {
  it("returns defaults when settings are missing", async () => {
    const { store } = await createStore();
    await expect(store.load()).resolves.toEqual({
      status: "missing",
      settings: { version: 1 },
    });
  });

  it("reports malformed and structurally invalid settings as corrupt", async () => {
    const malformed = await createStore();
    await writeFile(malformed.settingsFile, "{", "utf8");
    expect((await malformed.store.load()).status).toBe("corrupt");

    const invalid = await createStore();
    await writeFile(invalid.settingsFile, JSON.stringify({ version: 2 }), "utf8");
    expect((await invalid.store.load()).status).toBe("corrupt");
  });

  it("atomically stores and reloads a validated settings document", async () => {
    const { root, store, settingsFile } = await createStore();
    await store.save({
      version: 1,
      managementWindowBounds: { x: 10, y: 20, width: 900, height: 640 },
    });

    await expect(store.load()).resolves.toEqual({
      status: "valid",
      settings: {
        version: 1,
        managementWindowBounds: { x: 10, y: 20, width: 900, height: 640 },
      },
    });
    expect(JSON.parse(await readFile(settingsFile, "utf8"))).toEqual({
      version: 1,
      managementWindowBounds: { x: 10, y: 20, width: 900, height: 640 },
    });
    expect(await readdir(root)).toEqual(["product-settings.json"]);
  });
});
