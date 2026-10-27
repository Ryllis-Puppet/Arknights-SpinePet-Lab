import { describe, expect, it, vi } from "vitest";
import {
  installProductIpc,
  PRODUCT_COMMAND_CHANNEL,
  PRODUCT_GET_SNAPSHOT_CHANNEL,
  PRODUCT_SNAPSHOT_CHANGED_CHANNEL,
  type ProductIpcHandler,
} from "../src/main/product/product-ipc.js";
import { ProductStateStore } from "../src/main/product/product-state.js";

describe("product IPC", () => {
  it("validates the sender and command payload, publishes snapshots, and disposes", () => {
    const handlers = new Map<string, ProductIpcHandler>();
    const state = new ProductStateStore("legacy");
    const sender = { isDestroyed: () => false, send: vi.fn() };
    const exit = vi.fn();
    const activate = vi.fn(() => ({ accepted: true, outcome: "activated" }));
    const dispose = installProductIpc({
      ipcMain: {
        handle: (channel, handler) => { handlers.set(channel, handler); },
        removeHandler: (channel) => { handlers.delete(channel); },
      },
      state,
      getAuthorizedSender: () => sender,
      requestExit: exit,
      activate,
    });

    const getSnapshot = handlers.get(PRODUCT_GET_SNAPSHOT_CHANNEL)!;
    expect(getSnapshot({ sender })).toMatchObject({ revision: 0, session: { phase: "NONE" } });
    expect(() => getSnapshot({ sender }, {})).toThrow("accepts no payload");
    expect(() => getSnapshot({ sender: {} })).toThrow("Unauthorized");

    const command = handlers.get(PRODUCT_COMMAND_CHANNEL)!;
    expect(() => command({ sender }, { command: "launch" })).toThrow("Invalid product command");
    expect(() => command({ sender }, {
      command: "activate",
      identity: { characterId: "char_a", skinId: "skin_a", modelId: "skin_a/基建", path: "C:/escape" },
    })).toThrow("Invalid product command");
    expect(command({ sender }, {
      command: "activate",
      identity: { characterId: "char_a", skinId: "skin_a", modelId: "skin_a/基建" },
    })).toEqual({ accepted: true, outcome: "activated" });
    expect(activate).toHaveBeenCalledWith({
      characterId: "char_a",
      skinId: "skin_a",
      modelId: "skin_a/基建",
    });
    expect(command({ sender }, { command: "exit" })).toEqual({ accepted: true });
    expect(exit).toHaveBeenCalledOnce();

    state.update((current) => ({
      ...current,
      app: { ...current.app, phase: "READY" },
      session: { ...current.session },
    }));
    expect(sender.send).toHaveBeenCalledWith(
      PRODUCT_SNAPSHOT_CHANGED_CHANNEL,
      expect.objectContaining({ revision: 1 }),
    );

    dispose();
    expect(handlers.size).toBe(0);
    state.update((current) => ({
      ...current,
      app: { ...current.app, phase: "EXITING" },
      session: { ...current.session },
    }));
    expect(sender.send).toHaveBeenCalledTimes(1);
  });
});
