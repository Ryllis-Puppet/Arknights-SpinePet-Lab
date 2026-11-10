import type { PetState } from "./fsm.js";
import {
  evaluateDisturbancePolicy,
  type DisturbanceMode,
} from "./disturbance-policy.js";
import type {
  DurationRange,
  SchedulerClock,
  SchedulerContext,
  SchedulerDecision,
  SchedulerRandom,
} from "./behavior-scheduler-v2.js";

export interface BehaviorProfileV21 {
  relaxDwellMs: DurationRange;
  normalWeights: { stay: number; move: number };
  moveCooldownMs: number;
  recentMoveMultiplier: number;
  specialDelayMs: DurationRange;
  sitEligibleIdleMs: number;
  sitOpportunityDelayMs: DurationRange;
  sitMinimumDurationMs: number;
  sitDurationMs: DurationRange;
  sitCooldownMs: DurationRange;
  sleepMinIdleMs: number;
  sleepChance: number;
  sleepRetryCooldownMs: number;
  wakeSitProtectionMs: number;
  wakeSleepProtectionMs: number;
  postDragRestGraceMs: number;
  postInteractionRestGraceMs: number;
  specialPostInteractionGraceMs: number;
  postSpecialRestGraceMs: number;
  postDndGraceMs: number;
}

export const PRODUCTION_BEHAVIOR_PROFILE: BehaviorProfileV21 = {
  relaxDwellMs: { min: 8_000, max: 18_000 },
  normalWeights: { stay: 65, move: 35 },
  moveCooldownMs: 15_000,
  recentMoveMultiplier: 0.35,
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
};

export const DEBUG_ACCEPTANCE_BEHAVIOR_PROFILE: BehaviorProfileV21 = {
  relaxDwellMs: { min: 4_000, max: 8_000 },
  normalWeights: { stay: 65, move: 35 },
  moveCooldownMs: 8_000,
  recentMoveMultiplier: 0.35,
  specialDelayMs: { min: 25_000, max: 45_000 },
  sitEligibleIdleMs: 60_000,
  sitOpportunityDelayMs: { min: 15_000, max: 30_000 },
  sitMinimumDurationMs: 10_000,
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
};

interface BehaviorSchedulerV21Options {
  clock: SchedulerClock;
  random: SchedulerRandom;
  profile: BehaviorProfileV21;
  specialAvailable: boolean;
}

export class BehaviorSchedulerV21 {
  readonly #clock: SchedulerClock;
  readonly #random: SchedulerRandom;
  readonly #profile: BehaviorProfileV21;
  readonly #specialAvailable: boolean;
  #currentBehavior: PetState = "IDLE";
  #nextRelaxDecisionAt: number | null = null;
  #nextSpecialAt: number | null = null;
  #specialDeferredUntil: number | null = null;
  #nextSitOpportunityAt: number | null = null;
  #sitDeferredUntil: number | null = null;
  #sitDecisionAt: number | null = null;
  #sitCooldownUntil = 0;
  #sleepRetryCooldownUntil = 0;
  #postSpecialRestUntil = 0;
  #disturbanceMode: DisturbanceMode = "NORMAL";
  #specialPending = false;
  #postDndGraceUntil = 0;

  constructor(options: BehaviorSchedulerV21Options) {
    this.#clock = options.clock;
    this.#random = options.random;
    this.#profile = options.profile;
    this.#specialAvailable = options.specialAvailable;
    if (this.#specialAvailable) this.#scheduleNextSpecial();
  }

  get nextDecisionAt(): number | null {
    if (this.#currentBehavior === "SIT") return this.#sitDecisionAt;
    if (this.#currentBehavior !== "IDLE") return null;
    return earliest(
      this.#nextRelaxDecisionAt,
      this.#specialDecisionAt(),
      this.#nextSitOpportunityAt === null
        ? null
        : Math.max(this.#nextSitOpportunityAt, this.#sitDeferredUntil ?? 0),
    );
  }

  get specialPending(): boolean {
    return this.#specialPending;
  }

  onDisturbanceModeChanged(mode: DisturbanceMode): void {
    if (mode === this.#disturbanceMode) return;
    const previousMode = this.#disturbanceMode;
    this.#disturbanceMode = mode;
    if (previousMode === "DND" && mode === "NORMAL" && this.#specialPending) {
      this.#postDndGraceUntil = this.#clock.now() + this.#profile.postDndGraceMs;
      this.#specialDeferredUntil = Math.max(
        this.#specialDeferredUntil ?? 0,
        this.#postDndGraceUntil,
      );
    }
  }

  onEnterBehavior(behavior: PetState): void {
    const previousBehavior = this.#currentBehavior;
    this.#currentBehavior = behavior;
    if (previousBehavior === "SPECIAL" && behavior === "IDLE") {
      this.#scheduleNextSpecial();
      this.#postSpecialRestUntil = this.#clock.now() + this.#profile.postSpecialRestGraceMs;
    }
    if (previousBehavior === "SIT" && behavior === "IDLE") {
      this.#sitCooldownUntil = this.#clock.now()
        + randomDuration(this.#profile.sitCooldownMs, this.#random.next());
      this.#nextSitOpportunityAt = null;
      this.#sitDeferredUntil = null;
    }
    if (behavior === "SIT") {
      this.#sitDecisionAt = this.#clock.now()
        + Math.max(
          this.#profile.sitMinimumDurationMs,
          randomDuration(this.#profile.sitDurationMs, this.#random.next()),
        );
      this.#nextRelaxDecisionAt = null;
      this.#nextSitOpportunityAt = null;
      this.#sitDeferredUntil = null;
      return;
    }
    if (behavior === "IDLE") {
      this.#sitDecisionAt = null;
      this.#nextRelaxDecisionAt = this.#clock.now()
        + randomDuration(this.#profile.relaxDwellMs, this.#random.next());
      return;
    }
    this.#nextRelaxDecisionAt = null;
  }

  onUserActivity(behavior: PetState): void {
    this.#nextSitOpportunityAt = null;
    this.#sitDeferredUntil = null;
    if (behavior === "IDLE") this.onEnterBehavior("IDLE");
    if (behavior === "SIT") {
      this.#sitDecisionAt = this.#clock.now()
        + Math.max(
          this.#profile.sitMinimumDurationMs,
          randomDuration(this.#profile.sitDurationMs, this.#random.next()),
        );
    }
  }

  evaluate(context: SchedulerContext): SchedulerDecision {
    const now = this.#clock.now();
    this.onDisturbanceModeChanged(context.disturbanceMode);
    if (schedulerBlocked(context)) return "STAY";
    if (context.currentBehavior === "SIT") {
      if (this.#sitDecisionAt === null || now < this.#sitDecisionAt) return "STAY";
      this.#sitDecisionAt = null;
      const inactivityMs = Math.max(0, now - context.lastActivityAt);
      const wakeSleepReadyAt = context.lastWakeAt === null
        ? 0
        : context.lastWakeAt + this.#profile.wakeSleepProtectionMs;
      const sleepEligible = context.capabilities.sleep
        && inactivityMs >= this.#profile.sleepMinIdleMs
        && now >= this.#sleepRetryCooldownUntil
        && now >= wakeSleepReadyAt;
      if (sleepEligible) {
        if (clampUnit(this.#random.next()) < this.#profile.sleepChance) return "SLEEP";
        this.#sleepRetryCooldownUntil = now + this.#profile.sleepRetryCooldownMs;
      }
      return "RETURN_TO_RELAX";
    }
    if (context.currentBehavior !== "IDLE") return "STAY";

    this.#syncSitOpportunity(now, context);

    if (this.#specialDue(now, context)) {
      this.#specialPending = true;
      const policy = evaluateDisturbancePolicy({
        mode: context.disturbanceMode,
        behavior: context.currentBehavior,
        placement: context.currentPlacement,
        specialPending: this.#specialPending,
      });
      if (!policy.canStartSpecial) {
        this.#specialDeferredUntil = null;
      } else {
        const interactionReadyAt = context.lastInteractionAt === null
          ? now
          : context.lastInteractionAt + this.#profile.specialPostInteractionGraceMs;
        const dragReadyAt = context.lastDragEndAt === null
          ? now
          : context.lastDragEndAt + this.#profile.postDragRestGraceMs;
        const safeAt = Math.max(interactionReadyAt, dragReadyAt, this.#postDndGraceUntil);
        if (now < safeAt || context.scaleTransactionActive) {
          this.#specialDeferredUntil = Math.max(safeAt, now);
          return "STAY";
        }
        this.#nextSpecialAt = null;
        this.#specialPending = false;
        this.#specialDeferredUntil = null;
        this.#postDndGraceUntil = 0;
        this.#nextSitOpportunityAt = null;
        this.#sitDeferredUntil = null;
        this.#nextRelaxDecisionAt = null;
        return "SPECIAL";
      }
    }

    if (this.#sitOpportunityDue(now, context)) {
      const readyAt = this.#restReadyAt(context);
      if (now < readyAt) {
        this.#sitDeferredUntil = readyAt;
        return "STAY";
      }
      this.#nextSitOpportunityAt = null;
      this.#sitDeferredUntil = null;
      this.#nextRelaxDecisionAt = null;
      return "SIT";
    }

    if (this.#nextRelaxDecisionAt === null || now < this.#nextRelaxDecisionAt) return "STAY";
    const normalActivityReadyAt = Math.max(
      context.lastDragEndAt === null
        ? 0
        : context.lastDragEndAt + this.#profile.postDragRestGraceMs,
      context.lastInteractionAt === null
        ? 0
        : context.lastInteractionAt + this.#profile.postInteractionRestGraceMs,
    );
    if (now < normalActivityReadyAt) {
      this.onEnterBehavior("IDLE");
      return "STAY";
    }

    const moveOnCooldown = context.lastMoveAt !== null
      && now - context.lastMoveAt < this.#profile.moveCooldownMs;
    const disturbance = evaluateDisturbancePolicy({
      mode: context.disturbanceMode,
      behavior: context.currentBehavior,
      placement: context.currentPlacement,
      specialPending: this.#specialPending,
    });
    const moveWeight = context.capabilities.move
      && disturbance.canStartAutoMove
      && !moveOnCooldown
      ? this.#profile.normalWeights.move
        * (context.previousAutonomousBehavior === "MOVE"
          ? this.#profile.recentMoveMultiplier
          : 1)
      : 0;
    const decision = weightedNormalDecision(
      this.#profile.normalWeights.stay,
      moveWeight,
      this.#random.next(),
    );
    if (decision === "STAY") this.onEnterBehavior("IDLE");
    else this.#nextRelaxDecisionAt = null;
    return decision;
  }

  #specialDue(now: number, context: SchedulerContext): boolean {
    return this.#specialAvailable
      && context.capabilities.special
      && this.#nextSpecialAt !== null
      && now >= this.#nextSpecialAt;
  }

  #scheduleNextSpecial(): void {
    this.#nextSpecialAt = this.#clock.now()
      + randomDuration(this.#profile.specialDelayMs, this.#random.next());
    this.#specialDeferredUntil = null;
    this.#specialPending = false;
    this.#postDndGraceUntil = 0;
  }

  #specialDecisionAt(): number | null {
    if (this.#nextSpecialAt === null) return null;
    if (this.#specialPending && this.#disturbanceMode === "DND") return null;
    return Math.max(
      this.#nextSpecialAt,
      this.#specialDeferredUntil ?? 0,
      this.#specialPending ? this.#postDndGraceUntil : 0,
    );
  }

  #syncSitOpportunity(now: number, context: SchedulerContext): void {
    const inactivityMs = Math.max(0, now - context.lastActivityAt);
    if (!context.capabilities.sit || inactivityMs < this.#profile.sitEligibleIdleMs) {
      this.#nextSitOpportunityAt = null;
      this.#sitDeferredUntil = null;
      return;
    }
    if (this.#nextSitOpportunityAt !== null
      || now < this.#sitCooldownUntil
      || now < this.#restReadyAt(context)) return;
    this.#nextSitOpportunityAt = now
      + randomDuration(this.#profile.sitOpportunityDelayMs, this.#random.next());
  }

  #sitOpportunityDue(now: number, context: SchedulerContext): boolean {
    return context.capabilities.sit
      && this.#nextSitOpportunityAt !== null
      && now >= this.#nextSitOpportunityAt;
  }

  #restReadyAt(context: SchedulerContext): number {
    const wakeReadyAt = context.lastWakeAt === null
      ? 0
      : context.lastWakeAt + this.#profile.wakeSitProtectionMs;
    const dragReadyAt = context.lastDragEndAt === null
      ? 0
      : context.lastDragEndAt + this.#profile.postDragRestGraceMs;
    const interactionReadyAt = context.lastInteractionAt === null
      ? 0
      : context.lastInteractionAt + this.#profile.postInteractionRestGraceMs;
    return Math.max(
      wakeReadyAt,
      dragReadyAt,
      interactionReadyAt,
      this.#sitCooldownUntil,
      this.#postSpecialRestUntil,
    );
  }
}

function weightedNormalDecision(
  stayWeight: number,
  moveWeight: number,
  randomValue: number,
): "STAY" | "MOVE" {
  if (moveWeight <= 0) return "STAY";
  const total = stayWeight + moveWeight;
  return clampUnit(randomValue) * total < stayWeight ? "STAY" : "MOVE";
}

function randomDuration(range: DurationRange, randomValue: number): number {
  const unit = Math.min(clampUnit(randomValue), 1 - Number.EPSILON);
  return range.min + Math.floor(unit * (range.max - range.min + 1));
}

function clampUnit(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

function earliest(...values: Array<number | null>): number | null {
  const present = values.filter((value): value is number => value !== null);
  return present.length ? Math.min(...present) : null;
}

function schedulerBlocked(context: SchedulerContext): boolean {
  return !context.sessionRunning
    || context.menuOpen
    || context.dragging
    || context.currentPlacement === "DRAGGING";
}
