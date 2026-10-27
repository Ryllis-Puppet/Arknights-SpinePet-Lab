import type { PreparedDesktopModel } from "../prepared-desktop-model.js";
import type {
  ModelSwitchResult,
  SwitchableDesktopSession,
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

export type SessionCommandResult =
  | { accepted: true; outcome: "activated" | "switched" }
  | { accepted: false; reason: Extract<ModelSwitchResult, { switched: false }>["reason"] };

export interface DesktopSessionCoordinatorOptions {
  state: ProductStateStore;
  catalog: DesktopSessionCoordinatorCatalog;
  factory: DesktopSessionCoordinatorFactory;
  reportError?(error: unknown): void;
}

export class DesktopSessionCoordinator {
  #current: SwitchableDesktopSession<PreparedDesktopModel> | undefined;
  #activation: AbortController | undefined;
  #disposed = false;
  #commandRevision = 0;

  constructor(private readonly options: DesktopSessionCoordinatorOptions) {}

  get current(): SwitchableDesktopSession<PreparedDesktopModel> | undefined {
    return this.#current;
  }

  async activate(identity: ModelIdentity): Promise<SessionCommandResult> {
    if (this.#disposed) return { accepted: false, reason: "exiting" };
    if (this.#activation || this.#current) return { accepted: false, reason: "busy" };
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
      if (this.#stale(commandRevision)) {
        runtime.dispose();
        return { accepted: false, reason: "exiting" };
      }
      this.#current = runtime;
      this.options.state.update((current) => updateSession(current, {
        phase: "ACTIVE",
        active: selectionFrom(prepared),
        target: null,
        error: null,
      }));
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
    if (this.#disposed) return;
    this.#disposed = true;
    this.#commandRevision += 1;
    this.#activation?.abort(new DOMException(
      "Desktop activation was cancelled because the application is exiting",
      "AbortError",
    ));
    this.#activation = undefined;
    this.#current?.dispose();
    this.#current = undefined;
  }

  #stale(commandRevision: number): boolean {
    return this.#disposed || commandRevision !== this.#commandRevision;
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
