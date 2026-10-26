import type { ManagementWindowSender } from "./management-window.js";
import type { ProductStateStore } from "./product-state.js";

export const PRODUCT_GET_SNAPSHOT_CHANNEL = "product:get-snapshot";
export const PRODUCT_SNAPSHOT_CHANGED_CHANNEL = "product:snapshot-changed";
export const PRODUCT_COMMAND_CHANNEL = "product:command";

export interface ProductIpcEvent {
  sender: unknown;
}

export type ProductIpcHandler = (event: ProductIpcEvent, payload?: unknown) => unknown;

export interface ProductIpcMain {
  handle(channel: string, handler: ProductIpcHandler): void;
  removeHandler(channel: string): void;
}

export interface ProductIpcOptions {
  ipcMain: ProductIpcMain;
  state: ProductStateStore;
  getAuthorizedSender(): ManagementWindowSender | undefined;
  requestExit(): void | Promise<void>;
}

export function installProductIpc(options: ProductIpcOptions): () => void {
  const assertAuthorized = (event: ProductIpcEvent): ManagementWindowSender => {
    const sender = options.getAuthorizedSender();
    if (!sender || sender.isDestroyed() || event.sender !== sender) {
      throw new Error("Unauthorized product IPC sender");
    }
    return sender;
  };

  options.ipcMain.handle(PRODUCT_GET_SNAPSHOT_CHANNEL, (event, payload) => {
    assertAuthorized(event);
    if (payload !== undefined) throw new Error("product:get-snapshot accepts no payload");
    return options.state.snapshot();
  });
  options.ipcMain.handle(PRODUCT_COMMAND_CHANNEL, (event, payload) => {
    assertAuthorized(event);
    if (!isExitCommand(payload)) throw new Error("Invalid product command");
    void options.requestExit();
    return { accepted: true };
  });

  const unsubscribe = options.state.subscribe((snapshot) => {
    const sender = options.getAuthorizedSender();
    if (sender && !sender.isDestroyed()) {
      sender.send(PRODUCT_SNAPSHOT_CHANGED_CHANNEL, snapshot);
    }
  });

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    options.ipcMain.removeHandler(PRODUCT_GET_SNAPSHOT_CHANNEL);
    options.ipcMain.removeHandler(PRODUCT_COMMAND_CHANNEL);
  };
}

function isExitCommand(value: unknown): value is { command: "exit" } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length === 1 && entries[0]?.[0] === "command" && entries[0][1] === "exit";
}
