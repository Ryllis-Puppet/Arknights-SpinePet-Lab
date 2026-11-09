import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { productPathsFromUserData } from "../src/main/product/product-paths.js";
import { ProductSettingsStore } from "../src/main/product/product-settings.js";
import type { ModelIdentity } from "../src/main/types.js";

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
  it("merges interleaved model and bounds commits and flushes all queued writes", async () => {
    const { store, settingsFile } = await createStore();
    const old = { characterId: "old", skinId: "default", modelId: "base" };
    const latest = { characterId: "new", skinId: "default", modelId: "base" };
    const bounds = { x: -1000, y: 20, width: 1168, height: 687 };
    const writes = [store.saveLastActiveModel(old), store.saveManagementWindowBounds(bounds), store.saveLastActiveModel(latest)];
    bounds.x = 9999;
    await store.flush();
    expect(JSON.parse(await readFile(settingsFile, "utf8"))).toEqual({
      version: 1,
      lastActiveModel: latest,
      managementWindowBounds: { ...bounds, x: -1000 },
    });
    await Promise.all(writes);
  });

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

  it("stores only a stable ModelIdentity for the last active model", async () => {
    const { store, settingsFile } = await createStore();
    const identity: ModelIdentity = {
      characterId: "char_1037_amiya3",
      skinId: "默认",
      modelId: "默认/基建",
    };

    await store.saveLastActiveModel(identity);

    await expect(store.load()).resolves.toEqual({
      status: "valid",
      settings: { version: 1, lastActiveModel: identity },
    });
    const source = await readFile(settingsFile, "utf8");
    expect(source).not.toContain("modelDir");
    expect(source).not.toContain("desktop-positions");
    expect(source).not.toContain("homeAnchor");
  });

  it("serializes successful identity writes so an older async commit cannot win", async () => {
    const cacheRoot = join(process.cwd(), ".cache");
    await mkdir(cacheRoot, { recursive: true });
    const root = await mkdtemp(join(cacheRoot, "product-settings-ordered-"));
    created.push(root);
    const paths = productPathsFromUserData(root);
    const commits: Array<{ value: unknown; release(): void }> = [];
    const commit = vi.fn((_path: string, value: unknown) => new Promise<void>((resolve) => {
      commits.push({ value, release: resolve });
    }));
    const store = new ProductSettingsStore(paths, { commit });
    const first = store.saveLastActiveModel({
      characterId: "char_old", skinId: "skin_old", modelId: "old/基建",
    });
    const latest = store.saveLastActiveModel({
      characterId: "char_new", skinId: "skin_new", modelId: "new/正面",
    });

    await vi.waitFor(() => expect(commits).toHaveLength(1));
    commits[0]!.release();
    await vi.waitFor(() => expect(commits).toHaveLength(2));
    expect(commits[1]!.value).toEqual({
      version: 1,
      lastActiveModel: {
        characterId: "char_new", skinId: "skin_new", modelId: "new/正面",
      },
    });
    commits[1]!.release();
    await expect(Promise.all([first, latest])).resolves.toEqual([undefined, undefined]);
  });
});
