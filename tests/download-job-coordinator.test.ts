import { describe, expect, it, vi } from "vitest";
import { DownloadJobCoordinator } from "../src/main/product/download-job-coordinator.js";
import { ProductStateStore } from "../src/main/product/product-state.js";
import type { ModelDescriptor, ModelIdentity, ResolvedCharacter } from "../src/main/types.js";

describe("DownloadJobCoordinator", () => {
  it("installs only a Main-owned trusted selection and leaves the active Session untouched", async () => {
    const state = activeState();
    const selection = trustedSelection();
    const install = vi.fn(async (_selection, _signal, report) => {
      report({ phase: "DOWNLOADING", filesCompleted: 1, filesTotal: 3, bytesReceived: 40, bytesTotal: 120 });
      report({ phase: "VERIFYING", filesCompleted: 3, filesTotal: 3, bytesReceived: 120, bytesTotal: 120 });
      report({ phase: "COMMITTING", filesCompleted: 3, filesTotal: 3, bytesReceived: 120, bytesTotal: 120 });
      return selection.modelIdentity;
    });
    const coordinator = new DownloadJobCoordinator({
      state,
      resolveSelection: (searchId, identity) => searchId === "search-1"
        && sameIdentity(identity, selection.modelIdentity) ? selection : undefined,
      install,
      createJobId: () => "job-1",
    });
    const sessionBefore = state.snapshot().session;

    expect(coordinator.start("request-1", "search-1", selection.modelIdentity)).toEqual({
      accepted: true,
      jobId: "job-1",
    });
    await vi.waitFor(() => expect(state.snapshot().download.phase).toBe("INSTALLED"));

    expect(install).toHaveBeenCalledOnce();
    expect(state.snapshot().download).toEqual({
      phase: "INSTALLED",
      requestId: "request-1",
      jobId: "job-1",
      searchId: "search-1",
      identity: selection.modelIdentity,
      filesCompleted: 3,
      filesTotal: 3,
      bytesReceived: 120,
      bytesTotal: 120,
      error: null,
      canCancel: false,
    });
    expect(state.snapshot().session).toEqual(sessionBefore);
  });

  it("rejects forged, expired, duplicate and concurrent requests", async () => {
    const state = new ProductStateStore("legacy");
    const selection = trustedSelection();
    let release!: () => void;
    const barrier = new Promise<ModelIdentity>((resolve) => { release = () => resolve(selection.modelIdentity); });
    const install = vi.fn(() => barrier);
    const coordinator = new DownloadJobCoordinator({
      state,
      resolveSelection: (searchId, identity) => searchId === "search-1"
        && sameIdentity(identity, selection.modelIdentity) ? selection : undefined,
      install,
      createJobId: () => "job-1",
    });

    expect(coordinator.start("forged", "expired-search", selection.modelIdentity)).toEqual({
      accepted: false,
      reason: "untrusted-selection",
    });
    expect(coordinator.start("request-1", "search-1", selection.modelIdentity)).toEqual({
      accepted: true,
      jobId: "job-1",
    });
    expect(coordinator.start("request-1", "search-1", selection.modelIdentity)).toEqual({
      accepted: false,
      reason: "duplicate-request",
    });
    expect(coordinator.start("request-2", "search-1", selection.modelIdentity)).toEqual({
      accepted: false,
      reason: "busy",
    });
    release();
    await vi.waitFor(() => expect(state.snapshot().download.phase).toBe("INSTALLED"));
    expect(install).toHaveBeenCalledOnce();
  });

  it("cancels a real in-flight installer through its forwarded AbortSignal", async () => {
    const state = new ProductStateStore("legacy");
    const selection = trustedSelection();
    let observedSignal: AbortSignal | undefined;
    const coordinator = new DownloadJobCoordinator({
      state,
      resolveSelection: () => selection,
      install: async (_selection, signal, report) => {
        observedSignal = signal;
        report({ phase: "DOWNLOADING", filesCompleted: 0, filesTotal: 3, bytesReceived: 20, bytesTotal: null });
        return new Promise<ModelIdentity>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      },
      createJobId: () => "job-cancel",
    });
    coordinator.start("request-cancel", "search-1", selection.modelIdentity);
    await vi.waitFor(() => expect(state.snapshot().download.phase).toBe("DOWNLOADING"));

    expect(coordinator.cancel("job-cancel")).toEqual({ accepted: true, jobId: "job-cancel" });
    await vi.waitFor(() => expect(state.snapshot().download.phase).toBe("CANCELLED"));

    expect(observedSignal?.aborted).toBe(true);
    expect(state.snapshot().download).toMatchObject({
      phase: "CANCELLED",
      bytesReceived: 20,
      bytesTotal: null,
      canCancel: false,
    });
  });

  it("does not promise cancellation after COMMITTING and waits for commit during exit", async () => {
    const state = new ProductStateStore("legacy");
    const selection = trustedSelection();
    let finishCommit!: () => void;
    const commit = new Promise<void>((resolve) => { finishCommit = resolve; });
    const coordinator = new DownloadJobCoordinator({
      state,
      resolveSelection: () => selection,
      install: async (_selection, signal, report) => {
        report({ phase: "COMMITTING", filesCompleted: 3, filesTotal: 3, bytesReceived: 120, bytesTotal: 120 });
        await commit;
        expect(signal.aborted).toBe(false);
        return selection.modelIdentity;
      },
      createJobId: () => "job-commit",
    });
    coordinator.start("request-commit", "search-1", selection.modelIdentity);
    await vi.waitFor(() => expect(state.snapshot().download.phase).toBe("COMMITTING"));

    expect(coordinator.cancel("job-commit")).toEqual({
      accepted: false,
      reason: "not-cancellable",
    });
    let exited = false;
    const exit = coordinator.dispose().then(() => { exited = true; });
    await Promise.resolve();
    expect(exited).toBe(false);
    finishCommit();
    await exit;
    expect(state.snapshot().download.phase).toBe("INSTALLED");
  });

  it("coalesces bursty byte progress before publishing revisioned snapshots", async () => {
    const state = activeState();
    const selection = trustedSelection();
    const phases: string[] = [];
    state.subscribe((snapshot) => phases.push(snapshot.download.phase));
    const coordinator = new DownloadJobCoordinator({
      state,
      resolveSelection: () => selection,
      install: async (_selection, _signal, report) => {
        for (let index = 1; index <= 20; index += 1) {
          report({
            phase: "DOWNLOADING",
            filesCompleted: 0,
            filesTotal: 3,
            bytesReceived: index * 1024,
            bytesTotal: null,
          });
        }
        return selection.modelIdentity;
      },
      createJobId: () => "job-coalesced",
    });

    expect(coordinator.start("install-coalesced", "search-1", selection.modelIdentity))
      .toMatchObject({ accepted: true });
    await vi.waitFor(() => expect(state.snapshot().download.phase).toBe("INSTALLED"));

    expect(phases.filter((phase) => phase === "DOWNLOADING").length).toBeLessThanOrEqual(2);
  });
});

function activeState(): ProductStateStore {
  const state = new ProductStateStore("legacy");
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
  }));
  return state;
}

function trustedSelection(): {
  resolved: ResolvedCharacter;
  model: ModelDescriptor;
  modelIdentity: ModelIdentity;
} {
  const model: ModelDescriptor = {
    id: "默认/基建",
    characterId: "char_test",
    characterName: "测试角色",
    skinId: "默认",
    skinName: "默认",
    modelType: "基建",
    assetPath: "default/build_char_test",
    localPackagePath: "C:/not-exposed",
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
  return {
    modelIdentity: { characterId: model.characterId, skinId: model.skinId, modelId: model.id },
    model,
    resolved: {
      id: "char_test",
      name: "测试角色",
      source: "PRTS Wiki",
      sourcePage: "https://prts.wiki/w/test",
      spineMetaUrl: "https://torappu.prts.wiki/assets/char_spine/char_test/meta.json",
      resourcePrefix: "https://torappu.prts.wiki/assets/char_spine/char_test/",
      skins: [{ id: "默认", name: "默认", models: [model] }],
    },
  };
}

function sameIdentity(left: ModelIdentity, right: ModelIdentity): boolean {
  return left.characterId === right.characterId
    && left.skinId === right.skinId
    && left.modelId === right.modelId;
}
