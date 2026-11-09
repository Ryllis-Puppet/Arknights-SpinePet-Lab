import { describe, expect, it, vi } from "vitest";
import {
  ManagementWindowController,
  type ManagementWindowHandle,
} from "../src/main/product/management-window.js";

function fakeWindow(): ManagementWindowHandle & { closeListener?: () => void } {
  const win = {
    sender: { isDestroyed: () => false, send: vi.fn() },
    load: vi.fn(async () => undefined),
    once: vi.fn((_event: "closed", listener: () => void) => { win.closeListener = listener; }),
    isDestroyed: vi.fn(() => false),
    show: vi.fn(),
    focus: vi.fn(),
    close: vi.fn(() => win.closeListener?.()),
    destroy: vi.fn(() => win.closeListener?.()),
    closeListener: undefined as (() => void) | undefined,
  };
  return win;
}

describe("ManagementWindowController", () => {
  it("destroys a pending asynchronously restored window when exiting", async () => {
    const win = fakeWindow();
    let release!: (value: ManagementWindowHandle) => void;
    const controller = new ManagementWindowController({
      createWindow: () => new Promise((resolve) => { release = resolve; }),
      onOpenChanged: vi.fn(),
    });
    const opening = controller.show();
    controller.dispose();
    release(win);
    await opening;
    expect(win.destroy).toHaveBeenCalledOnce();
    expect(win.load).not.toHaveBeenCalled();
    expect(win.show).not.toHaveBeenCalled();
  });

  it("coalesces concurrent tray reopen requests while settings are loading", async () => {
    const win = fakeWindow();
    let release!: (value: ManagementWindowHandle) => void;
    const createWindow = vi.fn(() => new Promise<ManagementWindowHandle>((resolve) => { release = resolve; }));
    const controller = new ManagementWindowController({ createWindow, onOpenChanged: vi.fn() });
    const first = controller.show();
    const second = controller.show();
    release(win);
    await Promise.all([first, second]);
    expect(createWindow).toHaveBeenCalledOnce();
    expect(win.load).toHaveBeenCalledOnce();
  });

  it("creates, closes and recreates the management window", async () => {
    const first = fakeWindow();
    const second = fakeWindow();
    const createWindow = vi.fn()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second);
    const onOpenChanged = vi.fn();
    const controller = new ManagementWindowController({ createWindow, onOpenChanged });

    await controller.show();
    expect(first.load).toHaveBeenCalledOnce();
    expect(first.show).toHaveBeenCalledOnce();
    expect(first.focus).toHaveBeenCalledOnce();
    expect(controller.open).toBe(true);

    controller.close();
    expect(controller.open).toBe(false);
    expect(onOpenChanged).toHaveBeenLastCalledWith(false);

    await controller.show();
    expect(createWindow).toHaveBeenCalledTimes(2);
    expect(second.show).toHaveBeenCalledOnce();
    expect(onOpenChanged).toHaveBeenLastCalledWith(true);
  });

  it("focuses the existing window instead of creating another", async () => {
    const win = fakeWindow();
    const createWindow = vi.fn(() => win);
    const controller = new ManagementWindowController({
      createWindow,
      onOpenChanged: vi.fn(),
    });
    await controller.show();
    await controller.show();
    expect(createWindow).toHaveBeenCalledOnce();
    expect(win.focus).toHaveBeenCalledTimes(2);
  });
});
