import { describe, expect, it } from "vitest";
import { DesktopWindowTransactionGuard } from "../src/main/desktop-window-transaction.js";

describe("desktop window transaction guard", () => {
  it("makes an earlier Scale transaction block Special until Scale completes", () => {
    const guard = new DesktopWindowTransactionGuard();

    expect(guard.beginScale(1)).toEqual({ accepted: true, transactionId: 1 });
    expect(guard.beginSpecial(7)).toEqual({
      accepted: false,
      reason: "scale-active",
    });

    expect(guard.completeScale(1)).toBe(true);
    expect(guard.beginSpecial(7)).toEqual({ accepted: true, transactionId: 7 });
  });

  it("makes an earlier Special transaction reject a later Scale commit", () => {
    const guard = new DesktopWindowTransactionGuard();

    expect(guard.beginSpecial(2)).toEqual({ accepted: true, transactionId: 2 });
    expect(guard.beginScale(3)).toEqual({ accepted: false, reason: "special-active" });
    expect(guard.completeSpecial(2)).toBe(true);
    expect(guard.beginScale(3)).toEqual({ accepted: true, transactionId: 3 });
  });

  it("ignores stale completion without releasing the current owner", () => {
    const guard = new DesktopWindowTransactionGuard();
    guard.beginScale(4);

    expect(guard.completeScale(3)).toBe(false);
    expect(guard.beginSpecial(5)).toEqual({ accepted: false, reason: "scale-active" });
  });

  it("releases any transaction when the DesktopSession is disposed", () => {
    const guard = new DesktopWindowTransactionGuard();
    guard.beginSpecial(6);

    guard.dispose();

    expect(guard.beginScale(7)).toEqual({ accepted: true, transactionId: 7 });
  });
});
