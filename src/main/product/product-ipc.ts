import type { ManagementWindowSender } from "./management-window.js";
import type { ProductStateStore } from "./product-state.js";
import type { ModelIdentity } from "../types.js";
import type { OperatorAppearance } from "./operator-appearance.js";
import type { ManagementPreviewAssets } from "./management-preview.js";
import { validPortraitLayout, type PortraitLayout } from "./portrait-layout.js";

export const PRODUCT_GET_SNAPSHOT_CHANNEL = "product:get-snapshot";
export const PRODUCT_SNAPSHOT_CHANGED_CHANNEL = "product:snapshot-changed";
export const PRODUCT_COMMAND_CHANNEL = "product:command";
export const PRODUCT_PREVIEW_CHANNEL = "product:preview";
export const PRODUCT_PORTRAIT_CHANNEL = "product:portrait";
export const PRODUCT_OPERATOR_NAME_CHANNEL = "product:operator-name";
export const PRODUCT_OPERATOR_INFO_CHANNEL = "product:operator-info";
export const PRODUCT_PORTRAIT_LAYOUT_CHANNEL = "product:portrait-layout";
export const PRODUCT_SELECT_PORTRAIT_CHANNEL = "product:select-portrait";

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
  minimize?(): void;
  closeManagement?(): void;
  activate(identity: ModelIdentity): unknown | Promise<unknown>;
  search(requestId: string, name: string): unknown | Promise<unknown>;
  chooseSearchResult?(requestId: string, searchId: string, name: string): unknown | Promise<unknown>;
  cancelSearch(requestId: string): unknown | Promise<unknown>;
  installCharacter?(requestId: string, searchId: string): unknown | Promise<unknown>;
  cancelInstall?(jobId: string): unknown | Promise<unknown>;
  preview?(identity: ModelIdentity): Promise<ManagementPreviewAssets>;
  portrait?(identity: ModelIdentity, portraitKey?: string): Promise<string>;
  selectPortrait?(identity:ModelIdentity,portraitKey:string):Promise<void>;
  operatorInfo?(identity: ModelIdentity): Promise<OperatorAppearance>;
  operatorName?(identity: ModelIdentity): Promise<string>;
  portraitLayout?(identity: ModelIdentity, layout?: PortraitLayout, portraitKey?: string): Promise<PortraitLayout|null>;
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
  options.ipcMain.handle(PRODUCT_PREVIEW_CHANNEL, async (event, payload) => {
    assertAuthorized(event);
    if (!isActivateCommand({ command: "activate", identity: payload })
      || Object.values(payload as ModelIdentity).some((field) => field.length > 512)) {
      throw new Error("Invalid preview identity");
    }
    if (!options.preview) throw new Error("Preview is unavailable");
    const assets = await options.preview(payload as ModelIdentity);
    assertAuthorized(event);
    return assets;
  });
  options.ipcMain.handle(PRODUCT_PORTRAIT_CHANNEL, async (event, payload) => {
    assertAuthorized(event);
    const p = payload as { identity?: ModelIdentity; portraitKey?: unknown } | undefined;
    const identity = p?.identity ?? payload;
    const portraitKey = p?.identity ? p.portraitKey : undefined;
    if (p?.identity && Object.keys(p).some(key => key !== "identity" && key !== "portraitKey")) throw new Error("Invalid portrait request");
    if (!isActivateCommand({command:"activate",identity}) || Object.values(identity as ModelIdentity).some(field => field.length > 512)
      || (portraitKey !== undefined && (typeof portraitKey !== "string" || !/^(base|elite2|skin\d+)$/.test(portraitKey)))) throw new Error("Invalid portrait identity");
    if (!options.portrait) throw new Error("Portrait unavailable");
    const image = await options.portrait(identity as ModelIdentity, portraitKey as string | undefined);
    assertAuthorized(event);
    return image;
  });
  options.ipcMain.handle(PRODUCT_OPERATOR_INFO_CHANNEL, async (event, payload) => {
    assertAuthorized(event);
    if (!isActivateCommand({ command: "activate", identity: payload }) || Object.values(payload as ModelIdentity).some(field => field.length > 512)) throw new Error("Invalid operator identity");
    if (!options.operatorInfo) throw new Error("Operator info unavailable");
    const info = await options.operatorInfo(payload as ModelIdentity); assertAuthorized(event); return info;
  });
  options.ipcMain.handle(PRODUCT_SELECT_PORTRAIT_CHANNEL,async(event,payload)=>{
    assertAuthorized(event);
    const p=payload as {identity?:ModelIdentity;portraitKey?:string}|undefined;
    if(!p||Object.keys(p).length!==2||!isActivateCommand({command:"activate",identity:p.identity})
      ||Object.values(p.identity!).some(field=>field.length>512)||typeof p.portraitKey!=="string"||!/^(base|elite2|skin\d+)$/.test(p.portraitKey))throw new Error("Invalid portrait selection");
    if(!options.selectPortrait)throw new Error("Portrait selection unavailable");
    await options.selectPortrait(p.identity!,p.portraitKey);assertAuthorized(event);
  });
  options.ipcMain.handle(PRODUCT_OPERATOR_NAME_CHANNEL,async(event,payload)=>{
    assertAuthorized(event);
    if(!isActivateCommand({command:'activate',identity:payload})||Object.values(payload as ModelIdentity).some(field=>field.length>512))throw new Error('Invalid operator identity');
    if(!options.operatorName)throw new Error('Operator name unavailable');
    const name=await options.operatorName(payload as ModelIdentity);assertAuthorized(event);return name;
  });
  options.ipcMain.handle(PRODUCT_COMMAND_CHANNEL, (event, payload) => {
    assertAuthorized(event);
    if (isWindowCommand(payload, "minimize")) {
      if (!options.minimize) throw new Error("Minimize unavailable");
      options.minimize();
      return { accepted: true };
    }
    if (isWindowCommand(payload, "close-management")) {
      if (!options.closeManagement) throw new Error("Close management unavailable");
      options.closeManagement();
      return { accepted: true };
    }
    if (isWindowCommand(payload, "exit")) {
      void options.requestExit();
      return { accepted: true };
    }
    if (isActivateCommand(payload)) return options.activate(payload.identity);
    const search = parseSearchCommand(payload);
    if (search) return options.search(search.requestId, search.name);
    const choice = parseSearchChoiceCommand(payload);
    if (choice) {
      if (!options.chooseSearchResult) throw new Error("Search selection is unavailable");
      return options.chooseSearchResult(choice.requestId, choice.searchId, choice.name);
    }
    const cancel = parseCancelSearchCommand(payload);
    if (cancel) return options.cancelSearch(cancel.requestId);
    const install = parseInstallCharacterCommand(payload);
    if (install) {
      if (!options.installCharacter) throw new Error("Install command is unavailable");
      return options.installCharacter(install.requestId, install.searchId);
    }
    const cancelInstall = parseCancelInstallCommand(payload);
    if (cancelInstall) {
      if (!options.cancelInstall) throw new Error("Cancel install command is unavailable");
      return options.cancelInstall(cancelInstall.jobId);
    }
    throw new Error("Invalid product command");
  });
  options.ipcMain.handle(PRODUCT_PORTRAIT_LAYOUT_CHANNEL, async (event, payload) => {
    assertAuthorized(event);
    if(!payload || typeof payload!=="object" || Array.isArray(payload)) throw new Error("Invalid portrait layout request");
    const p=payload as {identity:ModelIdentity;layout?:PortraitLayout;portraitKey?:string};
    if(Object.keys(p).some(key=>key!=="identity"&&key!=="layout"&&key!=="portraitKey") || !isActivateCommand({command:"activate",identity:p.identity}) || Object.values(p.identity).some(field=>field.length>512) || (p.layout!==undefined&&!validPortraitLayout(p.layout)) || (p.portraitKey!==undefined&&!/^(base|elite2|skin\d+)$/.test(p.portraitKey))) throw new Error("Invalid portrait layout request");
    if(!options.portraitLayout) throw new Error("Portrait layout unavailable");
    const result=p.portraitKey === undefined ? await options.portraitLayout(p.identity,p.layout) : await options.portraitLayout(p.identity,p.layout,p.portraitKey);
    assertAuthorized(event);
    return result;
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
    options.ipcMain.removeHandler(PRODUCT_PREVIEW_CHANNEL);
    options.ipcMain.removeHandler(PRODUCT_PORTRAIT_CHANNEL);
    options.ipcMain.removeHandler(PRODUCT_OPERATOR_NAME_CHANNEL);
    options.ipcMain.removeHandler(PRODUCT_OPERATOR_INFO_CHANNEL);
    options.ipcMain.removeHandler(PRODUCT_PORTRAIT_LAYOUT_CHANNEL);
    options.ipcMain.removeHandler(PRODUCT_SELECT_PORTRAIT_CHANNEL);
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

function isWindowCommand(value: unknown, command: "minimize" | "close-management" | "exit"): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length === 1 && entries[0]?.[0] === "command" && entries[0][1] === command;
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

function parseSearchChoiceCommand(value: unknown): { requestId: string; searchId: string; name: string } | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 4 || record.command !== "choose-search-result"
    || !validRequestId(record.requestId) || !validRequestId(record.searchId) || !validCharacterName(record.name)) return undefined;
  return { requestId: record.requestId, searchId: record.searchId, name: record.name };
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

function parseInstallCharacterCommand(value: unknown): {
  command: "install-character";
  requestId: string;
  searchId: string;
} | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 3 || record.command !== "install-character") return undefined;
  if (!validRequestId(record.requestId) || !validRequestId(record.searchId)) return undefined;
  return { command: "install-character", requestId: record.requestId, searchId: record.searchId };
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
