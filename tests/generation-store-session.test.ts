import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesktopSessionCoordinator } from "../src/main/product/desktop-session-coordinator.js";
import { GenerationStore } from "../src/main/product/generation-store.js";
import { InstalledCatalog } from "../src/main/product/installed-catalog.js";
import { productPathsFromUserData } from "../src/main/product/product-paths.js";
import { ProductSettingsStore } from "../src/main/product/product-settings.js";
import { ProductStateStore } from "../src/main/product/product-state.js";
import { modelIdentityFromManifest } from "../src/main/model-descriptor.js";
import type { PreparedDesktopModel } from "../src/main/prepared-desktop-model.js";
import type { CharacterManifest } from "../src/main/types.js";

const temporaryRoots: string[] = [];
const silverAsh = join(process.cwd(), "assets", "characters", "银灰", "默认", "基建");
const amiya = join(process.cwd(), "assets", "characters", "阿米娅(医疗)", "默认", "基建");

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, {
    recursive: true,
    force: true,
  })));
});

describe("Generation Store session integration", () => {
  it("keeps a running generation available for real rollback after a newer commit", async () => {
    const root = await temporaryRoot();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const silverIdentity = await identityAt(silverAsh);
    const amiyaIdentity = await identityAt(amiya);
    const firstSilver = await store.install(silverIdentity, copyFrom(silverAsh));
    await store.install(amiyaIdentity, copyFrom(amiya));
    const catalog = new InstalledCatalog({ characterPackagesRoot: root });
    await catalog.scan();
    const state = new ProductStateStore("legacy");
    const create = vi.fn(async (prepared: PreparedDesktopModel) => {
      if (prepared.request.characterId === amiyaIdentity.characterId) {
        throw new Error("target presentation failed");
      }
      return fakeRuntime(prepared);
    });
    const coordinator = new DesktopSessionCoordinator({ state, catalog, factory: { create } });
    await expect(coordinator.activate(silverIdentity)).resolves.toMatchObject({ accepted: true });

    const secondSilver = await store.install(silverIdentity, copyFrom(silverAsh));
    await catalog.scan();
    await expect(coordinator.activate(amiyaIdentity)).resolves.toEqual({
      accepted: false,
      reason: "activation-failed",
    });

    const rollbackPrepared = create.mock.calls.at(-1)?.[0];
    expect(rollbackPrepared?.localPackage.modelDir).toBe(dirname(firstSilver.manifestPath));
    expect(rollbackPrepared?.localPackage.modelDir).not.toBe(dirname(secondSilver.manifestPath));
    await expect(readFile(firstSilver.manifestPath, "utf8")).resolves.toContain('"schemaVersion"');
    expect(coordinator.current?.prepared.localPackage.modelDir)
      .toBe(rollbackPrepared?.localPackage.modelDir);
  });

  it("resolves a P1.1C lastActiveModel to the committed generation after restart", async () => {
    const userData = await temporaryRoot();
    const paths = productPathsFromUserData(userData);
    const store = new GenerationStore({ characterPackagesRoot: paths.characterPackagesRoot });
    const identity = await identityAt(silverAsh);
    const first = await store.install(identity, copyFrom(silverAsh));
    const settings = new ProductSettingsStore(paths);
    await settings.saveLastActiveModel(identity);
    const second = await store.install(identity, copyFrom(silverAsh));
    expect(second.manifestPath).not.toBe(first.manifestPath);

    const restartedSettings = new ProductSettingsStore(paths);
    const loaded = await restartedSettings.load();
    const restartedCatalog = new InstalledCatalog({
      characterPackagesRoot: paths.characterPackagesRoot,
    });
    await restartedCatalog.scan();
    if (loaded.status !== "valid" || !loaded.settings.lastActiveModel) {
      throw new Error("expected persisted lastActiveModel");
    }
    const prepared = await restartedCatalog.prepareInstalled(loaded.settings.lastActiveModel);

    expect(prepared.request).toMatchObject(identity);
    expect(prepared.localPackage.modelDir).toBe(dirname(second.manifestPath));
  });
});

async function temporaryRoot(): Promise<string> {
  await mkdir(join(process.cwd(), ".cache"), { recursive: true });
  const root = await mkdtemp(join(process.cwd(), ".cache", "generation-session-"));
  temporaryRoots.push(root);
  return root;
}

async function identityAt(packageDirectory: string) {
  const manifest = JSON.parse(
    await readFile(join(packageDirectory, "manifest.json"), "utf8"),
  ) as CharacterManifest;
  return modelIdentityFromManifest(manifest);
}

function copyFrom(packageDirectory: string) {
  return (stagingDirectory: string) => cp(packageDirectory, stagingDirectory, { recursive: true });
}

function fakeRuntime(prepared: PreparedDesktopModel) {
  return {
    prepared,
    beginSwitch: vi.fn(async () => ({ allowed: true } as const)),
    cancelSwitch: vi.fn(async () => undefined),
    savePosition: vi.fn(async () => undefined),
    dispose: vi.fn(),
  };
}
