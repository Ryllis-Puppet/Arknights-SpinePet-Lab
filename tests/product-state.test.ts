import { describe, expect, it, vi } from "vitest";
import { ProductStateStore } from "../src/main/product/product-state.js";

describe("ProductStateStore", () => {
  it("publishes immutable revisioned snapshots and stops after unsubscribe", () => {
    const store = new ProductStateStore("legacy");
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    expect(store.snapshot()).toMatchObject({
      revision: 0,
      app: { phase: "BOOTING", managementWindowOpen: false, settingsStatus: "LOADING" },
      session: { phase: "NONE" },
      scheduler: "legacy",
      catalog: { status: "LOADING", entries: [], scanErrors: [] },
    });

    store.update((current) => ({
      ...current,
      app: { ...current.app, managementWindowOpen: true },
      session: { ...current.session },
    }));
    expect(store.snapshot().revision).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);

    store.update((current) => ({
      ...current,
      app: { ...current.app },
      session: { ...current.session },
    }));
    expect(store.snapshot().revision).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    store.update((current) => ({
      ...current,
      app: { ...current.app, phase: "READY" },
      session: { ...current.session },
    }));
    expect(store.snapshot().revision).toBe(2);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("publishes catalog changes by revision and protects snapshots from renderer mutation", () => {
    const store = new ProductStateStore("legacy");
    const changed = store.update((current) => ({
      ...current,
      app: { ...current.app },
      session: { ...current.session },
      catalog: {
        status: "READY",
        scanErrors: [],
        entries: [{
          id: "model:test",
          identity: { characterId: "char_test", skinId: "skin", modelId: "skin/基建" },
          characterName: "测试角色",
          skinName: "测试皮肤",
          modelType: "基建",
          validity: "VALID",
          launchable: true,
          errors: [],
        }],
      },
    }));

    expect(changed.revision).toBe(1);
    changed.catalog.entries[0]!.characterName = "renderer mutation";
    changed.catalog.entries[0]!.identity!.characterId = "renderer mutation";

    expect(store.snapshot().catalog.entries[0]).toMatchObject({
      characterName: "测试角色",
      identity: { characterId: "char_test" },
    });
  });
});
