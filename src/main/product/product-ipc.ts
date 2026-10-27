import type { ManagementWindowSender } from "./management-window.js";
import type { ProductStateStore } from "./product-state.js";
import type { ModelIdentity } from "../types.js";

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
  activate(identity: ModelIdentity): unknown | Promise<unknown>;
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
    if (isExitCommand(payload)) {
      void options.requestExit();
      return { accepted: true };
    }
    if (isActivateCommand(payload)) return options.activate(payload.identity);
    throw new Error("Invalid product command");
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

function isActivateCommand(value: unknown): value is {
  command: "activate";
  identity: ModelIdentity;
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 2 || record.command !== "activate") return false;
  const identity = record.identity;
  if (!identity || typeof identity !== "object" || Array.isArray(identity)) return false;
  const fields = identity as Record<string, unknown>;
  return Object.keys(fields).length === 3
    && typeof fields.characterId === "string" && fields.characterId.length > 0
    && typeof fields.skinId === "string" && fields.skinId.length > 0
    && typeof fields.modelId === "string" && fields.modelId.length > 0;
}

function isExitCommand(value: unknown): value is { command: "exit" } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length === 1 && entries[0]?.[0] === "command" && entries[0][1] === "exit";
}
