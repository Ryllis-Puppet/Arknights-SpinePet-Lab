export type DesktopPresenceState = "VISIBLE" | "HIDDEN_FULLSCREEN";

export interface DesktopPresenceWindow {
  isDestroyed(): boolean;
  hide(): void;
  show(): void;
  showInactive(): void;
  setAlwaysOnTop(enabled: boolean): void;
  setBackgroundThrottling(allowed: boolean): void;
}

export interface DesktopPresenceOptions {
  initialFullscreen?: boolean;
  onVisibilityChange?(visible: boolean): void;
}

export class DesktopPresenceController {
  #state: DesktopPresenceState = "VISIBLE";
  #presented = false;
  #disposed = false;
  #revision = 0;

  constructor(
    private readonly window: DesktopPresenceWindow,
    private readonly options: DesktopPresenceOptions = {},
  ) {
    if (options.initialFullscreen) this.#state = "HIDDEN_FULLSCREEN";
  }

  get state(): DesktopPresenceState {
    return this.#state;
  }

  present(): void {
    if (this.#disposed || this.#presented || this.window.isDestroyed()) return;
    this.#presented = true;
    if (this.#state !== "VISIBLE") {
      this.options.onVisibilityChange?.(false);
      this.window.setBackgroundThrottling(true);
      return;
    }
    this.window.show();
    this.window.setAlwaysOnTop(true);
  }

  async setFullscreen(fullscreen: boolean): Promise<void> {
    if (this.#disposed) return;
    if (fullscreen) {
      if (this.#state === "HIDDEN_FULLSCREEN") return;
      this.#state = "HIDDEN_FULLSCREEN";
      this.#revision += 1;
      if (!this.#presented || this.window.isDestroyed()) return;
      this.options.onVisibilityChange?.(false);
      this.window.setBackgroundThrottling(true);
      this.window.hide();
      return;
    }
    if (this.#state === "VISIBLE") return;
    this.#state = "VISIBLE";
    const revision = ++this.#revision;
    if (!this.#presented || this.window.isDestroyed()) return;
    this.options.onVisibilityChange?.(true);
    this.window.setBackgroundThrottling(false);
    this.window.showInactive();
    if (this.#disposed
      || revision !== this.#revision
      || this.#state !== "VISIBLE"
      || this.window.isDestroyed()) return;
    this.window.setAlwaysOnTop(true);
  }

  dispose(): void {
    this.#disposed = true;
    this.#revision += 1;
  }
}
