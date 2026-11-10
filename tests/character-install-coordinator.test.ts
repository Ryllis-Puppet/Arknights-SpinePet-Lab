import { describe, expect, it, vi } from "vitest";
import {
  CharacterInstallCoordinator,
} from "../src/main/product/character-install-coordinator.js";
import { ProductStateStore } from "../src/main/product/product-state.js";
import type { TrustedCharacterSelection } from "../src/main/product/product-search-controller.js";
import type { ModelDescriptor, ModelIdentity, ResolvedCharacter } from "../src/main/types.js";

describe("CharacterInstallCoordinator", () => {
  it("passes only committed or already-installed outfits to the optional voice task", async () => {
    const state = new ProductStateStore("legacy");
    const selection = characterSelection();
    let voiceSkins: readonly string[] = [];
    const coordinator = new CharacterInstallCoordinator({ state, resolveCharacter: () => selection,
      install: async model => { if (model.modelIdentity.skinId === "主题") throw Error("missing model"); return model.modelIdentity; },
      installVoice: async (_selection, _signal, skins) => { voiceSkins = skins; return "READY"; } });
    coordinator.start("voice-outfit-request", "search-1");
    await vi.waitFor(() => expect(state.snapshot().characterInstall.voiceStatus).toBe("READY"));
    expect(voiceSkins).toEqual(["默认", "动态"]);
    expect(state.snapshot().characterInstall.phase).toBe("PARTIAL");
    await coordinator.dispose();
  });

  it("keeps committed models usable when optional voice installation fails", async () => {
    const state = new ProductStateStore("legacy");
    let voices = 0;
    const coordinator = new CharacterInstallCoordinator({ state, resolveCharacter: () => characterSelection(),
      install: async entry => entry.modelIdentity,
      installVoice: async () => { voices++; throw new Error("audio offline"); },
    });
    coordinator.start("voice-test", "search-1");
    await vi.waitFor(() => expect(voices).toBe(1));
    await vi.waitFor(() => expect(state.snapshot().characterInstall.voiceStatus).toBe("FAILED"));
    expect(state.snapshot().characterInstall.phase).toBe("INSTALLED");
    expect(state.snapshot().characterInstall.installedCount).toBe(3);
    await coordinator.dispose();
  });

  it("installs every missing or invalid base model sequentially and skips valid models", async () => {
    const state = new ProductStateStore("legacy");
    const selection = characterSelection();
    state.update((current) => ({
      ...current,
      app: { ...current.app },
      session: {
        phase: "ACTIVE",
        active: {
          identity: { characterId: "char_running", skinId: "默认", modelId: "默认/基建" },
          characterName: "运行中的角色",
          skinName: "默认",
          modelType: "基建",
        },
        target: null,
        error: null,
      },
      catalog: {
        status: "READY",
        scanErrors: [],
        entries: [
          catalogEntry(selection.models[0]!.modelIdentity, "VALID", true),
          catalogEntry(selection.models[1]!.modelIdentity, "INVALID", false),
        ],
      },
    }));
    const sessionBefore = state.snapshot().session;
    const installed: string[] = [];
    const install = vi.fn(async (model, _signal, report) => {
      installed.push(model.modelIdentity.modelId);
      report({
        phase: "DOWNLOADING",
        filesCompleted: 1,
        filesTotal: 3,
        bytesReceived: 20,
        bytesTotal: 60,
      });
      return model.modelIdentity;
    });
    const coordinator = new CharacterInstallCoordinator({
      state,
      resolveCharacter: (searchId) => searchId === "search-1" ? selection : undefined,
      install,
      createJobId: () => "batch-1",
    });

    expect(coordinator.start("request-1", "search-1")).toEqual({
      accepted: true,
      jobId: "batch-1",
    });
    await vi.waitFor(() => expect(state.snapshot().characterInstall.phase).toBe("INSTALLED"));

    expect(installed).toEqual(["主题/基建", "动态/基建"]);
    expect(state.snapshot().session).toEqual(sessionBefore);
    expect(state.snapshot().characterInstall).toMatchObject({
      phase: "INSTALLED",
      characterId: "char_test",
      characterName: "测试角色",
      modelsTotal: 3,
      installedCount: 3,
      completedCount: 3,
      failedCount: 0,
      currentIdentity: null,
      canCancel: false,
      items: [
        { identity: { modelId: "默认/基建" }, status: "ALREADY_INSTALLED" },
        { identity: { modelId: "主题/基建" }, status: "INSTALLED" },
        { identity: { modelId: "动态/基建" }, status: "INSTALLED" },
      ],
    });
  });

  it("keeps successful generations and reports partial success after one model fails", async () => {
    const state = new ProductStateStore("legacy");
    const selection = characterSelection();
    const attempted: string[] = [];
    const coordinator = new CharacterInstallCoordinator({
      state,
      resolveCharacter: () => selection,
      install: async (entry) => {
        attempted.push(entry.modelIdentity.modelId);
        if (entry.modelIdentity.modelId === "主题/基建") {
          throw new Error("HTTP 503");
        }
        return entry.modelIdentity;
      },
      createJobId: () => "batch-partial",
    });

    coordinator.start("request-partial", "search-1");
    await vi.waitFor(() => expect(state.snapshot().characterInstall.phase).toBe("PARTIAL"));

    expect(attempted).toEqual(["默认/基建", "主题/基建", "动态/基建"]);
    expect(state.snapshot().characterInstall).toMatchObject({
      phase: "PARTIAL",
      modelsTotal: 3,
      installedCount: 2,
      completedCount: 3,
      failedCount: 1,
      error: { code: "FAILED", message: "部分基建时装安装失败，可重试未成功项目。" },
      items: [
        { identity: { modelId: "默认/基建" }, status: "INSTALLED" },
        {
          identity: { modelId: "主题/基建" },
          status: "FAILED",
          error: "资源下载失败，请检查网络后重试。",
        },
        { identity: { modelId: "动态/基建" }, status: "INSTALLED" },
      ],
    });
  });

  it("cancels the current network operation and never starts the remaining models", async () => {
    const state = new ProductStateStore("legacy");
    const selection = characterSelection();
    const attempted: string[] = [];
    let observedSignal: AbortSignal | undefined;
    const coordinator = new CharacterInstallCoordinator({
      state,
      resolveCharacter: () => selection,
      install: async (entry, signal, report) => {
        attempted.push(entry.modelIdentity.modelId);
        observedSignal = signal;
        report({
          phase: "DOWNLOADING",
          filesCompleted: 0,
          filesTotal: 3,
          bytesReceived: 1024,
          bytesTotal: null,
        });
        await new Promise<void>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
        return entry.modelIdentity;
      },
      createJobId: () => "batch-cancel",
    });

    coordinator.start("request-cancel", "search-1");
    await vi.waitFor(() => expect(state.snapshot().characterInstall.phase).toBe("DOWNLOADING"));
    expect(coordinator.cancel("batch-cancel")).toEqual({
      accepted: true,
      jobId: "batch-cancel",
    });
    await vi.waitFor(() => expect(state.snapshot().characterInstall.phase).toBe("CANCELLED"));

    expect(observedSignal?.aborted).toBe(true);
    expect(attempted).toEqual(["默认/基建"]);
    expect(state.snapshot().characterInstall).toMatchObject({
      phase: "CANCELLED",
      installedCount: 0,
      completedCount: 0,
      failedCount: 0,
      canCancel: false,
      items: [
        { identity: { modelId: "默认/基建" }, status: "CANCELLED" },
        { identity: { modelId: "主题/基建" }, status: "CANCELLED" },
        { identity: { modelId: "动态/基建" }, status: "CANCELLED" },
      ],
    });
  });

  it("finishes a committed model before honoring cancellation and stopping the batch", async () => {
    const state = new ProductStateStore("legacy");
    const selection = characterSelection();
    let finishCommit!: () => void;
    const committing = new Promise<void>((resolve) => { finishCommit = resolve; });
    const attempted: string[] = [];
    let observedSignal: AbortSignal | undefined;
    const coordinator = new CharacterInstallCoordinator({
      state,
      resolveCharacter: () => selection,
      install: async (entry, signal, report) => {
        attempted.push(entry.modelIdentity.modelId);
        observedSignal = signal;
        report({
          phase: "COMMITTING",
          filesCompleted: 3,
          filesTotal: 3,
          bytesReceived: 60,
          bytesTotal: 60,
        });
        await committing;
        return entry.modelIdentity;
      },
      createJobId: () => "batch-commit-cancel",
    });

    coordinator.start("request-commit-cancel", "search-1");
    await vi.waitFor(() => expect(state.snapshot().characterInstall.phase).toBe("COMMITTING"));
    expect(state.snapshot().characterInstall).toMatchObject({
      canCancel: true,
      currentCanCancel: false,
    });
    expect(coordinator.cancel("batch-commit-cancel")).toMatchObject({ accepted: true });
    expect(observedSignal?.aborted).toBe(false);
    finishCommit();
    await vi.waitFor(() => expect(state.snapshot().characterInstall.phase).toBe("CANCELLED"));

    expect(attempted).toEqual(["默认/基建"]);
    expect(state.snapshot().characterInstall).toMatchObject({
      phase: "CANCELLED",
      installedCount: 1,
      completedCount: 1,
      items: [
        { identity: { modelId: "默认/基建" }, status: "INSTALLED" },
        { identity: { modelId: "主题/基建" }, status: "CANCELLED" },
        { identity: { modelId: "动态/基建" }, status: "CANCELLED" },
      ],
    });
  });

  it("aborts unfinished work on exit and rejects later requests", async () => {
    const state = new ProductStateStore("legacy");
    const selection = characterSelection();
    let observedSignal: AbortSignal | undefined;
    const coordinator = new CharacterInstallCoordinator({
      state,
      resolveCharacter: () => selection,
      install: async (entry, signal, report) => {
        observedSignal = signal;
        report({
          phase: "DOWNLOADING",
          filesCompleted: 0,
          filesTotal: 3,
          bytesReceived: 1,
          bytesTotal: null,
        });
        await new Promise<void>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
        return entry.modelIdentity;
      },
    });
    coordinator.start("request-exit", "search-1");
    await vi.waitFor(() => expect(state.snapshot().characterInstall.phase).toBe("DOWNLOADING"));

    await coordinator.dispose();

    expect(observedSignal?.aborted).toBe(true);
    expect(state.snapshot().characterInstall.phase).toBe("CANCELLED");
    expect(coordinator.start("request-after-exit", "search-1")).toEqual({
      accepted: false,
      reason: "exiting",
    });
  });

  it("retries only models that are still missing, damaged, or previously failed", async () => {
    const state = new ProductStateStore("legacy");
    const selection = characterSelection();
    state.update((current) => ({
      ...current,
      app: { ...current.app },
      session: { ...current.session },
      catalog: {
        status: "READY",
        scanErrors: [],
        entries: [
          catalogEntry(selection.models[0]!.modelIdentity, "VALID", true),
          catalogEntry(selection.models[1]!.modelIdentity, "INVALID", false),
          catalogEntry(selection.models[2]!.modelIdentity, "VALID", true),
        ],
      },
    }));
    const attempted: string[] = [];
    const coordinator = new CharacterInstallCoordinator({
      state,
      resolveCharacter: () => selection,
      install: async (entry) => {
        attempted.push(entry.modelIdentity.modelId);
        return entry.modelIdentity;
      },
    });

    coordinator.start("request-retry", "search-1");
    await vi.waitFor(() => expect(state.snapshot().characterInstall.phase).toBe("INSTALLED"));

    expect(attempted).toEqual(["主题/基建"]);
    expect(state.snapshot().characterInstall).toMatchObject({
      installedCount: 3,
      completedCount: 3,
      failedCount: 0,
    });
  });

  it("coalesces bursty network byte updates before publishing batch snapshots", async () => {
    const state = new ProductStateStore("legacy");
    const selection = characterSelection();
    selection.models = [selection.models[0]!];
    const phases: string[] = [];
    state.subscribe((snapshot) => phases.push(snapshot.characterInstall.phase));
    const coordinator = new CharacterInstallCoordinator({
      state,
      resolveCharacter: () => selection,
      install: async (entry, _signal, report) => {
        for (let index = 1; index <= 20; index += 1) {
          report({
            phase: "DOWNLOADING",
            filesCompleted: 0,
            filesTotal: 3,
            bytesReceived: index * 1024,
            bytesTotal: null,
          });
        }
        return entry.modelIdentity;
      },
    });

    coordinator.start("request-progress", "search-1");
    await vi.waitFor(() => expect(state.snapshot().characterInstall.phase).toBe("INSTALLED"));

    expect(phases.filter((phase) => phase === "DOWNLOADING").length).toBeLessThanOrEqual(2);
  });
});

function characterSelection(): TrustedCharacterSelection {
  const resolved: ResolvedCharacter = {
    id: "char_test",
    name: "测试角色",
    source: "PRTS Wiki",
    sourcePage: "https://prts.wiki/w/test",
    spineMetaUrl: "https://torappu.prts.wiki/assets/char_spine/char_test/meta.json",
    resourcePrefix: "https://torappu.prts.wiki/assets/char_spine/char_test/",
    skins: [],
  };
  const models = [
    model("默认", "默认/基建"),
    model("主题", "主题/基建"),
    model("动态", "动态/基建"),
  ];
  resolved.skins = models.map((entry) => ({
    id: entry.skinId,
    name: entry.skinName,
    models: [entry],
  }));
  return {
    resolved,
    characterId: resolved.id,
    characterName: resolved.name,
    models: models.map((entry) => ({
      resolved,
      model: entry,
      modelIdentity: {
        characterId: entry.characterId,
        skinId: entry.skinId,
        modelId: entry.id,
      },
    })),
  };
}

function model(skinId: string, id: string): ModelDescriptor {
  return {
    id,
    characterId: "char_test",
    characterName: "测试角色",
    skinId,
    skinName: `${skinId}时装`,
    modelType: "基建",
    assetPath: `${skinId}/build`,
    localPackagePath: `C:/controlled/${skinId}/build`,
    spineVersion: null,
    animations: [],
    capabilities: {
      relax: { status: "unknown", animation: null },
      move: { status: "unknown", animation: null },
      interact: { status: "unknown", animation: null },
      sit: { status: "unknown", animation: null },
      sleep: { status: "unknown", animation: null },
      special: { status: "unknown", animation: null },
    },
  };
}

function catalogEntry(
  identity: ModelIdentity,
  validity: "VALID" | "INVALID",
  launchable: boolean,
) {
  return {
    id: `catalog:${identity.modelId}`,
    identity: { ...identity },
    characterName: "测试角色",
    skinName: identity.skinId,
    modelType: "基建",
    validity,
    launchable,
    errors: validity === "VALID" ? [] : ["资源损坏"],
  };
}
