import { describe, expect, it } from "vitest";
import {
  BehaviorSchedulerV21,
  DEBUG_ACCEPTANCE_BEHAVIOR_PROFILE,
  PRODUCTION_BEHAVIOR_PROFILE,
} from "../src/main/behavior-scheduler-v2-1.js";
import { schedulerModeFromEnvironment } from "../src/main/scheduler-mode.js";
import type { SchedulerContext } from "../src/main/behavior-scheduler-v2.js";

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
    lastSpecialAt: null,
    lastWakeAt: null,
    lastDragEndAt: null,
    lastInteractionAt: null,
    capabilities: { move: true, sit: true, sleep: true, special: false },
    dragging: false,
    menuOpen: false,
    sessionRunning: true,
    disturbanceMode: "NORMAL",
    ...overrides,
  };
}

describe("scheduler experiment selection", () => {
  it("keeps legacy as default and selects each experiment explicitly", () => {
    expect(schedulerModeFromEnvironment({})).toBe("legacy");
    expect(schedulerModeFromEnvironment({ SPINEPET_SCHEDULER: "legacy" })).toBe("legacy");
    expect(schedulerModeFromEnvironment({ SPINEPET_SCHEDULER: "v2" })).toBe("v2");
    expect(schedulerModeFromEnvironment({ SPINEPET_SCHEDULER: "v2.1" })).toBe("v2.1");
    expect(schedulerModeFromEnvironment({ SPINEPET_SCHEDULER: "unknown" })).toBe("legacy");
    expect(schedulerModeFromEnvironment({ SPINEPET_SCHEDULER_V2: "1" })).toBe("v2");
  });
});

describe("Behavior Scheduler v2.1 profiles", () => {
  it("defines the production three-lane timing explicitly", () => {
    expect(PRODUCTION_BEHAVIOR_PROFILE).toMatchObject({
      relaxDwellMs: { min: 8_000, max: 18_000 },
      normalWeights: { stay: 65, move: 35 },
      moveCooldownMs: 15_000,
      specialDelayMs: { min: 150_000, max: 300_000 },
      sitEligibleIdleMs: 180_000,
      sitOpportunityDelayMs: { min: 30_000, max: 90_000 },
      sitMinimumDurationMs: 10_000,
      sitDurationMs: { min: 30_000, max: 60_000 },
      sitCooldownMs: { min: 90_000, max: 180_000 },
      sleepMinIdleMs: 1_800_000,
      sleepChance: 0.35,
      sleepRetryCooldownMs: 300_000,
      wakeSitProtectionMs: 120_000,
      wakeSleepProtectionMs: 600_000,
      postDragRestGraceMs: 15_000,
      postInteractionRestGraceMs: 10_000,
      specialPostInteractionGraceMs: 8_000,
      postSpecialRestGraceMs: 20_000,
      postDndGraceMs: 15_000,
    });
  });

  it("keeps Sit for at least 10s even when the configured decision duration is shorter", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0.99 },
      profile: {
        ...PRODUCTION_BEHAVIOR_PROFILE,
        sitDurationMs: { min: 100, max: 100 },
      },
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("SIT");

    now = 9_999;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: 0,
    }))).toBe("STAY");
    now = 10_000;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: 0,
    }))).toBe("RETURN_TO_RELAX");
  });

  it("defines debug acceptance values independently instead of applying a global scale", () => {
    expect(DEBUG_ACCEPTANCE_BEHAVIOR_PROFILE).toMatchObject({
      relaxDwellMs: { min: 4_000, max: 8_000 },
      moveCooldownMs: 8_000,
      specialDelayMs: { min: 25_000, max: 45_000 },
      sitEligibleIdleMs: 60_000,
      sitOpportunityDelayMs: { min: 15_000, max: 30_000 },
      sitDurationMs: { min: 20_000, max: 35_000 },
      sitCooldownMs: { min: 45_000, max: 75_000 },
      sleepMinIdleMs: 180_000,
      sleepChance: 0.35,
      sleepRetryCooldownMs: 90_000,
      wakeSitProtectionMs: 45_000,
      wakeSleepProtectionMs: 120_000,
      postDragRestGraceMs: 10_000,
      postInteractionRestGraceMs: 8_000,
      specialPostInteractionGraceMs: 8_000,
      postSpecialRestGraceMs: 10_000,
      postDndGraceMs: 5_000,
    });
    expect(DEBUG_ACCEPTANCE_BEHAVIOR_PROFILE.specialDelayMs.min)
      .not.toBe(PRODUCTION_BEHAVIOR_PROFILE.specialDelayMs.min * 0.1);
    expect(DEBUG_ACCEPTANCE_BEHAVIOR_PROFILE.relaxDwellMs.max)
      .not.toBe(PRODUCTION_BEHAVIOR_PROFILE.relaxDwellMs.max * 0.1);
  });
});

describe("Behavior Scheduler v2.1 Disturbance gate", () => {
  const dndProfile = {
    ...PRODUCTION_BEHAVIOR_PROFILE,
    relaxDwellMs: { min: 100, max: 100 },
    specialDelayMs: { min: 100, max: 100 },
    postDndGraceMs: 500,
    sitEligibleIdleMs: 1_000,
    sitOpportunityDelayMs: { min: 100, max: 100 },
    sitMinimumDurationMs: 100,
    sitDurationMs: { min: 100, max: 100 },
    sleepMinIdleMs: 2_000,
    sleepChance: 1,
  };

  it("turns a due Move into a normal Relax dwell instead of retrying rapidly", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0.99 },
      profile: dndProfile,
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("IDLE");

    now = 100;
    expect(scheduler.evaluate(context({
      currentTime: now,
      disturbanceMode: "DND",
    }))).toBe("STAY");
    expect(scheduler.nextDecisionAt).toBe(200);
  });

  it("keeps Sit opportunity and Sleep progression unchanged in DND", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: dndProfile,
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("IDLE");

    now = 1_000;
    expect(scheduler.evaluate(context({
      currentTime: now,
      lastActivityAt: 0,
      disturbanceMode: "DND",
    }))).toBe("STAY");
    now = 1_100;
    expect(scheduler.evaluate(context({
      currentTime: now,
      lastActivityAt: 0,
      disturbanceMode: "DND",
    }))).toBe("SIT");

    scheduler.onEnterBehavior("SIT");
    now = 2_100;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: 0,
      disturbanceMode: "DND",
    }))).toBe("SLEEP");
  });

  it("keeps a due Special pending through DND and starts it only after post-DND grace", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: dndProfile,
      specialAvailable: true,
    });
    scheduler.onEnterBehavior("IDLE");

    scheduler.onDisturbanceModeChanged("DND");
    now = 100;
    expect(scheduler.evaluate(context({
      currentTime: now,
      disturbanceMode: "DND",
      capabilities: { move: true, sit: true, sleep: true, special: true },
    }))).toBe("STAY");
    expect(scheduler.specialPending).toBe(true);

    now = 1_000;
    expect(scheduler.evaluate(context({
      currentTime: now,
      disturbanceMode: "DND",
      capabilities: { move: true, sit: true, sleep: true, special: true },
    }))).toBe("STAY");
    scheduler.onDisturbanceModeChanged("NORMAL");
    expect(scheduler.evaluate(context({
      currentTime: now,
      disturbanceMode: "NORMAL",
      capabilities: { move: true, sit: true, sleep: true, special: true },
    }))).toBe("STAY");

    now = 1_499;
    expect(scheduler.evaluate(context({
      currentTime: now,
      disturbanceMode: "NORMAL",
      capabilities: { move: true, sit: true, sleep: true, special: true },
    }))).toBe("STAY");
    now = 1_500;
    expect(scheduler.evaluate(context({
      currentTime: now,
      disturbanceMode: "NORMAL",
      capabilities: { move: true, sit: true, sleep: true, special: true },
    }))).toBe("SPECIAL");

    scheduler.onEnterBehavior("SPECIAL");
    now = 2_000;
    scheduler.onEnterBehavior("IDLE");
    expect(scheduler.specialPending).toBe(false);
    now = 2_099;
    expect(scheduler.evaluate(context({
      currentTime: now,
      disturbanceMode: "NORMAL",
      capabilities: { move: true, sit: true, sleep: true, special: true },
    }))).toBe("STAY");
    now = 2_100;
    expect(scheduler.evaluate(context({
      currentTime: now,
      disturbanceMode: "NORMAL",
      capabilities: { move: true, sit: true, sleep: true, special: true },
    }))).toBe("SPECIAL");
  });
});

describe("Behavior Scheduler v2.1 normal activity lane", () => {
  const decide = (
    randomValue: number,
    overrides: Partial<SchedulerContext> = {},
  ): string => {
    let now = 1_000_000;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => randomValue },
      profile: PRODUCTION_BEHAVIOR_PROFILE,
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("IDLE");
    now += 20_000;
    return scheduler.evaluate(context({
      currentTime: now,
      lastActivityAt: 0,
      ...overrides,
    }));
  };

  it("keeps high-inactivity Relax decisions in the STAY/MOVE lane", () => {
    expect(decide(0)).toBe("STAY");
    expect(decide(0.99)).toBe("MOVE");
  });

  it("makes Move ineligible until 15s after autonomous Move completion", () => {
    expect(decide(0.99, { lastMoveAt: 1_005_001 })).toBe("STAY");
    expect(decide(0.99, { lastMoveAt: 1_005_000 })).toBe("MOVE");
  });

  it("suppresses but does not ban consecutive Move", () => {
    expect(decide(0.8, { previousAutonomousBehavior: null })).toBe("MOVE");
    expect(decide(0.8, { previousAutonomousBehavior: "MOVE" })).toBe("STAY");
    expect(decide(0.99, { previousAutonomousBehavior: "MOVE" })).toBe("MOVE");
  });
});

describe("Behavior Scheduler v2.1 Special lane", () => {
  const specialProfile = {
    ...PRODUCTION_BEHAVIOR_PROFILE,
    relaxDwellMs: { min: 1_000, max: 1_000 },
    specialDelayMs: { min: 100, max: 100 },
    specialPostInteractionGraceMs: 50,
    postDragRestGraceMs: 50,
  };

  const specialContext = (
    now: number,
    overrides: Partial<SchedulerContext> = {},
  ): SchedulerContext => context({
    currentTime: now,
    capabilities: { move: true, sit: true, sleep: true, special: true },
    ...overrides,
  });

  it("fires an overdue Special at the next safe Relax without another chance roll", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0.99 },
      profile: specialProfile,
      specialAvailable: true,
    });
    scheduler.onEnterBehavior("IDLE");

    now = 100;
    expect(scheduler.evaluate(specialContext(now))).toBe("SPECIAL");
  });

  it("keeps an overdue Special pending until Menu, Drag, scale and Interact grace are safe", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: specialProfile,
      specialAvailable: true,
    });
    scheduler.onEnterBehavior("IDLE");

    now = 100;
    expect(scheduler.evaluate(specialContext(now, { menuOpen: true }))).toBe("STAY");
    expect(scheduler.evaluate(specialContext(now, { dragging: true }))).toBe("STAY");
    expect(scheduler.evaluate(specialContext(now, { scaleTransactionActive: true }))).toBe("STAY");
    expect(scheduler.evaluate(specialContext(now, { lastDragEndAt: 75 }))).toBe("STAY");
    expect(scheduler.evaluate(specialContext(now, { lastInteractionAt: 75 }))).toBe("STAY");

    now = 125;
    expect(scheduler.evaluate(specialContext(now, { lastInteractionAt: 75 }))).toBe("SPECIAL");
  });

  it("never schedules Special without model capability", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: specialProfile,
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("IDLE");

    now = 100;
    expect(scheduler.evaluate(specialContext(now, {
      capabilities: { move: true, sit: true, sleep: true, special: false },
    }))).toBe("STAY");
  });

  it("schedules the next rare-event clock only after Special completion", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: specialProfile,
      specialAvailable: true,
    });
    scheduler.onEnterBehavior("IDLE");
    now = 100;
    expect(scheduler.evaluate(specialContext(now))).toBe("SPECIAL");

    scheduler.onEnterBehavior("SPECIAL");
    now = 500;
    scheduler.onEnterBehavior("IDLE");
    now = 599;
    expect(scheduler.evaluate(specialContext(now))).toBe("STAY");
    now = 600;
    expect(scheduler.evaluate(specialContext(now))).toBe("SPECIAL");
  });
});

describe("Behavior Scheduler v2.1 Rest opportunity lane", () => {
  const restProfile = {
    ...PRODUCTION_BEHAVIOR_PROFILE,
    relaxDwellMs: { min: 100, max: 100 },
    sitEligibleIdleMs: 1_000,
    sitOpportunityDelayMs: { min: 200, max: 200 },
    sitMinimumDurationMs: 300,
    sitDurationMs: { min: 300, max: 300 },
    sitCooldownMs: { min: 500, max: 500 },
    sleepMinIdleMs: 10_000,
  };

  it("schedules one Sit opportunity instead of adding Sit to every Relax decision", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: restProfile,
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("IDLE");

    now = 1_000;
    expect(scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 }))).toBe("STAY");
    now = 1_100;
    expect(scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 }))).toBe("STAY");
    now = 1_199;
    expect(scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 }))).toBe("STAY");
    now = 1_200;
    expect(scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 }))).toBe("SIT");
    expect(scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 }))).toBe("STAY");
  });

  it("holds Sit for one full segment, returns to Relax, then enforces Sit cooldown", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: restProfile,
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("IDLE");
    now = 1_000;
    scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 }));
    now = 1_200;
    expect(scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 }))).toBe("SIT");
    scheduler.onEnterBehavior("SIT");

    now = 1_499;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: 0,
    }))).toBe("STAY");
    now = 1_500;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: 0,
    }))).toBe("RETURN_TO_RELAX");
    scheduler.onEnterBehavior("IDLE");

    now = 1_900;
    expect(scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 }))).toBe("STAY");
    now = 2_000;
    expect(scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 }))).toBe("STAY");
    now = 2_199;
    expect(scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 }))).toBe("STAY");
    now = 2_200;
    expect(scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 }))).toBe("SIT");
  });
});

describe("Behavior Scheduler v2.1 Sleep lane", () => {
  const sleepProfile = {
    ...PRODUCTION_BEHAVIOR_PROFILE,
    sitMinimumDurationMs: 300,
    sitDurationMs: { min: 300, max: 300 },
    sitCooldownMs: { min: 100, max: 100 },
    sleepMinIdleMs: 1_000,
    sleepRetryCooldownMs: 500,
    wakeSleepProtectionMs: 600,
  };

  it("never turns high-inactivity Relax directly into Sleep", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0.99 },
      profile: { ...sleepProfile, relaxDwellMs: { min: 100, max: 100 } },
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("IDLE");
    now = 10_000;
    expect(scheduler.evaluate(context({ currentTime: now, lastActivityAt: 0 })))
      .not.toBe("SLEEP");
  });

  it("attempts Sleep once at the scheduled Sit decision with a deterministic 35% chance", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: sleepProfile,
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("SIT");
    now = 300;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: -1_000,
    }))).toBe("SLEEP");
  });

  it("returns to Relax and blocks another attempt after a failed Sleep roll", () => {
    let now = 0;
    const values = [0, 0.99, 0, 0, 0];
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => values.shift() ?? 0 },
      profile: sleepProfile,
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("SIT");
    now = 300;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: -1_000,
    }))).toBe("RETURN_TO_RELAX");
    scheduler.onEnterBehavior("IDLE");

    now = 400;
    scheduler.onEnterBehavior("SIT");
    now = 700;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: -1_000,
    }))).toBe("RETURN_TO_RELAX");
  });

  it("prevents Sleep during wake protection and keeps Sleep indefinite once entered", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: sleepProfile,
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("SIT");
    now = 300;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: -1_000,
      lastWakeAt: 0,
    }))).toBe("RETURN_TO_RELAX");

    scheduler.onEnterBehavior("IDLE");
    now = 600;
    scheduler.onEnterBehavior("SIT");
    now = 900;
    expect(scheduler.evaluate(context({
      currentBehavior: "SIT",
      currentTime: now,
      lastActivityAt: -1_000,
      lastWakeAt: 0,
    }))).toBe("SLEEP");
    scheduler.onEnterBehavior("SLEEP");
    now = 10_000;
    expect(scheduler.nextDecisionAt).toBeNull();
    expect(scheduler.evaluate(context({
      currentBehavior: "SLEEP",
      currentTime: now,
    }))).toBe("STAY");
  });
});

describe("Behavior Scheduler v2.1 lane priority and protection", () => {
  it("prioritizes an overdue Special over a simultaneous Sit opportunity", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: {
        ...PRODUCTION_BEHAVIOR_PROFILE,
        relaxDwellMs: { min: 1_000, max: 1_000 },
        specialDelayMs: { min: 100, max: 100 },
        sitEligibleIdleMs: 0,
        sitOpportunityDelayMs: { min: 100, max: 100 },
      },
      specialAvailable: true,
    });
    scheduler.onEnterBehavior("IDLE");
    expect(scheduler.evaluate(context({
      currentTime: now,
      capabilities: { move: true, sit: true, sleep: true, special: true },
    }))).toBe("STAY");

    now = 100;
    expect(scheduler.evaluate(context({
      currentTime: now,
      capabilities: { move: true, sit: true, sleep: true, special: true },
    }))).toBe("SPECIAL");
  });

  it("holds Relax through Drag and Interaction grace before starting a full new dwell", () => {
    const protectedProfile = {
      ...PRODUCTION_BEHAVIOR_PROFILE,
      relaxDwellMs: { min: 100, max: 100 },
      postDragRestGraceMs: 50,
      postInteractionRestGraceMs: 50,
    };
    const run = (timestamps: Pick<SchedulerContext, "lastDragEndAt" | "lastInteractionAt">) => {
      let now = 0;
      const scheduler = new BehaviorSchedulerV21({
        clock: { now: () => now },
        random: { next: () => 0.99 },
        profile: protectedProfile,
        specialAvailable: false,
      });
      scheduler.onEnterBehavior("IDLE");
      now = 100;
      const protectedDecision = scheduler.evaluate(context({ currentTime: now, ...timestamps }));
      now = 125;
      const graceBoundaryDecision = scheduler.evaluate(context({ currentTime: now, ...timestamps }));
      now = 200;
      const nextDwellDecision = scheduler.evaluate(context({ currentTime: now, ...timestamps }));
      return { protectedDecision, graceBoundaryDecision, nextDwellDecision };
    };

    expect(run({ lastDragEndAt: 75, lastInteractionAt: null })).toEqual({
      protectedDecision: "STAY",
      graceBoundaryDecision: "STAY",
      nextDwellDecision: "MOVE",
    });
    expect(run({ lastDragEndAt: null, lastInteractionAt: 75 })).toEqual({
      protectedDecision: "STAY",
      graceBoundaryDecision: "STAY",
      nextDwellDecision: "MOVE",
    });
  });

  it("schedules Sit only after wake protection and a fresh opportunity delay", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: {
        ...PRODUCTION_BEHAVIOR_PROFILE,
        relaxDwellMs: { min: 50, max: 50 },
        sitEligibleIdleMs: 0,
        sitOpportunityDelayMs: { min: 100, max: 100 },
        wakeSitProtectionMs: 200,
      },
      specialAvailable: false,
    });
    scheduler.onEnterBehavior("IDLE");
    now = 199;
    expect(scheduler.evaluate(context({ currentTime: now, lastWakeAt: 0 }))).toBe("STAY");
    now = 200;
    expect(scheduler.evaluate(context({ currentTime: now, lastWakeAt: 0 }))).toBe("STAY");
    now = 299;
    expect(scheduler.evaluate(context({ currentTime: now, lastWakeAt: 0 }))).toBe("STAY");
    now = 300;
    expect(scheduler.evaluate(context({ currentTime: now, lastWakeAt: 0 }))).toBe("SIT");
  });

  it("reschedules rather than immediately chaining Sit after Special completion", () => {
    let now = 0;
    const scheduler = new BehaviorSchedulerV21({
      clock: { now: () => now },
      random: { next: () => 0 },
      profile: {
        ...PRODUCTION_BEHAVIOR_PROFILE,
        relaxDwellMs: { min: 50, max: 50 },
        specialDelayMs: { min: 100, max: 100 },
        sitEligibleIdleMs: 0,
        sitOpportunityDelayMs: { min: 100, max: 100 },
        postSpecialRestGraceMs: 50,
      },
      specialAvailable: true,
    });
    scheduler.onEnterBehavior("IDLE");
    scheduler.evaluate(context({
      currentTime: now,
      capabilities: { move: true, sit: true, sleep: true, special: true },
    }));
    now = 100;
    expect(scheduler.evaluate(context({
      currentTime: now,
      capabilities: { move: true, sit: true, sleep: true, special: true },
    }))).toBe("SPECIAL");
    scheduler.onEnterBehavior("SPECIAL");
    now = 500;
    scheduler.onEnterBehavior("IDLE");

    now = 550;
    expect(scheduler.evaluate(context({
      currentTime: now,
      capabilities: { move: true, sit: true, sleep: true, special: false },
    }))).toBe("STAY");
    now = 649;
    expect(scheduler.evaluate(context({
      currentTime: now,
      capabilities: { move: true, sit: true, sleep: true, special: false },
    }))).toBe("STAY");
    now = 650;
    expect(scheduler.evaluate(context({
      currentTime: now,
      capabilities: { move: true, sit: true, sleep: true, special: false },
    }))).toBe("SIT");
  });
});
