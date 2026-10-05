import { describe, expect, it } from "vitest";
import { mapAnimations } from "../src/main/fsm.js";
import {
  DRAG_PRESENTATION_CONFIG,
  DragVelocityTracker,
  behaviorAfterManualDrag,
  resolvePresentation,
} from "../src/main/presentation-resolver.js";

describe("desktop presentation resolver", () => {
  const catalog = mapAnimations(["Relax", "Move", "Interact", "Sit", "Sleep", "Special"]);

  it("presents Relax while idle and stationary", () => {
    expect(resolvePresentation({
      behavior: "IDLE",
      placement: "STATIONARY",
      velocity: { x: 0, y: 0 },
      moving: false,
      facing: 1,
      catalog,
    })).toEqual({ animation: "Relax", moving: false, facing: 1 });
  });

  it("presents Move facing right during a dominant horizontal drag", () => {
    expect(resolvePresentation({
      behavior: "IDLE",
      placement: "DRAGGING",
      velocity: { x: 200, y: 20 },
      moving: false,
      facing: -1,
      catalog,
    })).toEqual({ animation: "Move", moving: true, facing: 1 });
  });

  it("presents Move facing left during a strong reverse drag", () => {
    expect(resolvePresentation({
      behavior: "IDLE",
      placement: "DRAGGING",
      velocity: { x: -200, y: 20 },
      moving: false,
      facing: 1,
      catalog,
    })).toEqual({ animation: "Move", moving: true, facing: -1 });
  });

  it.each([
    { name: "vertical motion", velocity: { x: 30, y: 200 } },
    { name: "stopped motion", velocity: { x: 0, y: 0 } },
  ])("keeps Relax presentation for $name", ({ velocity }) => {
    expect(resolvePresentation({
      behavior: "IDLE",
      placement: "DRAGGING",
      velocity,
      moving: false,
      facing: 1,
      catalog,
    })).toEqual({ animation: "Relax", moving: false, facing: 1 });
  });

  it.each([
    ["INTERACT", "Interact"],
    ["SIT", "Sit"],
    ["SLEEP", "Sleep"],
    ["SPECIAL", "Special"],
  ] as const)("keeps committed %s animation while dragging", (behavior, animation) => {
    expect(resolvePresentation({
      behavior,
      placement: "DRAGGING",
      velocity: { x: 400, y: 0 },
      moving: false,
      facing: -1,
      catalog,
    })).toEqual({ animation, moving: false, facing: -1 });
  });

  it("uses enter/exit hysteresis for Move presentation", () => {
    const belowEnter = resolvePresentation({
      behavior: "IDLE",
      placement: "DRAGGING",
      velocity: { x: DRAG_PRESENTATION_CONFIG.moveEnterPixelsPerSecond - 1, y: 0 },
      moving: false,
      facing: 1,
      catalog,
    });
    const aboveExit = resolvePresentation({
      behavior: "IDLE",
      placement: "DRAGGING",
      velocity: { x: DRAG_PRESENTATION_CONFIG.moveExitPixelsPerSecond + 1, y: 0 },
      moving: true,
      facing: 1,
      catalog,
    });
    const belowExit = resolvePresentation({
      behavior: "IDLE",
      placement: "DRAGGING",
      velocity: { x: DRAG_PRESENTATION_CONFIG.moveExitPixelsPerSecond - 1, y: 0 },
      moving: true,
      facing: 1,
      catalog,
    });

    expect(belowEnter.animation).toBe("Relax");
    expect(aboveExit.animation).toBe("Move");
    expect(belowExit.animation).toBe("Relax");
  });

  it("keeps facing through jitter and flips only past the reverse threshold", () => {
    const jitter = resolvePresentation({
      behavior: "IDLE",
      placement: "DRAGGING",
      velocity: { x: -DRAG_PRESENTATION_CONFIG.facingSwitchPixelsPerSecond + 1, y: 0 },
      moving: true,
      facing: 1,
      catalog,
    });
    const reversed = resolvePresentation({
      behavior: "IDLE",
      placement: "DRAGGING",
      velocity: { x: -DRAG_PRESENTATION_CONFIG.facingSwitchPixelsPerSecond, y: 0 },
      moving: true,
      facing: 1,
      catalog,
    });

    expect(jitter.facing).toBe(1);
    expect(reversed).toEqual({ animation: "Move", moving: true, facing: -1 });
  });

  it("keeps the Move animation selection across a facing reversal", () => {
    const movingRight = resolvePresentation({
      behavior: "IDLE",
      placement: "DRAGGING",
      velocity: { x: 200, y: 0 },
      moving: false,
      facing: 1,
      catalog,
    });
    const movingLeft = resolvePresentation({
      behavior: "IDLE",
      placement: "DRAGGING",
      velocity: { x: -200, y: 0 },
      moving: movingRight.moving,
      facing: movingRight.facing,
      catalog,
    });

    expect([movingRight.animation, movingLeft.animation]).toEqual(["Move", "Move"]);
    expect([movingRight.facing, movingLeft.facing]).toEqual([1, -1]);
  });
});

describe("drag velocity tracker", () => {
  it("smooths real dx/dy/dt samples and decays while the pointer is held still", () => {
    const tracker = new DragVelocityTracker();
    tracker.begin({ x: 0, y: 0 }, 0);
    tracker.sample({ x: 6, y: 0 }, 16);

    expect(tracker.velocityAt(16).x).toBeGreaterThanOrEqual(
      DRAG_PRESENTATION_CONFIG.moveEnterPixelsPerSecond,
    );
    expect(Math.abs(tracker.velocityAt(216).x)).toBeLessThan(
      DRAG_PRESENTATION_CONFIG.moveExitPixelsPerSecond,
    );
  });
});

describe("manual drag behavior policy", () => {
  it.each(["IDLE", "MOVE"] as const)("settles %s behavior to IDLE", (behavior) => {
    expect(behaviorAfterManualDrag(behavior)).toBe("IDLE");
  });

  it.each(["INTERACT", "SIT", "SLEEP", "SPECIAL"] as const)(
    "preserves committed %s behavior",
    (behavior) => {
      expect(behaviorAfterManualDrag(behavior)).toBe(behavior);
    },
  );
});
