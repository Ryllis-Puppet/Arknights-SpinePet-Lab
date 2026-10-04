import type { Rectangle } from "electron";
import type { Point } from "./desktop-interaction.js";

export const DESKTOP_DRAG_THRESHOLD = 6;

export type DragGestureResult = "NONE" | "CLICK" | "DRAG_START" | "DRAG_MOVE" | "DRAG_END";

export class DesktopDragGesture {
  #origin: Point | undefined;
  #dragging = false;

  get active(): boolean {
    return this.#origin !== undefined;
  }

  get dragging(): boolean {
    return this.#dragging;
  }

  press(point: Point, enabled = true): void {
    this.#origin = enabled ? { ...point } : undefined;
    this.#dragging = false;
  }

  move(point: Point): DragGestureResult {
    if (!this.#origin) return "NONE";
    if (this.#dragging) return "DRAG_MOVE";
    const deltaX = point.x - this.#origin.x;
    const deltaY = point.y - this.#origin.y;
    if (Math.hypot(deltaX, deltaY) < DESKTOP_DRAG_THRESHOLD) return "NONE";
    this.#dragging = true;
    return "DRAG_START";
  }

  release(): DragGestureResult {
    if (!this.#origin) return "NONE";
    const result = this.#dragging ? "DRAG_END" : "CLICK";
    this.cancel();
    return result;
  }

  cancel(): void {
    this.#origin = undefined;
    this.#dragging = false;
  }
}

export function clampContentPosition(
  position: Point,
  size: { width: number; height: number },
  workArea: Rectangle,
  visibleBounds: Rectangle = { x: 0, y: 0, width: size.width, height: size.height },
): Point {
  const minX = workArea.x - visibleBounds.x;
  const minY = workArea.y - visibleBounds.y;
  const maxX = Math.max(
    minX,
    workArea.x + workArea.width - visibleBounds.x - visibleBounds.width,
  );
  const maxY = Math.max(
    minY,
    workArea.y + workArea.height - visibleBounds.y - visibleBounds.height,
  );
  return {
    x: Math.round(Math.min(maxX, Math.max(minX, position.x))),
    y: Math.round(Math.min(maxY, Math.max(minY, position.y))),
  };
}

export function dragContentBounds(
  initialContentBounds: Rectangle,
  initialCursor: Point,
  currentCursor: Point,
  workArea: Rectangle,
  visibleBounds?: Rectangle,
): Rectangle {
  const position = clampContentPosition({
    x: initialContentBounds.x + currentCursor.x - initialCursor.x,
    y: initialContentBounds.y + currentCursor.y - initialCursor.y,
  }, initialContentBounds, workArea, visibleBounds);
  return { ...position, width: initialContentBounds.width, height: initialContentBounds.height };
}

export interface DragWindow {
  getContentBounds(): Rectangle;
  setContentBounds(bounds: Rectangle, animate?: boolean): void;
}

export interface DesktopDragSnapshot extends Rectangle {
  dragging: boolean;
}

export class DesktopWindowDragController {
  #initialCursor: Point | undefined;
  #initialContentBounds: Rectangle | undefined;
  #visibleBounds: Rectangle | undefined;
  #dragging = false;

  constructor(
    private readonly window: DragWindow,
    private readonly getWorkArea: () => Rectangle,
    private readonly onWindowMoved?: () => void,
  ) {}

  get prepared(): boolean {
    return this.#initialCursor !== undefined;
  }

  get dragging(): boolean {
    return this.#dragging;
  }

  prepare(cursor: Point, visibleBounds?: Rectangle): void {
    this.#initialCursor = { ...cursor };
    this.#initialContentBounds = { ...this.window.getContentBounds() };
    this.#visibleBounds = visibleBounds ? { ...visibleBounds } : undefined;
    this.#dragging = false;
  }

  start(cursor: Point): DesktopDragSnapshot {
    if (!this.#initialCursor || !this.#initialContentBounds) {
      throw new Error("Desktop drag was not prepared");
    }
    this.#dragging = true;
    return this.update(cursor);
  }

  update(cursor: Point): DesktopDragSnapshot {
    if (!this.#dragging || !this.#initialCursor || !this.#initialContentBounds) {
      return this.#snapshot();
    }
    const target = dragContentBounds(
      this.#initialContentBounds,
      this.#initialCursor,
      cursor,
      this.getWorkArea(),
      this.#visibleBounds,
    );
    const current = this.window.getContentBounds();
    if (target.x !== current.x || target.y !== current.y) {
      this.window.setContentBounds(target, false);
      this.onWindowMoved?.();
    }
    return this.#snapshot();
  }

  end(): DesktopDragSnapshot {
    const result = { ...this.window.getContentBounds(), dragging: false };
    this.cancel();
    return result;
  }

  cancel(): void {
    this.#initialCursor = undefined;
    this.#initialContentBounds = undefined;
    this.#visibleBounds = undefined;
    this.#dragging = false;
  }

  #snapshot(): DesktopDragSnapshot {
    return { ...this.window.getContentBounds(), dragging: this.#dragging };
  }
}
