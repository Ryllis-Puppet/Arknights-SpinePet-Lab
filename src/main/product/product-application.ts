import type { ManagementWindowController } from "./management-window.js";
import type { ProductSettingsLoadResult } from "./product-settings.js";
import type { ProductState, ProductStateStore } from "./product-state.js";
import type { ProductTrayController } from "./product-tray.js";

export interface ProductApplicationSettings {
  load(signal?: AbortSignal): Promise<ProductSettingsLoadResult>;
}

export interface ProductApplicationHost {
  onSecondInstance(listener: () => void): () => void;
  quit(): void;
  reportError(error: unknown): void;
}

export interface ProductApplicationOptions {
  state: ProductStateStore;
  settings: ProductApplicationSettings;
  managementWindow: ManagementWindowController;
  tray: ProductTrayController;
  host: ProductApplicationHost;
  installIpc(): () => void;
}

export class ProductApplication {
  #started = false;
  #disposed = false;
  #exitPromise: Promise<void> | undefined;
  #disposeIpc: (() => void) | undefined;
  #disposeSecondInstance: (() => void) | undefined;

  constructor(private readonly options: ProductApplicationOptions) {}

  async start(): Promise<void> {
    if (this.#started) return;
    if (this.#disposed) throw new Error("Product application is disposed");
    this.#started = true;
    const loaded = await this.options.settings.load();
    this.options.state.update((current) => updateApp(current, {
      settingsStatus: loaded.status === "missing"
        ? "MISSING"
        : loaded.status === "valid" ? "VALID" : "CORRUPT",
    }));
    if (loaded.status === "corrupt") this.options.host.reportError(loaded.error);
    this.#disposeIpc = this.options.installIpc();
    this.#disposeSecondInstance = this.options.host.onSecondInstance(() => {
      void this.openManagement();
    });
    this.options.tray.start();
    await this.openManagement();
    this.options.state.update((current) => updateApp(current, { phase: "READY" }));
  }

  async openManagement(): Promise<void> {
    if (this.#disposed || this.#exitPromise) return;
    try {
      await this.options.managementWindow.show();
    } catch (error) {
      this.options.host.reportError(error);
      this.options.state.update((current) => updateApp(current, { phase: "DEGRADED" }));
    }
  }

  requestExit(): Promise<void> {
    if (this.#exitPromise) return this.#exitPromise;
    this.#exitPromise = this.#exit();
    return this.#exitPromise;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#disposeSecondInstance?.();
    this.#disposeSecondInstance = undefined;
    this.#disposeIpc?.();
    this.#disposeIpc = undefined;
    this.options.managementWindow.dispose();
    this.options.tray.dispose();
  }

  async #exit(): Promise<void> {
    this.options.state.update((current) => updateApp(current, { phase: "EXITING" }));
    this.dispose();
    this.options.host.quit();
  }
}

function updateApp(
  current: Readonly<ProductState>,
  patch: Partial<ProductState["app"]>,
): ProductState {
  return {
    ...current,
    app: { ...current.app, ...patch },
    session: { ...current.session },
  };
}
