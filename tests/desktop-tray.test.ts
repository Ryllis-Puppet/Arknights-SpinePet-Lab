import { describe, expect, it, vi } from "vitest";
import { DesktopVisibilityState } from "../src/main/desktop-presence.js";
import {
  DesktopTrayController,
  type DesktopTrayHandle,
  type DesktopTrayMenuItem,
} from "../src/main/desktop-tray.js";

class FakeTray implements DesktopTrayHandle {
  tooltip = "";
  menu: readonly DesktopTrayMenuItem[] = [];
  destroyed = false;

  setToolTip(tooltip: string): void {
    this.tooltip = tooltip;
  }

  setMenu(items: readonly DesktopTrayMenuItem[]): void {
    this.menu = items;
  }

  destroy(): void {
    this.destroyed = true;
  }

  click(label: string): void {
    const item = this.menu.find((candidate) => candidate.label === label);
    if (!item?.click) throw new Error(`Missing clickable tray item: ${label}`);
    item.click();
  }
}

describe("desktop app tray", () => {
  it("creates one app-owned tray and exposes only the v1 actions", () => {
    const visibility = new DesktopVisibilityState();
    const tray = new FakeTray();
    const createTray = vi.fn(() => tray);
    const controller = new DesktopTrayController(visibility, createTray, vi.fn());

    controller.start();
    controller.start();

    expect(createTray).toHaveBeenCalledTimes(1);
    expect(tray.tooltip).toBe("罗德岛干员驻留终端");
    expect(tray.menu.map((item) => item.type === "separator" ? "---" : item.label)).toEqual([
      "罗德岛干员驻留终端",
      "隐藏桌宠",
      "---",
      "退出罗德岛干员驻留终端",
    ]);
  });

  it("toggles manual hidden without confusing the fullscreen source", () => {
    const visibility = new DesktopVisibilityState();
    visibility.setFullscreenHidden(true);
    const tray = new FakeTray();
    const controller = new DesktopTrayController(visibility, () => tray, vi.fn());
    controller.start();

    tray.click("隐藏桌宠");

    expect(visibility.snapshot()).toEqual({
      manualHidden: true,
      fullscreenHidden: true,
      effectiveHidden: true,
    });
    expect(tray.menu.some((item) => item.label === "显示桌宠")).toBe(true);

    tray.click("显示桌宠");

    expect(visibility.snapshot()).toEqual({
      manualHidden: false,
      fullscreenHidden: true,
      effectiveHidden: true,
    });
  });

  it("keeps menu actions live across desktop session rebuilds", () => {
    const visibility = new DesktopVisibilityState();
    const tray = new FakeTray();
    const controller = new DesktopTrayController(visibility, () => tray, vi.fn());
    controller.start();

    visibility.setManualHidden(true);
    visibility.setManualHidden(false);
    visibility.setManualHidden(true);

    expect(tray.menu.some((item) => item.label === "显示桌宠")).toBe(true);
    expect(tray.destroyed).toBe(false);
  });

  it("routes exit once and leaves no live callbacks after disposal", async () => {
    const visibility = new DesktopVisibilityState();
    const tray = new FakeTray();
    const onExit = vi.fn(async () => undefined);
    const controller = new DesktopTrayController(visibility, () => tray, onExit);
    controller.start();
    const staleMenu = tray.menu;

    tray.click("退出罗德岛干员驻留终端");
    tray.click("退出罗德岛干员驻留终端");
    await Promise.resolve();

    expect(onExit).toHaveBeenCalledTimes(1);
    controller.dispose();
    staleMenu.find((item) => item.label === "隐藏桌宠")?.click?.();
    staleMenu.find((item) => item.label === "退出罗德岛干员驻留终端")?.click?.();
    await Promise.resolve();

    expect(visibility.snapshot().manualHidden).toBe(false);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(tray.destroyed).toBe(true);
  });
});
