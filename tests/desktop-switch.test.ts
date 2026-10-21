import { describe, expect, it, vi } from "vitest";
import {
  DesktopModelSwitchTransaction,
  type ModelSwitchRequest,
  type SwitchableDesktopSession,
} from "../src/main/desktop-switch.js";
import { CommittedUserScale } from "../src/main/desktop-scale.js";
import { activateProductionDesktopSession } from "../src/main/desktop-production-activation.js";

interface Prepared {
  id: string;
}

const request: ModelSwitchRequest = {
  characterId: "char_245_cello",
  skinId: "char_245_cello@epoque#12",
  modelId: "char_245_cello@epoque#12/基建",
  characterName: "塑心",
  skinName: "无我唯识",
  modelType: "基建",
};

function fakeSession(
  prepared: Prepared,
  events: string[],
  readiness: Awaited<ReturnType<SwitchableDesktopSession<Prepared>["beginSwitch"]>> = {
    allowed: true,
  },
): SwitchableDesktopSession<Prepared> {
  return {
    prepared,
    beginSwitch: async () => {
      events.push(`pause:${prepared.id}`);
      return readiness;
    },
    cancelSwitch: async () => {
      events.push(`resume:${prepared.id}`);
    },
    savePosition: async () => {
      events.push(`save:${prepared.id}`);
    },
    dispose: () => {
      events.push(`dispose:${prepared.id}`);
    },
  };
}

describe("desktop model switch transaction", () => {
  it("uses stable model identity in switch requests", () => {
    expect(request).toMatchObject({
      characterId: "char_245_cello",
      skinId: "char_245_cello@epoque#12",
      modelId: "char_245_cello@epoque#12/基建",
    });
    expect(request.characterName).toBe("塑心");
  });

  it("keeps the old session alive when preparation fails", async () => {
    const events: string[] = [];
    const initial = fakeSession({ id: "amiya" }, events);
    const transaction = new DesktopModelSwitchTransaction(
      initial,
      async () => {
        events.push("prepare");
        throw new Error("download failed");
      },
      async (prepared) => fakeSession(prepared, events),
    );

    await expect(transaction.switch(request)).resolves.toMatchObject({
      switched: false,
      reason: "prepare-failed",
    });
    expect(events).toEqual(["pause:amiya", "save:amiya", "prepare", "resume:amiya"]);
    expect(transaction.current).toBe(initial);
  });

  it("disposes the old session only after preparation succeeds", async () => {
    const events: string[] = [];
    const transaction = new DesktopModelSwitchTransaction(
      fakeSession({ id: "amiya" }, events),
      async () => {
        events.push("prepare:cello");
        return { id: "cello" };
      },
      async (prepared) => {
        events.push(`activate:${prepared.id}`);
        return fakeSession(prepared, events);
      },
    );

    await expect(transaction.switch(request)).resolves.toEqual({ switched: true });
    expect(events).toEqual([
      "pause:amiya",
      "save:amiya",
      "prepare:cello",
      "dispose:amiya",
      "activate:cello",
    ]);
    expect(transaction.current.prepared.id).toBe("cello");
  });

  it.each([
    ["drag-active"],
    ["interact-active"],
    ["special-active"],
  ] as const)("rejects %s without preparing", async (reason) => {
    const events: string[] = [];
    const prepare = vi.fn(async () => ({ id: "cello" }));
    const transaction = new DesktopModelSwitchTransaction(
      fakeSession({ id: "amiya" }, events, { allowed: false, reason }),
      prepare,
      async (prepared) => fakeSession(prepared, events),
    );

    await expect(transaction.switch(request)).resolves.toEqual({ switched: false, reason });
    expect(prepare).not.toHaveBeenCalled();
    expect(events).toEqual(["pause:amiya"]);
  });

  it("restores the old prepared model if new-session activation fails", async () => {
    const events: string[] = [];
    let activeSessions = 1;
    let maxActiveSessions = 1;
    const initial = fakeSession({ id: "amiya" }, events);
    initial.dispose = () => {
      events.push("dispose:amiya");
      activeSessions--;
    };
    const transaction = new DesktopModelSwitchTransaction(
      initial,
      async () => ({ id: "cello" }),
      async (prepared) => {
        events.push(`activate:${prepared.id}`);
        if (prepared.id === "cello") throw new Error("renderer boot failed");
        activeSessions++;
        maxActiveSessions = Math.max(maxActiveSessions, activeSessions);
        return fakeSession(prepared, events);
      },
    );

    await expect(transaction.switch(request)).resolves.toMatchObject({
      switched: false,
      reason: "activation-failed",
    });
    expect(transaction.current.prepared.id).toBe("amiya");
    expect(maxActiveSessions).toBe(1);
    expect(activeSessions).toBe(1);
  });

  it("does not claim rollback success until the previous pet is visibly presented", async () => {
    const events: string[] = [];
    type VisibleSession = SwitchableDesktopSession<Prepared> & { visible: boolean };
    const initial = Object.assign(fakeSession({ id: "amiya" }, events), { visible: true });
    const transaction = new DesktopModelSwitchTransaction<Prepared>(
      initial,
      async () => ({ id: "cello" }),
      async (prepared): Promise<VisibleSession> => {
        await activateProductionDesktopSession({
          installRequiredHandlers: () => events.push(`handlers:${prepared.id}`),
          bootRenderer: async () => prepared,
        });
        const session = Object.assign(fakeSession(prepared, events), { visible: false });
        if (prepared.id === "cello") throw new Error("new pet presentation failed");
        session.visible = true;
        events.push(`present:${prepared.id}`);
        return session;
      },
    );

    await expect(transaction.switch(request)).resolves.toMatchObject({
      switched: false,
      reason: "activation-failed",
    });
    expect((transaction.current as VisibleSession).visible).toBe(true);
    expect(events).toContain("present:amiya");
  });

  it("returns a controlled rollback-failed result when both activations fail", async () => {
    const transaction = new DesktopModelSwitchTransaction(
      fakeSession({ id: "amiya" }, []),
      async () => ({ id: "cello" }),
      async () => {
        throw new Error("renderer presentation failed");
      },
    );

    await expect(transaction.switch(request)).resolves.toMatchObject({
      switched: false,
      reason: "rollback-failed",
      error: expect.any(AggregateError),
    });
  });

  it("serializes concurrent requests", async () => {
    const events: string[] = [];
    let finishPrepare!: (value: Prepared) => void;
    const transaction = new DesktopModelSwitchTransaction(
      fakeSession({ id: "amiya" }, events),
      () => new Promise((resolve) => { finishPrepare = resolve; }),
      async (prepared) => fakeSession(prepared, events),
    );

    const first = transaction.switch(request);
    await Promise.resolve();
    await expect(transaction.switch(request)).resolves.toEqual({ switched: false, reason: "busy" });
    finishPrepare({ id: "cello" });
    await expect(first).resolves.toEqual({ switched: true });
  });

  it("rejects new rebuilds after application exit begins", async () => {
    const events: string[] = [];
    const prepare = vi.fn(async () => ({ id: "cello" }));
    const transaction = new DesktopModelSwitchTransaction(
      fakeSession({ id: "amiya" }, events),
      prepare,
      async (prepared) => fakeSession(prepared, events),
    );

    transaction.stop();

    await expect(transaction.switch(request)).resolves.toEqual({ switched: false, reason: "exiting" });
    expect(prepare).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it("does not dispose the current session when exit begins during preparation", async () => {
    const events: string[] = [];
    let finishPrepare!: (value: Prepared) => void;
    const transaction = new DesktopModelSwitchTransaction(
      fakeSession({ id: "amiya" }, events),
      () => new Promise((resolve) => { finishPrepare = resolve; }),
      async (prepared) => fakeSession(prepared, events),
    );
    const switching = transaction.switch(request);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    transaction.stop();
    finishPrepare({ id: "cello" });

    await expect(switching).resolves.toEqual({ switched: false, reason: "exiting" });
    expect(events).toEqual(["pause:amiya", "save:amiya"]);
    expect(transaction.current.prepared.id).toBe("amiya");
  });

  it("aborts in-flight preparation and never activates a new session after stop", async () => {
    const events: string[] = [];
    let observedSignal: AbortSignal | undefined;
    let preparationStarted!: () => void;
    const started = new Promise<void>((resolve) => { preparationStarted = resolve; });
    const activate = vi.fn(async (prepared: Prepared) => fakeSession(prepared, events));
    const transaction = new DesktopModelSwitchTransaction(
      fakeSession({ id: "amiya" }, events),
      async (_request, signal) => {
        observedSignal = signal;
        preparationStarted();
        if (!signal) throw new Error("prepare did not receive an AbortSignal");
        return new Promise<Prepared>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      },
      activate,
    );

    const switching = transaction.switch(request);
    await started;
    transaction.stop();

    expect(observedSignal?.aborted).toBe(true);
    await expect(switching).resolves.toEqual({ switched: false, reason: "exiting" });
    expect(activate).not.toHaveBeenCalled();
    expect(transaction.current.prepared.id).toBe("amiya");
  });

  it("classifies a late prepare rejection after stop as exit cancellation", async () => {
    const events: string[] = [];
    let rejectPrepare!: (error: unknown) => void;
    let preparationStarted!: () => void;
    const started = new Promise<void>((resolve) => { preparationStarted = resolve; });
    const transaction = new DesktopModelSwitchTransaction(
      fakeSession({ id: "amiya" }, events),
      () => new Promise<Prepared>((_resolve, reject) => {
        rejectPrepare = reject;
        preparationStarted();
      }),
      async (prepared) => fakeSession(prepared, events),
    );

    const switching = transaction.switch(request);
    await started;
    transaction.stop();
    rejectPrepare(new Error("late network failure"));

    await expect(switching).resolves.toEqual({ switched: false, reason: "exiting" });
    expect(transaction.current.prepared.id).toBe("amiya");
  });

  it("keeps one committed userScale owner across rebuilt sessions", async () => {
    const events: string[] = [];
    const scale = new CommittedUserScale();
    scale.request({ userScale: 1.25 }, true);
    const activatedScales: number[] = [];
    const transaction = new DesktopModelSwitchTransaction(
      fakeSession({ id: "amiya" }, events),
      async () => ({ id: "cello" }),
      async (prepared) => {
        activatedScales.push(scale.current);
        return fakeSession(prepared, events);
      },
    );

    await transaction.switch(request);

    expect(activatedScales).toEqual([1.25]);
    expect(scale.current).toBe(1.25);
  });
});
