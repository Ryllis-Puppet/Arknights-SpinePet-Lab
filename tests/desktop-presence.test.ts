import { describe, expect, it } from "vitest";
import { DesktopPresenceController } from "../src/main/desktop-presence.js";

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
    const controller = new DesktopPresenceController(win);
    controller.present();
    win.events.length = 0;

    await controller.setFullscreen(true);

    expect(controller.state).toBe("HIDDEN_FULLSCREEN");
    expect(win.events).toEqual([
      "background-throttling:true",
      "hide",
    ]);
  });

  it("restores with showInactive and reasserts topmost after fullscreen ends", async () => {
    const win = new FakePresenceWindow();
    const controller = new DesktopPresenceController(win);
    controller.present();
    await controller.setFullscreen(true);
    win.events.length = 0;

    await controller.setFullscreen(false);

    expect(controller.state).toBe("VISIBLE");
    expect(win.events).toEqual([
      "background-throttling:false",
      "show-inactive",
      "always-on-top:true",
    ]);
  });

  it("does not flash the first window when startup settles in fullscreen", async () => {
    const win = new FakePresenceWindow();
    const controller = new DesktopPresenceController(win);

    await controller.setFullscreen(true);
    controller.present();

    expect(controller.state).toBe("HIDDEN_FULLSCREEN");
    expect(win.events).toEqual(["background-throttling:true"]);
  });

  it("ignores stale fullscreen callbacks after its desktop session is disposed", async () => {
    const win = new FakePresenceWindow();
    const controller = new DesktopPresenceController(win);
    controller.present();
    win.events.length = 0;
    controller.dispose();

    await controller.setFullscreen(true);
    await controller.setFullscreen(false);

    expect(win.events).toEqual([]);
  });

  it("does not let a stale restore leave the window visible when fullscreen returns", async () => {
    const win = new FakePresenceWindow();
    const controller = new DesktopPresenceController(win);
    controller.present();
    await controller.setFullscreen(true);
    win.events.length = 0;
    win.onShowInactive = () => { void controller.setFullscreen(true); };

    await controller.setFullscreen(false);

    expect(controller.state).toBe("HIDDEN_FULLSCREEN");
    expect(win.events.at(-1)).toBe("hide");
  });

  it("suspends pointer capture before hide and restores passthrough before showing", async () => {
    const win = new FakePresenceWindow();
    const controller = new DesktopPresenceController(win, {
      onVisibilityChange: (visible) => win.events.push(`pointer-visible:${visible}`),
    });
    controller.present();
    win.events.length = 0;

    await controller.setFullscreen(true);
    await controller.setFullscreen(false);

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
    const controller = new DesktopPresenceController(win);
    controller.present();
    win.events.length = 0;

    await controller.setFullscreen(true);
    await controller.setFullscreen(true);
    await controller.setFullscreen(false);
    await controller.setFullscreen(false);

    expect(win.events.filter((event) => event === "hide")).toHaveLength(1);
    expect(win.events.filter((event) => event === "show-inactive")).toHaveLength(1);
  });

  it("lets a rebuilt desktop session inherit the current fullscreen-hidden state", () => {
    const win = new FakePresenceWindow();
    const controller = new DesktopPresenceController(win, { initialFullscreen: true });

    controller.present();

    expect(controller.state).toBe("HIDDEN_FULLSCREEN");
    expect(win.events).toEqual(["background-throttling:true"]);
  });

  it("never restores a destroyed BrowserWindow", async () => {
    const win = new FakePresenceWindow();
    const controller = new DesktopPresenceController(win);
    controller.present();
    await controller.setFullscreen(true);
    win.events.length = 0;
    win.destroyed = true;

    await controller.setFullscreen(false);

    expect(win.events).toEqual([]);
  });
});
