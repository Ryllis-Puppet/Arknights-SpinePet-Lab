import { describe, expect, it } from "vitest";
import {
  DESKTOP_DRAG_THRESHOLD,
  DesktopDragLifecycle,
  DesktopDragGesture,
  DesktopWindowDragController,
  dragContentBounds,
  type DesktopDragLifecycleAdapter,
} from "../src/main/desktop-drag.js";
import { normalWindowGeometry, SUPPORTED_USER_SCALES } from "../src/main/scale-model.js";
import { resolveClickPolicy, type ClickAction } from "../src/main/click-policy.js";
import type { PetState } from "../src/main/fsm.js";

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

  it("reports the exact content translation for Special bounds tracking", () => {
    let bounds = { x: 300, y: 200, width: 760, height: 650 };
    const moves: Array<{ previous: typeof bounds; current: typeof bounds }> = [];
    const drag = new DesktopWindowDragController(
      {
        getContentBounds: () => ({ ...bounds }),
        setContentBounds: (next) => { bounds = { ...next }; },
      },
      () => ({ x: 0, y: 0, width: 1_920, height: 1_040 }),
      (previous, current) => moves.push({ previous, current }),
    );

    drag.prepare({ x: 600, y: 500 });
    drag.start({ x: 625, y: 485 });

    expect(moves).toEqual([{
      previous: { x: 300, y: 200, width: 760, height: 650 },
      current: { x: 325, y: 185, width: 760, height: 650 },
    }]);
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

describe("desktop drag lifecycle cancellation", () => {
  function createHarness(overrides: Partial<DesktopDragLifecycleAdapter> = {}) {
    const events: string[] = [];
    const adapter: DesktopDragLifecycleAdapter = {
      prepare: async () => {
        events.push("prepare");
        return true;
      },
      start: async () => {
        events.push("start");
        return { x: 100, y: 100, width: 600, height: 650, dragging: true };
      },
      update: async () => {
        events.push("update");
      },
      end: async () => {
        events.push("end");
        return { x: 120, y: 110, width: 600, height: 650, dragging: false };
      },
      cancel: async () => {
        events.push("cancel");
        return { x: 100, y: 100, width: 600, height: 650, dragging: false };
      },
      pauseAutomatic: () => events.push("pause"),
      resumeAutomatic: (reason) => events.push(`resume:${reason}`),
      click: () => events.push("click"),
      reportError: (error) => events.push(`error:${String(error)}`),
      ...overrides,
    };
    return { lifecycle: new DesktopDragLifecycle(adapter), events };
  }

  const interactionBounds = { x: 200, y: 300, width: 100, height: 200 };

  it("allows a valid Drag during Special while a short Click does not start Interact", async () => {
    const actions: ClickAction[] = [];
    const { lifecycle, events } = createHarness({
      click: () => actions.push(resolveClickPolicy({
        behavior: "SPECIAL",
        placement: "STATIONARY",
        capabilities: { interact: true },
      }).action),
    });

    lifecycle.press({ x: 230, y: 350 }, { x: 630, y: 550 }, interactionBounds);
    lifecycle.move(
      { x: 230 + DESKTOP_DRAG_THRESHOLD - 1, y: 350 },
      { x: 630 + DESKTOP_DRAG_THRESHOLD - 1, y: 550 },
    );
    await lifecycle.release({ x: 630 + DESKTOP_DRAG_THRESHOLD - 1, y: 550 });

    expect(actions).toEqual(["IGNORE"]);
    expect(events).not.toContain("start");

    lifecycle.press({ x: 230, y: 350 }, { x: 630, y: 550 }, interactionBounds);
    lifecycle.move(
      { x: 230 + DESKTOP_DRAG_THRESHOLD, y: 350 },
      { x: 630 + DESKTOP_DRAG_THRESHOLD, y: 550 },
    );
    await lifecycle.settled;
    expect(lifecycle.dragging).toBe(true);
    await lifecycle.release({ x: 650, y: 550 });

    expect(actions).toEqual(["IGNORE"]);
    expect(events).toContain("start");
    expect(events).toContain("end");
  });

  it.each([
    ["SIT", "WAKE_TO_RELAX"],
    ["SLEEP", "WAKE_TO_RELAX"],
    ["INTERACT", "IGNORE"],
  ] as const)(
    "%s resolves a below-threshold gesture once but never resolves a threshold-crossing drag",
    async (behavior, expectedAction) => {
      const actions: ClickAction[] = [];
      const { lifecycle } = createHarness({
        click: () => actions.push(resolveClickPolicy({
          behavior: behavior as PetState,
          placement: "STATIONARY",
          capabilities: { interact: true },
        }).action),
      });

      lifecycle.press({ x: 230, y: 350 }, { x: 630, y: 550 }, interactionBounds);
      lifecycle.move(
        { x: 230 + DESKTOP_DRAG_THRESHOLD - 1, y: 350 },
        { x: 630 + DESKTOP_DRAG_THRESHOLD - 1, y: 550 },
      );
      await lifecycle.release({ x: 630 + DESKTOP_DRAG_THRESHOLD - 1, y: 550 });
      expect(actions).toEqual([expectedAction]);

      lifecycle.press({ x: 230, y: 350 }, { x: 630, y: 550 }, interactionBounds);
      lifecycle.move(
        { x: 230 + DESKTOP_DRAG_THRESHOLD, y: 350 },
        { x: 630 + DESKTOP_DRAG_THRESHOLD, y: 550 },
      );
      await lifecycle.settled;
      await lifecycle.release({ x: 650, y: 550 });
      expect(actions).toEqual([expectedAction]);
    },
  );

  it.each(["mouseleave", "blur", "visibilitychange", "teardown", "lost-mouseup"] as const)(
    "atomically cancels a pressed or active gesture on %s",
    async (reason) => {
      const { lifecycle, events } = createHarness();
      lifecycle.press({ x: 230, y: 350 }, { x: 630, y: 550 }, interactionBounds);
      if (reason === "lost-mouseup") {
        lifecycle.move({ x: 240, y: 350 }, { x: 640, y: 550 });
      }
      await lifecycle.cancelGesture(reason);

      expect(lifecycle.active).toBe(false);
      expect(lifecycle.dragging).toBe(false);
      expect(events).toContain("cancel");
      expect(events).toContain(`resume:${reason}`);
    },
  );

  it.each(["prepare", "start", "update", "end"] as const)(
    "recovers when drag %s IPC rejects",
    async (operation) => {
      const failure = new Error(`${operation} rejected`);
      const overrides: Partial<DesktopDragLifecycleAdapter> = {
        [operation]: async () => {
          throw failure;
        },
      };
      const { lifecycle, events } = createHarness(overrides);
      lifecycle.press({ x: 230, y: 350 }, { x: 630, y: 550 }, interactionBounds);
      lifecycle.move({ x: 240, y: 350 }, { x: 640, y: 550 });
      await lifecycle.settled;
      if (operation === "update") {
        lifecycle.move({ x: 250, y: 350 }, { x: 650, y: 550 });
        await lifecycle.settled;
      } else if (operation === "end") {
        await lifecycle.release({ x: 650, y: 550 });
      }

      expect(lifecycle.active).toBe(false);
      expect(lifecycle.dragging).toBe(false);
      expect(events).toContain(`error:Error: ${operation} rejected`);
      expect(events.some((event) => event.startsWith("resume:"))).toBe(true);
    },
  );

  it("allows a normal click and drag after cancellation and resumes automatic behavior", async () => {
    const { lifecycle, events } = createHarness();
    lifecycle.press({ x: 230, y: 350 }, { x: 630, y: 550 }, interactionBounds);
    await lifecycle.cancelGesture("mouseleave");

    lifecycle.press({ x: 230, y: 350 }, { x: 630, y: 550 }, interactionBounds);
    await lifecycle.release({ x: 630, y: 550 });
    expect(events.filter((event) => event === "click")).toHaveLength(1);

    lifecycle.press({ x: 230, y: 350 }, { x: 630, y: 550 }, interactionBounds);
    lifecycle.move({ x: 240, y: 350 }, { x: 640, y: 550 });
    await lifecycle.settled;
    await lifecycle.release({ x: 660, y: 560 });

    expect(events.filter((event) => event === "end")).toHaveLength(1);
    expect(events.some((event) => event === "resume:drag-end")).toBe(true);
  });

  it("pauses automatic placement before manual drag owns window updates", async () => {
    const { lifecycle, events } = createHarness();
    lifecycle.press({ x: 230, y: 350 }, { x: 630, y: 550 }, interactionBounds);
    lifecycle.move({ x: 240, y: 350 }, { x: 640, y: 550 });
    await lifecycle.settled;
    await lifecycle.release({ x: 660, y: 560 });

    expect(events).toEqual([
      "pause",
      "prepare",
      "start",
      "end",
      "resume:drag-end",
    ]);
  });

  it("coalesces pointer updates while a window move is still in flight", async () => {
    let releaseFirstUpdate!: () => void;
    const firstUpdate = new Promise<void>((resolve) => {
      releaseFirstUpdate = resolve;
    });
    const updatePoints: Array<{ x: number; y: number }> = [];
    const { lifecycle } = createHarness({
      update: async (point) => {
        updatePoints.push({ ...point });
        if (updatePoints.length === 1) await firstUpdate;
      },
    });
    lifecycle.press({ x: 230, y: 350 }, { x: 630, y: 550 }, interactionBounds);
    lifecycle.move({ x: 240, y: 350 }, { x: 640, y: 550 });
    await lifecycle.settled;

    lifecycle.move({ x: 250, y: 350 }, { x: 650, y: 550 });
    lifecycle.move({ x: 260, y: 350 }, { x: 660, y: 550 });
    lifecycle.move({ x: 270, y: 350 }, { x: 670, y: 550 });

    expect(updatePoints).toEqual([{ x: 650, y: 550 }]);
    releaseFirstUpdate();
    await lifecycle.settled;
    expect(updatePoints).toEqual([
      { x: 650, y: 550 },
      { x: 670, y: 550 },
    ]);
  });
});
