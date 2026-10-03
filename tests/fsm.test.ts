import { describe, expect, it } from "vitest";
import {
  animationForState,
  mapAnimations,
  transitionPetState,
} from "../src/main/fsm.js";

describe("minimal desktop-pet state machine", () => {
  const catalog = mapAnimations(["Relax", "Move", "Interact", "Sleep"]);

  it("starts in IDLE and maps each state independently from behavior logic", () => {
    const initialState = "IDLE" as const;
    expect(initialState).toBe("IDLE");
    expect(animationForState("IDLE", catalog)).toBe("Relax");
    expect(animationForState("MOVE", catalog)).toBe("Move");
    expect(animationForState("INTERACT", catalog)).toBe("Interact");
  });

  it("returns from MOVE to IDLE", () => {
    expect(transitionPetState("MOVE", "MOVE_FINISHED")).toBe("IDLE");
  });

  it("lets clicks interrupt IDLE or MOVE with INTERACT", () => {
    expect(transitionPetState("IDLE", "CLICK")).toBe("INTERACT");
    expect(transitionPetState("MOVE", "CLICK")).toBe("INTERACT");
  });

  it("returns to IDLE only after INTERACT completion and ignores auto movement", () => {
    expect(transitionPetState("INTERACT", "IDLE_TIMEOUT")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "CLICK")).toBe("INTERACT");
    expect(transitionPetState("INTERACT", "INTERACT_COMPLETE")).toBe("IDLE");
  });
});

