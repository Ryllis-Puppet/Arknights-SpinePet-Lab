import { describe, expect, it } from "vitest";
import {
  DesktopSession,
  SingleDesktopSessionGuard,
} from "../src/main/desktop-session.js";
import {
  DesktopPresenceController,
  DesktopVisibilityState,
} from "../src/main/desktop-presence.js";

class FakeWindow {
  destroyed = false;
  #closed: (() => void) | undefined;

  once(event: "closed", listener: () => void): void {
    if (event === "closed") this.#closed = listener;
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.#closed?.();
  }
}

describe("single desktop session invariant", () => {
  it("allows one active desktop session", () => {
    const guard = new SingleDesktopSessionGuard();
    const lease = guard.acquire();

    expect(guard.active).toBe(true);
    lease.release();
    expect(guard.active).toBe(false);
  });

  it("rejects a duplicate active desktop session", () => {
    const guard = new SingleDesktopSessionGuard();
    guard.acquire();

    expect(() => guard.acquire()).toThrow(/already active/);
  });

  it("allows a new session after the active session is disposed", () => {
    const guard = new SingleDesktopSessionGuard();
    guard.acquire().release();

    expect(() => guard.acquire()).not.toThrow();
  });

  it("does not let an old session release a newer session", () => {
    const guard = new SingleDesktopSessionGuard();
    const oldLease = guard.acquire();
    oldLease.release();
    guard.acquire();

    oldLease.release();

    expect(() => guard.acquire()).toThrow(/already active/);
  });
});

describe("desktop session lifecycle", () => {
  it("can reserve the single-session lease before asynchronous preparation", () => {
    const guard = new SingleDesktopSessionGuard();
    const session = new DesktopSession(guard);

    session.begin();

    expect(guard.active).toBe(true);
    expect(() => guard.acquire()).toThrow(/already active/);
    session.dispose();
  });

  it("owns the window and releases the process lease when it closes", () => {
    const guard = new SingleDesktopSessionGuard();
    const session = new DesktopSession(guard);
    const win = session.start(() => new FakeWindow());

    expect(guard.active).toBe(true);
    win.destroy();
    expect(guard.active).toBe(false);
  });

  it("disposes installed controllers in reverse order exactly once", () => {
    const events: string[] = [];
    const session = new DesktopSession(new SingleDesktopSessionGuard());
    const win = session.start(() => new FakeWindow());
    session.install(() => ({ dispose: () => events.push("mouse") }));
    session.install(() => ({ dispose: () => events.push("scale") }));
    session.installDisposer(() => () => events.push("drag"));

    win.destroy();
    session.dispose();

    expect(events).toEqual(["drag", "scale", "mouse"]);
  });

  it("can stop session listeners before saving and destroying the window", () => {
    const events: string[] = [];
    const guard = new SingleDesktopSessionGuard();
    const session = new DesktopSession(guard);
    const win = session.start(() => new FakeWindow());
    session.install(() => ({ dispose: () => events.push("detector") }));
    session.installDisposer(() => () => events.push("ipc"));

    session.stopControllers();

    expect(events).toEqual(["ipc", "detector"]);
    expect(win.destroyed).toBe(false);
    expect(guard.active).toBe(true);
    session.abort();
    expect(events).toEqual(["ipc", "detector"]);
    expect(guard.active).toBe(false);
  });

  it("rolls back the lease when window creation fails", () => {
    const guard = new SingleDesktopSessionGuard();
    const session = new DesktopSession(guard);

    expect(() => session.start(() => {
      throw new Error("create failed");
    })).toThrow("create failed");
    expect(guard.active).toBe(false);
  });

  it("aborts an initialized session without leaking controllers or the lease", () => {
    const events: string[] = [];
    const guard = new SingleDesktopSessionGuard();
    const session = new DesktopSession(guard);
    const win = session.start(() => new FakeWindow());
    session.install(() => ({ dispose: () => events.push("controller") }));

    session.abort();

    expect(win.destroyed).toBe(true);
    expect(events).toEqual(["controller"]);
    expect(guard.active).toBe(false);
  });

  it("reports cleanup failures and continues releasing older controllers", () => {
    const events: string[] = [];
    const failures: unknown[] = [];
    const session = new DesktopSession(
      new SingleDesktopSessionGuard(),
      (error) => failures.push(error),
    );
    const win = session.start(() => new FakeWindow());
    session.install(() => ({ dispose: () => events.push("oldest") }));
    session.install(() => ({ dispose: () => { throw new Error("cleanup failed"); } }));

    win.destroy();

    expect(events).toEqual(["oldest"]);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toEqual(expect.objectContaining({ message: "cleanup failed" }));
  });

  it("keeps the desktop session alive when manual visibility hides its window", () => {
    const guard = new SingleDesktopSessionGuard();
    const session = new DesktopSession(guard);
    const ownedWindow = session.start(() => new FakeWindow());
    const events: string[] = [];
    const visibility = new DesktopVisibilityState();
    const presence = session.install(() => new DesktopPresenceController({
      isDestroyed: () => ownedWindow.destroyed,
      hide: () => events.push("hide"),
      show: () => events.push("show"),
      showInactive: () => events.push("show-inactive"),
      setAlwaysOnTop: () => undefined,
      setBackgroundThrottling: () => undefined,
    }, visibility));
    presence.present();

    visibility.setManualHidden(true);

    expect(events).toEqual(["show", "hide"]);
    expect(ownedWindow.destroyed).toBe(false);
    expect(guard.active).toBe(true);
    session.abort();
  });
});
