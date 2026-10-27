import type { ManagementWindowController } from "./management-window.js";
import type { InstalledCatalogSnapshot } from "./installed-catalog.js";
import type { ProductSettingsLoadResult } from "./product-settings.js";
import type { ProductState, ProductStateStore } from "./product-state.js";
import type { ProductTrayController } from "./product-tray.js";

export interface ProductApplicationSettings {
  load(signal?: AbortSignal): Promise<ProductSettingsLoadResult>;
}

export interface ProductApplicationCatalog {
  scan(signal?: AbortSignal): Promise<InstalledCatalogSnapshot>;
}

export interface ProductApplicationHost {
  onSecondInstance(listener: () => void): () => void;
  quit(): void;
  reportError(error: unknown): void;
}

export interface ProductApplicationOptions {
  state: ProductStateStore;
  catalog: ProductApplicationCatalog;
  settings: ProductApplicationSettings;
  managementWindow: ManagementWindowController;
  tray: ProductTrayController;
  host: ProductApplicationHost;
  installIpc(): () => void;
  disposeSession(): void;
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
    try {
      const catalog = await this.options.catalog.scan();
      this.options.state.update((current) => updateCatalog(current, {
        status: "READY",
        entries: catalog.entries,
        scanErrors: catalog.scanErrors,
      }));
    } catch (error) {
      this.options.host.reportError(error);
      this.options.state.update((current) => updateCatalog(updateApp(current, {
        phase: "DEGRADED",
      }), {
        status: "ERROR",
        entries: [],
        scanErrors: ["无法扫描已安装角色"],
      }));
    }
    this.options.state.update((current) => current.app.phase === "DEGRADED"
      ? cloneProductState(current)
      : updateApp(current, { phase: "READY" }));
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
    this.options.disposeSession();
    this.dispose();
    this.options.host.quit();
  }
}

function updateCatalog(
  current: Readonly<ProductState>,
  catalog: ProductState["catalog"],
): ProductState {
  return {
    ...current,
    app: { ...current.app },
    session: { ...current.session },
    catalog,
  };
}

function cloneProductState(current: Readonly<ProductState>): ProductState {
  return {
    ...current,
    app: { ...current.app },
    session: { ...current.session },
    catalog: {
      status: current.catalog.status,
      entries: current.catalog.entries.map((entry) => ({
        ...entry,
        identity: entry.identity ? { ...entry.identity } : null,
        errors: [...entry.errors],
      })),
      scanErrors: [...current.catalog.scanErrors],
    },
  };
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
