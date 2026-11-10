import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { modelIdentityFromManifest } from "../src/main/model-descriptor.js";
import { GenerationStore } from "../src/main/product/generation-store.js";
import { InstalledCatalog } from "../src/main/product/installed-catalog.js";
import { ProductGenerationInstaller } from "../src/main/product/product-generation-installer.js";
import { ProductStateStore } from "../src/main/product/product-state.js";
import type { TrustedDownloadSelection } from "../src/main/product/download-job-coordinator.js";
import type { CharacterManifest, ModelDescriptor, ResolvedCharacter } from "../src/main/types.js";

const temporaryRoots: string[] = [];
const sourcePackage = join(process.cwd(), "assets", "characters", "银灰", "默认", "基建");

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, {
    recursive: true,
    force: true,
  })));
});

describe("ProductGenerationInstaller", () => {
  it("installs a valid model when optional portrait preparation fails", async () => {
    const root = await temporaryRoot(), identity = await sourceIdentity();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const catalog = new InstalledCatalog({ characterPackagesRoot: root, generationStore: store });
    const installer = new ProductGenerationInstaller({ state: activeState(identity), store, catalog,
      preparePortrait: async () => { throw new Error("portrait HTTP 404"); },
      downloadToStaging: async (_selection, staging) => { await cp(sourcePackage, staging, { recursive: true }); } });
    await expect(installer.install(selection(identity), new AbortController().signal, () => {})).resolves.toEqual(identity);
    await expect(catalog.prepareInstalled(identity)).resolves.toMatchObject({ request: identity });
  });
  it("refreshes the committed generation without rescanning or inheriting a late cancellation", async () => {
    const root = await temporaryRoot(), identity = await sourceIdentity();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const catalog = new InstalledCatalog({ characterPackagesRoot: root, generationStore: store });
    await catalog.scan();
    const scan = vi.spyOn(catalog, "scan");
    const controller = new AbortController();
    const refreshCommitted = catalog.refreshCommitted.bind(catalog);
    const refresh = vi.spyOn(catalog, "refreshCommitted").mockImplementation(committed => {
      controller.abort();
      return refreshCommitted(committed);
    });
    const installer = new ProductGenerationInstaller({ state: activeState(identity), store, catalog,
      downloadToStaging: async (_selection, staging) => { await cp(sourcePackage, staging, { recursive: true }); } });
    await expect(installer.install(selection(identity), controller.signal, () => {})).resolves.toEqual(identity);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh.mock.calls[0]).toHaveLength(1);
    expect(scan).not.toHaveBeenCalled();
  });
  it("downloads into staging, commits one trusted generation, and refreshes catalog without activating", async () => {
    const root = await temporaryRoot();
    const identity = await sourceIdentity();
    const state = activeState(identity);
    const store = new GenerationStore({ characterPackagesRoot: root });
    const catalog = new InstalledCatalog({ characterPackagesRoot: root, generationStore: store });
    const phases: string[] = [];
    const installer = new ProductGenerationInstaller({
      state,
      store,
      catalog,
      downloadToStaging: async (_selection, staging, options) => {
        await cp(sourcePackage, staging, { recursive: true });
        options.onProgress({
          filesCompleted: 4,
          filesTotal: 4,
          bytesReceived: 1024,
          bytesTotal: 1024,
        });
      },
    });

    const installed = await installer.install(selection(identity), new AbortController().signal, (progress) => {
      phases.push(progress.phase);
    });

    expect(installed).toEqual(identity);
    expect(phases).toEqual(["DOWNLOADING", "DOWNLOADING", "VERIFYING", "COMMITTING"]);
    const [committed] = (await store.scan()).committed;
    expect(committed?.identity).toEqual(identity);
    expect(state.snapshot().catalog.entries).toEqual([
      expect.objectContaining({ identity, validity: "VALID", launchable: true }),
    ]);
    expect(state.snapshot().session).toMatchObject({ phase: "ACTIVE", active: { identity } });
  });

  it("keeps the old committed generation launchable when a replacement download fails", async () => {
    const root = await temporaryRoot();
    const identity = await sourceIdentity();
    const store = new GenerationStore({ characterPackagesRoot: root });
    const first = await store.install(identity, (staging) => cp(sourcePackage, staging, { recursive: true }));
    const catalog = new InstalledCatalog({ characterPackagesRoot: root, generationStore: store });
    await catalog.scan();
    const installer = new ProductGenerationInstaller({
      state: new ProductStateStore("legacy"),
      store,
      catalog,
      downloadToStaging: async (_selection, staging) => {
        await cp(sourcePackage, staging, { recursive: true });
        throw new Error("network interrupted");
      },
    });

    await expect(installer.install(
      selection(identity),
      new AbortController().signal,
      vi.fn(),
    )).rejects.toThrow("network interrupted");

    expect((await store.scan()).committed).toEqual([first]);
    await expect(catalog.prepareInstalled(identity)).resolves.toMatchObject({
      localPackage: { modelDir: dirname(first.manifestPath) },
    });
  });
});

async function temporaryRoot(): Promise<string> {
  await mkdir(join(process.cwd(), ".cache"), { recursive: true });
  const root = await mkdtemp(join(process.cwd(), ".cache", "product-installer-"));
  temporaryRoots.push(root);
  return root;
}

async function sourceIdentity() {
  const manifest = JSON.parse(await readFile(join(sourcePackage, "manifest.json"), "utf8")) as CharacterManifest;
  return modelIdentityFromManifest(manifest);
}

function selection(identity: Awaited<ReturnType<typeof sourceIdentity>>): TrustedDownloadSelection {
  const model = {
    id: identity.modelId,
    characterId: identity.characterId,
    skinId: identity.skinId,
    skinName: "默认",
    modelType: "基建",
    assetPath: "spine/char",
    localPackagePath: "not-exposed",
  } as ModelDescriptor;
  return {
    modelIdentity: identity,
    model,
    resolved: {
      name: "银灰",
      internalId: identity.characterId,
      sourcePage: "https://prts.wiki/w/银灰",
      metaUrl: "https://torappu.prts.wiki/assets/char/char.meta.json",
      resourcePrefix: "https://torappu.prts.wiki/assets/",
      skins: [{ id: identity.skinId, name: "默认", models: [model] }],
    } as ResolvedCharacter,
  };
}

function activeState(identity: Awaited<ReturnType<typeof sourceIdentity>>): ProductStateStore {
  const state = new ProductStateStore("legacy");
  state.update((current) => ({
    ...current,
    app: { ...current.app },
    session: {
      phase: "ACTIVE",
      active: {
        identity,
        characterName: "银灰",
        skinName: "默认",
        modelType: "基建",
      },
      target: null,
      error: null,
    },
  }));
  return state;
}
