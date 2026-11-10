import type { Rectangle } from "electron";
import type { InteractionBounds, Point } from "./desktop-interaction.js";
import type { PetState } from "./fsm.js";
import type { PlacementState } from "./presentation-resolver.js";
import { DEFAULT_USER_SCALE, SUPPORTED_USER_SCALES, type UserScale } from "./scale-model.js";

export type ActivityAreaMode = "FREE" | "NEARBY";
export const NEARBY_ACTIVITY_RADIUS = 150;

export interface ActivityAreaRange {
  minX: number;
  maxX: number;
}

export interface ActivityAreaRangeInput {
  mode: ActivityAreaMode;
  workArea: Rectangle;
  relaxInteractionBounds: InteractionBounds;
  homeAnchor: Point;
}

export function evaluateActivityAreaModeChange(
  behavior: PetState,
  placement: PlacementState,
): { shouldCancelAutoMove: boolean; preservesCurrentBehavior: boolean } {
  const shouldCancelAutoMove = behavior === "MOVE" && placement === "AUTO_MOVING";
  return {
    shouldCancelAutoMove,
    preservesCurrentBehavior: !shouldCancelAutoMove,
  };
}

export class ActivityAreaPreference {
  #mode: ActivityAreaMode;

  constructor(mode: ActivityAreaMode = "FREE") {
    this.#mode = mode;
  }

  get mode(): ActivityAreaMode {
    return this.#mode;
  }

  setMode(mode: ActivityAreaMode): boolean {
    if (this.#mode === mode) return false;
    this.#mode = mode;
    return true;
  }
}

export class DesktopActivityAreaSession {
  #homeAnchor: Point;
  #homePlacement: Point;
  #relaxInteractionBounds: InteractionBounds;
  readonly #nearbySafetyBounds: InteractionBounds;

  constructor(
    private readonly preference: ActivityAreaPreference,
    homePlacement: Point,
    relaxInteractionBounds: InteractionBounds,
    storedHomeAnchor?: Point,
    userScale: UserScale = DEFAULT_USER_SCALE,
  ) {
    this.#homePlacement = { ...homePlacement };
    this.#relaxInteractionBounds = { ...relaxInteractionBounds };
    // Freeze one screen-safe envelope for all supported visual sizes. Updating
    // animation/scale bounds must not move the NEARBY edges during a session.
    const centerX = relaxInteractionBounds.x + relaxInteractionBounds.width / 2;
    const maximumWidth = relaxInteractionBounds.width / userScale * Math.max(...SUPPORTED_USER_SCALES);
    this.#nearbySafetyBounds = { ...relaxInteractionBounds,
      x: centerX - maximumWidth / 2, width: maximumWidth };
    this.#homeAnchor = storedHomeAnchor
      && Number.isFinite(storedHomeAnchor.x)
      && Number.isFinite(storedHomeAnchor.y)
      ? { ...storedHomeAnchor }
      : homeAnchorFromPlacement(homePlacement, relaxInteractionBounds);
  }

  get homeAnchor(): Point {
    return { ...this.#homeAnchor };
  }

  get mode(): ActivityAreaMode {
    return this.preference.mode;
  }

  get homePlacement(): Point {
    return { ...this.#homePlacement };
  }

  get relaxInteractionBounds(): InteractionBounds {
    return { ...this.#relaxInteractionBounds };
  }

  updateRelaxInteractionBounds(bounds: InteractionBounds): void {
    this.#relaxInteractionBounds = { ...bounds };
  }

  recordManualDragEnd(normalContentPosition: Point): void {
    this.#homePlacement = { ...normalContentPosition };
    this.#homeAnchor = homeAnchorFromPlacement(
      normalContentPosition,
      this.#relaxInteractionBounds,
    );
  }

  changeMode(
    mode: ActivityAreaMode,
    currentNormalContentPosition: Point,
  ): { changed: boolean; reanchored: boolean } {
    const previousMode = this.preference.mode;
    if (!this.preference.setMode(mode)) return { changed: false, reanchored: false };
    const reanchored = previousMode === "FREE" && mode === "NEARBY";
    if (reanchored) this.recordManualDragEnd(currentNormalContentPosition);
    return { changed: true, reanchored };
  }

  planAutonomousMove(input: {
    currentX: number;
    preferredDirection: -1 | 1;
    workArea: Rectangle;
  }): { direction: -1 | 0 | 1; range: ActivityAreaRange } {
    const range = calculateActivityAreaRange({
      mode: this.preference.mode,
      workArea: input.workArea,
      relaxInteractionBounds: this.preference.mode === "NEARBY"
        ? this.#nearbySafetyBounds : this.#relaxInteractionBounds,
      homeAnchor: this.#homeAnchor,
    });
    return {
      direction: selectAutonomousMoveDirection(
        input.currentX,
        range,
        input.preferredDirection,
      ),
      range,
    };
  }
}

export function homeAnchorFromPlacement(
  normalContentPosition: Point,
  relaxInteractionBounds: InteractionBounds,
): Point {
  return {
    x: normalContentPosition.x
      + relaxInteractionBounds.x
      + relaxInteractionBounds.width / 2,
    y: normalContentPosition.y
      + relaxInteractionBounds.y
      + relaxInteractionBounds.height / 2,
  };
}

export function selectAutonomousMoveDirection(
  currentX: number,
  range: ActivityAreaRange,
  preferredDirection: -1 | 1,
  minimumDistance = 1,
): -1 | 0 | 1 {
  if (currentX < range.minX) return 1;
  if (currentX > range.maxX) return -1;
  const leftDistance = currentX - range.minX;
  const rightDistance = range.maxX - currentX;
  if (preferredDirection < 0 && leftDistance >= minimumDistance) return -1;
  if (preferredDirection > 0 && rightDistance >= minimumDistance) return 1;
  if (preferredDirection < 0 && rightDistance >= minimumDistance) return 1;
  if (preferredDirection > 0 && leftDistance >= minimumDistance) return -1;
  return 0;
}

export function advanceActivityAreaPosition(
  currentX: number,
  range: ActivityAreaRange,
  direction: -1 | 1,
  speedPixelsPerSecond: number,
  deltaSeconds: number,
): { x: number; reachedBoundary: boolean } {
  const distance = speedPixelsPerSecond * Math.max(0, deltaSeconds);
  const nextX = currentX + direction * distance;
  if (currentX < range.minX) {
    if (direction < 0) return { x: currentX, reachedBoundary: true };
    return {
      x: Math.min(range.maxX, nextX),
      reachedBoundary: nextX >= range.maxX,
    };
  }
  if (currentX > range.maxX) {
    if (direction > 0) return { x: currentX, reachedBoundary: true };
    return {
      x: Math.max(range.minX, nextX),
      reachedBoundary: nextX <= range.minX,
    };
  }
  const x = Math.min(range.maxX, Math.max(range.minX, nextX));
  return {
    x,
    reachedBoundary: direction < 0 ? x <= range.minX : x >= range.maxX,
  };
}

export function calculateActivityAreaRange(input: ActivityAreaRangeInput): ActivityAreaRange {
  const { workArea, relaxInteractionBounds } = input;
  const safeMinX = workArea.x - relaxInteractionBounds.x;
  const safeMaxX = Math.max(
    safeMinX,
    workArea.x + workArea.width
      - relaxInteractionBounds.x
      - relaxInteractionBounds.width,
  );
  if (input.mode === "FREE") return { minX: safeMinX, maxX: safeMaxX };

  const bodyCenterOffsetX = relaxInteractionBounds.x + relaxInteractionBounds.width / 2;
  const radius = NEARBY_ACTIVITY_RADIUS;
  const nearbyMinX = input.homeAnchor.x - radius - bodyCenterOffsetX;
  const nearbyMaxX = input.homeAnchor.x + radius - bodyCenterOffsetX;
  const minX = Math.max(safeMinX, nearbyMinX);
  const maxX = Math.min(safeMaxX, nearbyMaxX);
  if (minX <= maxX) return { minX, maxX };

  const nearestSafeX = nearbyMaxX < safeMinX ? safeMinX : safeMaxX;
  return { minX: nearestSafeX, maxX: nearestSafeX };
}
