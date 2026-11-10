import type { CharacterManifest } from "../types.js";
import type { RuntimeDiagnostics } from "../runtime-validator.js";
import type { InstalledPackageInspection } from "../product/installed-catalog.js";

export type ValidationRequest = { kind: "package"; manifestPath: string }
  | { kind: "runtime"; manifest: CharacterManifest; modelDir: string };
export interface ValidationTransport {
  postMessage(message: unknown): void;
  on(event: "message", listener: (data: any) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
  on(event: "spawn", listener: () => void): unknown;
  kill(): boolean;
}
interface Job {
  id: number;
  request: ValidationRequest;
  resolve(value: any): void;
  reject(error: unknown): void;
  signal?: AbortSignal;
  abort(): void;
}

/** One disposable child, one active CPU job. Never execute animation work in Main. */
export class BackgroundAssetValidator {
  #child: ValidationTransport | null = null;
  #queue: Job[] = [];
  #active: Job | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #sequence = 0;
  #disposed = false;

  constructor(private readonly spawn: () => ValidationTransport, private readonly timeoutMs = 90_000) {}

  inspectRuntime = (manifest: CharacterManifest, modelDir: string, signal?: AbortSignal): Promise<RuntimeDiagnostics> =>
    this.#submit({ kind: "runtime", manifest, modelDir }, signal);

  inspectPackage = (manifestPath: string, signal?: AbortSignal): Promise<InstalledPackageInspection> =>
    this.#submit({ kind: "package", manifestPath }, signal);

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#kill();
    if (this.#active) this.#finish(undefined, new Error("Asset validator disposed"));
    for (const job of this.#queue.splice(0)) {
      job.signal?.removeEventListener("abort", job.abort);
      job.reject(new Error("Asset validator disposed"));
    }
  }

  #submit<T>(request: ValidationRequest, signal?: AbortSignal): Promise<T> {
    if (this.#disposed) return Promise.reject(new Error("Asset validator disposed"));
    if (signal?.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const job: Job = { id: ++this.#sequence, request, resolve, reject, ...(signal ? { signal } : {}),
        abort: () => {
          if (this.#active === job) {
            this.#kill(); this.#finish(undefined, signal!.reason);
          } else {
            this.#queue = this.#queue.filter(value => value !== job);
            signal!.removeEventListener("abort", job.abort); reject(signal!.reason);
          }
        } };
      signal?.addEventListener("abort", job.abort, { once: true });
      this.#queue.push(job); this.#pump();
    });
  }

  #pump(): void {
    if (this.#disposed || this.#active || !this.#queue.length) return;
    const job = this.#queue.shift()!; this.#active = job;
    try {
      if (!this.#child) {
        const child = this.spawn(); this.#child = child;
        child.on("message", data => {
          if (this.#child !== child || data?.id !== this.#active?.id) return;
          this.#finish(data.value, data.error ? new Error(data.error) : undefined);
        });
        child.on("exit", code => {
          if (this.#child !== child) return;
          this.#child = null;
          if (this.#active) this.#finish(undefined, new Error(`Asset validator exited (${code})`));
        });
      }
      this.#timer = setTimeout(() => {
        this.#kill(); this.#finish(undefined, new Error("Asset validation timed out"));
      }, this.timeoutMs);
      this.#child.postMessage({ ...job.request, id: job.id });
    } catch (error) { this.#kill(); this.#finish(undefined, error); }
  }

  #finish(value?: unknown, error?: unknown): void {
    const job = this.#active;
    if (!job) return;
    clearTimeout(this.#timer); this.#timer = undefined; this.#active = null;
    job.signal?.removeEventListener("abort", job.abort);
    if (error !== undefined) job.reject(error); else job.resolve(value);
    this.#pump();
  }

  #kill(): void {
    const child = this.#child; this.#child = null;
    // utilityProcess.kill() returns false before the native process is spawned.
    if (child && !child.kill()) child.on("spawn", () => child.kill());
  }
}
