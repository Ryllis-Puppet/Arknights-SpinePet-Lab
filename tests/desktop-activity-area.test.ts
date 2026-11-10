import { describe, expect, it } from "vitest";
import { DisturbanceState } from "../src/main/disturbance-policy.js";
import { AutonomousMoveRequestGate } from "../src/renderer/autonomous-move-request.js";
import {
  advanceActivityAreaPosition,
  ActivityAreaPreference,
  calculateActivityAreaRange,
  DesktopActivityAreaSession,
  evaluateActivityAreaModeChange,
  homeAnchorFromPlacement,
  selectAutonomousMoveDirection,
} from "../src/main/desktop-activity-area.js";

describe("desktop activity area", () => {
  it.each([
    "Activity Area mode change",
    "DND",
    "Drag",
    "Session dispose",
  ])("invalidates a pending Auto Move response on %s", async () => {
    let resolveDirection!: (direction: 1) => void;
    const direction = new Promise<1>((resolve) => {
      resolveDirection = resolve;
    });
    const requests = new AutonomousMoveRequestGate();
    let startedDirection: 1 | undefined;
    const pendingMove = requests.resolve(direction).then((resolved) => {
      if (resolved) startedDirection = resolved;
    });

    requests.invalidate();
    resolveDirection(1);
    await pendingMove;

    expect(startedDirection).toBeUndefined();
  });

  it("keeps the existing full character-safe range in FREE mode", () => {
    expect(calculateActivityAreaRange({
      mode: "FREE",
      workArea: { x: 0, y: 0, width: 1_920, height: 1_040 },
      relaxInteractionBounds: { x: 230, y: 389, width: 140, height: 237 },
      homeAnchor: { x: 960, y: 626 },
    })).toEqual({ minX: -230, maxX: 1_550 });
  });

  it("centers NEARBY on Home Anchor with a fixed 150 logical pixel radius", () => {
    expect(calculateActivityAreaRange({
      mode: "NEARBY",
      workArea: { x: 0, y: 0, width: 1_920, height: 1_040 },
      relaxInteractionBounds: { x: 230, y: 389, width: 140, height: 237 },
      homeAnchor: { x: 1_000, y: 626 },
    })).toEqual({ minX: 550, maxX: 850 });
  });

  it("defines Home Anchor as the Relax body center in desktop world coordinates", () => {
    expect(homeAnchorFromPlacement(
      { x: 420, y: 100 },
      { x: 230, y: 389, width: 140, height: 237 },
    )).toEqual({ x: 720, y: 607.5 });
  });

  it("chooses the usable direction and rejects a zero-distance autonomous Move", () => {
    expect(selectAutonomousMoveDirection(980, { minX: 420, maxX: 980 }, 1)).toBe(-1);
    expect(selectAutonomousMoveDirection(700, { minX: 700, maxX: 700 }, 1)).toBe(0);
  });

  it("walks back into a changed range without teleporting to its boundary", () => {
    expect(advanceActivityAreaPosition(1_000, { minX: 420, maxX: 980 }, -1, 100, 0.1))
      .toEqual({ x: 990, reachedBoundary: false });
    expect(advanceActivityAreaPosition(990, { minX: 420, maxX: 980 }, -1, 100, 0.1))
      .toEqual({ x: 980, reachedBoundary: false });
  });

  it("keeps Home Anchor stable across autonomous movement planning", () => {
    const session = new DesktopActivityAreaSession(
      new ActivityAreaPreference("NEARBY"),
      { x: 420, y: 100 },
      { x: 230, y: 389, width: 140, height: 237 },
    );

    expect(session.planAutonomousMove({
      currentX: 900,
      preferredDirection: 1,
      workArea: { x: 0, y: 0, width: 1_920, height: 1_040 },
    })).toEqual({ direction: -1, range: { minX: 270, maxX: 570 } });
    expect(session.homeAnchor).toEqual({ x: 720, y: 607.5 });
  });

  it("updates Home Anchor only when a Manual Drag ends successfully", () => {
    const session = new DesktopActivityAreaSession(
      new ActivityAreaPreference("NEARBY"),
      { x: 420, y: 100 },
      { x: 230, y: 389, width: 140, height: 237 },
    );

    session.recordManualDragEnd({ x: 900, y: 200 });

    expect(session.homePlacement).toEqual({ x: 900, y: 200 });
    expect(session.homeAnchor).toEqual({ x: 1_200, y: 707.5 });
  });

  it("re-centers only for an explicit FREE to NEARBY switch", () => {
    const preference = new ActivityAreaPreference("FREE");
    const session = new DesktopActivityAreaSession(
      preference,
      { x: 420, y: 100 },
      { x: 230, y: 389, width: 140, height: 237 },
    );

    expect(session.changeMode("NEARBY", { x: 800, y: 100 })).toEqual({
      changed: true,
      reanchored: true,
    });
    expect(session.homeAnchor.x).toBe(1_100);
    expect(session.changeMode("FREE", { x: 200, y: 100 })).toEqual({
      changed: true,
      reanchored: false,
    });
    expect(session.homeAnchor.x).toBe(1_100);
  });

  it("restores the ModelIdentity-specific persisted Home Anchor", () => {
    const session = new DesktopActivityAreaSession(
      new ActivityAreaPreference("NEARBY"),
      { x: 420, y: 100 },
      { x: 230, y: 389, width: 140, height: 237 },
      { x: 750, y: 620 },
    );

    expect(session.homeAnchor).toEqual({ x: 750, y: 620 });
  });

  it("keeps the same NEARBY boundaries at 75%, 100%, and 125%", () => {
    const session = new DesktopActivityAreaSession(
      new ActivityAreaPreference("NEARBY"),
      { x: 420, y: 100 },
      { x: 230, y: 389, width: 140, height: 237 },
    );

    const rangeAt = (bounds: { x: number; y: number; width: number; height: number }) => {
      session.updateRelaxInteractionBounds(bounds);
      return session.planAutonomousMove({
        currentX: 420,
        preferredDirection: 1,
        workArea: { x: 0, y: 0, width: 1_920, height: 1_040 },
      }).range;
    };

    expect(rangeAt({ x: 247.5, y: 430, width: 105, height: 178 })).toEqual({ minX: 270, maxX: 570 });
    expect(rangeAt({ x: 230, y: 389, width: 140, height: 237 })).toEqual({ minX: 270, maxX: 570 });
    expect(rangeAt({ x: 212.5, y: 350, width: 175, height: 296 })).toEqual({ minX: 270, maxX: 570 });
    expect(session.homeAnchor).toEqual({ x: 720, y: 607.5 });
  });

  it.each([0.75, 1, 1.25] as const)("keeps edge clipping fixed when a session starts at scale %s", scale => {
    const boundsAt = (s: number) => ({ x: 300 - 70 * s, y: 389, width: 140 * s, height: 237 * s });
    const session = new DesktopActivityAreaSession(new ActivityAreaPreference("NEARBY"),
      { x: 420, y: 100 }, boundsAt(scale), { x: 1_870, y: 626 }, scale);
    for (const nextScale of [0.75, 1, 1.25]) {
      session.updateRelaxInteractionBounds(boundsAt(nextScale));
      expect(session.planAutonomousMove({ currentX: 1_500, preferredDirection: 1,
        workArea: { x: 0, y: 0, width: 1_920, height: 1_040 } }).range)
        .toEqual({ minX: 1_420, maxX: 1_532.5 });
    }
  });

  it("cancels only an active autonomous Move when the mode changes", () => {
    expect(evaluateActivityAreaModeChange("MOVE", "AUTO_MOVING")).toEqual({
      shouldCancelAutoMove: true,
      preservesCurrentBehavior: false,
    });
    for (const behavior of ["SIT", "SLEEP", "INTERACT", "SPECIAL"] as const) {
      expect(evaluateActivityAreaModeChange(behavior, "STATIONARY")).toEqual({
        shouldCancelAutoMove: false,
        preservesCurrentBehavior: true,
      });
    }
  });

  it("clips NEARBY against character-safe left and right workArea edges", () => {
    const common = {
      mode: "NEARBY" as const,
      workArea: { x: 0, y: 0, width: 1_920, height: 1_040 },
      relaxInteractionBounds: { x: 230, y: 389, width: 140, height: 237 },
    };
    expect(calculateActivityAreaRange({ ...common, homeAnchor: { x: 50, y: 626 } }))
      .toEqual({ minX: -230, maxX: -100 });
    expect(calculateActivityAreaRange({ ...common, homeAnchor: { x: 1_870, y: 626 } }))
      .toEqual({ minX: 1_420, maxX: 1_550 });
  });

  it("uses Electron logical pixels directly at Windows 150% DPI", () => {
    expect(calculateActivityAreaRange({
      mode: "NEARBY",
      workArea: { x: 0, y: 0, width: 1_280, height: 693 },
      relaxInteractionBounds: { x: 230, y: 389, width: 140, height: 237 },
      homeAnchor: { x: 640, y: 626 },
    })).toEqual({ minX: 190, maxX: 490 });
  });

  it("keeps the selected activity mode unchanged across DND transitions", () => {
    const preference = new ActivityAreaPreference("NEARBY");
    const disturbance = new DisturbanceState();
    disturbance.setManualDnd(true);
    expect(disturbance.snapshot().effectiveMode).toBe("DND");
    expect(preference.mode).toBe("NEARBY");
    disturbance.setManualDnd(false);
    expect(disturbance.snapshot().effectiveMode).toBe("NORMAL");
    expect(preference.mode).toBe("NEARBY");
  });
});
