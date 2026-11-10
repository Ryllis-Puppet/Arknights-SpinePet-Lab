import type { BrowserWindowConstructorOptions, Rectangle } from "electron";
import {
  DESKTOP_CONTAINER_GEOMETRY,
  DEFAULT_USER_SCALE,
  normalWindowGeometry,
} from "./scale-model.js";

export const DESKTOP_WINDOW_GEOMETRY = {
  width: DESKTOP_CONTAINER_GEOMETRY.width,
  height: DESKTOP_CONTAINER_GEOMETRY.height,
  safePadding: DESKTOP_CONTAINER_GEOMETRY.groundInset,
} as const;

export interface ViewportOverflow {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Size {
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

export interface DesktopWindowPresentation {
  show(): void;
  setAlwaysOnTop(enabled: boolean): void;
}

export function showDesktopWindow(window: DesktopWindowPresentation): void {
  window.show();
  window.setAlwaysOnTop(true);
}

export function calculateViewportOverflow(
  renderBounds: Rectangle,
  viewport: Size,
  padding = 0,
): ViewportOverflow {
  const safePadding = Math.max(0, padding);
  return {
    left: Math.ceil(Math.max(0, safePadding - renderBounds.x)),
    right: Math.ceil(Math.max(
      0,
      renderBounds.x + renderBounds.width + safePadding - viewport.width,
    )),
    top: Math.ceil(Math.max(0, safePadding - renderBounds.y)),
    bottom: Math.ceil(Math.max(
      0,
      renderBounds.y + renderBounds.height + safePadding - viewport.height,
    )),
  };
}

export function expandedContentBounds(
  normalContentBounds: Rectangle,
  overflow: ViewportOverflow,
): Rectangle {
  return {
    x: normalContentBounds.x - overflow.left,
    y: normalContentBounds.y - overflow.top,
    width: normalContentBounds.width + overflow.left + overflow.right,
    height: normalContentBounds.height + overflow.top + overflow.bottom,
  };
}

export function translateBoundsWithContentMove(
  bounds: Rectangle,
  previousContentBounds: Rectangle,
  currentContentBounds: Rectangle,
): Rectangle {
  return {
    ...bounds,
    x: bounds.x + currentContentBounds.x - previousContentBounds.x,
    y: bounds.y + currentContentBounds.y - previousContentBounds.y,
  };
}

export function contentAnchorAfterExpansion(
  normalAnchor: Point,
  overflow: ViewportOverflow,
): Point {
  return {
    x: normalAnchor.x + overflow.left,
    y: normalAnchor.y + overflow.top,
  };
}

export function logicalRectangleToPhysical(bounds: Rectangle, devicePixelRatio: number): Rectangle {
  if (!Number.isFinite(devicePixelRatio) || devicePixelRatio <= 0) {
    throw new Error(`Invalid devicePixelRatio ${devicePixelRatio}`);
  }
  return {
    x: Math.round(bounds.x * devicePixelRatio),
    y: Math.round(bounds.y * devicePixelRatio),
    width: Math.round(bounds.width * devicePixelRatio),
    height: Math.round(bounds.height * devicePixelRatio),
  };
}

export function desktopWindowOptions(
  preload?: string,
  userScale = DEFAULT_USER_SCALE,
): BrowserWindowConstructorOptions {
  const geometry = normalWindowGeometry(userScale);
  return {
    width: geometry.width,
    height: geometry.height,
    useContentSize: true,
    show: false,
    transparent: true,
    frame: false,
    backgroundColor: "#00000000",
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
      ...(preload ? { preload } : {}),
    },
  };
}

export interface HorizontalStep {
  x: number;
  reachedBoundary: boolean;
}

export function advanceHorizontalPosition(
  x: number,
  windowWidth: number,
  workArea: Rectangle,
  direction: -1 | 1,
  speedPixelsPerSecond: number,
  deltaSeconds: number,
  visibleBounds?: Rectangle,
): HorizontalStep {
  const minX = visibleBounds ? workArea.x - visibleBounds.x : workArea.x;
  const maxX = visibleBounds
    ? Math.max(
      minX,
      workArea.x + workArea.width - visibleBounds.x - visibleBounds.width,
    )
    : Math.max(minX, workArea.x + workArea.width - windowWidth);
  const nextX = x + direction * speedPixelsPerSecond * Math.max(0, deltaSeconds);
  const clampedX = Math.min(maxX, Math.max(minX, nextX));
  return {
    x: clampedX,
    reachedBoundary: direction < 0 ? clampedX <= minX : clampedX >= maxX,
  };
}

export function initialDesktopPosition(
  windowSize: { width: number; height: number },
  workArea: Rectangle,
  visibleBounds: Rectangle = { x: 0, y: 0, ...windowSize },
): { x: number; y: number } {
  return {
    x: Math.round(workArea.x - visibleBounds.x + Math.max(0, workArea.width - visibleBounds.width)),
    y: Math.round(workArea.y - visibleBounds.y + Math.max(0, workArea.height - visibleBounds.height)),
  };
}
