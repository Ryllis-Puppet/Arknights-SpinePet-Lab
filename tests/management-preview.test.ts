import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InstalledCatalog } from "../src/main/product/installed-catalog.js";
import { loadManagementPreview } from "../src/main/product/management-preview.js";
import { installProductIpc, PRODUCT_PREVIEW_CHANNEL, type ProductIpcHandler } from "../src/main/product/product-ipc.js";
import { ProductStateStore } from "../src/main/product/product-state.js";

const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "management-preview-"));
  roots.push(root);
  await cp(join(process.cwd(), "assets/characters/银灰/默认/基建"), root, { recursive: true });
  const catalog = new InstalledCatalog({ characterPackagesRoot: root });
  const snapshot = await catalog.scan();
  const identity = snapshot.entries[0]!.identity!;
  return { root, catalog, identity };
}

describe("management preview assets", () => {
  it("returns revalidated installed asset bytes without paths or URLs", async () => {
    const { root, catalog, identity } = await fixture();
    const assets = await loadManagementPreview(catalog, identity);
    expect(assets.skeleton.byteLength).toBeGreaterThan(0);
    expect(assets.textures.length).toBeGreaterThan(0);
    expect(assets.textures[0]!.bytes.byteLength).toBeGreaterThan(0);
    expect(Object.keys(assets).sort()).toEqual(["animation", "atlas", "skeleton", "textures"]);
    expect(assets.atlas).not.toContain(root);
    await expect(loadManagementPreview(catalog, { ...identity, modelId: "../secret" }))
      .rejects.toThrow("预览资源不可用");
  });

  it("rejects paths escaping a prepared package and rechecks hashes after preparation", async () => {
    const { root, catalog, identity } = await fixture();
    const prepared = await catalog.prepareInstalled(identity);
    const prepareInstalled = vi.fn(async () => prepared);
    const original = prepared.localPackage.manifest.atlas;
    for (const unsafe of ["../outside", "C:/secret", "nested\\escape", "/secret"]) {
      prepared.localPackage.manifest.atlas = unsafe;
      await expect(loadManagementPreview({ prepareInstalled }, identity)).rejects.toThrow("预览资源不可用");
    }
    prepared.localPackage.manifest.atlas = original;
    await writeFile(join(root, original), "corrupted after preparation");
    await expect(loadManagementPreview({ prepareInstalled }, identity)).rejects.toThrow("预览资源不可用");
  });
});

describe("management preview IPC", () => {
  it("rejects unauthorized senders and path payloads before loading; revokes an in-flight reply", async () => {
    const handlers = new Map<string, ProductIpcHandler>();
    const sender = { send: vi.fn(), isDestroyed: () => false };
    let authorized: typeof sender | undefined = sender;
    const assets = { skeleton: new Uint8Array(), atlas: "", textures: [], animation: null };
    let finish!: () => void;
    const preview = vi.fn(async () => { await new Promise<void>((resolve) => { finish = resolve; }); return assets; });
    const dispose = installProductIpc({
      ipcMain: { handle: (name, fn) => { handlers.set(name, fn); }, removeHandler: (name) => { handlers.delete(name); } },
      state: new ProductStateStore("legacy"), getAuthorizedSender: () => authorized,
      requestExit: vi.fn(), activate: vi.fn(), search: vi.fn(), cancelSearch: vi.fn(), preview,
    });
    const handler = handlers.get(PRODUCT_PREVIEW_CHANNEL)!;
    const identity = { characterId: "char", skinId: "skin", modelId: "skin/基建" };
    await expect(handler({ sender: {} }, identity)).rejects.toThrow("Unauthorized");
    for (const payload of [null, {}, { ...identity, path: "C:/secret" }, { ...identity, characterId: "x".repeat(513) }]) {
      await expect(handler({ sender }, payload)).rejects.toThrow("Invalid preview identity");
    }
    expect(preview).not.toHaveBeenCalled();
    const pending = handler({ sender }, identity);
    authorized = undefined;
    finish();
    await expect(pending).rejects.toThrow("Unauthorized");
    dispose();
    expect(handlers.size).toBe(0);
  });
});
