import type { PreparedDesktopModel } from "../prepared-desktop-model.js";
import type {
  DesktopSessionReplacementHost,
  ModelSwitchResult,
  SwitchableDesktopSession,
} from "../desktop-switch.js";
import {
  DesktopModelSwitchTransaction,
  sameModelIdentity,
} from "../desktop-switch.js";
import type { ModelIdentity } from "../types.js";
import type {
  ProductSessionSelection,
  ProductState,
  ProductStateStore,
} from "./product-state.js";

export interface DesktopSessionCoordinatorCatalog {
  prepareInstalled(identity: ModelIdentity, signal?: AbortSignal): Promise<PreparedDesktopModel>;
}

export interface DesktopSessionCoordinatorFactory {
  create(prepared: PreparedDesktopModel): Promise<SwitchableDesktopSession<PreparedDesktopModel>>;
}

export interface DesktopSessionCoordinatorPersistence {
  saveLastActiveModel(identity: ModelIdentity): Promise<void>;
}

export type SessionCommandResult =
  | { accepted: true; outcome: "activated" | "switched" }
  | { accepted: false; reason: Extract<ModelSwitchResult, { switched: false }>["reason"] };

export interface DesktopSessionCoordinatorOptions {
  state: ProductStateStore;
  catalog: DesktopSessionCoordinatorCatalog;
  factory: DesktopSessionCoordinatorFactory;
  hostLifecycle?: DesktopSessionReplacementHost;
  persistence?: DesktopSessionCoordinatorPersistence;
  reportError?(error: unknown): void;
}

export class DesktopSessionCoordinator {
  #current: SwitchableDesktopSession<PreparedDesktopModel> | undefined;
  #transaction: DesktopModelSwitchTransaction<PreparedDesktopModel> | undefined;
  #activation: AbortController | undefined;
  #switching = false;
  #switchTarget: ModelIdentity | undefined;
  #degraded = false;
  #disposed = false;
  #commandRevision = 0;

  constructor(private readonly options: DesktopSessionCoordinatorOptions) {}

  get current(): SwitchableDesktopSession<PreparedDesktopModel> | undefined {
    if (this.#degraded) return undefined;
    return this.#transaction?.current ?? this.#current;
  }

  async activate(identity: ModelIdentity): Promise<SessionCommandResult> {
    if (this.#disposed) return { accepted: false, reason: "exiting" };
    if (this.#activation || this.#switching) return { accepted: false, reason: "busy" };
    if (this.current) return this.#switch(identity, false);
    const commandRevision = ++this.#commandRevision;
    const controller = new AbortController();
    this.#activation = controller;
    this.options.state.update((current) => updateSession(current, {
      phase: "ACTIVATING",
      active: null,
      target: { ...identity },
      error: null,
    }));
    try {
      const prepared = await this.options.catalog.prepareInstalled(identity, controller.signal);
      if (this.#stale(commandRevision)) return { accepted: false, reason: "exiting" };
      const runtime = await this.options.factory.create(prepared);
      if (runtime.closed) throw new Error("Desktop window closed during activation");
      if (this.#stale(commandRevision)) {
        runtime.dispose();
        return { accepted: false, reason: "exiting" };
      }
      this.#current = runtime;
      this.#watchRuntime(runtime);
      this.#transaction = this.#createTransaction(runtime);
      this.#degraded = false;
      this.options.state.update((current) => updateSession(current, {
        phase: "ACTIVE",
        active: selectionFrom(prepared),
        target: null,
        error: null,
      }));
      await this.#persistLastActiveModel(prepared.request);
      return { accepted: true, outcome: "activated" };
    } catch (error) {
      if (this.#stale(commandRevision) || controller.signal.aborted) {
        return { accepted: false, reason: "exiting" };
      }
      this.options.reportError?.(error);
      this.options.state.update((current) => updateSession(current, {
        phase: "ERROR",
        active: null,
        target: null,
        error: { code: "ACTIVATION_FAILED", message: errorMessage(error) },
      }));
      return { accepted: false, reason: "activation-failed" };
    } finally {
      if (this.#activation === controller) this.#activation = undefined;
    }
  }

  dispose(): void {
    const current = this.current;
    this.beginExit();
    current?.dispose();
    this.#transaction = undefined;
    this.#current = undefined;
  }

  beginExit(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#commandRevision += 1;
    this.#activation?.abort(new DOMException(
      "Desktop activation was cancelled because the application is exiting",
      "AbortError",
    ));
    this.#activation = undefined;
    this.#transaction?.stop();
  }

  rebuildCurrent(): Promise<SessionCommandResult> {
    const current = this.current;
    if (!current) return Promise.resolve({ accepted: false, reason: "busy" });
    return this.#switch(current.prepared.request, true);
  }

  async #switch(identity: ModelIdentity, force: boolean): Promise<SessionCommandResult> {
    const transaction = this.#transaction;
    const previous = this.current;
    if (!transaction || !previous) return { accepted: false, reason: "busy" };
    if (!force && sameModelIdentity(previous.prepared.request, identity)) {
      return { accepted: true, outcome: "switched" };
    }
    this.#switching = true;
    this.#switchTarget = { ...identity };
    this.options.state.update((current) => updateSession(current, {
      ...current.session,
      phase: "SWITCH_PREPARING",
      target: { ...identity },
      error: null,
    }));
    try {
      const result = await transaction.switch({
        ...identity,
        characterName: "",
        skinName: "",
        modelType: "",
      });
      if (this.#disposed || (!result.switched && result.reason === "exiting")) {
        return { accepted: false, reason: "exiting" };
      }
      if (result.switched) {
        this.#current = transaction.current;
        this.options.state.update((current) => updateSession(current, {
          phase: "ACTIVE",
          active: selectionFrom(transaction.current.prepared),
          target: null,
          error: null,
        }));
        await this.#persistLastActiveModel(transaction.current.prepared.request);
        return { accepted: true, outcome: "switched" };
      }
      if (result.reason === "rollback-failed") {
        this.options.reportError?.(result.error);
        this.#degraded = true;
        this.options.state.update((current) => updateSession(current, {
          phase: "DEGRADED",
          active: null,
          target: null,
          error: { code: "ROLLBACK_FAILED", message: errorMessage(result.error) },
        }));
        return { accepted: false, reason: result.reason };
      }
      const isFailure = result.reason === "prepare-failed" || result.reason === "activation-failed";
      if (isFailure) this.options.reportError?.(result.error);
      this.options.state.update((current) => updateSession(current, {
        phase: "ACTIVE",
        active: selectionFrom(transaction.current.prepared),
        target: null,
        error: isFailure
          ? { code: "SWITCH_FAILED", message: errorMessage(result.error) }
          : null,
      }));
      return { accepted: false, reason: result.reason };
    } catch (error) {
      if (this.#disposed) return { accepted: false, reason: "exiting" };
      this.options.reportError?.(error);
      this.options.state.update(current => updateSession(current, {
        phase: "ACTIVE",
        active: selectionFrom(transaction.current.prepared),
        target: null,
        error: { code: "SWITCH_FAILED", message: errorMessage(error) },
      }));
      return { accepted: false, reason: "prepare-failed" };
    } finally {
      this.#switching = false;
      this.#switchTarget = undefined;
      if (!this.#disposed && this.current?.closed) this.#clearClosedSession();
    }
  }

  #createTransaction(
    initial: SwitchableDesktopSession<PreparedDesktopModel>,
  ): DesktopModelSwitchTransaction<PreparedDesktopModel> {
    return new DesktopModelSwitchTransaction(
      initial,
      (request, signal) => this.options.catalog.prepareInstalled(request, signal),
      async (prepared) => {
        const rollback = !this.#switchTarget
          || !sameModelIdentity(prepared.request, this.#switchTarget);
        this.options.state.update((current) => updateSession(current, {
          ...current.session,
          phase: rollback ? "ROLLING_BACK" : "SWITCH_ACTIVATING",
        }));
        const runtime = await this.options.factory.create(prepared);
        if (runtime.closed) {
          runtime.dispose();
          throw new Error("Desktop window closed during activation");
        }
        this.#watchRuntime(runtime);
        return runtime;
      },
      this.options.hostLifecycle,
    );
  }

  #stale(commandRevision: number): boolean {
    return this.#disposed || commandRevision !== this.#commandRevision;
  }

  #watchRuntime(runtime: SwitchableDesktopSession<PreparedDesktopModel>): void {
    runtime.onClosed?.(() => {
      if (this.#disposed || this.#switching || this.current !== runtime) return;
      this.#clearClosedSession();
    });
  }

  #clearClosedSession(): void {
    this.#current = undefined;
    this.#transaction = undefined;
    this.options.state.update(current => updateSession(current, {
      phase: "NONE", active: null, target: null, error: null,
    }));
  }

  async #persistLastActiveModel(identity: ModelIdentity): Promise<void> {
    if (!this.options.persistence) return;
    const stableIdentity: ModelIdentity = {
      characterId: identity.characterId,
      skinId: identity.skinId,
      modelId: identity.modelId,
    };
    try {
      await this.options.persistence.saveLastActiveModel(stableIdentity);
    } catch (error) {
      const persistenceError = new Error(
        `无法保存最近启动的模型：${errorMessage(error)}`,
        { cause: error },
      );
      this.options.reportError?.(persistenceError);
      if (this.#disposed) return;
      this.options.state.update((current) => updateSession(current, {
        ...current.session,
        error: { code: "SETTINGS_WRITE_FAILED", message: persistenceError.message },
      }));
    }
  }
}

function selectionFrom(prepared: PreparedDesktopModel): ProductSessionSelection {
  const { characterName, skinName, modelType, ...identity } = prepared.request;
  return { identity, characterName, skinName, modelType };
}

function updateSession(
  current: Readonly<ProductState>,
  session: ProductState["session"],
): ProductState {
  return {
    ...current,
    app: { ...current.app },
    session,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
