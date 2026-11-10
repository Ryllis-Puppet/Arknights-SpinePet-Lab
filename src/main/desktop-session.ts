export interface DesktopSessionLease {
  readonly revision: number;
  release(): void;
}

export interface DesktopSessionWindow {
  once(event: "closed", listener: () => void): unknown;
  isDestroyed(): boolean;
  destroy(): void;
}

export interface DesktopSessionController {
  dispose(): void;
}

export class SingleDesktopSessionGuard {
  #activeToken: symbol | undefined;
  #revision = 0;

  get active(): boolean {
    return this.#activeToken !== undefined;
  }

  acquire(): DesktopSessionLease {
    if (this.#activeToken) {
      throw new Error("A desktop pet session is already active in this Electron process");
    }
    const token = Symbol("desktop-session");
    const revision = ++this.#revision;
    this.#activeToken = token;
    let released = false;
    return {
      revision,
      release: () => {
        if (released) return;
        released = true;
        if (this.#activeToken === token) this.#activeToken = undefined;
      },
    };
  }
}

export class DesktopSession {
  #lease: DesktopSessionLease | undefined;
  #window: DesktopSessionWindow | undefined;
  #disposers: Array<() => void> = [];
  #disposed = true;
  #closedListeners = new Set<() => void>();

  constructor(
    private readonly guard: SingleDesktopSessionGuard,
    private readonly reportCleanupError: (error: unknown) => void = () => undefined,
  ) {}

  get revision(): number {
    if (!this.#lease) throw new Error("Desktop session is not active");
    return this.#lease.revision;
  }

  onClosed(listener: () => void): () => void {
    this.#closedListeners.add(listener);
    return () => { this.#closedListeners.delete(listener); };
  }

  begin(): void {
    if (this.#lease) throw new Error("Desktop session has already started");
    this.#lease = this.guard.acquire();
    this.#disposed = false;
  }

  start<TWindow extends DesktopSessionWindow>(createWindow: () => TWindow): TWindow {
    if (this.#window) throw new Error("Desktop session window has already started");
    if (!this.#lease) this.begin();
    try {
      const win = createWindow();
      this.#window = win;
      win.once("closed", () => this.dispose());
      return win;
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  install<TController extends DesktopSessionController>(
    createController: () => TController,
  ): TController {
    this.assertActive();
    const controller = createController();
    this.#disposers.push(() => controller.dispose());
    return controller;
  }

  installDisposer(createDisposer: () => () => void): () => void {
    this.assertActive();
    const dispose = createDisposer();
    this.#disposers.push(dispose);
    return dispose;
  }

  stopControllers(): void {
    const disposers = this.#disposers.splice(0).reverse();
    for (const dispose of disposers) {
      try {
        dispose();
      } catch (error) {
        this.reportCleanupError(error);
      }
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.stopControllers();
    this.#window = undefined;
    this.#lease?.release();
    this.#lease = undefined;
    for (const listener of this.#closedListeners) {
      try { listener(); } catch (error) { this.reportCleanupError(error); }
    }
    this.#closedListeners.clear();
  }

  abort(): void {
    const win = this.#window;
    if (win && !win.isDestroyed()) win.destroy();
    this.dispose();
  }

  private assertActive(): void {
    if (this.#disposed || !this.#lease) {
      throw new Error("Desktop session is not active");
    }
  }
}
