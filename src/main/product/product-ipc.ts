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
  search(requestId: string, name: string): unknown | Promise<unknown>;
  cancelSearch(requestId: string): unknown | Promise<unknown>;
  install?(requestId: string, searchId: string, identity: ModelIdentity): unknown | Promise<unknown>;
  cancelInstall?(jobId: string): unknown | Promise<unknown>;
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
    const search = parseSearchCommand(payload);
    if (search) return options.search(search.requestId, search.name);
    const cancel = parseCancelSearchCommand(payload);
    if (cancel) return options.cancelSearch(cancel.requestId);
    const install = parseInstallCommand(payload);
    if (install) {
      if (!options.install) throw new Error("Install command is unavailable");
      return options.install(install.requestId, install.searchId, install.identity);
    }
    const cancelInstall = parseCancelInstallCommand(payload);
    if (cancelInstall) {
      if (!options.cancelInstall) throw new Error("Cancel install command is unavailable");
      return options.cancelInstall(cancelInstall.jobId);
    }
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

function parseSearchCommand(value: unknown): {
  command: "search";
  requestId: string;
  name: string;
} | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 3 || record.command !== "search") return undefined;
  if (!validRequestId(record.requestId) || !validCharacterName(record.name)) return undefined;
  return { command: "search", requestId: record.requestId, name: record.name };
}

function parseCancelSearchCommand(value: unknown): {
  command: "cancel-search";
  requestId: string;
} | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 2 || record.command !== "cancel-search") return undefined;
  if (!validRequestId(record.requestId)) return undefined;
  return { command: "cancel-search", requestId: record.requestId };
}

function validRequestId(value: unknown): value is string {
  return typeof value === "string"
    && value.length >= 1
    && value.length <= 64
    && /^[a-zA-Z0-9_-]+$/.test(value);
}

function validCharacterName(value: unknown): value is string {
  return typeof value === "string"
    && value.length >= 1
    && value.length <= 80
    && value === value.trim()
    && !/[\u0000-\u001f\\/:]/.test(value)
    && !value.includes("..");
}

function parseInstallCommand(value: unknown): {
  command: "install";
  requestId: string;
  searchId: string;
  identity: ModelIdentity;
} | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 4 || record.command !== "install") return undefined;
  if (!validRequestId(record.requestId) || !validRequestId(record.searchId)) return undefined;
  const identity = parseBoundedIdentity(record.identity);
  if (!identity) return undefined;
  return { command: "install", requestId: record.requestId, searchId: record.searchId, identity };
}

function parseCancelInstallCommand(value: unknown): {
  command: "cancel-install";
  jobId: string;
} | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 2 || record.command !== "cancel-install") return undefined;
  if (!validRequestId(record.jobId)) return undefined;
  return { command: "cancel-install", jobId: record.jobId };
}

function parseBoundedIdentity(value: unknown): ModelIdentity | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 3) return undefined;
  if (!boundedIdentityPart(record.characterId)
    || !boundedIdentityPart(record.skinId)
    || !boundedIdentityPart(record.modelId)) return undefined;
  return {
    characterId: record.characterId,
    skinId: record.skinId,
    modelId: record.modelId,
  };
}

function boundedIdentityPart(value: unknown): value is string {
  return typeof value === "string"
    && value.length >= 1
    && value.length <= 256
    && !/[\u0000-\u001f]/.test(value);
}
