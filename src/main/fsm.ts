export type PetState = "IDLE" | "MOVE" | "INTERACT";

export type PetEvent =
  | "IDLE_TIMEOUT"
  | "MOVE_FINISHED"
  | "CLICK"
  | "INTERACT_COMPLETE";

export type MoveDirection = -1 | 1;

export interface AnimationCatalog {
  idle: string;
  move: string;
  interact: string;
}

export interface BehaviorConfig {
  idleMinMs: number;
  idleMaxMs: number;
  moveMinMs: number;
  moveMaxMs: number;
  moveSpeedPixelsPerSecond: number;
}

export const BEHAVIOR_CONFIG: BehaviorConfig = {
  idleMinMs: 4_000,
  idleMaxMs: 7_000,
  moveMinMs: 2_200,
  moveMaxMs: 4_000,
  moveSpeedPixelsPerSecond: 90,
};

const CANDIDATES: Record<keyof AnimationCatalog, string[]> = {
  idle: ["Relax", "Idle", "Default", "Stand"],
  move: ["Move", "Walk", "Run"],
  interact: ["Interact", "Touch"],
};

export function mapAnimations(names: string[]): AnimationCatalog {
  const lookup = new Map(names.map((name) => [name.toLowerCase(), name]));
  const find = (key: keyof AnimationCatalog) =>
    CANDIDATES[key].map((name) => lookup.get(name.toLowerCase())).find(Boolean);
  const idle = find("idle");
  const move = find("move");
  const interact = find("interact");
  if (!idle || !move || !interact) {
    throw new Error(`Desktop behavior requires idle, move and interact animations; found: ${names.join(", ")}`);
  }
  return { idle, move, interact };
}

export function animationForState(state: PetState, catalog: AnimationCatalog): string {
  const key: keyof AnimationCatalog = state === "IDLE"
    ? "idle"
    : state === "MOVE"
      ? "move"
      : "interact";
  return catalog[key];
}

export function transitionPetState(state: PetState, event: PetEvent): PetState {
  if (event === "CLICK" && state !== "INTERACT") return "INTERACT";
  if (state === "IDLE" && event === "IDLE_TIMEOUT") return "MOVE";
  if (state === "MOVE" && event === "MOVE_FINISHED") return "IDLE";
  if (state === "INTERACT" && event === "INTERACT_COMPLETE") return "IDLE";
  return state;
}

export function randomDuration(minMs: number, maxMs: number, random = Math.random): number {
  if (minMs > maxMs || minMs < 0) throw new Error(`Invalid duration range ${minMs}..${maxMs}`);
  return minMs + Math.floor(random() * (maxMs - minMs + 1));
}

