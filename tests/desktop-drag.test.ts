import { describe, expect, it } from "vitest";
import {
  DESKTOP_DRAG_THRESHOLD,
  DesktopDragGesture,
  DesktopWindowDragController,
  dragContentBounds,
} from "../src/main/desktop-drag.js";
import { normalWindowGeometry, SUPPORTED_USER_SCALES } from "../src/main/scale-model.js";

describe("desktop drag gesture", () => {
  it("keeps an ordinary left click below the drag threshold", () => {
    const gesture = new DesktopDragGesture();
    gesture.press({ x: 100, y: 200 });

    expect(gesture.move({
      x: 100 + DESKTOP_DRAG_THRESHOLD - 1,
      y: 200,
    })).toBe("NONE");
    expect(gesture.release()).toBe("CLICK");
  });

  it("starts a drag at the threshold and never emits Interact on release", () => {
    const gesture = new DesktopDragGesture();
    gesture.press({ x: 100, y: 200 });

    expect(gesture.move({ x: 100 + DESKTOP_DRAG_THRESHOLD, y: 200 })).toBe("DRAG_START");
    expect(gesture.move({ x: 130, y: 220 })).toBe("DRAG_MOVE");
    expect(gesture.release()).toBe("DRAG_END");
    expect(gesture.release()).toBe("NONE");
  });

  it("does not arm a gesture while Special is playing", () => {
    const gesture = new DesktopDragGesture();
    gesture.press({ x: 100, y: 200 }, false);

    expect(gesture.move({ x: 200, y: 300 })).toBe("NONE");
    expect(gesture.release()).toBe("NONE");
  });
});

describe("desktop drag geometry", () => {
  it("updates logical content position from the original cursor offset without jumping", () => {
    expect(dragContentBounds(
      { x: 400, y: 200, width: 600, height: 650 },
      { x: 700, y: 500 },
      { x: 737, y: 519 },
      { x: 0, y: 0, width: 1_920, height: 1_040 },
    )).toEqual({ x: 437, y: 219, width: 600, height: 650 });
  });

  it("updates the real window seam and keeps the final bounds after drag end", () => {
    let bounds = { x: 400, y: 200, width: 600, height: 650 };
    const window = {
      getContentBounds: () => ({ ...bounds }),
      setContentBounds: (next: typeof bounds) => { bounds = { ...next }; },
    };
    const drag = new DesktopWindowDragController(
      window,
      () => ({ x: 0, y: 0, width: 1_920, height: 1_040 }),
    );

    drag.prepare({ x: 700, y: 500 });
    expect(drag.start({ x: 706, y: 504 })).toMatchObject({ x: 406, y: 204, dragging: true });
    expect(drag.update({ x: 737, y: 519 })).toMatchObject({ x: 437, y: 219 });
    expect(drag.end()).toEqual({ x: 437, y: 219, width: 600, height: 650, dragging: false });
    expect(window.getContentBounds()).toEqual({ x: 437, y: 219, width: 600, height: 650 });
  });

  it("clamps dragged content into the primary workArea", () => {
    expect(dragContentBounds(
      { x: 400, y: 200, width: 600, height: 650 },
      { x: 700, y: 500 },
      { x: -100, y: 2_000 },
      { x: 0, y: 0, width: 1_920, height: 1_040 },
    )).toEqual({ x: 0, y: 390, width: 600, height: 650 });
  });

  it("lets the transparent container leave the workArea until the character reaches the edge", () => {
    expect(dragContentBounds(
      { x: 400, y: 200, width: 600, height: 650 },
      { x: 700, y: 500 },
      { x: 3_000, y: 500 },
      { x: 0, y: 0, width: 1_920, height: 1_040 },
      { x: 230, y: 389, width: 140, height: 237 },
    )).toEqual({ x: 1_550, y: 200, width: 600, height: 650 });
  });

  it("uses the same logical drag delta at all three user scales", () => {
    for (const userScale of SUPPORTED_USER_SCALES) {
      const size = normalWindowGeometry(userScale);
      expect(dragContentBounds(
        { x: 400, y: 200, ...size },
        { x: 700, y: 500 },
        { x: 715, y: 530 },
        { x: 0, y: 0, width: 1_920, height: 1_040 },
      )).toEqual({ x: 415, y: 230, width: 600, height: 650 });
    }
  });

  it("does not multiply logical cursor movement by a 150% devicePixelRatio", () => {
    const result = dragContentBounds(
      { x: 400, y: 200, width: 600, height: 650 },
      { x: 700, y: 500 },
      { x: 715, y: 530 },
      { x: 0, y: 0, width: 1_920, height: 1_040 },
    );

    expect(result.x - 400).toBe(15);
    expect(result.y - 200).toBe(30);
  });
});
