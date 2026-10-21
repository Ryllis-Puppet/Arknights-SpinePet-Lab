import {
  WindowsFullscreenDetector,
  type FullscreenDetectorState,
  type FullscreenHelperSpawner,
} from "./fullscreen-detector.js";
import type { DesktopVisibilityState } from "./desktop-presence.js";
import {
  type DisturbanceMode,
  type DisturbanceSnapshot,
  type DisturbanceState,
  shouldAutoHideDesktop,
} from "./disturbance-policy.js";

export interface DesktopFullscreenOwnerEnvironment {
  ownProcessId?: number;
  platform?: NodeJS.Platform;
  spawnHelper?: FullscreenHelperSpawner;
  retryDelaysMs?: readonly number[];
  degradedAfterMs?: number;
  onError?(error: Error): void;
  onStateChange?(state: FullscreenDetectorState): void;
  onHelperStarted?(pid: number | undefined): void;
}

export type DesktopFullscreenListener = (
  snapshot: DisturbanceSnapshot,
  previousMode: DisturbanceMode,
) => void;

export class DesktopFullscreenOwner {
  readonly #detector: WindowsFullscreenDetector;
  readonly #listeners = new Set<DesktopFullscreenListener>();
  readonly #fullscreenSettled: Promise<DisturbanceSnapshot>;
  #resolveFullscreenSettled: ((snapshot: DisturbanceSnapshot) => void) | undefined;

  constructor(
    private readonly disturbance: DisturbanceState,
    private readonly visibility: DesktopVisibilityState,
    environment: DesktopFullscreenOwnerEnvironment = {},
  ) {
    this.#fullscreenSettled = new Promise((resolve) => {
      this.#resolveFullscreenSettled = resolve;
    });
    this.#detector = new WindowsFullscreenDetector({
      ...environment,
      onChange: (fullscreen) => {
        this.#updateFullscreen(fullscreen);
        this.#settleFullscreen();
      },
      onDegraded: () => {
        this.#updateFullscreen(false);
        this.#settleFullscreen();
      },
    });
  }

  get state(): FullscreenDetectorState {
    return this.#detector.state;
  }

  get helperProcessId(): number | undefined {
    return this.#detector.helperProcessId;
  }

  start(): void {
    this.#detector.start();
  }

  stop(): void {
    this.#detector.stop();
    this.#listeners.clear();
  }

  snapshot(): DisturbanceSnapshot {
    return this.disturbance.snapshot();
  }

  setManualDnd(enabled: boolean): void {
    const previous = this.disturbance.snapshot();
    if (this.disturbance.setManualDnd(enabled)) this.#publish(previous.effectiveMode);
  }

  whenFullscreenSettled(): Promise<DisturbanceSnapshot> {
    return this.#fullscreenSettled;
  }

  subscribe(listener: DesktopFullscreenListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #updateFullscreen(enabled: boolean): void {
    const previous = this.disturbance.snapshot();
    if (!enabled) this.visibility.setFullscreenHidden(false);
    const changed = this.disturbance.setAutoFullscreenDnd(enabled);
    if (changed) this.#publish(previous.effectiveMode);
    if (enabled) {
      this.visibility.setFullscreenHidden(shouldAutoHideDesktop(this.disturbance.snapshot()));
    }
  }

  #publish(previousMode: DisturbanceMode): void {
    const snapshot = this.disturbance.snapshot();
    for (const listener of [...this.#listeners]) listener(snapshot, previousMode);
  }

  #settleFullscreen(): void {
    if (!this.#resolveFullscreenSettled) return;
    this.#resolveFullscreenSettled(this.disturbance.snapshot());
    this.#resolveFullscreenSettled = undefined;
  }
}
