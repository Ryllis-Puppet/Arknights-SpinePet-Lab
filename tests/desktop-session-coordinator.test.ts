import { describe, expect, it, vi } from "vitest";
import {
  DesktopSessionCoordinator,
  type DesktopSessionCoordinatorCatalog,
  type DesktopSessionCoordinatorFactory,
} from "../src/main/product/desktop-session-coordinator.js";
import { ProductStateStore } from "../src/main/product/product-state.js";
import type { PreparedDesktopModel } from "../src/main/prepared-desktop-model.js";
import type { ModelIdentity } from "../src/main/types.js";

const identityA: ModelIdentity = {
  characterId: "char_a",
  skinId: "skin_a",
  modelId: "skin_a/基建",
};

describe("DesktopSessionCoordinator initial activation", () => {
  it("publishes NONE -> ACTIVATING -> ACTIVE and owns the one active session", async () => {
    const state = new ProductStateStore("legacy");
    const phases: string[] = [];
    state.subscribe((snapshot) => phases.push(snapshot.session.phase));
    const prepared = preparedModel(identityA, "角色 A", "皮肤 A");
    const catalog: DesktopSessionCoordinatorCatalog = {
      prepareInstalled: vi.fn(async () => prepared),
    };
    const runtime = fakeRuntime(prepared);
    const factory: DesktopSessionCoordinatorFactory = {
      create: vi.fn(async () => runtime),
    };
    const coordinator = new DesktopSessionCoordinator({ state, catalog, factory });

    const result = await coordinator.activate(identityA);

    expect(result).toEqual({ accepted: true, outcome: "activated" });
    expect(phases).toEqual(["ACTIVATING", "ACTIVE"]);
    expect(state.snapshot().session).toMatchObject({
      phase: "ACTIVE",
      active: { identity: identityA, characterName: "角色 A", skinName: "皮肤 A" },
      target: null,
      error: null,
    });
    expect(factory.create).toHaveBeenCalledTimes(1);
    expect(coordinator.current).toBe(runtime);
  });

  it("rejects missing, invalid, or duplicate-conflict identities through the Main catalog", async () => {
    const state = new ProductStateStore("legacy");
    const catalog: DesktopSessionCoordinatorCatalog = {
      prepareInstalled: vi.fn(async () => {
        throw new Error("模型不存在、已损坏或存在 duplicate-conflict");
      }),
    };
    const factory: DesktopSessionCoordinatorFactory = { create: vi.fn() };
    const coordinator = new DesktopSessionCoordinator({ state, catalog, factory });

    const result = await coordinator.activate(identityA);

    expect(result).toMatchObject({ accepted: false, reason: "activation-failed" });
    expect(factory.create).not.toHaveBeenCalled();
    expect(state.snapshot().session).toMatchObject({
      phase: "ERROR",
      active: null,
      target: null,
      error: { code: "ACTIVATION_FAILED" },
    });
  });

  it("does not create a second session for duplicate activation requests", async () => {
    const state = new ProductStateStore("legacy");
    const prepared = preparedModel(identityA, "角色 A", "皮肤 A");
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const catalog: DesktopSessionCoordinatorCatalog = {
      prepareInstalled: vi.fn(async () => {
        await pending;
        return prepared;
      }),
    };
    const factory: DesktopSessionCoordinatorFactory = {
      create: vi.fn(async () => fakeRuntime(prepared)),
    };
    const coordinator = new DesktopSessionCoordinator({ state, catalog, factory });

    const first = coordinator.activate(identityA);
    const duplicate = await coordinator.activate(identityA);
    release();

    expect(duplicate).toEqual({ accepted: false, reason: "busy" });
    await expect(first).resolves.toEqual({ accepted: true, outcome: "activated" });
    expect(factory.create).toHaveBeenCalledTimes(1);
  });

  it("disposes a late activation and never publishes ACTIVE after exit starts", async () => {
    const state = new ProductStateStore("legacy");
    const prepared = preparedModel(identityA, "角色 A", "皮肤 A");
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const runtime = fakeRuntime(prepared);
    const coordinator = new DesktopSessionCoordinator({
      state,
      catalog: { prepareInstalled: async () => prepared },
      factory: {
        create: async () => {
          await pending;
          return runtime;
        },
      },
    });

    const activation = coordinator.activate(identityA);
    await Promise.resolve();
    coordinator.dispose();
    release();

    await expect(activation).resolves.toEqual({ accepted: false, reason: "exiting" });
    expect(runtime.dispose).toHaveBeenCalledTimes(1);
    expect(state.snapshot().session.phase).not.toBe("ACTIVE");
  });
});

function preparedModel(
  identity: ModelIdentity,
  characterName: string,
  skinName: string,
): PreparedDesktopModel {
  return {
    request: { ...identity, characterName, skinName, modelType: "基建" },
    localPackage: {
      manifest: {} as PreparedDesktopModel["localPackage"]["manifest"],
      modelDir: "C:/controlled/model",
    },
    diagnostics: {} as PreparedDesktopModel["diagnostics"],
  };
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
