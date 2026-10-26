import type { SchedulerMode } from "../scheduler-mode.js";
import type { InstalledCatalogEntrySummary } from "./installed-catalog.js";

export type ProductAppPhase = "BOOTING" | "READY" | "DEGRADED" | "EXITING";

export type ProductSessionPhase =
  | "NONE"
  | "ACTIVATING"
  | "ACTIVE"
  | "SWITCH_PREPARING"
  | "SWITCH_ACTIVATING"
  | "ROLLING_BACK"
  | "ERROR";

export type ProductSettingsStatus = "LOADING" | "MISSING" | "VALID" | "CORRUPT";
export type ProductCatalogStatus = "LOADING" | "READY" | "ERROR";

export interface ProductState {
  app: {
    phase: ProductAppPhase;
    managementWindowOpen: boolean;
    settingsStatus: ProductSettingsStatus;
  };
  session: {
    phase: ProductSessionPhase;
  };
  catalog: {
    status: ProductCatalogStatus;
    entries: InstalledCatalogEntrySummary[];
    scanErrors: string[];
  };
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
      session: { phase: "NONE" },
      catalog: { status: "LOADING", entries: [], scanErrors: [] },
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
    session: { ...state.session },
    catalog: {
      status: state.catalog.status,
      entries: state.catalog.entries.map((entry) => ({
        ...entry,
        identity: entry.identity ? { ...entry.identity } : null,
        errors: [...entry.errors],
      })),
      scanErrors: [...state.catalog.scanErrors],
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
    && left.session.phase === right.session.phase
    && JSON.stringify(left.catalog) === JSON.stringify(right.catalog)
    && left.scheduler === right.scheduler;
}
