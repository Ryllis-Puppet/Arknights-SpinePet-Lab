import type { PetState } from "./fsm.js";

export interface Point {
  x: number;
  y: number;
}

export interface InteractionBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DisplayTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
}

export type InteractionPose = Exclude<PetState, "SPECIAL">;

export function interactionPoseForState(state: PetState): InteractionPose {
  return state === "SPECIAL" ? "IDLE" : state;
}

export function transformInteractionBounds(
  localBounds: InteractionBounds,
  transform: DisplayTransform,
): InteractionBounds {
  const left = transform.x + localBounds.x * transform.scaleX;
  const right = transform.x + (localBounds.x + localBounds.width) * transform.scaleX;
  const top = transform.y + localBounds.y * transform.scaleY;
  const bottom = transform.y + (localBounds.y + localBounds.height) * transform.scaleY;

  return {
    x: Math.min(left, right),
    y: Math.min(top, bottom),
    width: Math.abs(right - left),
    height: Math.abs(bottom - top),
  };
}

export function containsInteractionPoint(bounds: InteractionBounds, point: Point): boolean {
  return point.x >= bounds.x
    && point.x <= bounds.x + bounds.width
    && point.y >= bounds.y
    && point.y <= bounds.y + bounds.height;
}

export function screenPointToContent(
  screenPoint: Point,
  contentOrigin: Point,
): Point {
  return {
    x: screenPoint.x - contentOrigin.x,
    y: screenPoint.y - contentOrigin.y,
  };
}

export type ApplyMouseIgnore = (ignore: boolean, forward: boolean) => void;

export class MousePassthroughController {
  #ignoringMouse = true;
  #interactive = false;
  #dragging = false;
  #suppressed = false;

  constructor(private readonly applyMouseIgnore: ApplyMouseIgnore) {
    this.applyMouseIgnore(true, true);
  }

  get ignoringMouse(): boolean {
    return this.#ignoringMouse;
  }

  setInteractive(interactive: boolean): void {
    this.#interactive = interactive;
    this.#applyState();
  }

  setDragging(dragging: boolean): void {
    this.#dragging = dragging;
    this.#applyState();
  }

  setSuppressed(suppressed: boolean): void {
    this.#suppressed = suppressed;
    this.#applyState();
  }

  #applyState(): void {
    const ignore = this.#suppressed || !(this.#interactive || this.#dragging);
    if (ignore === this.#ignoringMouse) return;
    this.#ignoringMouse = ignore;
    this.applyMouseIgnore(ignore, ignore);
  }
}
