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

export interface DesktopDragLifecycleAdapter {
  prepare(point: Point, interactionBounds: Rectangle): Promise<boolean>;
  start(point: Point): Promise<DesktopDragSnapshot>;
  update(point: Point): Promise<void>;
  end(point: Point): Promise<DesktopDragSnapshot>;
  cancel(): Promise<DesktopDragSnapshot>;
  pauseAutomatic(): void;
  resumeAutomatic(reason: string): void;
  click(): void;
  reportError(error: unknown): void;
}

export class DesktopDragLifecycle {
  readonly #gesture = new DesktopDragGesture();
  #generation = 0;
  #preparation: Promise<boolean> | undefined;
  #start: Promise<DesktopDragSnapshot | undefined> | undefined;
  #dragging = false;
  #paused = false;
  #latestScreenPoint: Point | undefined;
  #pendingUpdatePoint: Point | undefined;
  #updatePump: Promise<void> | undefined;
  #settled: Promise<void> = Promise.resolve();

  constructor(private readonly adapter: DesktopDragLifecycleAdapter) {}

  get active(): boolean {
    return this.#gesture.active || this.#paused;
  }

  get dragging(): boolean {
    return this.#dragging;
  }

  get settled(): Promise<void> {
    return this.#settled;
  }

  press(
    clientPoint: Point,
    screenPoint: Point,
    interactionBounds: Rectangle,
    enabled = true,
  ): void {
    if (this.active) {
      void this.cancelGesture("replaced");
      return;
    }
    this.#gesture.press(clientPoint, enabled);
    if (!this.#gesture.active) return;

    const generation = ++this.#generation;
    this.#paused = true;
    this.#latestScreenPoint = { ...screenPoint };
    this.adapter.pauseAutomatic();
    this.#preparation = (async () => {
      try {
        const prepared = await this.adapter.prepare(screenPoint, interactionBounds);
        if (!prepared && generation === this.#generation) {
          await this.cancelGesture("prepare-declined");
        }
        return prepared;
      } catch (error) {
        if (generation === this.#generation) {
          this.adapter.reportError(error);
          await this.cancelGesture("prepare-rejected");
        }
        return false;
      }
    })();
    this.#settled = this.#preparation.then(() => undefined);
  }

  move(clientPoint: Point, screenPoint: Point): DragGestureResult {
    this.#latestScreenPoint = { ...screenPoint };
    const result = this.#gesture.move(clientPoint);
    if (result === "DRAG_START") {
      this.#settled = this.#startPreparedDrag(screenPoint).then(() => undefined);
    } else if (result === "DRAG_MOVE" && this.#dragging) {
      this.#settled = this.#queueDragUpdate(screenPoint);
    }
    return result;
  }

  release(screenPoint: Point): Promise<void> {
    const result = this.#gesture.release();
    const generation = this.#generation;
    const completion = (async () => {
      if (result === "CLICK") {
        const prepared = await this.#preparation;
        if (!prepared || generation !== this.#generation) return;
        try {
          await this.adapter.cancel();
        } catch (error) {
          this.adapter.reportError(error);
          await this.cancelGesture("cancel-rejected");
          return;
        }
        if (generation !== this.#generation) return;
        this.#finishWithoutResume();
        this.adapter.click();
        return;
      }

      if (result === "DRAG_END") {
        await this.#startPreparedDrag(screenPoint);
        if (generation !== this.#generation || !this.#dragging) return;
        this.#pendingUpdatePoint = undefined;
        await this.#updatePump;
        if (generation !== this.#generation || !this.#dragging) return;
        try {
          await this.adapter.end(screenPoint);
        } catch (error) {
          this.adapter.reportError(error);
          await this.cancelGesture("end-rejected");
          return;
        }
        if (generation === this.#generation) this.#finishAndResume("drag-end");
      }
    })();
    this.#settled = completion;
    return completion;
  }

  async cancelGesture(reason: string): Promise<void> {
    const shouldCancel = this.active
      || this.#preparation !== undefined
      || this.#start !== undefined
      || this.#dragging;
    const shouldResume = this.#paused;
    ++this.#generation;
    this.#resetLocal();
    if (shouldCancel) {
      try {
        await this.adapter.cancel();
      } catch (error) {
        this.adapter.reportError(error);
      }
    }
    if (shouldResume) {
      this.#paused = false;
      this.adapter.resumeAutomatic(reason);
    }
  }

  async #startPreparedDrag(point: Point): Promise<DesktopDragSnapshot | undefined> {
    if (this.#start) return this.#start;
    const generation = this.#generation;
    this.#start = (async () => {
      const prepared = await this.#preparation;
      if (!prepared || generation !== this.#generation) return undefined;
      try {
        const snapshot = await this.adapter.start(point);
        if (generation !== this.#generation) {
          await this.adapter.cancel().catch((error) => this.adapter.reportError(error));
          return undefined;
        }
        this.#dragging = true;
        const latest = this.#latestScreenPoint;
        if (latest && (latest.x !== point.x || latest.y !== point.y)) {
          await this.#queueDragUpdate(latest);
        }
        return snapshot;
      } catch (error) {
        if (generation === this.#generation) {
          this.adapter.reportError(error);
          await this.cancelGesture("start-rejected");
        }
        return undefined;
      }
    })();
    return this.#start;
  }

  async #updateDrag(point: Point): Promise<void> {
    const generation = this.#generation;
    try {
      await this.adapter.update(point);
    } catch (error) {
      if (generation === this.#generation) {
        this.adapter.reportError(error);
        await this.cancelGesture("update-rejected");
      }
    }
  }

  #queueDragUpdate(point: Point): Promise<void> {
    this.#pendingUpdatePoint = { ...point };
    if (this.#updatePump) return this.#updatePump;
    const generation = this.#generation;
    const pump = (async () => {
      while (generation === this.#generation && this.#dragging && this.#pendingUpdatePoint) {
        const nextPoint = this.#pendingUpdatePoint;
        this.#pendingUpdatePoint = undefined;
        await this.#updateDrag(nextPoint);
      }
    })();
    const tracked = pump.finally(() => {
      if (this.#updatePump === tracked) this.#updatePump = undefined;
    });
    this.#updatePump = tracked;
    return tracked;
  }

  #finishWithoutResume(): void {
    ++this.#generation;
    this.#resetLocal();
    this.#paused = false;
  }

  #finishAndResume(reason: string): void {
    const shouldResume = this.#paused;
    ++this.#generation;
    this.#resetLocal();
    this.#paused = false;
    if (shouldResume) this.adapter.resumeAutomatic(reason);
  }

  #resetLocal(): void {
    this.#gesture.cancel();
    this.#preparation = undefined;
    this.#start = undefined;
    this.#dragging = false;
    this.#latestScreenPoint = undefined;
    this.#pendingUpdatePoint = undefined;
    this.#updatePump = undefined;
  }
}

export class DesktopWindowDragController {
  #initialCursor: Point | undefined;
  #initialContentBounds: Rectangle | undefined;
  #visibleBounds: Rectangle | undefined;
  #dragging = false;

  constructor(
    private readonly window: DragWindow,
    private readonly getWorkArea: () => Rectangle,
    private readonly onWindowMoved?: (previous: Rectangle, current: Rectangle) => void,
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
      this.onWindowMoved?.(current, target);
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
