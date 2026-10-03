import type { BrowserWindowConstructorOptions, Rectangle } from "electron";

export const DESKTOP_WINDOW_GEOMETRY = {
  width: 480,
  height: 520,
  safePadding: 24,
} as const;

export function desktopWindowOptions(preload?: string): BrowserWindowConstructorOptions {
  return {
    width: DESKTOP_WINDOW_GEOMETRY.width,
    height: DESKTOP_WINDOW_GEOMETRY.height,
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
): HorizontalStep {
  const minX = workArea.x;
  const maxX = Math.max(minX, workArea.x + workArea.width - windowWidth);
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
): { x: number; y: number } {
  return {
    x: Math.round(workArea.x + Math.max(0, workArea.width - windowSize.width) / 2),
    y: Math.round(workArea.y + Math.max(0, workArea.height - windowSize.height)),
  };
}
