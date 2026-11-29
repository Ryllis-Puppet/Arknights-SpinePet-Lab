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
    const search = vi.fn(() => ({ accepted: true }));
    const chooseSearchResult = vi.fn(() => ({ accepted: true }));
    const cancelSearch = vi.fn(() => ({ accepted: true }));
    const installCharacter = vi.fn(() => ({ accepted: true, jobId: "job-1" }));
    const cancelInstall = vi.fn(() => ({ accepted: true, jobId: "job-1" }));
    const minimize = vi.fn();
    const closeManagement = vi.fn();
    const dispose = installProductIpc({
      ipcMain: {
        handle: (channel, handler) => { handlers.set(channel, handler); },
        removeHandler: (channel) => { handlers.delete(channel); },
      },
      state,
      getAuthorizedSender: () => sender,
      requestExit: exit,
      activate,
      search,
      chooseSearchResult,
      cancelSearch,
      installCharacter,
      cancelInstall,
      minimize,
      closeManagement,
    });

    const getSnapshot = handlers.get(PRODUCT_GET_SNAPSHOT_CHANNEL)!;
    expect(getSnapshot({ sender })).toMatchObject({ revision: 0, session: { phase: "NONE" } });
    expect(() => getSnapshot({ sender }, {})).toThrow("accepts no payload");
    expect(() => getSnapshot({ sender: {} })).toThrow("Unauthorized");

    const command = handlers.get(PRODUCT_COMMAND_CHANNEL)!;
    expect(command({ sender }, { command: "choose-search-result", requestId: "pick-1", searchId: "names-1", name: "阿米娅(医疗)" })).toEqual({ accepted: true });
    expect(chooseSearchResult).toHaveBeenCalledWith("pick-1", "names-1", "阿米娅(医疗)");
    expect(() => command({ sender: {} }, { command: "choose-search-result", requestId: "pick-2", searchId: "names-1", name: "阿米娅" })).toThrow("Unauthorized");
    expect(() => command({ sender }, { command: "choose-search-result", requestId: "pick-3", searchId: "names-1", name: "../bad" })).toThrow("Invalid product command");
    expect(command({sender},{command:"minimize"})).toEqual({accepted:true});
    expect(minimize).toHaveBeenCalledOnce();
    expect(()=>command({sender:{}},{command:"minimize"})).toThrow("Unauthorized");
    expect(()=>command({sender},{command:"minimize",extra:true})).toThrow("Invalid");
    expect(() => command({ sender: {} }, { command: "close-management" })).toThrow("Unauthorized");
    expect(() => command({ sender }, { command: "close-management", extra: true })).toThrow("Invalid");
    expect(command({ sender }, { command: "close-management" })).toEqual({ accepted: true });
    expect(closeManagement).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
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
    expect(command({ sender }, {
      command: "search",
      requestId: "request-1",
      name: "阿米娅(医疗)",
    })).toEqual({ accepted: true });
    expect(search).toHaveBeenCalledWith("request-1", "阿米娅(医疗)");
    expect(command({ sender }, {
      command: "cancel-search",
      requestId: "request-1",
    })).toEqual({ accepted: true });
    expect(cancelSearch).toHaveBeenCalledWith("request-1");
    expect(command({ sender }, {
      command: "install-character",
      requestId: "install-1",
      searchId: "search-trusted-1",
    })).toEqual({ accepted: true, jobId: "job-1" });
    expect(installCharacter).toHaveBeenCalledWith("install-1", "search-trusted-1");
    expect(command({ sender }, { command: "cancel-install", jobId: "job-1" }))
      .toEqual({ accepted: true, jobId: "job-1" });
    expect(cancelInstall).toHaveBeenCalledWith("job-1");

    for (const invalid of [
      { command: "search", requestId: "request-2", name: "" },
      { command: "search", requestId: "request-3", name: "https://evil.invalid/role" },
      { command: "search", requestId: "request-4", name: "C:\\secret\\role" },
      { command: "search", requestId: "request-5", name: "a".repeat(81) },
      { command: "search", requestId: "bad request id", name: "阿米娅" },
      { command: "cancel-search", requestId: "../escape" },
      { command: "install-character", requestId: "install-2", searchId: "search-1", url: "https://evil.invalid" },
      { command: "install-character", requestId: "install-3", searchId: "../escape" },
      { command: "install-character", requestId: "install-4", searchId: "search-1", identity: { characterId: "forged" } },
      { command: "cancel-install", jobId: "C:\\escape" },
    ]) {
      expect(() => command({ sender }, invalid)).toThrow("Invalid product command");
    }
    expect(() => command({ sender: {} }, {
      command: "search",
      requestId: "request-unauthorized",
      name: "阿米娅",
    })).toThrow("Unauthorized");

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
