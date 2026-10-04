import { describe, expect, it } from "vitest";
import { SingleDesktopSessionGuard } from "../src/main/desktop-session.js";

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
