import { describe, expect, it, vi } from "vitest";
import {
  DesktopExitController,
  type DesktopExitSession,
} from "../src/main/desktop-exit.js";

function session(events: string[], name = "active"): DesktopExitSession {
  return {
    savePosition: async () => { events.push(`save:${name}`); },
    dispose: () => { events.push(`dispose:${name}`); },
  };
}

describe("safe desktop exit", () => {
  it("marks exiting, blocks rebuilds, saves position, releases resources, then quits", async () => {
    const events: string[] = [];
    const active = session(events);
    const controller = new DesktopExitController({
      stopSessionRebuild: () => events.push("stop-rebuild"),
      stopListeners: () => events.push("stop-listeners"),
      getActiveSession: () => active,
      getPendingSession: () => undefined,
      destroyTray: () => events.push("destroy-tray"),
      quit: () => events.push("quit"),
    });

    const exiting = controller.requestExit();

    expect(controller.exiting).toBe(true);
    await exiting;
    expect(events).toEqual([
      "stop-rebuild",
      "stop-listeners",
      "save:active",
      "dispose:active",
      "destroy-tray",
      "quit",
    ]);
  });

  it("coalesces repeated exit requests and releases an in-flight activation", async () => {
    const events: string[] = [];
    const active = session(events);
    const pending = session(events, "pending");
    const controller = new DesktopExitController({
      stopSessionRebuild: () => events.push("stop-rebuild"),
      stopListeners: () => events.push("stop-listeners"),
      getActiveSession: () => active,
      getPendingSession: () => pending,
      destroyTray: () => events.push("destroy-tray"),
      quit: () => events.push("quit"),
    });

    const first = controller.requestExit();
    const second = controller.requestExit();
    await Promise.all([first, second]);

    expect(first).toBe(second);
    expect(events.filter((event) => event === "quit")).toHaveLength(1);
    expect(events).toContain("dispose:pending");
  });

  it("quiesces active and pending session listeners before position persistence", async () => {
    const events: string[] = [];
    const active: DesktopExitSession = {
      stopListeners: () => events.push("stop:active"),
      savePosition: async () => { events.push("save:active"); },
      dispose: () => events.push("dispose:active"),
    };
    const pending: DesktopExitSession = {
      stopListeners: () => events.push("stop:pending"),
      savePosition: async () => undefined,
      dispose: () => events.push("dispose:pending"),
    };
    const controller = new DesktopExitController({
      stopSessionRebuild: () => events.push("stop-rebuild"),
      stopListeners: () => events.push("stop-app-listeners"),
      getActiveSession: () => active,
      getPendingSession: () => pending,
      destroyTray: () => events.push("destroy-tray"),
      quit: () => events.push("quit"),
    });

    await controller.requestExit();

    expect(events).toEqual([
      "stop-rebuild",
      "stop-app-listeners",
      "stop:pending",
      "stop:active",
      "save:active",
      "dispose:pending",
      "dispose:active",
      "destroy-tray",
      "quit",
    ]);
  });

  it("continues cleanup if saving the current position fails", async () => {
    const events: string[] = [];
    const error = new Error("disk unavailable");
    const reportError = vi.fn();
    const controller = new DesktopExitController({
      stopSessionRebuild: () => events.push("stop-rebuild"),
      stopListeners: () => events.push("stop-listeners"),
      getActiveSession: () => ({
        savePosition: async () => { throw error; },
        dispose: () => events.push("dispose"),
      }),
      getPendingSession: () => undefined,
      destroyTray: () => events.push("destroy-tray"),
      quit: () => events.push("quit"),
      reportError,
    });

    await controller.requestExit();

    expect(reportError).toHaveBeenCalledWith(error);
    expect(events).toEqual([
      "stop-rebuild",
      "stop-listeners",
      "dispose",
      "destroy-tray",
      "quit",
    ]);
  });
});
