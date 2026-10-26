export interface ProductTrayMenuItem {
  type?: "normal" | "separator";
  label?: string;
  enabled?: boolean;
  click?(): void;
}

export interface ProductTrayHandle {
  setToolTip(value: string): void;
  setMenu(items: readonly ProductTrayMenuItem[]): void;
  onClick(listener: () => void): void;
  destroy(): void;
}

export class ProductTrayController {
  #tray: ProductTrayHandle | undefined;
  #disposed = false;
  #exitRequested = false;

  constructor(
    private readonly createTray: () => ProductTrayHandle,
    private readonly openManagement: () => void | Promise<void>,
    private readonly exit: () => void | Promise<void>,
  ) {}

  start(): void {
    if (this.#disposed || this.#tray) return;
    const tray = this.createTray();
    this.#tray = tray;
    tray.setToolTip("SpinePet");
    tray.onClick(() => this.#open());
    tray.setMenu([
      { label: "SpinePet", enabled: false },
      { label: "打开管理中心", click: () => this.#open() },
      { type: "separator" },
      { label: "退出 SpinePet", click: () => this.#requestExit() },
    ]);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#tray?.destroy();
    this.#tray = undefined;
  }

  #open(): void {
    if (this.#disposed) return;
    void Promise.resolve(this.openManagement());
  }

  #requestExit(): void {
    if (this.#disposed || this.#exitRequested) return;
    this.#exitRequested = true;
    void Promise.resolve(this.exit());
  }
}
