import {
  animationForState,
  type AnimationCatalog,
  type MoveDirection,
  type PetState,
} from "./fsm.js";

export type PlacementState = "STATIONARY" | "AUTO_MOVING" | "DRAGGING";

export const DRAG_PRESENTATION_CONFIG = {
  moveEnterPixelsPerSecond: 70,
  moveExitPixelsPerSecond: 35,
  facingSwitchPixelsPerSecond: 110,
  horizontalDominance: 1.25,
  velocitySmoothingMs: 75,
} as const;

export interface PresentationDecision {
  animation: string;
  moving: boolean;
  facing: MoveDirection;
}

export interface PresentationInput {
  behavior: PetState;
  placement: PlacementState;
  velocity: { x: number; y: number };
  moving: boolean;
  facing: MoveDirection;
  catalog: AnimationCatalog;
}

export class DragVelocityTracker {
  #point: { x: number; y: number } | undefined;
  #timestamp = 0;
  #velocity = { x: 0, y: 0 };

  begin(point: { x: number; y: number }, timestamp: number): void {
    this.#point = { ...point };
    this.#timestamp = timestamp;
    this.#velocity = { x: 0, y: 0 };
  }

  sample(point: { x: number; y: number }, timestamp: number): void {
    if (!this.#point) {
      this.begin(point, timestamp);
      return;
    }
    const elapsedMs = timestamp - this.#timestamp;
    if (elapsedMs <= 0) {
      this.#point = { ...point };
      return;
    }
    const retained = Math.exp(-elapsedMs / DRAG_PRESENTATION_CONFIG.velocitySmoothingMs);
    const sampleWeight = 1 - retained;
    this.#velocity = {
      x: this.#velocity.x * retained
        + ((point.x - this.#point.x) * 1_000 / elapsedMs) * sampleWeight,
      y: this.#velocity.y * retained
        + ((point.y - this.#point.y) * 1_000 / elapsedMs) * sampleWeight,
    };
    this.#point = { ...point };
    this.#timestamp = timestamp;
  }

  velocityAt(timestamp: number): { x: number; y: number } {
    const elapsedMs = Math.max(0, timestamp - this.#timestamp);
    const retained = Math.exp(-elapsedMs / DRAG_PRESENTATION_CONFIG.velocitySmoothingMs);
    return {
      x: this.#velocity.x * retained,
      y: this.#velocity.y * retained,
    };
  }

  reset(): void {
    this.#point = undefined;
    this.#timestamp = 0;
    this.#velocity = { x: 0, y: 0 };
  }
}

export function behaviorAfterManualDrag(behavior: PetState): PetState {
  return behavior === "IDLE" || behavior === "MOVE" ? "IDLE" : behavior;
}

export function resolvePresentation(input: PresentationInput): PresentationDecision {
  const committed = input.behavior === "INTERACT"
    || input.behavior === "SIT"
    || input.behavior === "SLEEP"
    || input.behavior === "SPECIAL";
  if (input.placement === "DRAGGING" && !committed) {
    const horizontalSpeed = Math.abs(input.velocity.x);
    const horizontal = horizontalSpeed
      > Math.abs(input.velocity.y) * DRAG_PRESENTATION_CONFIG.horizontalDominance;
    const movementThreshold = input.moving
      ? DRAG_PRESENTATION_CONFIG.moveExitPixelsPerSecond
      : DRAG_PRESENTATION_CONFIG.moveEnterPixelsPerSecond;
    const moving = horizontal && horizontalSpeed >= movementThreshold;
    let facing = input.facing;
    if (moving
      && Math.sign(input.velocity.x) !== facing
      && horizontalSpeed >= DRAG_PRESENTATION_CONFIG.facingSwitchPixelsPerSecond) {
      facing = input.velocity.x < 0 ? -1 : 1;
    }
    return {
      animation: moving ? input.catalog.move : input.catalog.idle,
      moving,
      facing,
    };
  }

  return {
    animation: animationForState(input.behavior, input.catalog),
    moving: input.behavior === "MOVE",
    facing: input.facing,
  };
}
