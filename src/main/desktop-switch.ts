import type { ModelIdentity, ModelKind } from "./types.js";

export interface ModelSwitchRequest extends ModelIdentity {
  characterName: string;
  skinName: string;
  modelType: ModelKind;
}

export type SwitchBlockedReason = "busy" | "drag-active" | "interact-active" | "special-active";

export type SwitchReadiness = {
  allowed: true;
} | {
  allowed: false;
  reason: Exclude<SwitchBlockedReason, "busy">;
};

export interface SwitchableDesktopSession<TPrepared> {
  readonly prepared: TPrepared;
  readonly closed?: boolean;
  onClosed?(listener: () => void): () => void;
  beginSwitch(): Promise<SwitchReadiness>;
  cancelSwitch(): Promise<void>;
  savePosition(): Promise<void>;
  dispose(): void;
}

export interface DesktopSessionReplacementLease {
  release(): void;
}

export interface DesktopSessionReplacementHost {
  beginSessionReplacement(): DesktopSessionReplacementLease;
}

export type ModelSwitchResult = {
  switched: true;
} | {
  switched: false;
  reason: SwitchBlockedReason | "prepare-failed" | "activation-failed" | "rollback-failed" | "exiting";
  error?: unknown;
};

export class DesktopModelSwitchTransaction<TPrepared> {
  #current: SwitchableDesktopSession<TPrepared>;
  #switching = false;
  #stopped = false;
  #prepareController: AbortController | undefined;

  constructor(
    initial: SwitchableDesktopSession<TPrepared>,
    private readonly prepare: (
      request: ModelSwitchRequest,
      signal: AbortSignal,
    ) => Promise<TPrepared>,
    private readonly activate: (
      prepared: TPrepared,
    ) => Promise<SwitchableDesktopSession<TPrepared>>,
    private readonly hostLifecycle?: DesktopSessionReplacementHost,
  ) {
    this.#current = initial;
  }

  get current(): SwitchableDesktopSession<TPrepared> {
    return this.#current;
  }

  get switching(): boolean {
    return this.#switching;
  }

  stop(): void {
    this.#stopped = true;
    this.#prepareController?.abort(new DOMException(
      "Desktop model preparation was cancelled because the application is exiting",
      "AbortError",
    ));
  }

  async switch(request: ModelSwitchRequest): Promise<ModelSwitchResult> {
    if (this.#stopped) return { switched: false, reason: "exiting" };
    if (this.#switching) return { switched: false, reason: "busy" };
    this.#switching = true;
    const previous = this.#current;
    let paused = false;
    try {
      const readiness = await previous.beginSwitch();
      if (!readiness.allowed) return { switched: false, reason: readiness.reason };
      paused = true;
      if (this.#stopped) return { switched: false, reason: "exiting" };
      await previous.savePosition();
      if (this.#stopped) return { switched: false, reason: "exiting" };

      let prepared: TPrepared;
      const prepareController = new AbortController();
      this.#prepareController = prepareController;
      try {
        prepared = await this.prepare(request, prepareController.signal);
      } catch (error) {
        if (this.#stopped || prepareController.signal.aborted) {
          return { switched: false, reason: "exiting" };
        }
        await previous.cancelSwitch();
        paused = false;
        return { switched: false, reason: "prepare-failed", error };
      } finally {
        if (this.#prepareController === prepareController) {
          this.#prepareController = undefined;
        }
      }

      if (this.#stopped) return { switched: false, reason: "exiting" };

      const replacementLease = this.hostLifecycle?.beginSessionReplacement();
      try {
        previous.dispose();
        paused = false;
        try {
          const activated = await this.activate(prepared);
          if (this.#stopped) {
            activated.dispose();
            return { switched: false, reason: "exiting" };
          }
          this.#current = activated;
          return { switched: true };
        } catch (error) {
          if (this.#stopped) return { switched: false, reason: "exiting" };
          try {
            this.#current = await this.activate(previous.prepared);
          } catch (rollbackError) {
            return {
              switched: false,
              reason: "rollback-failed",
              error: new AggregateError(
                [error, rollbackError],
                "Desktop session activation and rollback both failed",
              ),
            };
          }
          return { switched: false, reason: "activation-failed", error };
        }
      } finally {
        replacementLease?.release();
      }
    } finally {
      try { if (paused && !this.#stopped) await previous.cancelSwitch(); }
      finally { this.#switching = false; }
    }
  }
}

export function sameModelIdentity(
  left: ModelIdentity,
  right: ModelIdentity,
): boolean {
  return left.characterId === right.characterId
    && left.skinId === right.skinId
    && left.modelId === right.modelId;
}
