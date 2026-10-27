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
        quit,
        reportError: vi.fn(),
      },
      installIpc: () => disposeIpc,
      disposeSession: vi.fn(),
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
        quit: vi.fn(),
        reportError,
      },
      installIpc: () => vi.fn(),
      disposeSession: vi.fn(),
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
      host: { onSecondInstance: () => vi.fn(), quit: vi.fn(), reportError: vi.fn() },
      installIpc: () => vi.fn(),
      disposeSession: vi.fn(),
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
    application.dispose();
  });
});
