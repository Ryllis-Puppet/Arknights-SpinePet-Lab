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
});
