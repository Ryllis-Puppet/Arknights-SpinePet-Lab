import { describe, expect, it, vi } from "vitest";
import { connectRevisionedSnapshots } from "../src/renderer/management-snapshot.js";

describe("management snapshot connection", () => {
  it("subscribes before reading and merges buffered events by revision", async () => {
    type Snapshot = { revision: number; value: string };
    let emit: ((snapshot: Snapshot) => void) | undefined;
    const unsubscribe = vi.fn();
    const received: Snapshot[] = [];
    const disconnected = await connectRevisionedSnapshots<Snapshot>({
      onSnapshot: (listener) => {
        emit = listener;
        return unsubscribe;
      },
      getSnapshot: async () => {
        emit?.({ revision: 3, value: "three" });
        emit?.({ revision: 2, value: "two" });
        return { revision: 1, value: "one" };
      },
    }, (snapshot) => received.push(snapshot));

    expect(received.map(({ revision }) => revision)).toEqual([1, 2, 3]);
    emit?.({ revision: 2, value: "stale" });
    emit?.({ revision: 4, value: "four" });
    expect(received.map(({ revision }) => revision)).toEqual([1, 2, 3, 4]);
    disconnected();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("unsubscribes when the initial snapshot fails", async () => {
    const unsubscribe = vi.fn();
    await expect(connectRevisionedSnapshots({
      onSnapshot: () => unsubscribe,
      getSnapshot: async () => { throw new Error("offline"); },
    }, vi.fn())).rejects.toThrow("offline");
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("keeps a newer catalog event that arrives while the initial snapshot is in flight", async () => {
    type Snapshot = { revision: number; catalog: { names: string[] } };
    let emit: ((snapshot: Snapshot) => void) | undefined;
    const received: Snapshot[] = [];
    await connectRevisionedSnapshots<Snapshot>({
      onSnapshot: (listener) => {
        emit = listener;
        return () => undefined;
      },
      getSnapshot: async () => {
        emit?.({ revision: 7, catalog: { names: ["new"] } });
        return { revision: 6, catalog: { names: [] } };
      },
    }, (snapshot) => received.push(snapshot));

    expect(received.at(-1)).toEqual({ revision: 7, catalog: { names: ["new"] } });
  });
});
