export interface ManagementWindowSender {
  isDestroyed(): boolean;
  send(channel: string, ...args: unknown[]): void;
}

export interface ManagementWindowHandle {
  readonly sender: ManagementWindowSender;
  load(): Promise<void>;
  once(event: "closed", listener: () => void): unknown;
  isDestroyed(): boolean;
  show(): void;
  focus(): void;
  minimize?(): void;
  close(): void;
  destroy(): void;
}

export interface ManagementWindowControllerOptions {
  createWindow(): ManagementWindowHandle | Promise<ManagementWindowHandle>;
  onOpenChanged(open: boolean): void;
  reportError?(error: unknown): void;
}

export class ManagementWindowController {
  #window: ManagementWindowHandle | undefined;
  #opening: Promise<void> | undefined;
  #disposed = false;

  constructor(private readonly options: ManagementWindowControllerOptions) {}

  get sender(): ManagementWindowSender | undefined {
    const win = this.#window;
    return win && !win.isDestroyed() ? win.sender : undefined;
  }

  get open(): boolean {
    return Boolean(this.#window && !this.#window.isDestroyed());
  }

  show(): Promise<void> {
    if (this.#disposed) return Promise.reject(new Error("Management window is disposed"));
    const current = this.#window;
    if (current && !current.isDestroyed()) {
      current.show();
      current.focus();
      return Promise.resolve();
    }
    if (this.#opening) return this.#opening;
    this.#opening = this.#createAndShow().finally(() => {
      this.#opening = undefined;
    });
    return this.#opening;
  }

  close(): void {
    const win = this.#window;
    if (win && !win.isDestroyed()) win.close();
  }
  minimize(): void {
    const win=this.#window;
    if(win&&!win.isDestroyed())win.minimize?.();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const win = this.#window;
    this.#window = undefined;
    if (win && !win.isDestroyed()) win.destroy();
    this.options.onOpenChanged(false);
  }

  async #createAndShow(): Promise<void> {
    const created = this.options.createWindow();
    const win = created instanceof Promise ? await created : created;
    if (this.#disposed) {
      if (!win.isDestroyed()) win.destroy();
      return;
    }
    this.#window = win;
    win.once("closed", () => {
      if (this.#window !== win) return;
      this.#window = undefined;
      this.options.onOpenChanged(false);
    });
    try {
      await win.load();
      if (this.#disposed || this.#window !== win || win.isDestroyed()) return;
      win.show();
      win.focus();
      this.options.onOpenChanged(true);
    } catch (error) {
      if (this.#window === win) this.#window = undefined;
      if (!win.isDestroyed()) win.destroy();
      this.options.onOpenChanged(false);
      this.options.reportError?.(error);
      throw error;
    }
  }
}
