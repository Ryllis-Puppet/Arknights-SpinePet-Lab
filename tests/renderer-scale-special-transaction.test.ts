import { describe, expect, it } from "vitest";
import {
  RendererScaleTransactionGuard,
  RendererSpecialWindowTransaction,
} from "../src/renderer/scale-special-transaction.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe("renderer Scale transaction guard", () => {
  it("blocks Special from request submission through the visual transition", () => {
    const guard = new RendererScaleTransactionGuard();
    const request = guard.begin();

    expect(guard.snapshot()).toEqual({
      pending: true,
      transitionActive: false,
      blocksSpecial: true,
    });

    expect(request.activateTransition()).toBe(true);
    expect(guard.snapshot()).toEqual({
      pending: false,
      transitionActive: true,
      blocksSpecial: true,
    });

    request.finish();
    expect(guard.snapshot()).toEqual({
      pending: false,
      transitionActive: false,
      blocksSpecial: false,
    });
  });

  it("rejects a late response after a newer Scale request owns the revision", () => {
    const guard = new RendererScaleTransactionGuard();
    const first = guard.begin();
    const second = guard.begin();

    expect(first.isCurrent()).toBe(false);
    expect(first.activateTransition()).toBe(false);
    first.finish();
    expect(guard.snapshot().blocksSpecial).toBe(true);

    expect(second.isCurrent()).toBe(true);
    expect(second.activateTransition()).toBe(true);
    second.finish();
    expect(guard.snapshot().blocksSpecial).toBe(false);
  });

  it("invalidates pending and active Scale work when the Session is disposed", () => {
    const guard = new RendererScaleTransactionGuard();
    const pending = guard.begin();
    const active = guard.begin();
    active.activateTransition();

    guard.dispose();

    expect(pending.isCurrent()).toBe(false);
    expect(active.isCurrent()).toBe(false);
    expect(guard.snapshot().blocksSpecial).toBe(false);
  });
});

describe("renderer Special window transaction", () => {
  it("recovers the real window when expand IPC rejects", async () => {
    const calls: string[] = [];
    const transaction = new RendererSpecialWindowTransaction({
      expand: async () => {
        calls.push("expand");
        throw new Error("expand IPC rejected");
      },
      restore: async () => {
        calls.push("restore");
        return { expanded: false, value: "normal" };
      },
    });

    const outcome = await transaction.begin(11, { left: 1 }, () => true);

    expect(outcome).toEqual({
      status: "rolled-back",
      snapshot: { expanded: false, value: "normal" },
      errors: [expect.objectContaining({ message: "expand IPC rejected" })],
    });
    expect(calls).toEqual(["expand", "restore"]);
    expect(transaction.state).toBe("idle");
  });

  it("retries restore once and reports the earlier failure after recovery", async () => {
    let restoreCalls = 0;
    const transaction = new RendererSpecialWindowTransaction({
      expand: async () => ({ expanded: true, value: "expanded" }),
      restore: async () => {
        restoreCalls++;
        if (restoreCalls === 1) throw new Error("first restore rejected");
        return { expanded: false, value: "normal" };
      },
    });
    expect((await transaction.begin(12, { left: 1 }, () => true)).status).toBe("expanded");

    const outcome = await transaction.finish(12);

    expect(outcome).toEqual({
      status: "restored",
      snapshot: { expanded: false, value: "normal" },
      errors: [expect.objectContaining({ message: "first restore rejected" })],
    });
    expect(restoreCalls).toBe(2);
    expect(transaction.state).toBe("idle");
  });

  it("enters a diagnostic recovery-required state after the bounded restore attempts fail", async () => {
    let restoreCalls = 0;
    const transaction = new RendererSpecialWindowTransaction({
      expand: async () => ({ expanded: true }),
      restore: async () => {
        restoreCalls++;
        throw new Error(`restore rejected ${restoreCalls}`);
      },
    });
    await transaction.begin(13, { left: 1 }, () => true);

    const outcome = await transaction.finish(13);

    expect(outcome.status).toBe("recovery-required");
    expect(outcome.errors).toHaveLength(2);
    expect(restoreCalls).toBe(2);
    expect(transaction.state).toBe("recovery-required");
  });

  it("uses one explicit terminal recovery after bounded restore attempts are exhausted", async () => {
    const calls: string[] = [];
    const transaction = new RendererSpecialWindowTransaction({
      expand: async () => ({ expanded: true }),
      restore: async () => {
        calls.push("restore");
        throw new Error("restore rejected");
      },
      recover: async () => {
        calls.push("recover");
        return { expanded: false };
      },
    });
    await transaction.begin(18, { left: 1 }, () => true);

    const outcome = await transaction.finish(18);

    expect(outcome.status).toBe("restored");
    expect(outcome.errors).toHaveLength(2);
    expect(calls).toEqual(["restore", "restore", "recover"]);
    expect(transaction.state).toBe("idle");
  });

  it("reaches recovery-required once when both bounded restore and terminal recovery fail", async () => {
    let recoverCalls = 0;
    const transaction = new RendererSpecialWindowTransaction({
      expand: async () => ({ expanded: true }),
      restore: async () => {
        throw new Error("restore rejected");
      },
      recover: async () => {
        recoverCalls++;
        throw new Error("terminal recovery rejected");
      },
    });
    await transaction.begin(19, { left: 1 }, () => true);

    const outcome = await transaction.finish(19);

    expect(outcome.status).toBe("recovery-required");
    expect(outcome.errors).toHaveLength(3);
    expect(recoverCalls).toBe(1);
    expect(transaction.state).toBe("recovery-required");
  });

  it("does not issue recovery IPC after dispose while expand is pending", async () => {
    const expansion = deferred<{ expanded: boolean }>();
    let restoreCalls = 0;
    const transaction = new RendererSpecialWindowTransaction({
      expand: () => expansion.promise,
      restore: async () => {
        restoreCalls++;
        return { expanded: false };
      },
    });
    const begin = transaction.begin(14, { left: 1 }, () => true);

    transaction.dispose();
    expansion.resolve({ expanded: true });

    expect(await begin).toEqual({ status: "disposed", errors: [] });
    expect(restoreCalls).toBe(0);
  });

  it("does not let an old completion restore the active transaction", async () => {
    let restoreCalls = 0;
    const transaction = new RendererSpecialWindowTransaction({
      expand: async () => ({ expanded: true }),
      restore: async () => {
        restoreCalls++;
        return { expanded: false };
      },
    });
    await transaction.begin(15, { left: 1 }, () => true);

    expect(await transaction.finish(14)).toEqual({ status: "stale", errors: [] });
    expect(restoreCalls).toBe(0);
    expect(transaction.state).toBe("expanded");
  });

  it("restores an expansion whose Behavior revision became stale before commit", async () => {
    const calls: string[] = [];
    const transaction = new RendererSpecialWindowTransaction({
      expand: async () => {
        calls.push("expand");
        return { expanded: true };
      },
      restore: async () => {
        calls.push("restore");
        return { expanded: false };
      },
    });

    const outcome = await transaction.begin(16, { left: 1 }, () => false);

    expect(outcome.status).toBe("stale");
    expect(calls).toEqual(["expand", "restore"]);
    expect(transaction.state).toBe("idle");
  });

  it("rechecks the real window after Drag End crosses a restore response", async () => {
    let restoreCalls = 0;
    let dragRevision = 1;
    const transaction = new RendererSpecialWindowTransaction({
      expand: async () => ({ expanded: true, x: 500 }),
      restore: async () => {
        restoreCalls++;
        if (restoreCalls === 1) dragRevision++;
        return { expanded: false, x: 600 + dragRevision * 20 };
      },
    });
    await transaction.begin(17, { left: 1 }, () => true);

    const outcome = await transaction.finish(
      17,
      async () => dragRevision,
      (marker) => marker === dragRevision,
    );

    expect(outcome.status).toBe("restored");
    expect(outcome.errors).toEqual([
      expect.objectContaining({ message: "Special window restore overlapped a placement change" }),
    ]);
    expect(restoreCalls).toBe(2);
  });

  it("waits for Drag End before restore when the Special animation finishes first", async () => {
    let releaseDrag!: () => void;
    const dragIdle = new Promise<void>((resolve) => {
      releaseDrag = resolve;
    });
    let restoreCalls = 0;
    const transaction = new RendererSpecialWindowTransaction({
      expand: async () => ({ expanded: true }),
      restore: async () => {
        restoreCalls++;
        return { expanded: false };
      },
    });
    await transaction.begin(24, { left: 1 }, () => true);

    const finishing = transaction.finish(24, async () => {
      await dragIdle;
      return "drag-idle";
    });
    await Promise.resolve();
    expect(restoreCalls).toBe(0);

    releaseDrag();
    expect(await finishing).toMatchObject({ status: "restored" });
    expect(restoreCalls).toBe(1);
  });

  it("restores immediately when Drag ends before the Special animation", async () => {
    const events: string[] = [];
    const transaction = new RendererSpecialWindowTransaction({
      expand: async () => ({ expanded: true }),
      restore: async () => {
        events.push("restore");
        return { expanded: false };
      },
    });
    await transaction.begin(25, { left: 1 }, () => true);

    const outcome = await transaction.finish(25, async () => {
      events.push("drag-idle");
      return "drag-idle";
    });

    expect(outcome).toMatchObject({ status: "restored" });
    expect(events).toEqual(["drag-idle", "restore"]);
  });
});
