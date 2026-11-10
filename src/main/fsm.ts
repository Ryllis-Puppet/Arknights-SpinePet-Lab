import { detectAnimationCapabilities } from "./animation-capabilities.js";

export type PetState = "IDLE" | "MOVE" | "INTERACT" | "SIT" | "SLEEP" | "SPECIAL";

export type PetEvent =
  | "IDLE_TIMEOUT"
  | "MOVE_FINISHED"
  | "INTERACT_REQUESTED"
  | "RELAX_REQUESTED"
  | "INTERACT_COMPLETE"
  | "SIT_TIMEOUT"
  | "SIT_DWELL_TIMEOUT"
  | "SLEEP_TIMEOUT"
  | "SPECIAL_TRIGGER"
  | "SPECIAL_COMPLETE";

export type MoveDirection = -1 | 1;

export class TransitionRevision {
  #current = 0;

  get current(): number {
    return this.#current;
  }

  advance(): number {
    this.#current += 1;
    return this.#current;
  }

  isCurrent(revision: number): boolean {
    return revision === this.#current;
  }

  runIfCurrent(revision: number, effect: () => void): boolean {
    if (!this.isCurrent(revision)) return false;
    effect();
    return true;
  }
}

export interface AnimationCatalog {
  idle: string;
  move: string;
  interact?: string;
  sit: string;
  sleep: string;
  special?: string;
}

export interface BehaviorConfig {
  idleMinMs: number;
  idleMaxMs: number;
  moveMinMs: number;
  moveMaxMs: number;
  moveSpeedPixelsPerSecond: number;
  sitMinimumDurationMs: number;
  sitAfterMs: number;
  sleepAfterMs: number;
  specialCooldownMs: number;
  specialChance: number;
}

export const BEHAVIOR_CONFIG: BehaviorConfig = {
  idleMinMs: 20_000,
  idleMaxMs: 30_000,
  moveMinMs: 2_200,
  moveMaxMs: 4_000,
  moveSpeedPixelsPerSecond: 90,
  sitMinimumDurationMs: 10_000,
  sitAfterMs: 45_000,
  sleepAfterMs: 1_800_000,
  specialCooldownMs: 20_000,
  specialChance: 0.07,
};

export const DEBUG_BEHAVIOR_CONFIG: BehaviorConfig = {
  idleMinMs: 1_500,
  idleMaxMs: 2_500,
  moveMinMs: 1_500,
  moveMaxMs: 2_500,
  moveSpeedPixelsPerSecond: 90,
  sitMinimumDurationMs: 10_000,
  sitAfterMs: 14_000,
  sleepAfterMs: 28_000,
  specialCooldownMs: 3_000,
  specialChance: 0.35,
};

export function mapAnimations(names: string[]): AnimationCatalog {
  const capabilities = detectAnimationCapabilities(names);
  const idle = availableAnimation(capabilities.relax);
  const move = availableAnimation(capabilities.move);
  const interact = availableAnimation(capabilities.interact);
  const sit = availableAnimation(capabilities.sit);
  const sleep = availableAnimation(capabilities.sleep);
  const special = availableAnimation(capabilities.special);
  if (!idle || !move || !sit || !sleep) {
    throw new Error(`Desktop behavior requires idle, move, sit and sleep animations; found: ${names.join(", ")}`);
  }
  return {
    idle,
    move,
    sit,
    sleep,
    ...(interact ? { interact } : {}),
    ...(special ? { special } : {}),
  };
}

function availableAnimation(capability: {
  status: "unknown" | "available" | "unavailable";
  animation: string | null;
}): string | undefined {
  return capability.status === "available" ? capability.animation ?? undefined : undefined;
}

export function animationForState(state: PetState, catalog: AnimationCatalog): string {
  const keys: Record<PetState, keyof AnimationCatalog> = {
    IDLE: "idle",
    MOVE: "move",
    INTERACT: "interact",
    SIT: "sit",
    SLEEP: "sleep",
    SPECIAL: "special",
  };
  const key = keys[state];
  const animation = catalog[key];
  if (!animation) throw new Error(`Desktop behavior ${state} is unavailable for this model`);
  return animation;
}

export function animationLoopsForState(state: PetState): boolean {
  return state !== "INTERACT" && state !== "SPECIAL";
}

export function transitionPetState(state: PetState, event: PetEvent): PetState {
  if (event === "INTERACT_REQUESTED" && (state === "IDLE" || state === "MOVE")) {
    return "INTERACT";
  }
  if (event === "RELAX_REQUESTED"
    && (state === "MOVE" || state === "SIT" || state === "SLEEP")) {
    return "IDLE";
  }
  if (state === "IDLE" && event === "IDLE_TIMEOUT") return "MOVE";
  if (state === "IDLE" && event === "SIT_TIMEOUT") return "SIT";
  if (state === "SIT" && event === "SIT_DWELL_TIMEOUT") return "IDLE";
  if ((state === "IDLE" || state === "SIT") && event === "SLEEP_TIMEOUT") return "SLEEP";
  if (state === "IDLE" && event === "SPECIAL_TRIGGER") return "SPECIAL";
  if (state === "MOVE" && event === "MOVE_FINISHED") return "IDLE";
  if (state === "INTERACT" && event === "INTERACT_COMPLETE") return "IDLE";
  if (state === "SPECIAL" && event === "SPECIAL_COMPLETE") return "IDLE";
  return state;
}

export function selectAutomaticEvent(
  state: PetState,
  inactivityMs: number,
  specialCooldownElapsedMs: number,
  specialAvailable: boolean,
  random = Math.random,
  config: BehaviorConfig = BEHAVIOR_CONFIG,
  behaviorDurationMs = Infinity,
  sitAlreadyTakenForCurrentInactivity = false,
  voicePlaying = false,
): PetEvent | null {
  if (state === "SIT") {
    if (behaviorDurationMs < config.sitMinimumDurationMs) return null;
    return inactivityMs >= config.sleepAfterMs && !voicePlaying ? "SLEEP_TIMEOUT" : "SIT_DWELL_TIMEOUT";
  }
  if (state !== "IDLE") return null;
  if (inactivityMs >= config.sleepAfterMs && !voicePlaying) return "SLEEP_TIMEOUT";
  if (inactivityMs >= config.sitAfterMs && !sitAlreadyTakenForCurrentInactivity) {
    return "SIT_TIMEOUT";
  }
  if (specialAvailable
    && specialCooldownElapsedMs >= config.specialCooldownMs
    && random() < config.specialChance) {
    return "SPECIAL_TRIGGER";
  }
  return "IDLE_TIMEOUT";
}

export function randomDuration(minMs: number, maxMs: number, random = Math.random): number {
  if (minMs > maxMs || minMs < 0) throw new Error(`Invalid duration range ${minMs}..${maxMs}`);
  return minMs + Math.floor(random() * (maxMs - minMs + 1));
}

