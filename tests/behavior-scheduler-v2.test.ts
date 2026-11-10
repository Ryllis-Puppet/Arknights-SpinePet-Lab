import { describe, expect, it } from "vitest";
import {
  BehaviorSchedulerV2,
  behaviorSchedulerV2Query,
  DEFAULT_BEHAVIOR_PROFILE,
  eligibleDecisions,
  scaleBehaviorProfile,
  schedulerDecisionToEvent,
  type SchedulerContext,
} from "../src/main/behavior-scheduler-v2.js";

describe("Behavior Scheduler v2 profile", () => {
  it("keeps the legacy Scheduler default and enables v2 only with the explicit env flag", () => {
    expect(behaviorSchedulerV2Query({})).toEqual({});
    expect(behaviorSchedulerV2Query({ SPINEPET_SCHEDULER_V2: "0" })).toEqual({});
    expect(behaviorSchedulerV2Query({ SPINEPET_SCHEDULER_V2: "1" }))
      .toEqual({ scheduler: "v2" });
  });

  it("centralizes the production timing and base Relax weights", () => {
    expect(DEFAULT_BEHAVIOR_PROFILE.relaxDwellMs).toEqual({ min: 6_000, max: 14_000 });
    expect(DEFAULT_BEHAVIOR_PROFILE.sitDwellMs).toEqual({ min: 12_000, max: 20_000 });
    expect(DEFAULT_BEHAVIOR_PROFILE.relaxWeights).toEqual({ stay: 45, move: 35 });
    expect(DEFAULT_BEHAVIOR_PROFILE.sitMinIdleMs).toBe(30_000);
    expect(DEFAULT_BEHAVIOR_PROFILE.sleepMinIdleMs).toBe(1_800_000);
    expect(DEFAULT_BEHAVIOR_PROFILE.specialCooldownMs).toBe(150_000);
  });

  it("derives debug timing with timeScale=0.1 without changing weights", () => {
    const debug = scaleBehaviorProfile(DEFAULT_BEHAVIOR_PROFILE, 0.1);

    expect(debug.relaxDwellMs).toEqual({ min: 600, max: 1_400 });
    expect(debug.sitDwellMs).toEqual({ min: 1_200, max: 2_000 });
    expect(debug.sleepMinIdleMs).toBe(180_000);
    expect(debug.specialCooldownMs).toBe(15_000);
    expect(debug.relaxWeights).toEqual(DEFAULT_BEHAVIOR_PROFILE.relaxWeights);
    expect(debug.timeScale).toBe(0.1);
  });
});

function context(overrides: Partial<SchedulerContext> = {}): SchedulerContext {
  return {
    currentBehavior: "IDLE",
    currentPlacement: "STATIONARY",
    currentTime: 0,
    behaviorEnteredAt: 0,
    lastActivityAt: 0,
    previousBehavior: null,
    previousAutonomousBehavior: null,
    lastMoveAt: null,
    lastSitAt: null,
    lastSpecialAt: 0,
    lastWakeAt: null,
    lastDragEndAt: null,
    lastInteractionAt: null,
    capabilities: { move: true, sit: true, sleep: true, special: true },
    dragging: false,
    menuOpen: false,
    sessionRunning: true,
    disturbanceMode: "NORMAL",
    ...overrides,
  };
}

describe("Behavior Scheduler v2 decision points", () => {
  it("chooses one Relax dwell on entry and does not reroll before it expires", () => {
    let now = 10_000;
    let randomCalls = 0;
    const scheduler = new BehaviorSchedulerV2({
      clock: { now: () => now },
      random: { next: () => { randomCalls += 1; return 0; } },
    });

    scheduler.onEnterBehavior("IDLE");
    expect(scheduler.nextDecisionAt).toBe(16_000);
    expect(randomCalls).toBe(1);

    now = 15_999;
    expect(scheduler.evaluate(context({ currentTime: now }))).toBe("STAY");
    expect(scheduler.evaluate(context({ currentTime: now }))).toBe("STAY");
    expect(randomCalls).toBe(1);
  });

  it("re-arms a new Relax dwell when a due decision chooses STAY", () => {
    let now = 0;
    const values = [0, 0, 1];
    const scheduler = new BehaviorSchedulerV2({
      clock: { now: () => now },
      random: { next: () => values.shift() ?? 0 },
    });

    scheduler.onEnterBehavior("IDLE");
    now = 6_000;
    expect(scheduler.evaluate(context({ currentTime: now }))).toBe("STAY");
    expect(scheduler.nextDecisionAt).toBe(20_000);
  });

  it("keeps Sleep indefinitely without creating a decision deadline", () => {
    const scheduler = new BehaviorSchedulerV2({
      clock: { now: () => 500_000 },
      random: { next: () => { throw new Error("Sleep must not consume RNG"); } },
    });

    scheduler.onEnterBehavior("SLEEP");
    expect(scheduler.nextDecisionAt).toBeNull();
    expect(scheduler.evaluate(context({
      currentBehavior: "SLEEP",
      currentTime: 500_000,
    }))).toBe("STAY");
  });
});

const weights = (schedulerContext: SchedulerContext): Record<string, number> =>
  Object.fromEntries(eligibleDecisions(schedulerContext).map((candidate) => [
    candidate.decision,
    candidate.weight,
  ]));

describe("Behavior Scheduler v2 eligibility and weights", () => {
  it("ramps Sit from ineligible through low, medium and high-but-not-certain weights", () => {
    const at = (idleMs: number): Record<string, number> => weights(context({
      currentTime: 200_000,
      lastActivityAt: 200_000 - idleMs,
      lastSpecialAt: 200_000,
    }));

    expect(at(29_999).SIT).toBeUndefined();
    expect(at(30_000).SIT).toBe(1);
    expect(at(60_000).SIT).toBe(15);
    expect(at(90_000).SIT).toBe(45);
    expect(at(120_000)).toMatchObject({ STAY: 45, MOVE: 35, SIT: 45 });
  });

  it("never offers Sleep directly from Relax and only offers it from Sit after 30 minutes idle", () => {
    const longIdle = context({ currentTime: 1_800_000, lastActivityAt: 0 });
    expect(weights(longIdle).SLEEP).toBeUndefined();
    expect(weights({ ...longIdle, currentBehavior: "SIT", currentTime: 1_799_999 }).SLEEP)
      .toBeUndefined();
    expect(weights({ ...longIdle, currentBehavior: "SIT" }).SLEEP).toBe(55);
  });

  it("filters unavailable capabilities before weighting", () => {
    expect(weights(context({
      currentTime: 200_000,
      lastActivityAt: 0,
      lastSpecialAt: null,
      capabilities: { move: false, sit: false, sleep: false, special: false },
    }))).toEqual({ STAY: 45 });
  });

  it("requires the 150s Special cooldown and keeps its relative weight near 3%", () => {
    const base = context({ currentTime: 200_000, lastActivityAt: 199_000 });
    expect(weights({ ...base, lastSpecialAt: 50_001 }).SPECIAL).toBeUndefined();
    expect(weights({ ...base, lastSpecialAt: 50_000 }).SPECIAL).toBe(2.5);
    const available = weights({ ...base, lastSpecialAt: 50_000 });
    expect(available.SPECIAL / (available.STAY + available.MOVE + available.SPECIAL))
      .toBeCloseTo(0.03, 2);
  });

  it("applies interaction, drag and wake grace windows to the specified candidates", () => {
    const base = context({
      currentTime: 200_000,
      lastActivityAt: 0,
      lastSpecialAt: null,
    });

    const afterInteraction = weights({ ...base, lastInteractionAt: 192_001 });
    expect(afterInteraction).toMatchObject({ STAY: 45, MOVE: 35 });
    expect(afterInteraction.SIT).toBeUndefined();
    expect(afterInteraction.SPECIAL).toBeUndefined();

    const afterDrag = weights({ ...base, lastDragEndAt: 194_001 });
    expect(afterDrag).toEqual({ STAY: 45 });

    const afterWake = weights({ ...base, lastWakeAt: 175_001 });
    expect(afterWake.SIT).toBeUndefined();
    expect(afterWake.SPECIAL).toBe(2.5);
  });

  it("enforces the 10s Move cooldown", () => {
    const base = context({ currentTime: 200_000, lastActivityAt: 199_000 });
    expect(weights({ ...base, lastMoveAt: 190_001 }).MOVE).toBeUndefined();
    expect(weights({ ...base, lastMoveAt: 190_000 }).MOVE).toBe(35);
  });

  it("reduces immediate autonomous repeats without forbidding them", () => {
    expect(weights(context({
      currentTime: 200_000,
      lastActivityAt: 0,
      lastMoveAt: 0,
      previousAutonomousBehavior: "MOVE",
    })).MOVE).toBe(35 * 0.35);
    expect(weights(context({
      currentTime: 200_000,
      lastActivityAt: 0,
      previousAutonomousBehavior: "SIT",
    })).SIT).toBe(45 * 0.5);
  });

  it("permits only STAY while dragging, a menu is open, or the session is paused", () => {
    const base = context({ currentTime: 200_000, lastActivityAt: 0, lastSpecialAt: null });
    expect(weights({ ...base, dragging: true })).toEqual({ STAY: 1 });
    expect(weights({ ...base, currentPlacement: "DRAGGING" })).toEqual({ STAY: 1 });
    expect(weights({ ...base, menuOpen: true })).toEqual({ STAY: 1 });
    expect(weights({ ...base, sessionRunning: false })).toEqual({ STAY: 1 });
  });
});

describe("Behavior Scheduler v2 deterministic evaluation", () => {
  const decideRelax = (randomValue: number): string => {
    let now = 200_000;
    const values = [0, randomValue];
    const scheduler = new BehaviorSchedulerV2({
      clock: { now: () => now },
      random: { next: () => values.shift() ?? 0 },
    });
    scheduler.onEnterBehavior("IDLE");
    now = 206_000;
    return scheduler.evaluate(context({
      currentTime: now,
      lastActivityAt: 0,
      lastSpecialAt: 0,
    }));
  };

  it("uses injected RNG for stable weighted decisions", () => {
    expect(decideRelax(0)).toBe("STAY");
    expect(decideRelax(0.36)).toBe("MOVE");
    expect(decideRelax(0.7)).toBe("SIT");
    expect(decideRelax(0.99)).toBe("SPECIAL");
  });

  it("holds Sit for its minimum dwell before it can naturally enter Sleep", () => {
    let now = 1_800_000;
    const values = [0, 0.99];
    const scheduler = new BehaviorSchedulerV2({
      clock: { now: () => now },
      random: { next: () => values.shift() ?? 0 },
    });
    scheduler.onEnterBehavior("SIT");

    now = 1_811_999;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: 0,
    }))).toBe("STAY");
    now = 1_812_000;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: 0,
    }))).toBe("SLEEP");
  });

  it("can continue Sit or return to Relax at a Sit decision point", () => {
    const decideSit = (randomValue: number): {
      decision: string;
      nextDecisionAt: number | null;
    } => {
      let now = 200_000;
      const values = [0, randomValue, 0];
      const scheduler = new BehaviorSchedulerV2({
        clock: { now: () => now },
        random: { next: () => values.shift() ?? 0 },
      });
      scheduler.onEnterBehavior("SIT");
      now = 212_000;
      const decision = scheduler.evaluate(context({
        currentBehavior: "SIT",
        currentTime: now,
        lastActivityAt: 170_000,
      }));
      return { decision, nextDecisionAt: scheduler.nextDecisionAt };
    };

    expect(decideSit(0)).toEqual({ decision: "STAY", nextDecisionAt: 224_000 });
    expect(decideSit(0.75)).toEqual({ decision: "RETURN_TO_RELAX", nextDecisionAt: null });
  });

  it("restarts the Relax dwell after user activity", () => {
    let now = 0;
    const values = [0, 1];
    const scheduler = new BehaviorSchedulerV2({
      clock: { now: () => now },
      random: { next: () => values.shift() ?? 0 },
    });
    scheduler.onEnterBehavior("IDLE");
    now = 5_000;
    scheduler.onUserActivity("IDLE");
    expect(scheduler.nextDecisionAt).toBe(19_000);
  });

  it("restarts the Sit decision window after non-click user activity", () => {
    let now = 0;
    const values = [0, 1];
    const scheduler = new BehaviorSchedulerV2({
      clock: { now: () => now },
      random: { next: () => values.shift() ?? 0 },
    });
    scheduler.onEnterBehavior("SIT");
    now = 11_000;
    scheduler.onUserActivity("SIT");
    expect(scheduler.nextDecisionAt).toBe(31_000);
  });

  it("maps typed decisions onto the existing FSM boundary", () => {
    expect(schedulerDecisionToEvent("STAY")).toBeNull();
    expect(schedulerDecisionToEvent("MOVE")).toBe("IDLE_TIMEOUT");
    expect(schedulerDecisionToEvent("SIT")).toBe("SIT_TIMEOUT");
    expect(schedulerDecisionToEvent("SLEEP")).toBe("SLEEP_TIMEOUT");
    expect(schedulerDecisionToEvent("SPECIAL")).toBe("SPECIAL_TRIGGER");
    expect(schedulerDecisionToEvent("RETURN_TO_RELAX")).toBe("RELAX_REQUESTED");
  });
});
