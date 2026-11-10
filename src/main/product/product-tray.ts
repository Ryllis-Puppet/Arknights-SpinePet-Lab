export interface ProductTrayMenuItem {
  type?: "normal" | "separator" | "checkbox";
  checked?: boolean;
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
  #voice: { enabled: boolean; playing: boolean; toggle(): void; stop(): void } | undefined;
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
    tray.setToolTip("罗德岛干员驻留终端");
    tray.onClick(() => this.#open());
    this.#renderMenu();
  }

  setVoiceControls(voice: { enabled: boolean; playing: boolean; toggle(): void; stop(): void }): void {
    this.#voice = voice;
    this.#renderMenu();
  }

  #renderMenu(): void {
    const voice = this.#voice;
    this.#tray?.setMenu([
      { label: "罗德岛干员驻留终端", enabled: false },
      { label: "打开管理中心", click: () => this.#open() },
      ...(voice ? [
        { label: "语音静音", type: "checkbox" as const, checked: !voice.enabled, click: () => voice.toggle() },
        { label: "停止当前语音", enabled: voice.playing, click: () => voice.stop() },
      ] : []),
      { type: "separator" },
      { label: "退出罗德岛干员驻留终端", click: () => this.#requestExit() },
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
