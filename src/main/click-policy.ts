import type { PetState } from "./fsm.js";
import type { PlacementState } from "./presentation-resolver.js";

export type ClickAction =
  | "INTERACT"
  | "WAKE_TO_RELAX"
  | "CANCEL_AUTO_MOVE_AND_INTERACT"
  | "CANCEL_AUTO_MOVE_TO_RELAX"
  | "IGNORE";

export interface ClickPolicyInput {
  behavior: PetState;
  placement: PlacementState;
  capabilities: {
    interact: boolean;
  };
}

export interface ClickDecision {
  action: ClickAction;
  recordActivity: boolean;
}

export function resolveClickPolicy(input: ClickPolicyInput): ClickDecision {
  if (input.placement === "DRAGGING") {
    return { action: "IGNORE", recordActivity: false };
  }

  if (input.behavior === "MOVE" && input.placement === "AUTO_MOVING") {
    return {
      action: input.capabilities.interact
        ? "CANCEL_AUTO_MOVE_AND_INTERACT"
        : "CANCEL_AUTO_MOVE_TO_RELAX",
      recordActivity: true,
    };
  }

  if (input.behavior === "IDLE" || input.behavior === "MOVE") {
    return {
      action: input.capabilities.interact ? "INTERACT" : "IGNORE",
      recordActivity: true,
    };
  }

  if (input.behavior === "SIT" || input.behavior === "SLEEP") {
    return { action: "WAKE_TO_RELAX", recordActivity: true };
  }

  return { action: "IGNORE", recordActivity: true };
}
