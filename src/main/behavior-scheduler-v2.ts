import type { PetEvent, PetState } from "./fsm.js";
import type { PlacementState } from "./presentation-resolver.js";
import type { DisturbanceMode } from "./disturbance-policy.js";

export function behaviorSchedulerV2Query(
  environment: { SPINEPET_SCHEDULER_V2?: string },
): { scheduler?: "v2" } {
  return environment.SPINEPET_SCHEDULER_V2 === "1" ? { scheduler: "v2" } : {};
}

export type SchedulerDecision =
  | "STAY"
  | "MOVE"
  | "SIT"
  | "SLEEP"
  | "SPECIAL"
  | "RETURN_TO_RELAX";

export function schedulerDecisionToEvent(decision: SchedulerDecision): PetEvent | null {
  const events: Record<SchedulerDecision, PetEvent | null> = {
    STAY: null,
    MOVE: "IDLE_TIMEOUT",
    SIT: "SIT_TIMEOUT",
    SLEEP: "SLEEP_TIMEOUT",
    SPECIAL: "SPECIAL_TRIGGER",
    RETURN_TO_RELAX: "RELAX_REQUESTED",
  };
  return events[decision];
}

export interface DurationRange {
  min: number;
  max: number;
}

export interface BehaviorProfile {
  timeScale: number;
  relaxDwellMs: DurationRange;
  sitDwellMs: DurationRange;
  relaxWeights: { stay: number; move: number };
  sitWeights: { stay: number; returnToRelax: number; sleep: number };
  sitMinIdleMs: number;
  sitMediumIdleMs: number;
  sitHighIdleMs: number;
  sitLowWeight: number;
  sitMediumWeight: number;
  sitHighWeight: number;
  sleepMinIdleMs: number;
  specialCooldownMs: number;
  specialWeight: number;
  interactionGraceMs: number;
  dragGraceMs: number;
  wakeGraceMs: number;
  moveCooldownMs: number;
  recentMoveMultiplier: number;
  recentSitMultiplier: number;
}

export const DEFAULT_BEHAVIOR_PROFILE: BehaviorProfile = {
  timeScale: 1,
  relaxDwellMs: { min: 6_000, max: 14_000 },
  sitDwellMs: { min: 12_000, max: 20_000 },
  relaxWeights: { stay: 45, move: 35 },
  sitWeights: { stay: 45, returnToRelax: 35, sleep: 55 },
  sitMinIdleMs: 30_000,
  sitMediumIdleMs: 60_000,
  sitHighIdleMs: 90_000,
  sitLowWeight: 1,
  sitMediumWeight: 15,
  sitHighWeight: 45,
  sleepMinIdleMs: 1_800_000,
  specialCooldownMs: 150_000,
  specialWeight: 2.5,
  interactionGraceMs: 8_000,
  dragGraceMs: 6_000,
  wakeGraceMs: 25_000,
  moveCooldownMs: 10_000,
  recentMoveMultiplier: 0.35,
  recentSitMultiplier: 0.5,
};

const TIMING_KEYS = [
  "sitMinIdleMs",
  "sitMediumIdleMs",
  "sitHighIdleMs",
  "sleepMinIdleMs",
  "specialCooldownMs",
  "interactionGraceMs",
  "dragGraceMs",
  "wakeGraceMs",
  "moveCooldownMs",
] as const satisfies readonly (keyof BehaviorProfile)[];

export function scaleBehaviorProfile(
  profile: BehaviorProfile,
  timeScale: number,
): BehaviorProfile {
  if (!Number.isFinite(timeScale) || timeScale <= 0) {
    throw new Error(`Behavior profile timeScale must be positive; received ${timeScale}`);
  }
  const scaled: BehaviorProfile = {
    ...profile,
    timeScale,
    relaxDwellMs: scaleRange(profile.relaxDwellMs, timeScale),
    sitDwellMs: scaleRange(profile.sitDwellMs, timeScale),
    relaxWeights: { ...profile.relaxWeights },
    sitWeights: { ...profile.sitWeights },
  };
  for (const key of TIMING_KEYS) scaled[key] = Math.round(profile[key] * timeScale);
  return scaled;
}

function scaleRange(range: DurationRange, timeScale: number): DurationRange {
  return {
    min: Math.round(range.min * timeScale),
    max: Math.round(range.max * timeScale),
  };
}

export interface SchedulerCapabilities {
  move: boolean;
  sit: boolean;
  sleep: boolean;
  special: boolean;
}

export interface SchedulerContext {
  currentBehavior: PetState;
  currentPlacement: PlacementState;
  currentTime: number;
  behaviorEnteredAt: number;
  lastActivityAt: number;
  previousBehavior: PetState | null;
  previousAutonomousBehavior: SchedulerDecision | null;
  lastMoveAt: number | null;
  lastSitAt: number | null;
  lastSpecialAt: number | null;
  lastWakeAt: number | null;
  lastDragEndAt: number | null;
  lastInteractionAt: number | null;
  capabilities: SchedulerCapabilities;
  dragging: boolean;
  menuOpen: boolean;
  sessionRunning: boolean;
  disturbanceMode: DisturbanceMode;
  scaleTransactionActive?: boolean;
}

export interface SchedulerClock {
  now(): number;
}

export interface SchedulerRandom {
  next(): number;
}

export interface BehaviorSchedulerV2Options {
  clock: SchedulerClock;
  random: SchedulerRandom;
  profile?: BehaviorProfile;
}

export class BehaviorSchedulerV2 {
  readonly #clock: SchedulerClock;
  readonly #random: SchedulerRandom;
  readonly #profile: BehaviorProfile;
  #nextDecisionAt: number | null = null;

  constructor(options: BehaviorSchedulerV2Options) {
    this.#clock = options.clock;
    this.#random = options.random;
    this.#profile = options.profile ?? DEFAULT_BEHAVIOR_PROFILE;
  }

  get nextDecisionAt(): number | null {
    return this.#nextDecisionAt;
  }

  onEnterBehavior(behavior: PetState): void {
    if (behavior === "IDLE") {
      this.#arm(this.#profile.relaxDwellMs);
      return;
    }
    if (behavior === "SIT") {
      this.#arm(this.#profile.sitDwellMs);
      return;
    }
    this.#nextDecisionAt = null;
  }

  onUserActivity(behavior: PetState): void {
    if (behavior === "IDLE") this.#arm(this.#profile.relaxDwellMs);
    if (behavior === "SIT") this.#arm(this.#profile.sitDwellMs);
  }

  evaluate(context: SchedulerContext): SchedulerDecision {
    if (context.currentBehavior === "SLEEP") return "STAY";
    if (schedulerBlocked(context)) return "STAY";
    if (this.#nextDecisionAt === null || this.#clock.now() < this.#nextDecisionAt) return "STAY";
    if (context.currentBehavior !== "IDLE" && context.currentBehavior !== "SIT") return "STAY";

    const decision = selectWeightedDecision(
      eligibleDecisions(context, this.#profile),
      this.#random.next(),
    );
    if (decision === "STAY") {
      this.#arm(context.currentBehavior === "SIT"
        ? this.#profile.sitDwellMs
        : this.#profile.relaxDwellMs);
    }
    else this.#nextDecisionAt = null;
    return decision;
  }

  #arm(range: DurationRange): void {
    this.#nextDecisionAt = this.#clock.now() + randomDuration(range, this.#random.next());
  }
}

export interface WeightedDecision {
  decision: SchedulerDecision;
  weight: number;
}

export function eligibleDecisions(
  context: SchedulerContext,
  profile: BehaviorProfile = DEFAULT_BEHAVIOR_PROFILE,
): WeightedDecision[] {
  if (schedulerBlocked(context)) return [{ decision: "STAY", weight: 1 }];
  if (context.currentBehavior === "SIT") return sitCandidates(context, profile);
  if (context.currentBehavior !== "IDLE") return [{ decision: "STAY", weight: 1 }];

  const inactivityMs = elapsedSince(context.currentTime, context.lastActivityAt);
  const interactionGrace = withinGrace(
    context.currentTime,
    context.lastInteractionAt,
    profile.interactionGraceMs,
  );
  const dragGrace = withinGrace(context.currentTime, context.lastDragEndAt, profile.dragGraceMs);
  const wakeGrace = withinGrace(context.currentTime, context.lastWakeAt, profile.wakeGraceMs);
  const candidates: WeightedDecision[] = [
    { decision: "STAY", weight: profile.relaxWeights.stay },
  ];

  if (context.capabilities.move
    && !dragGrace
    && !withinGrace(context.currentTime, context.lastMoveAt, profile.moveCooldownMs)) {
    candidates.push({
      decision: "MOVE",
      weight: profile.relaxWeights.move
        * (context.previousAutonomousBehavior === "MOVE" ? profile.recentMoveMultiplier : 1),
    });
  }
  if (context.capabilities.sit && !interactionGrace && !dragGrace && !wakeGrace
    && inactivityMs >= profile.sitMinIdleMs) {
    candidates.push({
      decision: "SIT",
      weight: sitWeight(inactivityMs, profile)
        * (context.previousAutonomousBehavior === "SIT" ? profile.recentSitMultiplier : 1),
    });
  }
  if (context.capabilities.special && !interactionGrace && !dragGrace
    && !withinGrace(context.currentTime, context.lastSpecialAt, profile.specialCooldownMs)) {
    candidates.push({ decision: "SPECIAL", weight: profile.specialWeight });
  }
  return candidates;
}

function sitCandidates(
  context: SchedulerContext,
  profile: BehaviorProfile,
): WeightedDecision[] {
  const candidates: WeightedDecision[] = [
    { decision: "STAY", weight: profile.sitWeights.stay },
    { decision: "RETURN_TO_RELAX", weight: profile.sitWeights.returnToRelax },
  ];
  const sleepBlocked = withinGrace(
    context.currentTime,
    context.lastInteractionAt,
    profile.interactionGraceMs,
  ) || withinGrace(context.currentTime, context.lastDragEndAt, profile.dragGraceMs)
    || withinGrace(context.currentTime, context.lastWakeAt, profile.wakeGraceMs);
  if (context.capabilities.sleep && !sleepBlocked
    && elapsedSince(context.currentTime, context.lastActivityAt) >= profile.sleepMinIdleMs) {
    candidates.push({ decision: "SLEEP", weight: profile.sitWeights.sleep });
  }
  return candidates;
}

function schedulerBlocked(context: SchedulerContext): boolean {
  return !context.sessionRunning
    || context.menuOpen
    || context.dragging
    || context.currentPlacement === "DRAGGING";
}

function sitWeight(inactivityMs: number, profile: BehaviorProfile): number {
  if (inactivityMs < profile.sitMinIdleMs) return 0;
  if (inactivityMs < profile.sitMediumIdleMs) {
    return interpolate(
      profile.sitLowWeight,
      profile.sitMediumWeight,
      (inactivityMs - profile.sitMinIdleMs)
        / (profile.sitMediumIdleMs - profile.sitMinIdleMs),
    );
  }
  if (inactivityMs < profile.sitHighIdleMs) {
    return interpolate(
      profile.sitMediumWeight,
      profile.sitHighWeight,
      (inactivityMs - profile.sitMediumIdleMs)
        / (profile.sitHighIdleMs - profile.sitMediumIdleMs),
    );
  }
  return profile.sitHighWeight;
}

function interpolate(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}

function elapsedSince(now: number, timestamp: number): number {
  return Math.max(0, now - timestamp);
}

function withinGrace(now: number, timestamp: number | null, durationMs: number): boolean {
  return timestamp !== null && elapsedSince(now, timestamp) < durationMs;
}

function selectWeightedDecision(
  candidates: WeightedDecision[],
  randomValue: number,
): SchedulerDecision {
  const positive = candidates.filter((candidate) => candidate.weight > 0);
  const total = positive.reduce((sum, candidate) => sum + candidate.weight, 0);
  if (!positive.length || total <= 0) return "STAY";
  let cursor = Math.min(Math.max(randomValue, 0), 1 - Number.EPSILON) * total;
  for (const candidate of positive) {
    cursor -= candidate.weight;
    if (cursor < 0) return candidate.decision;
  }
  return positive.at(-1)?.decision ?? "STAY";
}

function randomDuration(range: DurationRange, randomValue: number): number {
  if (range.min > range.max || range.min < 0) {
    throw new Error(`Invalid behavior duration range ${range.min}..${range.max}`);
  }
  const unit = Math.min(Math.max(randomValue, 0), 1);
  return range.min + Math.floor(unit * (range.max - range.min));
}
