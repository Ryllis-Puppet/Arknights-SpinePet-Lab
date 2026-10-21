export type DesktopPresenceState =
  | "VISIBLE"
  | "HIDDEN_MANUAL"
  | "HIDDEN_FULLSCREEN"
  | "HIDDEN_MANUAL_FULLSCREEN";

export interface DesktopVisibilitySnapshot {
  manualHidden: boolean;
  fullscreenHidden: boolean;
  effectiveHidden: boolean;
}

type DesktopVisibilityListener = (snapshot: DesktopVisibilitySnapshot) => void;

export class DesktopVisibilityState {
  #manualHidden = false;
  #fullscreenHidden = false;
  readonly #listeners = new Set<DesktopVisibilityListener>();

  snapshot(): DesktopVisibilitySnapshot {
    return {
      manualHidden: this.#manualHidden,
      fullscreenHidden: this.#fullscreenHidden,
      effectiveHidden: this.#manualHidden || this.#fullscreenHidden,
    };
  }

  setManualHidden(hidden: boolean): boolean {
    if (this.#manualHidden === hidden) return false;
    this.#manualHidden = hidden;
    this.#publish();
    return true;
  }

  setFullscreenHidden(hidden: boolean): boolean {
    if (this.#fullscreenHidden === hidden) return false;
    this.#fullscreenHidden = hidden;
    this.#publish();
    return true;
  }

  subscribe(listener: DesktopVisibilityListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #publish(): void {
    const snapshot = this.snapshot();
    for (const listener of [...this.#listeners]) listener(snapshot);
  }
}

export interface DesktopPresenceWindow {
  isDestroyed(): boolean;
  hide(): void;
  show(): void;
  showInactive(): void;
  setAlwaysOnTop(enabled: boolean): void;
  setBackgroundThrottling(allowed: boolean): void;
}

export interface DesktopPresenceOptions {
  onVisibilityChange?(visible: boolean): void;
}

export class DesktopPresenceController {
  #state: DesktopPresenceState;
  #effectiveHidden: boolean;
  #presented = false;
  #disposed = false;
  #revision = 0;
  readonly #unsubscribe: () => void;

  constructor(
    private readonly window: DesktopPresenceWindow,
    private readonly visibility = new DesktopVisibilityState(),
    private readonly options: DesktopPresenceOptions = {},
  ) {
    const snapshot = visibility.snapshot();
    this.#state = presenceState(snapshot);
    this.#effectiveHidden = snapshot.effectiveHidden;
    this.#unsubscribe = visibility.subscribe((next) => this.#reconcile(next));
  }

  get state(): DesktopPresenceState {
    return this.#state;
  }

  present(): void {
    if (this.#disposed || this.#presented || this.window.isDestroyed()) return;
    this.#presented = true;
    const snapshot = this.visibility.snapshot();
    this.#state = presenceState(snapshot);
    this.#effectiveHidden = snapshot.effectiveHidden;
    if (snapshot.effectiveHidden) {
      this.options.onVisibilityChange?.(false);
      this.window.setBackgroundThrottling(true);
      return;
    }
    this.window.show();
    this.window.setAlwaysOnTop(true);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#revision += 1;
    this.#unsubscribe();
  }

  #reconcile(snapshot: DesktopVisibilitySnapshot): void {
    if (this.#disposed) return;
    const wasHidden = this.#effectiveHidden;
    this.#effectiveHidden = snapshot.effectiveHidden;
    this.#state = presenceState(snapshot);
    const revision = ++this.#revision;
    if (!this.#presented || this.window.isDestroyed() || wasHidden === snapshot.effectiveHidden) {
      return;
    }
    if (snapshot.effectiveHidden) {
      this.options.onVisibilityChange?.(false);
      this.window.setBackgroundThrottling(true);
      this.window.hide();
      return;
    }
    this.options.onVisibilityChange?.(true);
    this.window.setBackgroundThrottling(false);
    this.window.showInactive();
    if (this.#disposed
      || revision !== this.#revision
      || this.#effectiveHidden
      || this.window.isDestroyed()) return;
    this.window.setAlwaysOnTop(true);
  }
}

function presenceState(snapshot: DesktopVisibilitySnapshot): DesktopPresenceState {
  if (snapshot.manualHidden && snapshot.fullscreenHidden) return "HIDDEN_MANUAL_FULLSCREEN";
  if (snapshot.manualHidden) return "HIDDEN_MANUAL";
  if (snapshot.fullscreenHidden) return "HIDDEN_FULLSCREEN";
  return "VISIBLE";
}
