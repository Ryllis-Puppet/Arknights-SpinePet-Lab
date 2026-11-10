import { BrowserWindow, screen } from "electron";
import { join } from "node:path";
import { APP_ICON_PATH } from "../app-icons.js";
import { MANAGEMENT_ASPECT_RATIO, resolveManagementGeometry } from "./management-window-geometry.js";
import type { ProductSettingsStore, ProductWindowBounds } from "./product-settings.js";

/** Frameless manager uses a 16:9 content viewport and renderer-owned window controls. */
export async function createNativeManagementWindow(
  projectRoot: string,
  settings: ProductSettingsStore,
): Promise<BrowserWindow> {
  const loaded = await settings.load();
  const win = new BrowserWindow({
    icon: APP_ICON_PATH,
    width: 1152,
    height: 648,
    useContentSize: true,
    show: false,
    frame: false,
    autoHideMenuBar: true,
    maximizable: false,
    fullscreenable: false,
    title: "罗德岛干员驻留终端",
    backgroundColor: "#dedbd4",
    webPreferences: {
      preload: join(projectRoot, "dist", "renderer", "management-preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.setAspectRatio(MANAGEMENT_ASPECT_RATIO);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let correcting = false;
  let stable: ProductWindowBounds | undefined;
  let saved: ProductWindowBounds | undefined;
  const report = (error: unknown) => console.error("[product] window bounds persistence failed", error);
  const persist = () => {
    if (!stable || (saved && JSON.stringify(saved) === JSON.stringify(stable))) return;
    const bounds = { ...stable };
    saved = bounds;
    void settings.saveManagementWindowBounds(bounds).catch((error) => {
      if (saved === bounds) saved = undefined;
      report(error);
    });
  };
  const normalize = (candidate?: ProductWindowBounds) => {
    if (correcting || win.isDestroyed() || win.isMinimized() || win.isMaximized() || win.isFullScreen()) return;
    correcting = true;
    try {
      const primary = screen.getPrimaryDisplay();
      const displays = [primary, ...screen.getAllDisplays().filter((display) => display.id !== primary.id)];
      for(let attempt=0;attempt<3;attempt++) {
        const outer=win.getBounds(),content=win.getContentBounds();
        const frame={width:outer.width-content.width,height:outer.height-content.height};
        const geometry=resolveManagementGeometry(candidate,displays.map(display=>display.workArea),frame);
        win.setMinimumSize(0,0);
        win.setBounds(geometry.bounds);
        win.setContentSize(geometry.content.width,geometry.content.height);
        win.setMinimumSize(geometry.minimum.width,geometry.minimum.height);
        stable=win.getBounds();
        const actualContent=win.getContentBounds(),area=geometry.workArea;
        const metricsStable=stable.width-actualContent.width===frame.width&&stable.height-actualContent.height===frame.height;
        const visible=stable.x>=area.x&&stable.y>=area.y&&stable.x+stable.width<=area.x+area.width&&stable.y+stable.height<=area.y+area.height;
        if(metricsStable&&visible)break;
        // Windows may add fractional-DPI border pixels only after applying the
        // client size. Feed those measured metrics back into the same resolver.
        candidate=stable;
      }
    } finally {
      correcting = false;
    }
  };
  const settle = () => {
    if (correcting) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      if (win.isDestroyed() || win.isMinimized() || win.isMaximized() || win.isFullScreen()) return;
      normalize(win.getBounds());
      persist();
    }, 180);
  };
  const displayChanged = () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    normalize(win.getBounds());
    persist();
  };
  normalize(loaded.settings.managementWindowBounds);
  win.on("resize", settle);
  win.on("move", settle);
  win.on("restore", settle);
  screen.on("display-added", displayChanged);
  screen.on("display-removed", displayChanged);
  screen.on("display-metrics-changed", displayChanged);
  win.on("close", () => {
    if (timer) clearTimeout(timer);
    normalize(win.getBounds());
    persist();
  });
  win.once("closed", () => {
    if (timer) clearTimeout(timer);
    // destroy() during safe exit skips close; persist only the last stable normal state.
    persist();
    screen.removeListener("display-added", displayChanged);
    screen.removeListener("display-removed", displayChanged);
    screen.removeListener("display-metrics-changed", displayChanged);
  });
  return win;
}
