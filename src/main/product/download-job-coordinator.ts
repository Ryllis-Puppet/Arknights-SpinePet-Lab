import { randomUUID } from "node:crypto";
import type { ModelDescriptor, ModelIdentity, ResolvedCharacter } from "../types.js";
import type {
  ProductDownloadPhase,
  ProductDownloadState,
  ProductState,
  ProductStateStore,
} from "./product-state.js";

export interface TrustedDownloadSelection {
  resolved: ResolvedCharacter;
  model: ModelDescriptor;
  modelIdentity: ModelIdentity;
}

export interface DownloadJobProgress {
  phase: Extract<ProductDownloadPhase, "DOWNLOADING" | "VERIFYING" | "COMMITTING">;
  filesCompleted: number;
  filesTotal: number;
  bytesReceived: number;
  bytesTotal: number | null;
}

export type DownloadJobInstaller = (
  selection: TrustedDownloadSelection,
  signal: AbortSignal,
  report: (progress: DownloadJobProgress) => void,
) => Promise<ModelIdentity>;

export interface DownloadJobCoordinatorOptions {
  state: ProductStateStore;
  resolveSelection(searchId: string, identity: ModelIdentity): TrustedDownloadSelection | undefined;
  install: DownloadJobInstaller;
  createJobId?(): string;
  reportError?(error: unknown): void;
}

export type DownloadJobCommandResult =
  | { accepted: true; jobId: string }
  | { accepted: false; reason: "duplicate-request" | "busy" | "untrusted-selection" | "not-active" | "not-cancellable" | "exiting" };

interface ActiveJob {
  requestId: string;
  jobId: string;
  controller: AbortController;
  settled?: Promise<void>;
  progressPublished: boolean;
  pendingProgress: DownloadJobProgress | undefined;
  progressTimer: ReturnType<typeof setTimeout> | undefined;
}

export class DownloadJobCoordinator {
  readonly #requestIds = new Set<string>();
  #active: ActiveJob | undefined;
  #disposed = false;

  constructor(private readonly options: DownloadJobCoordinatorOptions) {}

  start(requestId: string, searchId: string, identity: ModelIdentity): DownloadJobCommandResult {
    if (this.#disposed) return { accepted: false, reason: "exiting" };
    if (this.#requestIds.has(requestId)) return { accepted: false, reason: "duplicate-request" };
    if (this.#active) return { accepted: false, reason: "busy" };
    const selection = this.options.resolveSelection(searchId, identity);
    if (!selection) return { accepted: false, reason: "untrusted-selection" };
    this.#requestIds.add(requestId);
    const active: ActiveJob = {
      requestId,
      jobId: (this.options.createJobId ?? randomUUID)(),
      controller: new AbortController(),
      progressPublished: false,
      pendingProgress: undefined,
      progressTimer: undefined,
    };
    this.#active = active;
    this.#publish({
      phase: "QUEUED",
      requestId,
      jobId: active.jobId,
      searchId,
      identity: { ...selection.modelIdentity },
      filesCompleted: 0,
      filesTotal: 0,
      bytesReceived: 0,
      bytesTotal: null,
      error: null,
      canCancel: true,
    });
    active.settled = this.#run(active, selection);
    return { accepted: true, jobId: active.jobId };
  }

  cancel(jobId: string): DownloadJobCommandResult {
    if (this.#disposed) return { accepted: false, reason: "exiting" };
    const active = this.#active;
    if (!active || active.jobId !== jobId) return { accepted: false, reason: "not-active" };
    if (!this.options.state.snapshot().download.canCancel) {
      return { accepted: false, reason: "not-cancellable" };
    }
    active.controller.abort(new DOMException("Download cancelled", "AbortError"));
    return { accepted: true, jobId };
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return this.#active?.settled;
    this.#disposed = true;
    const active = this.#active;
    if (!active) return;
    if (this.options.state.snapshot().download.canCancel) {
      active.controller.abort(new DOMException("Application exiting", "AbortError"));
    }
    await active.settled;
  }

  async #run(active: ActiveJob, selection: TrustedDownloadSelection): Promise<void> {
    try {
      const installedIdentity = await this.options.install(
        selection,
        active.controller.signal,
        (progress) => {
          if (this.#active !== active) return;
          this.#reportProgress(active, selection, progress);
        },
      );
      if (this.#active !== active) return;
      this.#flushProgress(active, selection);
      const current = this.options.state.snapshot().download;
      this.#publish({
        ...current,
        phase: "INSTALLED",
        identity: { ...installedIdentity },
        error: null,
        canCancel: false,
      });
    } catch (error) {
      if (this.#active !== active) return;
      this.#flushProgress(active, selection);
      if (active.controller.signal.aborted) {
        const current = this.options.state.snapshot().download;
        this.#publish({ ...current, phase: "CANCELLED", error: null, canCancel: false });
      } else {
        this.options.reportError?.(error);
        const current = this.options.state.snapshot().download;
        this.#publish({
          ...current,
          phase: "FAILED",
          error: { code: "FAILED", message: publicDownloadError(error) },
          canCancel: false,
        });
      }
    } finally {
      if (active.progressTimer) clearTimeout(active.progressTimer);
      if (this.#active === active) this.#active = undefined;
    }
  }

  #reportProgress(
    active: ActiveJob,
    selection: TrustedDownloadSelection,
    progress: DownloadJobProgress,
  ): void {
    if (progress.phase !== "DOWNLOADING") {
      this.#flushProgress(active, selection);
      this.#publishProgress(selection, progress);
      return;
    }
    if (!active.progressPublished) {
      active.progressPublished = true;
      this.#publishProgress(selection, progress);
      return;
    }
    active.pendingProgress = progress;
    if (active.progressTimer) return;
    active.progressTimer = setTimeout(() => {
      active.progressTimer = undefined;
      if (this.#active === active) this.#flushProgress(active, selection);
    }, 50);
  }

  #flushProgress(active: ActiveJob, selection: TrustedDownloadSelection): void {
    if (active.progressTimer) {
      clearTimeout(active.progressTimer);
      active.progressTimer = undefined;
    }
    const pending = active.pendingProgress;
    active.pendingProgress = undefined;
    if (pending) this.#publishProgress(selection, pending);
  }

  #publishProgress(selection: TrustedDownloadSelection, progress: DownloadJobProgress): void {
    this.#publish({
      ...this.options.state.snapshot().download,
      ...progress,
      identity: { ...selection.modelIdentity },
      error: null,
      canCancel: progress.phase !== "COMMITTING",
    });
  }

  #publish(download: ProductDownloadState): void {
    this.options.state.update((current) => updateDownload(current, download));
  }
}

function updateDownload(current: Readonly<ProductState>, download: ProductDownloadState): ProductState {
  return {
    ...current,
    app: { ...current.app },
    session: { ...current.session },
    download,
  };
}

export function publicDownloadError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/HTTP|fetch|network|timeout|ECONN|ENOTFOUND/i.test(message)) return "资源下载失败，请检查网络后重试。";
  if (/generation|pointer|manifest|runtime|atlas|skeleton|texture|校验/i.test(message)) {
    return "资源校验或安全提交失败，旧版本未受影响。";
  }
  return "安装失败，旧版本未受影响。";
}
