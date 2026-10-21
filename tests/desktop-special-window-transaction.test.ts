import { describe, expect, it } from "vitest";
import { DesktopSpecialWindowTransaction } from "../src/main/desktop-special-window-transaction.js";
import { DesktopWindowTransactionGuard } from "../src/main/desktop-window-transaction.js";

class FakeWindow {
  contentBounds = { x: 600, y: 300, width: 600, height: 650 };
  windowBounds = { ...this.contentBounds };
  destroyed = false;
  setFailure: "before" | "after" | undefined;
  setFailures: Array<"before" | "after"> = [];
  setCalls = 0;

  isDestroyed(): boolean {
    return this.destroyed;
  }

  getContentBounds() {
    return { ...this.contentBounds };
  }

  getBounds() {
    return { ...this.windowBounds };
  }

  setContentBounds(bounds: typeof this.contentBounds): void {
    this.setCalls++;
    const failure = this.setFailures.shift() ?? this.setFailure;
    this.setFailure = undefined;
    if (failure === "before") {
      this.setFailure = undefined;
      throw new Error("setContentBounds failed before mutation");
    }
    this.contentBounds = { ...bounds };
    this.windowBounds = { ...bounds };
    if (failure === "after") {
      throw new Error("setContentBounds failed after mutation");
    }
  }
}

describe("desktop Special window transaction", () => {
  it("owns the window transaction through expand and restore", () => {
    const guard = new DesktopWindowTransactionGuard();
    const win = new FakeWindow();
    const special = new DesktopSpecialWindowTransaction(win, guard);

    const expanded = special.expand(9, { left: 20, right: 40, top: 10, bottom: 30 });

    expect(expanded.contentBounds).toEqual({ x: 580, y: 290, width: 660, height: 690 });
    expect(guard.beginScale(1)).toEqual({ accepted: false, reason: "special-active" });

    const restored = special.restore(9);

    expect(restored.contentBounds).toEqual({ x: 600, y: 300, width: 600, height: 650 });
    expect(guard.beginScale(1)).toEqual({ accepted: true, transactionId: 1 });
  });

  it("rolls back when expansion rejects before changing the window", () => {
    const guard = new DesktopWindowTransactionGuard();
    const win = new FakeWindow();
    win.setFailure = "before";
    const special = new DesktopSpecialWindowTransaction(win, guard);

    expect(() => special.expand(3, { left: 20, right: 40, top: 10, bottom: 30 }))
      .toThrow("setContentBounds failed before mutation");

    expect(win.contentBounds).toEqual({ x: 600, y: 300, width: 600, height: 650 });
    expect(special.expanded).toBe(false);
    expect(guard.beginScale(4)).toEqual({ accepted: true, transactionId: 4 });
  });

  it("rolls back a partial window mutation before reporting expansion failure", () => {
    const guard = new DesktopWindowTransactionGuard();
    const win = new FakeWindow();
    win.setFailure = "after";
    const special = new DesktopSpecialWindowTransaction(win, guard);

    expect(() => special.expand(5, { left: 20, right: 40, top: 10, bottom: 30 }))
      .toThrow(/rollback succeeded/);

    expect(win.setCalls).toBe(2);
    expect(win.contentBounds).toEqual({ x: 600, y: 300, width: 600, height: 650 });
    expect(special.expanded).toBe(false);
    expect(guard.beginScale(6)).toEqual({ accepted: true, transactionId: 6 });
  });

  it("keeps recovery ownership after restore rejects and releases it after a bounded retry", () => {
    const guard = new DesktopWindowTransactionGuard();
    const win = new FakeWindow();
    const special = new DesktopSpecialWindowTransaction(win, guard);
    special.expand(13, { left: 20, right: 40, top: 10, bottom: 30 });
    win.setFailure = "after";

    expect(() => special.restore(13)).toThrow("setContentBounds failed after mutation");
    expect(special.expanded).toBe(true);
    expect(guard.beginScale(14)).toEqual({ accepted: false, reason: "special-active" });

    expect(special.restore(13).contentBounds)
      .toEqual({ x: 600, y: 300, width: 600, height: 650 });
    expect(special.expanded).toBe(false);
    expect(guard.beginScale(14)).toEqual({ accepted: true, transactionId: 14 });
  });

  it("does not let a stale completion restore a newer Special transaction", () => {
    const guard = new DesktopWindowTransactionGuard();
    const win = new FakeWindow();
    const special = new DesktopSpecialWindowTransaction(win, guard);
    special.expand(21, { left: 20, right: 40, top: 10, bottom: 30 });

    expect(() => special.restore(20)).toThrow(/stale/i);
    expect(win.contentBounds).toEqual({ x: 580, y: 290, width: 660, height: 690 });
    expect(special.expanded).toBe(true);
  });

  it("retains recovery ownership when partial expansion and its immediate rollback both fail", () => {
    const guard = new DesktopWindowTransactionGuard();
    const win = new FakeWindow();
    win.setFailures = ["after", "before"];
    const special = new DesktopSpecialWindowTransaction(win, guard);

    expect(() => special.expand(22, { left: 20, right: 40, top: 10, bottom: 30 }))
      .toThrow(/rollback failed/);

    expect(special.expanded).toBe(true);
    expect(guard.beginScale(23)).toEqual({ accepted: false, reason: "special-active" });
    expect(special.restore(22).contentBounds)
      .toEqual({ x: 600, y: 300, width: 600, height: 650 });
    expect(guard.beginScale(23)).toEqual({ accepted: true, transactionId: 23 });
  });

  it("uses the trusted normal bounds for one explicit terminal recovery", () => {
    const guard = new DesktopWindowTransactionGuard();
    const win = new FakeWindow();
    const special = new DesktopSpecialWindowTransaction(win, guard);
    special.expand(31, { left: 20, right: 40, top: 10, bottom: 30 });
    win.setFailures = ["before", "before"];

    expect(() => special.restore(31)).toThrow("setContentBounds failed before mutation");
    expect(() => special.restore(31)).toThrow("setContentBounds failed before mutation");
    const recovered = special.recover(31);

    expect(recovered.contentBounds).toEqual({ x: 600, y: 300, width: 600, height: 650 });
    expect(special.expanded).toBe(false);
    expect(guard.beginScale(32)).toEqual({ accepted: true, transactionId: 32 });
  });

  it("keeps ownership when explicit terminal recovery cannot restore the real window", () => {
    const guard = new DesktopWindowTransactionGuard();
    const win = new FakeWindow();
    const special = new DesktopSpecialWindowTransaction(win, guard);
    special.expand(33, { left: 20, right: 40, top: 10, bottom: 30 });
    win.setFailure = "before";

    expect(() => special.recover(33)).toThrow(/recovery failed/i);
    expect(special.expanded).toBe(true);
    expect(guard.beginScale(34)).toEqual({ accepted: false, reason: "special-active" });
  });
});
