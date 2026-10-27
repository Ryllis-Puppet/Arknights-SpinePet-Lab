import type { ManagementWindowController } from "./management-window.js";
import type { InstalledCatalogSnapshot } from "./installed-catalog.js";
import type { ProductSettingsLoadResult } from "./product-settings.js";
import type { ProductState, ProductStateStore } from "./product-state.js";
import type { ProductTrayController } from "./product-tray.js";
import type { ModelIdentity } from "../types.js";

export interface ProductApplicationSettings {
  load(signal?: AbortSignal): Promise<ProductSettingsLoadResult>;
}

export interface ProductApplicationCatalog {
  scan(signal?: AbortSignal): Promise<InstalledCatalogSnapshot>;
}

export interface ProductApplicationHost {
  onSecondInstance(listener: () => void): () => void;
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
  restoreLastActiveModel(identity: ModelIdentity): Promise<{ accepted: boolean }>;
  exitDesktop(): Promise<void>;
}

export class ProductApplication {
  #started = false;
  #disposed = false;
  #exitPromise: Promise<void> | undefined;
  #disposeIpc: (() => void) | undefined;
  #disposeSecondInstance: (() => void) | undefined;
  #startup: AbortController | undefined;

  constructor(private readonly options: ProductApplicationOptions) {}

  async start(): Promise<void> {
    if (this.#started) return;
    if (this.#disposed) throw new Error("Product application is disposed");
    this.#started = true;
    const startup = new AbortController();
    this.#startup = startup;
    this.#disposeIpc = this.options.installIpc();
    this.#disposeSecondInstance = this.options.host.onSecondInstance(() => {
      void this.openManagement();
    });
    this.options.tray.start();
    try {
      const loaded = await this.options.settings.load(startup.signal);
      if (this.#startupStopped(startup)) return;
      this.options.state.update((current) => updateApp(current, {
        settingsStatus: loaded.status === "missing"
          ? "MISSING"
          : loaded.status === "valid" ? "VALID" : "CORRUPT",
      }));
      if (loaded.status === "corrupt") this.options.host.reportError(loaded.error);
      const catalog = await this.options.catalog.scan(startup.signal);
      if (this.#startupStopped(startup)) return;
      this.options.state.update((current) => updateCatalog(current, {
        status: "READY",
        entries: catalog.entries,
        scanErrors: catalog.scanErrors,
      }));
      const lastActiveModel = loaded.settings.lastActiveModel;
      if (lastActiveModel) {
        const restored = await this.options.restoreLastActiveModel(lastActiveModel);
        if (this.#startupStopped(startup)) return;
        if (!restored.accepted) await this.openManagement();
      } else {
        await this.openManagement();
      }
    } catch (error) {
      if (this.#startupStopped(startup) || isAbortError(error)) return;
      this.options.host.reportError(error);
      this.options.state.update((current) => updateCatalog(updateApp(current, {
        phase: "DEGRADED",
      }), {
        status: "ERROR",
        entries: [],
        scanErrors: ["无法扫描已安装角色"],
      }));
      await this.openManagement();
    }
    if (this.#startupStopped(startup)) return;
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
    this.#startup?.abort(new DOMException(
      "Product startup was cancelled because the application is exiting",
      "AbortError",
    ));
    this.#startup = undefined;
    this.#disposeSecondInstance?.();
    this.#disposeSecondInstance = undefined;
    this.#disposeIpc?.();
    this.#disposeIpc = undefined;
    this.options.managementWindow.dispose();
    this.options.tray.dispose();
  }

  async #exit(): Promise<void> {
    this.options.state.update((current) => updateApp(current, { phase: "EXITING" }));
    this.#startup?.abort(new DOMException(
      "Product recovery was cancelled because the application is exiting",
      "AbortError",
    ));
    this.dispose();
    await this.options.exitDesktop();
  }

  #startupStopped(startup: AbortController): boolean {
    return this.#disposed || this.#exitPromise !== undefined || startup.signal.aborted;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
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
