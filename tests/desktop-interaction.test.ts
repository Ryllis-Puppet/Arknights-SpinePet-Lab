import { describe, expect, it, vi } from "vitest";
import {
  containsInteractionPoint,
  interactionPoseForState,
  MousePassthroughController,
  screenPointToContent,
  transformInteractionBounds,
} from "../src/main/desktop-interaction.js";

describe("desktop interaction bounds", () => {
  const localBounds = { x: -100, y: -400, width: 200, height: 400 };

  it("transforms model-local bounds with position, absolute scale, and facing", () => {
    expect(transformInteractionBounds(localBounds, {
      x: 240,
      y: 496,
      scaleX: 0.5,
      scaleY: 0.5,
    })).toEqual({ x: 190, y: 296, width: 100, height: 200 });

    expect(transformInteractionBounds(localBounds, {
      x: 270,
      y: 440,
      scaleX: -0.5,
      scaleY: 0.5,
    })).toEqual({ x: 220, y: 240, width: 100, height: 200 });
  });

  it("moves interaction bounds with window-relative model movement and pose correction", () => {
    const before = transformInteractionBounds(localBounds, {
      x: 240,
      y: 496,
      scaleX: 0.5,
      scaleY: 0.5,
    });
    const after = transformInteractionBounds(localBounds, {
      x: 270,
      y: 442,
      scaleX: 0.5,
      scaleY: 0.5,
    });

    expect(after.x - before.x).toBe(30);
    expect(after.y - before.y).toBe(-54);
  });

  it("recomputes content coordinates when Move changes the BrowserWindow position", () => {
    const cursor = { x: 800, y: 700 };
    expect(screenPointToContent(cursor, { x: 560, y: 200 })).toEqual({ x: 240, y: 500 });
    expect(screenPointToContent(cursor, { x: 590, y: 200 })).toEqual({ x: 210, y: 500 });
  });

  it("detects points inside the character rectangle but not transparent window space", () => {
    const bounds = { x: 170, y: 260, width: 140, height: 236 };
    expect(containsInteractionPoint(bounds, { x: 240, y: 400 })).toBe(true);
    expect(containsInteractionPoint(bounds, { x: 20, y: 20 })).toBe(false);
  });

  it("uses Relax interaction geometry for Special instead of Special render effects", () => {
    expect(interactionPoseForState("SPECIAL")).toBe("IDLE");
    expect(interactionPoseForState("SIT")).toBe("SIT");
  });
});

describe("mouse passthrough controller", () => {
  it("starts ignored with forwarded movement, captures on enter, and restores on leave", () => {
    const apply = vi.fn();
    const controller = new MousePassthroughController(apply);

    expect(controller.ignoringMouse).toBe(true);
    expect(apply).toHaveBeenLastCalledWith(true, true);

    controller.setInteractive(false);
    expect(apply).toHaveBeenCalledTimes(1);

    controller.setInteractive(true);
    expect(controller.ignoringMouse).toBe(false);
    expect(apply).toHaveBeenLastCalledWith(false, false);

    controller.setInteractive(false);
    expect(controller.ignoringMouse).toBe(true);
    expect(apply).toHaveBeenLastCalledWith(true, true);
  });

  it("keeps the mouse captured during drag and restores transparent passthrough afterward", () => {
    const apply = vi.fn();
    const controller = new MousePassthroughController(apply);

    controller.setDragging(true);
    controller.setInteractive(false);
    expect(controller.ignoringMouse).toBe(false);

    controller.setDragging(false);
    controller.setInteractive(false);
    expect(controller.ignoringMouse).toBe(true);
    expect(apply).toHaveBeenLastCalledWith(true, true);
  });

  it("forces passthrough while fullscreen presence is hidden", () => {
    const apply = vi.fn();
    const controller = new MousePassthroughController(apply);
    controller.setInteractive(true);

    controller.setSuppressed(true);
    controller.setDragging(true);

    expect(controller.ignoringMouse).toBe(true);
    expect(apply).toHaveBeenLastCalledWith(true, true);

    controller.setInteractive(false);
    controller.setDragging(false);
    controller.setSuppressed(false);
    expect(controller.ignoringMouse).toBe(true);
  });
});
