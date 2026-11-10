import { describe, expect, it } from "vitest";
import {
  advanceHorizontalPosition,
  DESKTOP_WINDOW_GEOMETRY,
  desktopWindowOptions,
  initialDesktopPosition,
  showDesktopWindow,
} from "../src/main/desktop-window.js";

describe("desktop preview window", () => {
  it("uses the accepted 100% transparent, frameless, always-on-top content area", () => {
    const options = desktopWindowOptions();
    expect(options).toMatchObject({
      width: DESKTOP_WINDOW_GEOMETRY.width,
      height: DESKTOP_WINDOW_GEOMETRY.height,
      useContentSize: true,
      show: false,
      transparent: true,
      frame: false,
      backgroundColor: "#00000000",
      alwaysOnTop: true,
      resizable: false,
      hasShadow: false,
    });
    expect(options.webPreferences).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    });
  });

  it("keeps a fixed maximum content area for every user scale", () => {
    expect(desktopWindowOptions(undefined, 0.75)).toMatchObject({ width: 600, height: 650 });
    expect(desktopWindowOptions(undefined, 1.25)).toMatchObject({ width: 600, height: 650 });
  });

  it("reasserts always-on-top after the hidden desktop window is shown", () => {
    const events: string[] = [];

    showDesktopWindow({
      show: () => events.push("show"),
      setAlwaysOnTop: (enabled) => events.push(`always-on-top:${enabled}`),
    });

    expect(events).toEqual(["show", "always-on-top:true"]);
  });

  it("moves horizontally from elapsed time rather than frame count", () => {
    const workArea = { x: 0, y: 0, width: 1_920, height: 1_040 };
    const step = advanceHorizontalPosition(500, 480, workArea, 1, 80, 0.25);
    expect(step).toEqual({ x: 520, reachedBoundary: false });
  });

  it("clamps movement and initial placement to the primary work area", () => {
    const workArea = { x: 100, y: 20, width: 1_200, height: 800 };
    expect(initialDesktopPosition(DESKTOP_WINDOW_GEOMETRY, workArea)).toEqual({
      x: 700,
      y: 170,
    });
    expect(advanceHorizontalPosition(815, 480, workArea, 1, 100, 1)).toEqual({
      x: 820,
      reachedBoundary: true,
    });
    expect(advanceHorizontalPosition(105, 480, workArea, -1, 100, 1)).toEqual({
      x: 100,
      reachedBoundary: true,
    });
  });

  it("lets automatic Move use the character bounds instead of transparent window padding", () => {
    const workArea = { x: 0, y: 0, width: 1_920, height: 1_040 };
    const interactionBounds = { x: 230, y: 389, width: 140, height: 237 };

    expect(advanceHorizontalPosition(
      1_540,
      600,
      workArea,
      1,
      90,
      1,
      interactionBounds,
    )).toEqual({ x: 1_550, reachedBoundary: true });
  });

  it("places the visible body at the bottom-right instead of aligning transparent padding", () => {
    const body = { x: 230, y: 389, width: 140, height: 237 };
    expect(initialDesktopPosition(DESKTOP_WINDOW_GEOMETRY,
      { x: 0, y: 0, width: 1_920, height: 1_040 }, body)).toEqual({ x: 1_550, y: 414 });
    expect(initialDesktopPosition(DESKTOP_WINDOW_GEOMETRY,
      { x: -1_920, y: 20, width: 1_280, height: 800 }, body)).toEqual({ x: -1_010, y: 194 });
  });
});
