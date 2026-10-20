import type { PetState } from "./fsm.js";
import type { PlacementState } from "./presentation-resolver.js";

export type DisturbanceMode = "NORMAL" | "DND";

export interface DisturbanceContext {
  mode: DisturbanceMode;
  behavior: PetState;
  placement: PlacementState;
  specialPending: boolean;
}

export interface DisturbanceDecision {
  canStartAutoMove: boolean;
  canStartSpecial: boolean;
  shouldCancelCurrentAutoMove: boolean;
  canContinueCurrentBehavior: boolean;
  allowsManualDrag: true;
  allowsUserInteraction: true;
}

export interface DisturbanceSnapshot {
  manualDnd: boolean;
  autoFullscreenDnd: boolean;
  effectiveMode: DisturbanceMode;
}

export function shouldAutoHideDesktop(
  snapshot: Pick<DisturbanceSnapshot, "autoFullscreenDnd">,
): boolean {
  return snapshot.autoFullscreenDnd;
}

export function evaluateDisturbancePolicy(
  context: DisturbanceContext,
): DisturbanceDecision {
  const dnd = context.mode === "DND";
  const shouldCancelCurrentAutoMove = dnd
    && context.behavior === "MOVE"
    && context.placement === "AUTO_MOVING";
  return {
    canStartAutoMove: !dnd,
    canStartSpecial: !dnd,
    shouldCancelCurrentAutoMove,
    canContinueCurrentBehavior: !shouldCancelCurrentAutoMove,
    allowsManualDrag: true,
    allowsUserInteraction: true,
  };
}

export class DisturbanceState {
  #manualDnd = false;
  #autoFullscreenDnd = false;

  setManualDnd(enabled: boolean): boolean {
    if (this.#manualDnd === enabled) return false;
    this.#manualDnd = enabled;
    return true;
  }

  setAutoFullscreenDnd(enabled: boolean): boolean {
    if (this.#autoFullscreenDnd === enabled) return false;
    this.#autoFullscreenDnd = enabled;
    return true;
  }

  snapshot(): DisturbanceSnapshot {
    return {
      manualDnd: this.#manualDnd,
      autoFullscreenDnd: this.#autoFullscreenDnd,
      effectiveMode: this.#manualDnd || this.#autoFullscreenDnd ? "DND" : "NORMAL",
    };
  }
}
