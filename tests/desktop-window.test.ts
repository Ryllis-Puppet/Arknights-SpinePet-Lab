import { describe, expect, it } from "vitest";
import { DESKTOP_WINDOW_GEOMETRY, desktopWindowOptions } from "../src/main/desktop-window.js";

describe("desktop preview window", () => {
  it("uses a fixed, transparent, frameless, always-on-top content area", () => {
    const options = desktopWindowOptions();
    expect(options).toMatchObject({
      width: DESKTOP_WINDOW_GEOMETRY.width,
      height: DESKTOP_WINDOW_GEOMETRY.height,
      useContentSize: true,
      show: false,
      transparent: true,
      frame: false,
      backgroundColor: "#00000000",
      alwaysOnTop: true,
      resizable: false,
      hasShadow: false,
    });
    expect(options.webPreferences).toMatchObject({
      contextIsolation: true,
      sandbox: true,
    });
  });
});
