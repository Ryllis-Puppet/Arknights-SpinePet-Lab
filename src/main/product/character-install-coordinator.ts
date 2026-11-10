import { randomUUID } from "node:crypto";
import type { ModelIdentity } from "../types.js";
import {
  publicDownloadError,
  type DownloadJobInstaller,
  type DownloadJobProgress,
} from "./download-job-coordinator.js";
import type { TrustedCharacterSelection } from "./product-search-controller.js";
import type {
  ProductCharacterInstallItem,
  ProductCharacterInstallState,
  ProductState,
  ProductStateStore,
} from "./product-state.js";

export interface CharacterInstallCoordinatorOptions {
  state: ProductStateStore;
  resolveCharacter(searchId: string): TrustedCharacterSelection | undefined;
  install: DownloadJobInstaller;
  installVoice?(selection: TrustedCharacterSelection, signal: AbortSignal, installedSkins: readonly string[]): Promise<"READY" | "PARTIAL" | "FAILED">;
  createJobId?(): string;
  reportError?(error: unknown): void;
}

export type CharacterInstallCommandResult =
  | { accepted: true; jobId: string }
  | { accepted: false; reason: "duplicate-request" | "busy" | "untrusted-selection" | "no-installable-models" | "not-active" | "exiting" };

interface ActiveInstall {
  requestId: string;
  jobId: string;
  controller: AbortController;
  cancelRequested: boolean;
  settled?: Promise<void>;
  progressPublished: boolean;
  pendingProgress: {
    identity: ModelIdentity;
    skinName: string;
    progress: DownloadJobProgress;
  } | undefined;
  progressTimer: ReturnType<typeof setTimeout> | undefined;
}

export class CharacterInstallCoordinator {
  readonly #requestIds = new Set<string>();
  #active: ActiveInstall | undefined;
  #disposed = false;

  constructor(private readonly options: CharacterInstallCoordinatorOptions) {}

  start(requestId: string, searchId: string): CharacterInstallCommandResult {
    if (this.#disposed) return { accepted: false, reason: "exiting" };
    if (this.#requestIds.has(requestId)) return { accepted: false, reason: "duplicate-request" };
    if (this.#active) return { accepted: false, reason: "busy" };
    const selection = this.options.resolveCharacter(searchId);
    if (!selection) return { accepted: false, reason: "untrusted-selection" };
    if (!selection.models.length) return { accepted: false, reason: "no-installable-models" };
    this.#requestIds.add(requestId);
    const active: ActiveInstall = {
      requestId,
      jobId: (this.options.createJobId ?? randomUUID)(),
      controller: new AbortController(),
      cancelRequested: false,
      progressPublished: false,
      pendingProgress: undefined,
      progressTimer: undefined,
    };
    this.#active = active;
    const items = selection.models.map((model): ProductCharacterInstallItem => ({
      identity: { ...model.modelIdentity },
      skinName: model.model.skinName,
      status: validInstalled(this.options.state, model.modelIdentity)
        ? "ALREADY_INSTALLED"
        : "PENDING",
      error: null,
    }));
    this.#publish({
      phase: "QUEUED",
      requestId,
      jobId: active.jobId,
      searchId,
      characterId: selection.characterId,
      characterName: selection.characterName,
      modelsTotal: items.length,
      installedCount: items.filter((item) => item.status === "ALREADY_INSTALLED").length,
      completedCount: items.filter((item) => item.status === "ALREADY_INSTALLED").length,
      failedCount: 0,
      currentIdentity: null,
      currentSkinName: null,
      filesCompleted: 0,
      filesTotal: 0,
      bytesReceived: 0,
      bytesTotal: null,
      error: null,
      canCancel: true,
      currentCanCancel: true,
      items,
    });
    active.settled = this.#run(active, selection);
    return { accepted: true, jobId: active.jobId };
  }

  cancel(jobId: string): CharacterInstallCommandResult {
    if (this.#disposed) return { accepted: false, reason: "exiting" };
    const active = this.#active;
    if (!active || active.jobId !== jobId) return { accepted: false, reason: "not-active" };
    active.cancelRequested = true;
    if (this.options.state.snapshot().characterInstall.currentCanCancel) {
      active.controller.abort(new DOMException("Character install cancelled", "AbortError"));
    }
    return { accepted: true, jobId };
  }

  async dispose(): Promise<void> {
    if (this.#disposed) {
      await this.#active?.settled;
      return;
    }
    this.#disposed = true;
    const active = this.#active;
    if (!active) return;
    active.cancelRequested = true;
    if (this.options.state.snapshot().characterInstall.currentCanCancel) {
      active.controller.abort(new DOMException("Application exiting", "AbortError"));
    }
    await active.settled;
  }

  async #run(active: ActiveInstall, selection: TrustedCharacterSelection): Promise<void> {
    try {
      for (const model of selection.models) {
        if (active.cancelRequested) {
          this.#publishCancelled();
          return;
        }
        if (validInstalled(this.options.state, model.modelIdentity)) continue;
        this.#resetProgress(active);
        this.#updateCurrent(model.modelIdentity, model.model.skinName, {
          phase: "DOWNLOADING",
          filesCompleted: 0,
          filesTotal: 0,
          bytesReceived: 0,
          bytesTotal: null,
        });
        active.progressPublished = true;
        try {
          await this.options.install(model, active.controller.signal, (progress) => {
            if (this.#active === active) {
              this.#reportProgress(active, model.modelIdentity, model.model.skinName, progress);
            }
          });
          if (this.#active !== active) return;
          this.#flushProgress(active);
          this.#markInstalled(model.modelIdentity);
        } catch (error) {
          if (this.#active !== active) return;
          this.#flushProgress(active);
          if (active.cancelRequested || active.controller.signal.aborted) {
            this.#publishCancelled();
            return;
          }
          this.options.reportError?.(error);
          this.#markFailed(model.modelIdentity, publicDownloadError(error));
        }
      }
      const current = this.options.state.snapshot().characterInstall;
      if (active.cancelRequested) {
        this.#publishCancelled();
        return;
      }
      const phase = current.failedCount === 0
        ? "INSTALLED" as const
        : current.installedCount > 0 ? "PARTIAL" as const : "FAILED" as const;
      this.#publish({
        ...current,
        phase,
        currentIdentity: null,
        currentSkinName: null,
        error: current.failedCount === 0
          ? null
          : {
            code: "FAILED",
            message: phase === "PARTIAL"
              ? "部分基建时装安装失败，可重试未成功项目。"
              : "基建时装安装失败，请重试。",
          },
        canCancel: false,
        currentCanCancel: false,
      });
      if (this.options.installVoice && current.installedCount > 0) {
        this.#publish({ ...this.options.state.snapshot().characterInstall, voiceStatus: "DOWNLOADING", canCancel: true, currentCanCancel: true });
        try {
          const installedSkins = [...new Set(current.items.filter(item => item.status === "INSTALLED" || item.status === "ALREADY_INSTALLED").map(item => item.identity.skinId))];
          const voiceStatus = await this.options.installVoice(selection, active.controller.signal, installedSkins);
          this.#publish({ ...this.options.state.snapshot().characterInstall, voiceStatus, canCancel: false, currentCanCancel: false });
        } catch (error) {
          this.#publish({ ...this.options.state.snapshot().characterInstall, voiceStatus: active.controller.signal.aborted ? "CANCELLED" : "FAILED", canCancel: false, currentCanCancel: false });
          if (!active.controller.signal.aborted) this.options.reportError?.(error);
        }
      }
    } catch (error) {
      if (this.#active !== active) return;
      this.options.reportError?.(error);
      const current = this.options.state.snapshot().characterInstall;
      this.#publish({
        ...current,
        phase: "FAILED",
        failedCount: current.failedCount + 1,
        error: { code: "FAILED", message: "批量安装失败，已成功安装的时装保持可用。" },
        canCancel: false,
        currentCanCancel: false,
      });
    } finally {
      this.#resetProgress(active);
      if (this.#active === active) this.#active = undefined;
    }
  }

  #reportProgress(
    active: ActiveInstall,
    identity: ModelIdentity,
    skinName: string,
    progress: DownloadJobProgress,
  ): void {
    if (progress.phase !== "DOWNLOADING") {
      this.#flushProgress(active);
      this.#updateCurrent(identity, skinName, progress);
      return;
    }
    if (!active.progressPublished) {
      active.progressPublished = true;
      this.#updateCurrent(identity, skinName, progress);
      return;
    }
    active.pendingProgress = { identity, skinName, progress };
    if (active.progressTimer) return;
    active.progressTimer = setTimeout(() => {
      active.progressTimer = undefined;
      if (this.#active === active) this.#flushProgress(active);
    }, 50);
  }

  #flushProgress(active: ActiveInstall): void {
    if (active.progressTimer) {
      clearTimeout(active.progressTimer);
      active.progressTimer = undefined;
    }
    const pending = active.pendingProgress;
    active.pendingProgress = undefined;
    if (pending) this.#updateCurrent(pending.identity, pending.skinName, pending.progress);
  }

  #resetProgress(active: ActiveInstall): void {
    if (active.progressTimer) clearTimeout(active.progressTimer);
    active.progressTimer = undefined;
    active.pendingProgress = undefined;
    active.progressPublished = false;
  }

  #updateCurrent(
    identity: ModelIdentity,
    skinName: string,
    progress: DownloadJobProgress,
  ): void {
    const current = this.options.state.snapshot().characterInstall;
    this.#publish({
      ...current,
      ...progress,
      phase: progress.phase,
      currentIdentity: { ...identity },
      currentSkinName: skinName,
      currentCanCancel: progress.phase !== "COMMITTING",
      items: current.items.map((item) => sameIdentity(item.identity, identity)
        ? { ...item, status: progress.phase, error: null }
        : item),
    });
  }

  #markInstalled(identity: ModelIdentity): void {
    const current = this.options.state.snapshot().characterInstall;
    this.#publish({
      ...current,
      phase: "QUEUED",
      installedCount: current.installedCount + 1,
      completedCount: current.completedCount + 1,
      currentIdentity: null,
      currentSkinName: null,
      currentCanCancel: true,
      items: current.items.map((item) => sameIdentity(item.identity, identity)
        ? { ...item, status: "INSTALLED", error: null }
        : item),
    });
  }

  #markFailed(identity: ModelIdentity, message: string): void {
    const current = this.options.state.snapshot().characterInstall;
    this.#publish({
      ...current,
      phase: "QUEUED",
      completedCount: current.completedCount + 1,
      failedCount: current.failedCount + 1,
      currentIdentity: null,
      currentSkinName: null,
      currentCanCancel: true,
      items: current.items.map((item) => sameIdentity(item.identity, identity)
        ? { ...item, status: "FAILED", error: message }
        : item),
    });
  }

  #publishCancelled(): void {
    const current = this.options.state.snapshot().characterInstall;
    this.#publish({
      ...current,
      phase: "CANCELLED",
      currentIdentity: null,
      currentSkinName: null,
      error: null,
      canCancel: false,
      currentCanCancel: false,
      items: current.items.map((item) => item.status === "PENDING"
        || item.status === "DOWNLOADING"
        || item.status === "VERIFYING"
        || item.status === "COMMITTING"
        ? { ...item, status: "CANCELLED", error: null }
        : item),
    });
  }

  #publish(characterInstall: ProductCharacterInstallState): void {
    this.options.state.update((current) => updateCharacterInstall(current, characterInstall));
  }
}

function updateCharacterInstall(
  current: Readonly<ProductState>,
  characterInstall: ProductCharacterInstallState,
): ProductState {
  return {
    ...current,
    app: { ...current.app },
    session: { ...current.session },
    characterInstall,
  };
}

function validInstalled(state: ProductStateStore, identity: ModelIdentity): boolean {
  return state.snapshot().catalog.entries.some((entry) => entry.identity
    && sameIdentity(entry.identity, identity)
    && entry.validity === "VALID"
    && entry.launchable);
}

function sameIdentity(left: ModelIdentity, right: ModelIdentity): boolean {
  return left.characterId === right.characterId
    && left.skinId === right.skinId
    && left.modelId === right.modelId;
}
