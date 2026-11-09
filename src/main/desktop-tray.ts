import type { DesktopVisibilityState } from "./desktop-presence.js";

export interface DesktopTrayMenuItem {
  type?: "normal" | "separator";
  label?: string;
  enabled?: boolean;
  click?(): void;
}

export interface DesktopTrayHandle {
  setToolTip(tooltip: string): void;
  setMenu(items: readonly DesktopTrayMenuItem[]): void;
  destroy(): void;
}

export class DesktopTrayController {
  #tray: DesktopTrayHandle | undefined;
  #unsubscribe: (() => void) | undefined;
  #disposed = false;
  #exitRequested = false;

  constructor(
    private readonly visibility: DesktopVisibilityState,
    private readonly createTray: () => DesktopTrayHandle,
    private readonly onExit: () => void | Promise<void>,
  ) {}

  start(): void {
    if (this.#disposed || this.#tray) return;
    this.#tray = this.createTray();
    this.#tray.setToolTip("罗德岛干员驻留终端");
    this.#unsubscribe = this.visibility.subscribe(() => this.#refreshMenu());
    this.#refreshMenu();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
    this.#tray?.destroy();
    this.#tray = undefined;
  }

  #refreshMenu(): void {
    if (this.#disposed || !this.#tray) return;
    const { manualHidden } = this.visibility.snapshot();
    this.#tray.setMenu([
      { label: "罗德岛干员驻留终端", enabled: false },
      {
        label: manualHidden ? "显示桌宠" : "隐藏桌宠",
        click: () => {
          if (this.#disposed) return;
          const current = this.visibility.snapshot().manualHidden;
          this.visibility.setManualHidden(!current);
        },
      },
      { type: "separator" },
      {
        label: "退出罗德岛干员驻留终端",
        click: () => {
          if (this.#disposed || this.#exitRequested) return;
          this.#exitRequested = true;
          void this.onExit();
        },
      },
    ]);
  }
}
