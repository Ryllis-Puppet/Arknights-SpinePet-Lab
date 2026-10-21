export interface DesktopExitSession {
  stopListeners?(): void;
  savePosition(): Promise<void>;
  dispose(): void;
}

export interface DesktopExitOptions {
  stopSessionRebuild(): void;
  stopListeners(): void;
  getActiveSession(): DesktopExitSession | undefined;
  getPendingSession(): DesktopExitSession | undefined;
  destroyTray(): void;
  quit(): void;
  reportError?(error: unknown): void;
}

export class DesktopExitController {
  #exiting = false;
  #exitPromise: Promise<void> | undefined;

  constructor(private readonly options: DesktopExitOptions) {}

  get exiting(): boolean {
    return this.#exiting;
  }

  requestExit(): Promise<void> {
    if (this.#exitPromise) return this.#exitPromise;
    this.#exiting = true;
    this.#safe(this.options.stopSessionRebuild);
    this.#safe(this.options.stopListeners);
    this.#exitPromise = this.#finishExit();
    return this.#exitPromise;
  }

  async #finishExit(): Promise<void> {
    const active = this.options.getActiveSession();
    const pending = this.options.getPendingSession();
    if (pending && pending !== active) this.#safe(() => pending.stopListeners?.());
    if (active) this.#safe(() => active.stopListeners?.());
    if (active) {
      try {
        await active.savePosition();
      } catch (error) {
        this.#report(error);
      }
    }
    if (pending && pending !== active) this.#safe(() => pending.dispose());
    if (active) this.#safe(() => active.dispose());
    this.#safe(this.options.destroyTray);
    this.#safe(this.options.quit);
  }

  #safe(operation: () => void): void {
    try {
      operation();
    } catch (error) {
      this.#report(error);
    }
  }

  #report(error: unknown): void {
    this.options.reportError?.(error);
  }
}
