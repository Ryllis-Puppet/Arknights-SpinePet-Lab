import { describe, expect, it, vi } from "vitest";
import { DesktopHostLifecycle } from "../src/main/desktop-host-lifecycle.js";

describe("desktop host lifecycle", () => {
  it("does not quit for the replacement gap or a delayed close event", () => {
    let openWindows = 1;
    const quit = vi.fn();
    const lifecycle = new DesktopHostLifecycle({
      owner: "WINDOW",
      hasOpenWindows: () => openWindows > 0,
      quit,
    });
    const lease = lifecycle.beginSessionReplacement();

    openWindows = 0;
    lifecycle.onWindowAllClosed();
    expect(quit).not.toHaveBeenCalled();

    openWindows = 1;
    lease.release();
    lifecycle.onWindowAllClosed();
    expect(quit).not.toHaveBeenCalled();

    openWindows = 0;
    lifecycle.onWindowAllClosed();
    expect(quit).toHaveBeenCalledOnce();
  });

  it("keeps a tray-owned product alive with no windows", () => {
    const quit = vi.fn();
    const lifecycle = new DesktopHostLifecycle({
      owner: "TRAY",
      hasOpenWindows: () => false,
      quit,
    });

    lifecycle.onWindowAllClosed();

    expect(quit).not.toHaveBeenCalled();
  });

  it("does not infer exit before a window owner is established", () => {
    const quit = vi.fn();
    const lifecycle = new DesktopHostLifecycle({
      owner: "EXPLICIT",
      hasOpenWindows: () => false,
      quit,
    });

    lifecycle.onWindowAllClosed();

    expect(quit).not.toHaveBeenCalled();
  });

  it("uses independent idempotent replacement leases", () => {
    const quit = vi.fn();
    const lifecycle = new DesktopHostLifecycle({
      owner: "WINDOW",
      hasOpenWindows: () => false,
      quit,
    });
    const first = lifecycle.beginSessionReplacement();
    const second = lifecycle.beginSessionReplacement();

    first.release();
    first.release();
    lifecycle.onWindowAllClosed();
    expect(quit).not.toHaveBeenCalled();

    second.release();
    lifecycle.onWindowAllClosed();
    expect(quit).toHaveBeenCalledOnce();
  });

  it("leaves an explicit exit to DesktopExitController", () => {
    const quit = vi.fn();
    const lifecycle = new DesktopHostLifecycle({
      owner: "WINDOW",
      hasOpenWindows: () => false,
      quit,
    });
    lifecycle.beginSessionReplacement();

    lifecycle.beginExit();
    lifecycle.onWindowAllClosed();

    expect(quit).not.toHaveBeenCalled();
  });
});
