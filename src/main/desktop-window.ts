import type { BrowserWindowConstructorOptions } from "electron";

export const DESKTOP_WINDOW_GEOMETRY = {
  width: 480,
  height: 520,
  safePadding: 24,
} as const;

export function desktopWindowOptions(): BrowserWindowConstructorOptions {
  return {
    width: DESKTOP_WINDOW_GEOMETRY.width,
    height: DESKTOP_WINDOW_GEOMETRY.height,
    useContentSize: true,
    show: false,
    transparent: true,
    frame: false,
    backgroundColor: "#00000000",
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
    },
  };
}
