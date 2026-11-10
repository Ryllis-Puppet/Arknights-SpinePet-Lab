import type { SchedulerMode } from "../scheduler-mode.js";
import type { ModelIdentity, ModelKind } from "../types.js";
import type { InstalledCatalogEntrySummary } from "./installed-catalog.js";

export type ProductAppPhase = "BOOTING" | "READY" | "DEGRADED" | "EXITING";

export type ProductSessionPhase =
  | "NONE"
  | "ACTIVATING"
  | "ACTIVE"
  | "SWITCH_PREPARING"
  | "SWITCH_ACTIVATING"
  | "ROLLING_BACK"
  | "ERROR"
  | "DEGRADED";

export interface ProductSessionSelection {
  identity: ModelIdentity;
  characterName: string;
  skinName: string;
  modelType: ModelKind;
}

export interface ProductSessionError {
  code: "ACTIVATION_FAILED" | "SWITCH_FAILED" | "ROLLBACK_FAILED" | "SETTINGS_WRITE_FAILED";
  message: string;
}

export type ProductSettingsStatus = "LOADING" | "MISSING" | "VALID" | "CORRUPT";
export type ProductCatalogStatus = "LOADING" | "READY" | "ERROR";
export type ProductSearchPhase =
  | "IDLE"
  | "MATCHES"
  | "SEARCHING"
  | "SUCCEEDED"
  | "NOT_FOUND"
  | "FAILED"
  | "CANCELLED";

export type ProductSearchInstallation = "VALID" | "INVALID" | "NOT_INSTALLED";

export interface ProductSearchModel {
  identity: ModelIdentity;
  modelType: ModelKind;
  installation: ProductSearchInstallation;
  capabilitySummary: string[];
}

export interface ProductSearchSkin {
  skinId: string;
  skinName: string;
  availability: "AVAILABLE" | "UNAVAILABLE";
  models: ProductSearchModel[];
}

export interface ProductSearchResult {
  characterId: string;
  characterName: string;
  skins: ProductSearchSkin[];
}

export interface ProductSearchState {
  phase: ProductSearchPhase;
  requestId: string | null;
  query: string;
  searchId: string | null;
  result: ProductSearchResult | null;
  candidates?: string[];
  error: { code: "NOT_FOUND" | "FAILED"; message: string } | null;
}

export type ProductDownloadPhase =
  | "IDLE"
  | "QUEUED"
  | "DOWNLOADING"
  | "VERIFYING"
  | "COMMITTING"
  | "INSTALLED"
  | "FAILED"
  | "CANCELLED";

export interface ProductDownloadState {
  phase: ProductDownloadPhase;
  requestId: string | null;
  jobId: string | null;
  searchId: string | null;
  identity: ModelIdentity | null;
  filesCompleted: number;
  filesTotal: number;
  bytesReceived: number;
  bytesTotal: number | null;
  error: { code: "FAILED"; message: string } | null;
  canCancel: boolean;
}

export type ProductCharacterInstallPhase = ProductDownloadPhase | "PARTIAL";
export type ProductCharacterInstallItemStatus =
  | "PENDING"
  | "ALREADY_INSTALLED"
  | "DOWNLOADING"
  | "VERIFYING"
  | "COMMITTING"
  | "INSTALLED"
  | "FAILED"
  | "CANCELLED";

export interface ProductCharacterInstallItem {
  identity: ModelIdentity;
  skinName: string;
  status: ProductCharacterInstallItemStatus;
  error: string | null;
}

export interface ProductCharacterInstallState {
  voiceStatus?: "DOWNLOADING" | "READY" | "PARTIAL" | "FAILED" | "CANCELLED";
  phase: ProductCharacterInstallPhase;
  requestId: string | null;
  jobId: string | null;
  searchId: string | null;
  characterId: string | null;
  characterName: string;
  modelsTotal: number;
  installedCount: number;
  completedCount: number;
  failedCount: number;
  currentIdentity: ModelIdentity | null;
  currentSkinName: string | null;
  filesCompleted: number;
  filesTotal: number;
  bytesReceived: number;
  bytesTotal: number | null;
  error: { code: "FAILED"; message: string } | null;
  canCancel: boolean;
  currentCanCancel: boolean;
  items: ProductCharacterInstallItem[];
}

export interface ProductState {
  app: {
    phase: ProductAppPhase;
    managementWindowOpen: boolean;
    settingsStatus: ProductSettingsStatus;
  };
  session: {
    phase: ProductSessionPhase;
    active: ProductSessionSelection | null;
    target: ModelIdentity | null;
    error: ProductSessionError | null;
  };
  catalog: {
    status: ProductCatalogStatus;
    entries: InstalledCatalogEntrySummary[];
    scanErrors: string[];
  };
  search: ProductSearchState;
  download: ProductDownloadState;
  characterInstall: ProductCharacterInstallState;
  scheduler: SchedulerMode;
}

export interface ProductSnapshot extends ProductState {
  revision: number;
}

export type ProductStateListener = (snapshot: ProductSnapshot) => void;

export class ProductStateStore {
  #state: ProductState;
  #revision = 0;
  readonly #listeners = new Set<ProductStateListener>();

  constructor(scheduler: SchedulerMode) {
    this.#state = {
      app: {
        phase: "BOOTING",
        managementWindowOpen: false,
        settingsStatus: "LOADING",
      },
      session: { phase: "NONE", active: null, target: null, error: null },
      catalog: { status: "LOADING", entries: [], scanErrors: [] },
      search: idleSearchState(),
      download: idleDownloadState(),
      characterInstall: idleCharacterInstallState(),
      scheduler,
    };
  }

  snapshot(): ProductSnapshot {
    return cloneSnapshot(this.#state, this.#revision);
  }

  update(change: (current: Readonly<ProductState>) => ProductState): ProductSnapshot {
    const next = change(cloneState(this.#state));
    if (sameState(this.#state, next)) return this.snapshot();
    this.#state = cloneState(next);
    this.#revision += 1;
    const snapshot = this.snapshot();
    for (const listener of [...this.#listeners]) listener(snapshot);
    return snapshot;
  }

  subscribe(listener: ProductStateListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

function cloneState(state: ProductState): ProductState {
  return {
    app: { ...state.app },
    session: {
      ...state.session,
      active: state.session.active
        ? { ...state.session.active, identity: { ...state.session.active.identity } }
        : null,
      target: state.session.target ? { ...state.session.target } : null,
      error: state.session.error ? { ...state.session.error } : null,
    },
    catalog: {
      status: state.catalog.status,
      entries: state.catalog.entries.map((entry) => ({
        ...entry,
        identity: entry.identity ? { ...entry.identity } : null,
        errors: [...entry.errors],
      })),
      scanErrors: [...state.catalog.scanErrors],
    },
    search: cloneSearchState(state.search),
    download: {
      ...state.download,
      identity: state.download.identity ? { ...state.download.identity } : null,
      error: state.download.error ? { ...state.download.error } : null,
    },
    characterInstall: {
      ...state.characterInstall,
      currentIdentity: state.characterInstall.currentIdentity
        ? { ...state.characterInstall.currentIdentity }
        : null,
      error: state.characterInstall.error ? { ...state.characterInstall.error } : null,
      items: state.characterInstall.items.map((item) => ({
        ...item,
        identity: { ...item.identity },
      })),
    },
    scheduler: state.scheduler,
  };
}

function cloneSnapshot(state: ProductState, revision: number): ProductSnapshot {
  return { revision, ...cloneState(state) };
}

function sameState(left: ProductState, right: ProductState): boolean {
  return left.app.phase === right.app.phase
    && left.app.managementWindowOpen === right.app.managementWindowOpen
    && left.app.settingsStatus === right.app.settingsStatus
    && JSON.stringify(left.session) === JSON.stringify(right.session)
    && JSON.stringify(left.catalog) === JSON.stringify(right.catalog)
    && JSON.stringify(left.search) === JSON.stringify(right.search)
    && JSON.stringify(left.download) === JSON.stringify(right.download)
    && JSON.stringify(left.characterInstall) === JSON.stringify(right.characterInstall)
    && left.scheduler === right.scheduler;
}

function idleSearchState(): ProductSearchState {
  return {
    phase: "IDLE",
    requestId: null,
    query: "",
    searchId: null,
    result: null,
    error: null,
  };
}

function idleDownloadState(): ProductDownloadState {
  return {
    phase: "IDLE",
    requestId: null,
    jobId: null,
    searchId: null,
    identity: null,
    filesCompleted: 0,
    filesTotal: 0,
    bytesReceived: 0,
    bytesTotal: null,
    error: null,
    canCancel: false,
  };
}

function idleCharacterInstallState(): ProductCharacterInstallState {
  return {
    phase: "IDLE",
    requestId: null,
    jobId: null,
    searchId: null,
    characterId: null,
    characterName: "",
    modelsTotal: 0,
    installedCount: 0,
    completedCount: 0,
    failedCount: 0,
    currentIdentity: null,
    currentSkinName: null,
    filesCompleted: 0,
    filesTotal: 0,
    bytesReceived: 0,
    bytesTotal: null,
    error: null,
    canCancel: false,
    currentCanCancel: false,
    items: [],
  };
}

function cloneSearchState(search: ProductSearchState): ProductSearchState {
  return {
    ...search,
    ...(search.candidates ? { candidates: [...search.candidates] } : {}),
    result: search.result ? {
      ...search.result,
      skins: search.result.skins.map((skin) => ({
        ...skin,
        models: skin.models.map((model) => ({
          ...model,
          identity: { ...model.identity },
          capabilitySummary: [...model.capabilitySummary],
        })),
      })),
    } : null,
    error: search.error ? { ...search.error } : null,
  };
}
