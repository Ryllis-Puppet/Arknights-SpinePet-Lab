import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  Tray,
  type MenuItemConstructorOptions,
} from "electron";
import { join } from "node:path";
import { schedulerModeFromEnvironment } from "../scheduler-mode.js";
import type { DownloadOptions } from "../fetcher.js";
import type { DesktopSessionReplacementHost } from "../desktop-switch.js";
import { InstalledCatalog } from "./installed-catalog.js";
import { ManagementWindowController, type ManagementWindowHandle } from "./management-window.js";
import { ProductApplication } from "./product-application.js";
import { installProductIpc } from "./product-ipc.js";
import { productPathsFromUserData } from "./product-paths.js";
import { ProductSettingsStore } from "./product-settings.js";
import { ProductStateStore, type ProductState } from "./product-state.js";
import { CharacterInstallCoordinator } from "./character-install-coordinator.js";
import { GenerationStore } from "./generation-store.js";
import { ProductGenerationInstaller } from "./product-generation-installer.js";
import { isProductModel } from "./product-model-policy.js";
import {
  DesktopSessionCoordinator,
  type DesktopSessionCoordinatorFactory,
} from "./desktop-session-coordinator.js";
import { ProductDesktopMenuController } from "./product-desktop-menu.js";
import {
  ProductTrayController,
  type ProductTrayHandle,
  type ProductTrayMenuItem,
} from "./product-tray.js";
import {
  ProductSearchController,
  type ProductCharacterResolver,
} from "./product-search-controller.js";

export interface ProductModeOptions {
  projectRoot: string;
  characterPackagesRoot?: string;
  desktopFactory: DesktopSessionCoordinatorFactory;
  hostLifecycle: DesktopSessionReplacementHost;
  requestDesktopExit(): Promise<void>;
  setSessionExitStop(stop: () => void): void;
  setExitRequest(request: () => void): void;
  setRecoveryRequest(request: () => Promise<{ accepted: boolean; reason?: string }>): void;
  setDesktopMenu(controller: ProductDesktopMenuController): void;
  createCharacterResolver(characterPackagesRoot: string): ProductCharacterResolver;
  acceptanceActivationFaultAtCreate?: number;
  acceptanceDownloadFetch?: DownloadOptions["fetchResponse"];
}

export async function startProductMode(options: ProductModeOptions): Promise<ProductApplication> {
  const paths = productPathsFromUserData(
    app.getPath("userData"),
    options.characterPackagesRoot
      ? { characterPackagesRoot: options.characterPackagesRoot }
      : {},
  );
  const state = new ProductStateStore(schedulerModeFromEnvironment(process.env));
  const settings = new ProductSettingsStore(paths);
  const generationStore = new GenerationStore({
    characterPackagesRoot: paths.characterPackagesRoot,
  });
  const catalog = new InstalledCatalog({
    characterPackagesRoot: paths.characterPackagesRoot,
    generationStore,
  });
  const search = new ProductSearchController({
    state,
    resolver: options.createCharacterResolver(paths.characterPackagesRoot),
    reportError: (error) => console.error("[product] PRTS search failed", error),
  });
  const generationInstaller = new ProductGenerationInstaller({
    state,
    store: generationStore,
    catalog,
    ...(options.acceptanceDownloadFetch
      ? { downloadOptions: { fetchResponse: options.acceptanceDownloadFetch } }
      : {}),
  });
  const characterInstall = new CharacterInstallCoordinator({
    state,
    resolveCharacter: (searchId) => search.trustedCharacterSelection(searchId),
    install: generationInstaller.install,
    reportError: (error) => console.error("[product] character install failed", error),
  });
  let activationCreateCount = 0;
  const desktopFactory: DesktopSessionCoordinatorFactory = {
    create: (prepared) => {
      activationCreateCount += 1;
      if (activationCreateCount === options.acceptanceActivationFaultAtCreate) {
        return Promise.reject(new Error(
          `[acceptance fault] production activation create #${activationCreateCount}`,
        ));
      }
      return options.desktopFactory.create(prepared);
    },
  };
  const session = new DesktopSessionCoordinator({
    state,
    catalog,
    factory: desktopFactory,
    hostLifecycle: options.hostLifecycle,
    persistence: settings,
    reportError: (error) => console.error("[product] desktop session failed", error),
  });
  const managementWindow = new ManagementWindowController({
    createWindow: () => createManagementWindow(options.projectRoot),
    onOpenChanged: (open) => {
      state.update((current) => updateManagementOpen(current, open));
    },
    reportError: (error) => console.error("[product] management window failed", error),
  });
  let productApplication: ProductApplication | undefined;
  const tray = new ProductTrayController(
    () => createProductTrayHandle(options.projectRoot),
    () => productApplication?.openManagement(),
    () => productApplication?.requestExit(),
  );
  productApplication = new ProductApplication({
    state,
    catalog,
    settings,
    managementWindow,
    tray,
    host: {
      onSecondInstance: (listener) => {
        app.on("second-instance", listener);
        return () => app.removeListener("second-instance", listener);
      },
      reportError: (error) => console.error("[product]", error),
    },
    installIpc: () => installProductIpc({
      ipcMain: {
        handle: (channel, handler) => {
          ipcMain.handle(channel, (event, payload?: unknown) => (
            handler({ sender: event.sender }, payload)
          ));
        },
        removeHandler: (channel) => ipcMain.removeHandler(channel),
      },
      state,
      getAuthorizedSender: () => managementWindow.sender,
      requestExit: () => productApplication?.requestExit(),
      activate: (identity) => {
        const entry = state.snapshot().catalog.entries.find((candidate) => (
          candidate.identity?.characterId === identity.characterId
          && candidate.identity.skinId === identity.skinId
          && candidate.identity.modelId === identity.modelId
        ));
        if (!entry || !isProductModel(entry)) {
          return { accepted: false, reason: "unsupported-product-model" };
        }
        return session.activate(identity);
      },
      search: (requestId, name) => search.search(requestId, name),
      cancelSearch: (requestId) => search.cancel(requestId),
      installCharacter: (requestId, searchId) => characterInstall.start(requestId, searchId),
      cancelInstall: (jobId) => characterInstall.cancel(jobId),
    }),
    restoreLastActiveModel: (identity) => session.activate(identity),
    exitDesktop: async () => {
      search.dispose();
      await characterInstall.dispose();
      await options.requestDesktopExit();
    },
  });
  const activeApplication = productApplication;
  options.setDesktopMenu(new ProductDesktopMenuController({
    state,
    openManagement: () => activeApplication.openManagement(),
    activate: (identity) => session.activate(identity),
    reportError: (error) => console.error("[product] desktop menu failed", error),
  }));
  options.setExitRequest(() => { void activeApplication.requestExit(); });
  options.setSessionExitStop(() => session.beginExit());
  options.setRecoveryRequest(() => session.rebuildCurrent());
  app.once("will-quit", () => {
    search.dispose();
    void characterInstall.dispose();
    activeApplication.dispose();
  });
  await activeApplication.start();
  console.log(`[product] ready; settings=${paths.settingsFile}; packages=${paths.characterPackagesRoot}; scheduler=${state.snapshot().scheduler}`);
  return activeApplication;
}

function createManagementWindow(projectRoot: string): ManagementWindowHandle {
  const preload = join(projectRoot, "dist", "renderer", "management-preload.cjs");
  const renderer = join(projectRoot, "dist", "renderer", "management.html");
  const win = new BrowserWindow({
    width: 900,
    height: 640,
    minWidth: 720,
    minHeight: 520,
    useContentSize: true,
    show: false,
    title: "SpinePet 管理中心",
    backgroundColor: "#f4f6f8",
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  return {
    sender: win.webContents,
    load: () => win.loadFile(renderer),
    once: (event, listener) => win.once(event, listener),
    isDestroyed: () => win.isDestroyed(),
    show: () => win.show(),
    focus: () => win.focus(),
    close: () => win.close(),
    destroy: () => win.destroy(),
  };
}

function createProductTrayHandle(projectRoot: string): ProductTrayHandle {
  const icon = nativeImage.createFromPath(
    join(projectRoot, "assets", "app", "spinepet-tray.png"),
  ).resize({ width: 32 });
  if (icon.isEmpty()) throw new Error("Unable to create SpinePet tray icon");
  const tray = new Tray(icon);
  return {
    setToolTip: (value) => tray.setToolTip(value),
    setMenu: (items) => tray.setContextMenu(Menu.buildFromTemplate(items.map(toElectronMenuItem))),
    onClick: (listener) => tray.on("click", listener),
    destroy: () => tray.destroy(),
  };
}

function toElectronMenuItem(item: ProductTrayMenuItem): MenuItemConstructorOptions {
  if (item.type === "separator") return { type: "separator" };
  return {
    ...(item.label === undefined ? {} : { label: item.label }),
    ...(item.enabled === undefined ? {} : { enabled: item.enabled }),
    ...(item.click === undefined ? {} : { click: () => item.click?.() }),
  };
}

function updateManagementOpen(current: Readonly<ProductState>, open: boolean): ProductState {
  return {
    ...current,
    app: { ...current.app, managementWindowOpen: open },
    session: { ...current.session },
  };
}
