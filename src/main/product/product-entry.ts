import {
  app,
  ipcMain,
  Menu,
  Tray,
  type MenuItemConstructorOptions,
} from "electron";
import { join } from "node:path";
import { APP_ICON_PATH } from "../app-icons.js";
import { PrtsOperatorSearch } from "../prts-operator-search.js";
import { fetchPrts } from "../fetcher.js";
import { createBackgroundAssetValidator } from "../asset-validation/electron-validator.js";
import { startProductVoice, type DesktopVoiceEvent } from "../voice/product-voice.js";
import { schedulerModeFromEnvironment } from "../scheduler-mode.js";
import type { DownloadOptions } from "../fetcher.js";
import type { DesktopSessionReplacementHost } from "../desktop-switch.js";
import { InstalledCatalog } from "./installed-catalog.js";
import { ManagementWindowController, type ManagementWindowHandle } from "./management-window.js";
import { ProductApplication } from "./product-application.js";
import { installProductIpc } from "./product-ipc.js";
import { loadManagementPreview } from "./management-preview.js";
import { ManagementPortraitStore } from "./management-portrait.js";
import { OperatorAppearanceStore } from "./operator-appearance.js";
import { PortraitLayoutStore } from "./portrait-layout-store.js";
import type { PrtsCharacterPageLoader } from "../prts-character-resolver.js";
import { productPathsFromUserData } from "./product-paths.js";
import { ProductSettingsStore } from "./product-settings.js";
import { createNativeManagementWindow } from "./native-management-window.js";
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
  loadCharacterPage?: PrtsCharacterPageLoader;
  projectRoot: string;
  characterPackagesRoot?: string;
  desktopFactory: DesktopSessionCoordinatorFactory;
  hostLifecycle: DesktopSessionReplacementHost;
  requestDesktopExit(): Promise<void>;
  setSessionExitStop(stop: () => void): void;
  setExitRequest(request: () => void): void;
  setRecoveryRequest(request: () => Promise<{ accepted: boolean; reason?: string }>): void;
  setDesktopMenu(controller: ProductDesktopMenuController): void;
  setVoiceEvents?(listener: (event: DesktopVoiceEvent) => void): void;
  setVoicePlayback?(active: boolean): Promise<void>;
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
  const portraits = new ManagementPortraitStore(join(paths.userDataRoot, "portraits"), options.loadCharacterPage);
  const appearances = new OperatorAppearanceStore(join(paths.userDataRoot, "appearances"), options.loadCharacterPage, join(paths.userDataRoot, "portraits"));
  const portraitLayouts = new PortraitLayoutStore(join(paths.userDataRoot, "portrait-layouts.json"));
  const validator = createBackgroundAssetValidator();
  const generationStore = new GenerationStore({
    characterPackagesRoot: paths.characterPackagesRoot,
    inspectPackage: validator.inspectPackage,
  });
  const catalog = new InstalledCatalog({
    characterPackagesRoot: paths.characterPackagesRoot,
    generationStore,
    inspectPackage: validator.inspectPackage,
    inspectRuntime: validator.inspectRuntime,
  });
  const names = new PrtsOperatorSearch({
    cacheFile: join(paths.userDataRoot, "operator-name-index.json"),
    loadPage: options.loadCharacterPage ?? (async (url, signal) => {
      const response = await fetchPrts(url, signal);
      return { html: await response.text(), finalUrl: response.url || url };
    }),
  });
  const search = new ProductSearchController({
    state,
    resolver: options.createCharacterResolver(paths.characterPackagesRoot),
    findCandidates: (query, signal) => names.find(query, signal),
    reportError: (error) => console.error("[product] PRTS search failed", error),
  });
  const generationInstaller = new ProductGenerationInstaller({
    preparePortrait: (selection, signal) => appearances.prepare(selection.resolved.name, selection.modelIdentity.characterId, signal, selection.model.skinName),
    state,
    store: generationStore,
    catalog,
    downloadOptions: { inspectRuntime: validator.inspectRuntime,
      ...(options.acceptanceDownloadFetch ? { fetchResponse: options.acceptanceDownloadFetch } : {}) },
  });
  const characterInstall = new CharacterInstallCoordinator({
    installVoice: (selection, signal, installedSkins) => voice.installCharacter(selection.characterId, selection.characterName, signal, installedSkins),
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
    createWindow: () => createManagementWindow(options.projectRoot, settings, () => voice?.managementHidden()),
    onOpenChanged: (open) => {
      state.update((current) => updateManagementOpen(current, open));
    },
    reportError: (error) => console.error("[product] management window failed", error),
  });
  const voice = await startProductVoice({ projectRoot: options.projectRoot, userData: paths.userDataRoot, state, managementSender: () => managementWindow.sender,
    ...(options.setVoicePlayback ? { setVoicePlayback: options.setVoicePlayback } : {}) });
  options.setVoiceEvents?.(event => voice.desktopEvent(event));
  let productApplication: ProductApplication | undefined;
  const tray = new ProductTrayController(
    () => createProductTrayHandle(),
    () => productApplication?.openManagement(),
    () => productApplication?.requestExit(),
  );
  const voiceControls = () => ({
    enabled: voice.service.snapshot().settings.enabled,
    playing: voice.service.playing !== null,
    toggle: () => { void voice.service.updatePreferences({ enabled: !voice.service.snapshot().settings.enabled }).catch(error => { tray.setVoiceControls(voiceControls()); console.warn("[voice] settings not saved", error); }); },
    stop: () => voice.service.stop(),
  });
  voice.service.subscribe(() => tray.setVoiceControls(voiceControls()));
  tray.setVoiceControls(voiceControls());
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
      preview: (identity) => loadManagementPreview(catalog, identity),
      selectPortrait:async(identity,key)=>{
        const entry=state.snapshot().catalog.entries.find(e=>e.launchable&&e.identity?.characterId===identity.characterId&&e.identity.skinId===identity.skinId&&e.identity.modelId===identity.modelId);
        if(!entry)throw new Error("Portrait identity unavailable");
        await appearances.select(entry.characterName,identity.characterId,entry.skinName,key);
      },
      portrait: async (identity, portraitKey) => {
        const entry=state.snapshot().catalog.entries.find(e=>e.launchable&&e.identity?.characterId===identity.characterId&&e.identity.skinId===identity.skinId&&e.identity.modelId===identity.modelId);
        if(!entry)throw new Error("Portrait identity unavailable");
        return appearances.image(entry.characterName, identity.characterId, entry.skinName, portraitKey);
      },
      operatorInfo: async identity => {
        const entry = state.snapshot().catalog.entries.find(e => e.launchable && e.identity?.characterId === identity.characterId && e.identity.skinId === identity.skinId && e.identity.modelId === identity.modelId);
        if (!entry) throw new Error("Operator identity unavailable");
        return appearances.info(entry.characterName, identity.characterId, entry.skinName);
      },
      operatorName: async(identity)=>{
        const entry=state.snapshot().catalog.entries.find(candidate=>candidate.launchable&&candidate.identity?.characterId===identity.characterId&&candidate.identity.skinId===identity.skinId&&candidate.identity.modelId===identity.modelId);
        if(!entry)throw new Error('Operator identity unavailable');
        return portraits.operatorName(entry.characterName,identity.characterId);
      },
      portraitLayout: async (identity, layout, portraitKey) => {
        const entry=state.snapshot().catalog.entries.find(entry=>entry.launchable && entry.identity?.characterId===identity.characterId && entry.identity.skinId===identity.skinId && entry.identity.modelId===identity.modelId);
        if(!entry) throw new Error("Portrait identity unavailable");
        if (portraitKey) {
          const info = await appearances.info(entry.characterName, identity.characterId, entry.skinName);
          if (!info.portraits.some(p => p.key === portraitKey && p.skinName === entry.skinName)) throw new Error("Invalid portrait selection");
        }
        if(layout) await portraitLayouts.save(identity,layout,portraitKey);
        return portraitLayouts.getSaved(identity,portraitKey);
      },
      requestExit: () => productApplication?.requestExit(),
      minimize: () => managementWindow.minimize(),
      closeManagement: () => managementWindow.close(),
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
      chooseSearchResult: (requestId, searchId, name) => search.choose(requestId, searchId, name),
      cancelSearch: (requestId) => search.cancel(requestId),
      installCharacter: (requestId, searchId) => characterInstall.start(requestId, searchId),
      cancelInstall: (jobId) => characterInstall.cancel(jobId),
    }),
    restoreLastActiveModel: (identity) => session.activate(identity),
    exitDesktop: async () => {
      await voice.dispose();
      search.dispose();
      await characterInstall.dispose();
      validator.dispose();
      await settings.flush();
      await portraitLayouts.flush();
      await options.requestDesktopExit();
    },
  });
  const activeApplication = productApplication;
  options.setDesktopMenu(new ProductDesktopMenuController({
    voice: voiceControls,
    state,
    openManagement: () => activeApplication.openManagement(),
    activate: (identity) => session.activate(identity),
    reportError: (error) => console.error("[product] desktop menu failed", error),
  }));
  options.setExitRequest(() => { void activeApplication.requestExit(); });
  options.setSessionExitStop(() => session.beginExit());
  options.setRecoveryRequest(() => session.rebuildCurrent());
  app.once("will-quit", () => {
    validator.dispose();
    search.dispose();
    void characterInstall.dispose();
    activeApplication.dispose();
  });
  await activeApplication.start();
  console.log(`[product] ready; settings=${paths.settingsFile}; packages=${paths.characterPackagesRoot}; scheduler=${state.snapshot().scheduler}`);
  return activeApplication;
}

async function createManagementWindow(projectRoot: string, settings: ProductSettingsStore, onHidden?: () => void): Promise<ManagementWindowHandle> {
  const renderer = join(projectRoot, "dist", "renderer", "management.html");
  const win = await createNativeManagementWindow(projectRoot, settings);
  win.on("minimize", () => onHidden?.());
  win.on("closed", () => onHidden?.());
  return {
    sender: win.webContents,
    load: () => win.loadFile(renderer),
    once: (event, listener) => win.once(event, listener),
    isDestroyed: () => win.isDestroyed(),
    show: () => { if(win.isMinimized())win.restore();win.show(); },
    minimize: () => win.minimize(),
    focus: () => win.focus(),
    close: () => win.close(),
    destroy: () => win.destroy(),
  };
}

function createProductTrayHandle(): ProductTrayHandle {
  const tray = new Tray(APP_ICON_PATH);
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
    ...(item.type === undefined ? {} : { type: item.type }),
    ...(item.checked === undefined ? {} : { checked: item.checked }),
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
