import { describe, expect, it } from "vitest";
import {
  DesktopPresenceController,
  DesktopVisibilityState,
} from "../src/main/desktop-presence.js";

class FakePresenceWindow {
  readonly events: string[] = [];
  destroyed = false;
  onShowInactive: (() => void) | undefined;

  isDestroyed(): boolean {
    return this.destroyed;
  }

  hide(): void {
    this.events.push("hide");
  }

  show(): void {
    this.events.push("show");
  }

  showInactive(): void {
    this.events.push("show-inactive");
    this.onShowInactive?.();
  }

  setAlwaysOnTop(enabled: boolean): void {
    this.events.push(`always-on-top:${enabled}`);
  }

  setBackgroundThrottling(allowed: boolean): void {
    this.events.push(`background-throttling:${allowed}`);
  }
}

describe("desktop fullscreen presence", () => {
  it("uses the frozen show-then-topmost path for a normal startup", () => {
    const win = new FakePresenceWindow();
    const controller = new DesktopPresenceController(win);

    controller.present();

    expect(win.events).toEqual(["show", "always-on-top:true"]);
  });

  it("hides an already presented desktop window when fullscreen begins", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    const controller = new DesktopPresenceController(win, visibility);
    controller.present();
    win.events.length = 0;

    visibility.setFullscreenHidden(true);
    await Promise.resolve();

    expect(controller.state).toBe("HIDDEN_FULLSCREEN");
    expect(win.events).toEqual([
      "background-throttling:true",
      "hide",
    ]);
  });

  it("restores with showInactive and reasserts topmost after fullscreen ends", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    const controller = new DesktopPresenceController(win, visibility);
    controller.present();
    visibility.setFullscreenHidden(true);
    await Promise.resolve();
    win.events.length = 0;

    visibility.setFullscreenHidden(false);
    await Promise.resolve();

    expect(controller.state).toBe("VISIBLE");
    expect(win.events).toEqual([
      "background-throttling:false",
      "show-inactive",
      "always-on-top:true",
    ]);
  });

  it("does not flash the first window when startup settles in fullscreen", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    visibility.setFullscreenHidden(true);
    const controller = new DesktopPresenceController(win, visibility);

    controller.present();

    expect(controller.state).toBe("HIDDEN_FULLSCREEN");
    expect(win.events).toEqual(["background-throttling:true"]);
  });

  it("ignores stale fullscreen callbacks after its desktop session is disposed", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    const controller = new DesktopPresenceController(win, visibility);
    controller.present();
    win.events.length = 0;
    controller.dispose();

    visibility.setFullscreenHidden(true);
    visibility.setFullscreenHidden(false);
    await Promise.resolve();

    expect(win.events).toEqual([]);
  });

  it("does not let a stale restore leave the window visible when fullscreen returns", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    const controller = new DesktopPresenceController(win, visibility);
    controller.present();
    visibility.setFullscreenHidden(true);
    await Promise.resolve();
    win.events.length = 0;
    win.onShowInactive = () => { visibility.setFullscreenHidden(true); };

    visibility.setFullscreenHidden(false);
    await Promise.resolve();

    expect(controller.state).toBe("HIDDEN_FULLSCREEN");
    expect(win.events.at(-1)).toBe("hide");
  });

  it("suspends pointer capture before hide and restores passthrough before showing", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    const controller = new DesktopPresenceController(win, visibility, {
      onVisibilityChange: (visible) => win.events.push(`pointer-visible:${visible}`),
    });
    controller.present();
    win.events.length = 0;

    visibility.setFullscreenHidden(true);
    await Promise.resolve();
    visibility.setFullscreenHidden(false);
    await Promise.resolve();

    expect(win.events).toEqual([
      "pointer-visible:false",
      "background-throttling:true",
      "hide",
      "pointer-visible:true",
      "background-throttling:false",
      "show-inactive",
      "always-on-top:true",
    ]);
  });

  it("coalesces repeated fullscreen and non-fullscreen notifications", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    const controller = new DesktopPresenceController(win, visibility);
    controller.present();
    win.events.length = 0;

    visibility.setFullscreenHidden(true);
    visibility.setFullscreenHidden(true);
    visibility.setFullscreenHidden(false);
    visibility.setFullscreenHidden(false);
    await Promise.resolve();

    expect(win.events.filter((event) => event === "hide")).toHaveLength(1);
    expect(win.events.filter((event) => event === "show-inactive")).toHaveLength(1);
  });

  it("lets a rebuilt desktop session inherit the current fullscreen-hidden state", () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    visibility.setFullscreenHidden(true);
    const controller = new DesktopPresenceController(win, visibility);

    controller.present();

    expect(controller.state).toBe("HIDDEN_FULLSCREEN");
    expect(win.events).toEqual(["background-throttling:true"]);
  });

  it("never restores a destroyed BrowserWindow", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    const controller = new DesktopPresenceController(win, visibility);
    controller.present();
    visibility.setFullscreenHidden(true);
    await Promise.resolve();
    win.events.length = 0;
    win.destroyed = true;

    visibility.setFullscreenHidden(false);
    await Promise.resolve();

    expect(win.events).toEqual([]);
  });

  it("merges manual and fullscreen sources with OR semantics", () => {
    const visibility = new DesktopVisibilityState();

    expect(visibility.snapshot()).toEqual({
      manualHidden: false,
      fullscreenHidden: false,
      effectiveHidden: false,
    });
    visibility.setManualHidden(true);
    visibility.setFullscreenHidden(true);
    visibility.setManualHidden(false);

    expect(visibility.snapshot()).toEqual({
      manualHidden: false,
      fullscreenHidden: true,
      effectiveHidden: true,
    });
  });

  it("manual hide does not dispose the session and manual restore does not steal focus", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    const controller = new DesktopPresenceController(win, visibility);
    controller.present();
    win.events.length = 0;

    visibility.setManualHidden(true);
    await Promise.resolve();
    visibility.setManualHidden(false);
    await Promise.resolve();

    expect(win.events).toEqual([
      "background-throttling:true",
      "hide",
      "background-throttling:false",
      "show-inactive",
      "always-on-top:true",
    ]);
    expect(controller.state).toBe("VISIBLE");
  });

  it("does not restore after fullscreen exits while manual hidden remains", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    const controller = new DesktopPresenceController(win, visibility);
    controller.present();
    visibility.setManualHidden(true);
    visibility.setFullscreenHidden(true);
    await Promise.resolve();
    win.events.length = 0;

    visibility.setFullscreenHidden(false);
    await Promise.resolve();

    expect(controller.state).toBe("HIDDEN_MANUAL");
    expect(win.events).toEqual([]);
  });

  it("does not restore when manual hidden clears while fullscreen remains", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    const controller = new DesktopPresenceController(win, visibility);
    controller.present();
    visibility.setManualHidden(true);
    visibility.setFullscreenHidden(true);
    await Promise.resolve();
    win.events.length = 0;

    visibility.setManualHidden(false);
    await Promise.resolve();

    expect(controller.state).toBe("HIDDEN_FULLSCREEN");
    expect(win.events).toEqual([]);
  });

  it("lets rebuilt sessions inherit manual hidden without flashing", () => {
    const visibility = new DesktopVisibilityState();
    visibility.setManualHidden(true);
    const first = new DesktopPresenceController(new FakePresenceWindow(), visibility);
    first.dispose();
    const replacementWindow = new FakePresenceWindow();
    const replacement = new DesktopPresenceController(replacementWindow, visibility);

    replacement.present();

    expect(replacement.state).toBe("HIDDEN_MANUAL");
    expect(replacementWindow.events).toEqual(["background-throttling:true"]);
  });

  it("coalesces rapid manual visibility toggles", async () => {
    const win = new FakePresenceWindow();
    const visibility = new DesktopVisibilityState();
    const controller = new DesktopPresenceController(win, visibility);
    controller.present();
    win.events.length = 0;

    visibility.setManualHidden(true);
    visibility.setManualHidden(true);
    visibility.setManualHidden(false);
    visibility.setManualHidden(false);
    await Promise.resolve();

    expect(win.events.filter((event) => event === "hide")).toHaveLength(1);
    expect(win.events.filter((event) => event === "show-inactive")).toHaveLength(1);
  });
});
