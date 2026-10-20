import { describe, expect, it } from "vitest";
import {
  DisturbanceState,
  evaluateDisturbancePolicy,
  shouldAutoHideDesktop,
  type DisturbanceMode,
} from "../src/main/disturbance-policy.js";
import type { PetState } from "../src/main/fsm.js";
import type { PlacementState } from "../src/main/presentation-resolver.js";

function decision(
  mode: DisturbanceMode,
  behavior: PetState,
  placement: PlacementState = "STATIONARY",
) {
  return evaluateDisturbancePolicy({
    mode,
    behavior,
    placement,
    specialPending: false,
  });
}

describe("Disturbance Policy", () => {
  it("allows the complete autonomous behavior set in NORMAL", () => {
    const relax = decision("NORMAL", "IDLE");

    expect(relax.canStartAutoMove).toBe(true);
    expect(relax.canStartSpecial).toBe(true);
    for (const behavior of ["IDLE", "MOVE", "SIT", "SLEEP", "SPECIAL"] as const) {
      expect(decision("NORMAL", behavior).canContinueCurrentBehavior).toBe(true);
    }
  });

  it("keeps Relax, Sit and Sleep while blocking new Auto Move and Special in DND", () => {
    const relax = decision("DND", "IDLE");

    expect(relax.canStartAutoMove).toBe(false);
    expect(relax.canStartSpecial).toBe(false);
    expect(relax.canContinueCurrentBehavior).toBe(true);
    expect(decision("DND", "SIT").canContinueCurrentBehavior).toBe(true);
    expect(decision("DND", "SLEEP").canContinueCurrentBehavior).toBe(true);
  });

  it("keeps user-triggered Interact, Drag and an already committed Special", () => {
    expect(decision("DND", "INTERACT").canContinueCurrentBehavior).toBe(true);
    expect(decision("DND", "MOVE", "DRAGGING").allowsManualDrag).toBe(true);
    expect(decision("DND", "SPECIAL").canContinueCurrentBehavior).toBe(true);
  });

  it("cancels only a current autonomous Move when DND takes effect", () => {
    expect(decision("DND", "MOVE", "AUTO_MOVING")).toMatchObject({
      shouldCancelCurrentAutoMove: true,
      canContinueCurrentBehavior: false,
    });
    expect(decision("DND", "MOVE", "DRAGGING").shouldCancelCurrentAutoMove).toBe(false);
    expect(decision("DND", "SPECIAL").shouldCancelCurrentAutoMove).toBe(false);
  });
});

describe("manual and fullscreen DND source merging", () => {
  it.each([
    [false, false, "NORMAL"],
    [true, false, "DND"],
    [false, true, "DND"],
    [true, true, "DND"],
  ] as const)("manual=%s fullscreen=%s -> %s", (manual, fullscreen, expected) => {
    const state = new DisturbanceState();
    state.setManualDnd(manual);
    state.setAutoFullscreenDnd(fullscreen);

    expect(state.snapshot()).toEqual({
      manualDnd: manual,
      autoFullscreenDnd: fullscreen,
      effectiveMode: expected,
    });
  });

  it("keeps manual DND active after fullscreen exits", () => {
    const state = new DisturbanceState();
    state.setManualDnd(true);
    state.setAutoFullscreenDnd(true);
    state.setAutoFullscreenDnd(false);

    expect(state.snapshot()).toEqual({
      manualDnd: true,
      autoFullscreenDnd: false,
      effectiveMode: "DND",
    });
    state.setManualDnd(false);
    expect(state.snapshot().effectiveMode).toBe("NORMAL");
  });

  it.each([
    [false, false, false],
    [true, false, false],
    [false, true, true],
    [true, true, true],
  ] as const)(
    "manual=%s fullscreen=%s -> autoHide=%s",
    (manual, fullscreen, expected) => {
      const state = new DisturbanceState();
      state.setManualDnd(manual);
      state.setAutoFullscreenDnd(fullscreen);

      expect(shouldAutoHideDesktop(state.snapshot())).toBe(expected);
    },
  );
});
