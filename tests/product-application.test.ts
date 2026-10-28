import { describe, expect, it, vi } from "vitest";
import {
  ManagementWindowController,
  type ManagementWindowHandle,
} from "../src/main/product/management-window.js";
import { ProductApplication } from "../src/main/product/product-application.js";
import { ProductStateStore, type ProductState } from "../src/main/product/product-state.js";
import {
  ProductTrayController,
  type ProductTrayHandle,
} from "../src/main/product/product-tray.js";

function updateWindowOpen(current: Readonly<ProductState>, open: boolean): ProductState {
  return {
    ...current,
    app: { ...current.app, managementWindowOpen: open },
    session: { ...current.session },
  };
}

describe("ProductApplication", () => {
  it("restores the last active model after catalog initialization without opening management", async () => {
    const state = new ProductStateStore("legacy");
    const identity = { characterId: "char_a", skinId: "skin_a", modelId: "skin_a/基建" };
    const createWindow = vi.fn((): ManagementWindowHandle => ({
      sender: { isDestroyed: () => false, send: vi.fn() },
      load: vi.fn(async () => undefined),
      once: vi.fn(),
      isDestroyed: () => false,
      show: vi.fn(),
      focus: vi.fn(),
      close: vi.fn(),
      destroy: vi.fn(),
    }));
    const restoreLastActiveModel = vi.fn(async () => ({
      accepted: true as const,
      outcome: "activated" as const,
    }));
    let secondInstance: (() => void) | undefined;
    const application = new ProductApplication({
      state,
      catalog: { scan: async () => ({ entries: [], scanErrors: [] }) },
      settings: {
        load: async () => ({ status: "valid", settings: { version: 1, lastActiveModel: identity } }),
      },
      managementWindow: new ManagementWindowController({
        createWindow,
        onOpenChanged: vi.fn(),
      }),
      tray: new ProductTrayController(() => ({
        setToolTip: vi.fn(), setMenu: vi.fn(), onClick: vi.fn(), destroy: vi.fn(),
      }), vi.fn(), vi.fn()),
      host: {
        onSecondInstance: (listener) => {
          secondInstance = listener;
          return () => { secondInstance = undefined; };
        },
        reportError: vi.fn(),
      },
      installIpc: () => vi.fn(),
      restoreLastActiveModel,
      exitDesktop: async () => undefined,
    });

    await application.start();

    expect(restoreLastActiveModel).toHaveBeenCalledOnce();
    expect(restoreLastActiveModel).toHaveBeenCalledWith(identity);
    expect(createWindow).not.toHaveBeenCalled();
    expect(state.snapshot().app).toMatchObject({ phase: "READY", managementWindowOpen: false });
    secondInstance?.();
    await vi.waitFor(() => expect(createWindow).toHaveBeenCalledOnce());
    expect(restoreLastActiveModel).toHaveBeenCalledOnce();
    application.dispose();
  });

  it("opens management with the available catalog when automatic restore fails", async () => {
    const state = new ProductStateStore("legacy");
    const identity = { characterId: "char_missing", skinId: "skin_missing", modelId: "missing/基建" };
    const handle: ManagementWindowHandle = {
      sender: { isDestroyed: () => false, send: vi.fn() },
      load: vi.fn(async () => undefined),
      once: vi.fn(), isDestroyed: () => false, show: vi.fn(), focus: vi.fn(),
      close: vi.fn(), destroy: vi.fn(),
    };
    const restoreLastActiveModel = vi.fn(async () => ({
      accepted: false as const, reason: "activation-failed" as const,
    }));
    const application = new ProductApplication({
      state,
      catalog: {
        scan: async () => ({
          entries: [{
            id: "model:available",
            identity: { characterId: "char_ok", skinId: "skin_ok", modelId: "ok/基建" },
            characterName: "可用角色", skinName: "默认", modelType: "基建",
            validity: "VALID", launchable: true, errors: [],
          }],
          scanErrors: [],
        }),
      },
      settings: {
        load: async () => ({ status: "valid", settings: { version: 1, lastActiveModel: identity } }),
      },
      managementWindow: new ManagementWindowController({
        createWindow: () => handle,
        onOpenChanged: (open) => state.update((current) => updateWindowOpen(current, open)),
      }),
      tray: new ProductTrayController(() => ({
        setToolTip: vi.fn(), setMenu: vi.fn(), onClick: vi.fn(), destroy: vi.fn(),
      }), vi.fn(), vi.fn()),
      host: { onSecondInstance: () => vi.fn(), reportError: vi.fn() },
      installIpc: () => vi.fn(),
      restoreLastActiveModel,
      exitDesktop: async () => undefined,
    });

    await application.start();

    expect(restoreLastActiveModel).toHaveBeenCalledWith(identity);
    expect(handle.show).toHaveBeenCalledOnce();
    expect(state.snapshot()).toMatchObject({
      app: { phase: "READY", managementWindowOpen: true },
      catalog: { status: "READY", entries: [{ characterName: "可用角色", launchable: true }] },
    });
    application.dispose();
  });

  it("cancels startup recovery on exit and ignores its late result", async () => {
    const state = new ProductStateStore("legacy");
    const identity = { characterId: "char_a", skinId: "skin_a", modelId: "skin_a/基建" };
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const restoreLastActiveModel = vi.fn(async () => {
      await pending;
      return { accepted: true as const, outcome: "activated" as const };
    });
    const show = vi.fn();
    const exitDesktop = vi.fn(async () => undefined);
    const application = new ProductApplication({
      state,
      catalog: { scan: async () => ({ entries: [], scanErrors: [] }) },
      settings: {
        load: async () => ({ status: "valid", settings: { version: 1, lastActiveModel: identity } }),
      },
      managementWindow: new ManagementWindowController({
        createWindow: () => ({
          sender: { isDestroyed: () => false, send: vi.fn() },
          load: async () => undefined, once: vi.fn(), isDestroyed: () => false,
          show, focus: vi.fn(), close: vi.fn(), destroy: vi.fn(),
        }),
        onOpenChanged: vi.fn(),
      }),
      tray: new ProductTrayController(() => ({
        setToolTip: vi.fn(), setMenu: vi.fn(), onClick: vi.fn(), destroy: vi.fn(),
      }), vi.fn(), vi.fn()),
      host: { onSecondInstance: () => vi.fn(), reportError: vi.fn() },
      installIpc: () => vi.fn(),
      restoreLastActiveModel,
      exitDesktop,
    });
    const starting = application.start();
    await vi.waitFor(() => expect(restoreLastActiveModel).toHaveBeenCalledOnce());

    await application.requestExit();
    release();
    await starting;

    expect(exitDesktop).toHaveBeenCalledOnce();
    expect(show).not.toHaveBeenCalled();
    expect(state.snapshot().app.phase).toBe("EXITING");
  });

  it("keeps running after window close, reopens on second instance, and exits from Tray", async () => {
    const state = new ProductStateStore("legacy");
    let closed: (() => void) | undefined;
    let destroyed = false;
    const managementHandle: ManagementWindowHandle = {
      sender: { isDestroyed: () => destroyed, send: vi.fn() },
      load: vi.fn(async () => undefined),
      once: (_event, listener) => { closed = listener; },
      isDestroyed: () => destroyed,
      show: vi.fn(),
      focus: vi.fn(),
      close: () => { destroyed = true; closed?.(); },
      destroy: () => { destroyed = true; closed?.(); },
    };
    const managementWindow = new ManagementWindowController({
      createWindow: vi.fn(() => managementHandle),
      onOpenChanged: (open) => {
        state.update((current) => updateWindowOpen(current, open));
      },
    });
    let trayMenu: ReadonlyArray<{ label?: string; click?(): void }> = [];
    const trayHandle: ProductTrayHandle = {
      setToolTip: vi.fn(),
      setMenu: (items) => { trayMenu = items; },
      onClick: vi.fn(),
      destroy: vi.fn(),
    };
    let application: ProductApplication;
    const tray = new ProductTrayController(
      () => trayHandle,
      () => application.openManagement(),
      () => application.requestExit(),
    );
    let secondInstance: (() => void) | undefined;
    const quit = vi.fn();
    const disposeIpc = vi.fn();
    application = new ProductApplication({
      state,
      catalog: { scan: async () => ({ entries: [], scanErrors: [] }) },
      settings: {
        load: async () => ({ status: "missing", settings: { version: 1 } }),
      },
      managementWindow,
      tray,
      host: {
        onSecondInstance: (listener) => {
          secondInstance = listener;
          return () => { secondInstance = undefined; };
        },
        reportError: vi.fn(),
      },
      installIpc: () => disposeIpc,
      restoreLastActiveModel: vi.fn(async () => ({ accepted: true })),
      exitDesktop: async () => { quit(); },
    });

    await application.start();
    expect(state.snapshot()).toMatchObject({
      app: { phase: "READY", managementWindowOpen: true, settingsStatus: "MISSING" },
      session: { phase: "NONE" },
      catalog: { status: "READY", entries: [], scanErrors: [] },
    });

    managementWindow.close();
    expect(state.snapshot().app.managementWindowOpen).toBe(false);
    expect(quit).not.toHaveBeenCalled();
    expect(trayHandle.destroy).not.toHaveBeenCalled();

    destroyed = false;
    trayMenu.find((item) => item.label === "打开管理中心")?.click?.();
    await vi.waitFor(() => expect(state.snapshot().app.managementWindowOpen).toBe(true));

    managementWindow.close();
    expect(state.snapshot().app.managementWindowOpen).toBe(false);
    destroyed = false;
    secondInstance?.();
    await vi.waitFor(() => expect(state.snapshot().app.managementWindowOpen).toBe(true));

    trayMenu.find((item) => item.label === "退出 SpinePet")?.click?.();
    await Promise.resolve();
    expect(state.snapshot().app.phase).toBe("EXITING");
    expect(trayHandle.destroy).toHaveBeenCalledOnce();
    expect(disposeIpc).toHaveBeenCalledOnce();
    expect(quit).toHaveBeenCalledOnce();
  });

  it("reports corrupt settings but still opens the empty-state shell", async () => {
    const state = new ProductStateStore("legacy");
    const error = new Error("bad settings");
    const reportError = vi.fn();
    const handle: ManagementWindowHandle = {
      sender: { isDestroyed: () => false, send: vi.fn() },
      load: async () => undefined,
      once: vi.fn(),
      isDestroyed: () => false,
      show: vi.fn(),
      focus: vi.fn(),
      close: vi.fn(),
      destroy: vi.fn(),
    };
    const window = new ManagementWindowController({
      createWindow: () => handle,
      onOpenChanged: (open) => state.update((current) => updateWindowOpen(current, open)),
    });
    const tray = new ProductTrayController(() => ({
      setToolTip: vi.fn(),
      setMenu: vi.fn(),
      onClick: vi.fn(),
      destroy: vi.fn(),
    }), vi.fn(), vi.fn());
    const application = new ProductApplication({
      state,
      catalog: { scan: async () => ({ entries: [], scanErrors: [] }) },
      settings: {
        load: async () => ({ status: "corrupt", settings: { version: 1 }, error }),
      },
      managementWindow: window,
      tray,
      host: {
        onSecondInstance: () => vi.fn(),
        reportError,
      },
      installIpc: () => vi.fn(),
      restoreLastActiveModel: vi.fn(async () => ({ accepted: true })),
      exitDesktop: async () => undefined,
    });

    await application.start();
    expect(reportError).toHaveBeenCalledWith(error);
    expect(state.snapshot().app).toMatchObject({ phase: "READY", settingsStatus: "CORRUPT" });
    application.dispose();
  });

  it("publishes a complete catalog and preserves it across management window recreation", async () => {
    const state = new ProductStateStore("legacy");
    const closed: Array<() => void> = [];
    let destroyed = false;
    const createWindow = vi.fn((): ManagementWindowHandle => ({
      sender: { isDestroyed: () => destroyed, send: vi.fn() },
      load: async () => undefined,
      once: (_event, listener) => { closed.push(listener); },
      isDestroyed: () => destroyed,
      show: vi.fn(),
      focus: vi.fn(),
      close: () => { destroyed = true; closed.at(-1)?.(); },
      destroy: () => { destroyed = true; closed.at(-1)?.(); },
    }));
    const window = new ManagementWindowController({
      createWindow,
      onOpenChanged: (open) => state.update((current) => updateWindowOpen(current, open)),
    });
    const application = new ProductApplication({
      state,
      catalog: {
        scan: async () => ({
          scanErrors: [],
          entries: [{
            id: "model:one",
            identity: { characterId: "char_one", skinId: "默认", modelId: "默认/基建" },
            characterName: "角色一",
            skinName: "默认",
            modelType: "基建",
            validity: "VALID",
            launchable: true,
            errors: [],
          }],
        }),
      },
      settings: { load: async () => ({ status: "missing", settings: { version: 1 } }) },
      managementWindow: window,
      tray: new ProductTrayController(() => ({
        setToolTip: vi.fn(), setMenu: vi.fn(), onClick: vi.fn(), destroy: vi.fn(),
      }), vi.fn(), vi.fn()),
      host: { onSecondInstance: () => vi.fn(), reportError: vi.fn() },
      installIpc: () => vi.fn(),
      restoreLastActiveModel: vi.fn(async () => ({ accepted: true })),
      exitDesktop: async () => undefined,
    });

    await application.start();
    state.update((current) => ({
      ...current,
      app: { ...current.app },
      session: {
        phase: "ACTIVE",
        active: {
          identity: { characterId: "char_one", skinId: "默认", modelId: "默认/基建" },
          characterName: "角色一",
          skinName: "默认",
          modelType: "基建",
        },
        target: null,
        error: null,
      },
    }));
    const catalogRevision = state.snapshot().revision;
    expect(state.snapshot().catalog.entries[0]?.characterName).toBe("角色一");
    expect(state.snapshot().session).toMatchObject({
      phase: "ACTIVE",
      active: { characterName: "角色一" },
    });
    state.update((current) => ({
      ...current,
      app: { ...current.app },
      session: { ...current.session },
      search: {
        phase: "NOT_FOUND",
        requestId: "request-persisted",
        query: "不存在的角色",
        searchId: null,
        result: null,
        error: { code: "NOT_FOUND", message: "没有找到" },
      },
    }));

    window.close();
    destroyed = false;
    await application.openManagement();

    expect(createWindow).toHaveBeenCalledTimes(2);
    expect(state.snapshot().revision).toBeGreaterThan(catalogRevision);
    expect(state.snapshot().catalog.entries[0]?.characterName).toBe("角色一");
    expect(state.snapshot().session).toMatchObject({
      phase: "ACTIVE",
      active: { characterName: "角色一" },
    });
    expect(state.snapshot().search).toMatchObject({
      phase: "NOT_FOUND",
      requestId: "request-persisted",
      query: "不存在的角色",
    });
    application.dispose();
  });
});
