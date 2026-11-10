import { describe, expect, it, vi } from "vitest";
import {
  DesktopSessionCoordinator,
  type DesktopSessionCoordinatorCatalog,
  type DesktopSessionCoordinatorFactory,
} from "../src/main/product/desktop-session-coordinator.js";
import { ProductStateStore } from "../src/main/product/product-state.js";
import type { PreparedDesktopModel } from "../src/main/prepared-desktop-model.js";
import type { ModelIdentity } from "../src/main/types.js";
import { ProductionDesktopSessionFactory } from "../src/main/production-desktop-session-factory.js";
import { SingleDesktopSessionGuard } from "../src/main/desktop-session.js";

const identityA: ModelIdentity = {
  characterId: "char_a",
  skinId: "skin_a",
  modelId: "skin_a/基建",
};
const identityB: ModelIdentity = {
  characterId: "char_b",
  skinId: "skin_b",
  modelId: "skin_b/正面",
};

describe("DesktopSessionCoordinator initial activation", () => {
  it("rolls back when the target window closes before its factory returns", async () => {
    const state = new ProductStateStore("legacy");
    const a = preparedModel(identityA, "A", "A"), b = preparedModel(identityB, "B", "B");
    const create = vi.fn(async p => ({ ...fakeRuntime(p), closed: p === b }));
    const coordinator = new DesktopSessionCoordinator({ state, catalog: catalogFor(a, b), factory: { create } });
    await coordinator.activate(identityA);
    await expect(coordinator.activate(identityB)).resolves.toEqual({ accepted: false, reason: "activation-failed" });
    expect(state.snapshot().session).toMatchObject({ phase: "ACTIVE", active: { identity: identityA } });
    expect(coordinator.current?.prepared).toBe(a);
    expect(create).toHaveBeenCalledTimes(3);
    coordinator.dispose();
  });
  it.each([false, true])("clears a closed production session, including during failed switch: %s", async (duringSwitch) => {
    const state = new ProductStateStore("legacy"), guard = new SingleDesktopSessionGuard();
    const prepared = preparedModel(identityA, "A", "A");
    const windows: Array<{ destroy(): void }> = [];
    const factory = new ProductionDesktopSessionFactory({ guard, buildPlan: ({ session }) => {
      let closed = () => {};
      const win = { destroyed: false, once(_event: "closed", listener: () => void) { closed = listener; },
        isDestroyed() { return this.destroyed; }, destroy() { this.destroyed = true; closed(); } };
      session.start(() => win); windows.push(win);
      return { window: win, installRequiredHandlers() {}, bootRenderer: async () => {}, complete: async () => ({
        beginSwitch: async () => ({ allowed: true as const }), cancelSwitch: async () => {}, savePosition: async () => {},
      }) };
    } });
    let releasePreparation!: () => void;
    const waiting = new Promise<void>(resolve => { releasePreparation = resolve; });
    const coordinator = new DesktopSessionCoordinator({ state, catalog: { prepareInstalled: async identity => {
      if (identity.characterId === identityB.characterId) { await waiting; throw new Error("target unavailable"); }
      return prepared;
    } }, factory });
    await coordinator.activate(identityA);
    const switching = duringSwitch ? coordinator.activate(identityB) : undefined;
    windows[0]!.destroy();
    releasePreparation(); await switching;
    expect(state.snapshot().session).toMatchObject({ phase: "NONE", active: null });
    expect(coordinator.current).toBeUndefined();
    await expect(coordinator.activate(identityA)).resolves.toMatchObject({ accepted: true });
    expect(windows).toHaveLength(2);
    expect(guard.active).toBe(true);
    coordinator.dispose();
  });
  it.each(["save", "begin", "resume"])("restores ACTIVE after a %s failure and allows a later switch", async (failure) => {
    const state = new ProductStateStore("legacy");
    const a = preparedModel(identityA, "A", "A"), b = preparedModel(identityB, "B", "B");
    const runtime = fakeRuntime(a);
    if (failure === "begin") runtime.beginSwitch.mockRejectedValueOnce(new Error("renderer unavailable"));
    else runtime.savePosition.mockRejectedValueOnce(new Error("EACCES position"));
    if (failure === "resume") runtime.cancelSwitch.mockRejectedValueOnce(new Error("resume failed"));
    const coordinator = new DesktopSessionCoordinator({ state, catalog: catalogFor(a, b), factory: { create: async p => p === a ? runtime : fakeRuntime(p) } });
    await coordinator.activate(identityA);
    await expect(coordinator.activate(identityB)).resolves.toMatchObject({ accepted: false });
    expect(state.snapshot().session).toMatchObject({ phase: "ACTIVE", active: { identity: identityA }, target: null, error: { code: "SWITCH_FAILED" } });
    await expect(coordinator.activate(identityB)).resolves.toMatchObject({ accepted: true });
    expect(state.snapshot().session).toMatchObject({ phase: "ACTIVE", active: { identity: identityB } });
  });
  it("persists the stable identity only after a real session activates", async () => {
    const state = new ProductStateStore("legacy");
    const prepared = preparedModel(identityA, "角色 A", "皮肤 A");
    const saveLastActiveModel = vi.fn(async () => undefined);
    const coordinator = new DesktopSessionCoordinator({
      state,
      catalog: { prepareInstalled: async () => prepared },
      factory: { create: async () => fakeRuntime(prepared) },
      persistence: { saveLastActiveModel },
    });

    await expect(coordinator.activate(identityA)).resolves.toEqual({
      accepted: true, outcome: "activated",
    });
    expect(saveLastActiveModel).toHaveBeenCalledWith(identityA);
  });

  it("reports settings write failure without stopping the activated pet", async () => {
    const state = new ProductStateStore("legacy");
    const prepared = preparedModel(identityA, "角色 A", "皮肤 A");
    const runtime = fakeRuntime(prepared);
    const reportError = vi.fn();
    const coordinator = new DesktopSessionCoordinator({
      state,
      catalog: { prepareInstalled: async () => prepared },
      factory: { create: async () => runtime },
      persistence: { saveLastActiveModel: async () => { throw new Error("disk full"); } },
      reportError,
    });

    await expect(coordinator.activate(identityA)).resolves.toEqual({
      accepted: true, outcome: "activated",
    });
    expect(coordinator.current).toBe(runtime);
    expect(state.snapshot().session).toMatchObject({
      phase: "ACTIVE",
      active: { identity: identityA },
      error: { code: "SETTINGS_WRITE_FAILED", message: "无法保存最近启动的模型：disk full" },
    });
    expect(reportError).toHaveBeenCalledOnce();
  });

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

  it("does not let a manual activation race automatic recovery", async () => {
    const state = new ProductStateStore("legacy");
    const prepared = preparedModel(identityA, "角色 A", "皮肤 A");
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const factory: DesktopSessionCoordinatorFactory = {
      create: vi.fn(async () => fakeRuntime(prepared)),
    };
    const coordinator = new DesktopSessionCoordinator({
      state,
      catalog: {
        prepareInstalled: async () => {
          await pending;
          return prepared;
        },
      },
      factory,
    });

    const recovery = coordinator.activate(identityA);
    await expect(coordinator.activate(identityB)).resolves.toEqual({
      accepted: false, reason: "busy",
    });
    release();

    await expect(recovery).resolves.toEqual({ accepted: true, outcome: "activated" });
    expect(factory.create).toHaveBeenCalledOnce();
  });

  it("allows a different valid model after startup recovery fails", async () => {
    const state = new ProductStateStore("legacy");
    const preparedB = preparedModel(identityB, "角色 B", "皮肤 B", "正面");
    const coordinator = new DesktopSessionCoordinator({
      state,
      catalog: {
        prepareInstalled: async (identity) => {
          if (identity.characterId === identityA.characterId) {
            throw new Error("上次模型资源缺失");
          }
          return preparedB;
        },
      },
      factory: { create: async () => fakeRuntime(preparedB) },
    });

    await expect(coordinator.activate(identityA)).resolves.toEqual({
      accepted: false, reason: "activation-failed",
    });
    await expect(coordinator.activate(identityB)).resolves.toEqual({
      accepted: true, outcome: "activated",
    });
    expect(state.snapshot().session).toMatchObject({
      phase: "ACTIVE",
      active: { identity: identityB },
      error: null,
    });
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

describe("DesktopSessionCoordinator installed-model switch", () => {
  it("updates persistence only when the target switch commits", async () => {
    const state = new ProductStateStore("legacy");
    const preparedA = preparedModel(identityA, "角色 A", "皮肤 A");
    const preparedB = preparedModel(identityB, "角色 B", "皮肤 B", "正面");
    const saveLastActiveModel = vi.fn(async () => undefined);
    const runtimes = [fakeRuntime(preparedA), fakeRuntime(preparedB)];
    const coordinator = new DesktopSessionCoordinator({
      state,
      catalog: catalogFor(preparedA, preparedB),
      factory: { create: async () => runtimes.shift()! },
      persistence: { saveLastActiveModel },
    });
    await coordinator.activate(identityA);

    await coordinator.activate(identityB);

    expect(saveLastActiveModel.mock.calls).toEqual([[identityA], [identityB]]);
  });

  it.each(["prepare-failed", "activation-failed", "rollback-failed"] as const)(
    "does not overwrite the committed identity when switching ends in %s",
    async (failure) => {
      const state = new ProductStateStore("legacy");
      const preparedA = preparedModel(identityA, "角色 A", "皮肤 A");
      const preparedB = preparedModel(identityB, "角色 B", "皮肤 B", "正面");
      const saveLastActiveModel = vi.fn(async () => undefined);
      const create = vi.fn().mockResolvedValueOnce(fakeRuntime(preparedA));
      if (failure !== "prepare-failed") {
        create.mockRejectedValueOnce(new Error("target failed"));
        if (failure === "activation-failed") create.mockResolvedValueOnce(fakeRuntime(preparedA));
        else create.mockRejectedValueOnce(new Error("rollback failed"));
      }
      const coordinator = new DesktopSessionCoordinator({
        state,
        catalog: {
          prepareInstalled: async (identity) => {
            if (identity.characterId === identityA.characterId) return preparedA;
            if (failure === "prepare-failed") throw new Error("prepare failed");
            return preparedB;
          },
        },
        factory: { create },
        persistence: { saveLastActiveModel },
      });
      await coordinator.activate(identityA);

      await coordinator.activate(identityB);

      expect(saveLastActiveModel.mock.calls).toEqual([[identityA]]);
    },
  );

  it("switches character, skin, and model through the production transaction", async () => {
    const state = new ProductStateStore("legacy");
    const preparedA = preparedModel(identityA, "角色 A", "皮肤 A");
    const preparedB = preparedModel(identityB, "角色 B", "皮肤 B", "正面");
    const runtimes = [fakeRuntime(preparedA), fakeRuntime(preparedB)];
    const coordinator = new DesktopSessionCoordinator({
      state,
      catalog: catalogFor(preparedA, preparedB),
      factory: { create: vi.fn(async () => runtimes.shift()!) },
    });
    await coordinator.activate(identityA);

    const result = await coordinator.activate(identityB);

    expect(result).toEqual({ accepted: true, outcome: "switched" });
    expect(state.snapshot().session).toMatchObject({
      phase: "ACTIVE",
      active: { identity: identityB, characterName: "角色 B", skinName: "皮肤 B", modelType: "正面" },
      target: null,
      error: null,
    });
    expect(runtimes).toHaveLength(0);
  });

  it("routes product model switches through the host replacement lifecycle", async () => {
    const state = new ProductStateStore("legacy");
    const preparedA = preparedModel(identityA, "角色 A", "皮肤 A");
    const preparedB = preparedModel(identityB, "角色 B", "皮肤 B", "正面");
    const runtimes = [fakeRuntime(preparedA), fakeRuntime(preparedB)];
    const release = vi.fn();
    const hostLifecycle = {
      beginSessionReplacement: vi.fn(() => ({ release })),
    };
    const coordinator = new DesktopSessionCoordinator({
      state,
      catalog: catalogFor(preparedA, preparedB),
      factory: { create: async () => runtimes.shift()! },
      hostLifecycle,
    });
    await coordinator.activate(identityA);

    await expect(coordinator.activate(identityB)).resolves.toEqual({
      accepted: true, outcome: "switched",
    });

    expect(hostLifecycle.beginSessionReplacement).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
  });

  it("keeps the old pet running when target preparation fails", async () => {
    const state = new ProductStateStore("legacy");
    const preparedA = preparedModel(identityA, "角色 A", "皮肤 A");
    const oldRuntime = fakeRuntime(preparedA);
    const coordinator = new DesktopSessionCoordinator({
      state,
      catalog: {
        prepareInstalled: async (identity) => {
          if (identity.characterId === identityA.characterId) return preparedA;
          throw new Error("target hash mismatch");
        },
      },
      factory: { create: async () => oldRuntime },
    });
    await coordinator.activate(identityA);

    const result = await coordinator.activate(identityB);

    expect(result).toEqual({ accepted: false, reason: "prepare-failed" });
    expect(oldRuntime.dispose).not.toHaveBeenCalled();
    expect(oldRuntime.cancelSwitch).toHaveBeenCalledOnce();
    expect(state.snapshot().session).toMatchObject({
      phase: "ACTIVE",
      active: { identity: identityA },
      error: { code: "SWITCH_FAILED", message: "target hash mismatch" },
    });
  });

  it("performs a real rollback activation when target activation fails", async () => {
    const state = new ProductStateStore("legacy");
    const preparedA = preparedModel(identityA, "角色 A", "皮肤 A");
    const preparedB = preparedModel(identityB, "角色 B", "皮肤 B", "正面");
    const oldRuntime = fakeRuntime(preparedA);
    const restoredRuntime = fakeRuntime(preparedA);
    const create = vi.fn()
      .mockResolvedValueOnce(oldRuntime)
      .mockRejectedValueOnce(new Error("target renderer failed"))
      .mockResolvedValueOnce(restoredRuntime);
    const reportError=vi.fn();
    const coordinator = new DesktopSessionCoordinator({
      state,
      catalog: catalogFor(preparedA, preparedB),
      factory: { create },
      reportError,
    });
    await coordinator.activate(identityA);

    const result = await coordinator.activate(identityB);

    expect(result).toEqual({ accepted: false, reason: "activation-failed" });
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({message:"target renderer failed"}));
    expect(oldRuntime.dispose).toHaveBeenCalledOnce();
    expect(create).toHaveBeenNthCalledWith(3, preparedA);
    expect(coordinator.current).toBe(restoredRuntime);
    expect(state.snapshot().session).toMatchObject({
      phase: "ACTIVE",
      active: { identity: identityA },
      error: { code: "SWITCH_FAILED", message: "target renderer failed" },
    });
  });

  it("enters DEGRADED when target activation and old-session rollback both fail", async () => {
    const state = new ProductStateStore("legacy");
    const preparedA = preparedModel(identityA, "角色 A", "皮肤 A");
    const preparedB = preparedModel(identityB, "角色 B", "皮肤 B", "正面");
    const create = vi.fn()
      .mockResolvedValueOnce(fakeRuntime(preparedA))
      .mockRejectedValueOnce(new Error("target activation failed"))
      .mockRejectedValueOnce(new Error("rollback activation failed"));
    const coordinator = new DesktopSessionCoordinator({
      state,
      catalog: catalogFor(preparedA, preparedB),
      factory: { create },
    });
    await coordinator.activate(identityA);

    const result = await coordinator.activate(identityB);

    expect(result).toEqual({ accepted: false, reason: "rollback-failed" });
    expect(coordinator.current).toBeUndefined();
    expect(state.snapshot().session).toMatchObject({
      phase: "DEGRADED",
      active: null,
      error: { code: "ROLLBACK_FAILED" },
    });
    const recovered = fakeRuntime(preparedB);
    create.mockResolvedValueOnce(recovered).mockResolvedValueOnce(fakeRuntime(preparedA));
    await expect(coordinator.activate(identityB)).resolves.toMatchObject({accepted:true});
    expect(coordinator.current).toBe(recovered);
    await expect(coordinator.activate(identityA)).resolves.toMatchObject({accepted:true});
    expect(recovered.dispose).toHaveBeenCalledOnce();
  });

  it.each(["drag-active", "interact-active", "special-active"] as const)(
    "keeps ACTIVE when the old session rejects switching for %s",
    async (reason) => {
      const state = new ProductStateStore("legacy");
      const preparedA = preparedModel(identityA, "角色 A", "皮肤 A");
      const oldRuntime = fakeRuntime(preparedA);
      oldRuntime.beginSwitch.mockResolvedValue({ allowed: false, reason });
      const coordinator = new DesktopSessionCoordinator({
        state,
        catalog: catalogFor(preparedA, preparedModel(identityB, "角色 B", "皮肤 B", "正面")),
        factory: { create: async () => oldRuntime },
      });
      await coordinator.activate(identityA);

      const result = await coordinator.activate(identityB);

      expect(result).toEqual({ accepted: false, reason });
      expect(oldRuntime.dispose).not.toHaveBeenCalled();
      expect(state.snapshot().session).toMatchObject({ phase: "ACTIVE", active: { identity: identityA } });
    },
  );
});

function preparedModel(
  identity: ModelIdentity,
  characterName: string,
  skinName: string,
  modelType = "基建",
): PreparedDesktopModel {
  return {
    request: { ...identity, characterName, skinName, modelType },
    localPackage: {
      manifest: {} as PreparedDesktopModel["localPackage"]["manifest"],
      modelDir: "C:/controlled/model",
    },
    diagnostics: {} as PreparedDesktopModel["diagnostics"],
  };
}

function catalogFor(...models: PreparedDesktopModel[]): DesktopSessionCoordinatorCatalog {
  return {
    prepareInstalled: async (identity) => {
      const model = models.find((candidate) => (
        candidate.request.characterId === identity.characterId
        && candidate.request.skinId === identity.skinId
        && candidate.request.modelId === identity.modelId
      ));
      if (!model) throw new Error("missing model");
      return model;
    },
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
