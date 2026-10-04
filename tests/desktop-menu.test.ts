import { describe, expect, it, vi } from "vitest";
import {
  DESKTOP_SIZE_OPTIONS,
  desktopContextMenuTemplate,
} from "../src/main/desktop-menu.js";

describe("desktop context menu", () => {
  it("offers three radio size choices and checks the current size", () => {
    const template = desktopContextMenuTemplate(1, vi.fn());
    const submenu = template[0]?.submenu;

    expect(template[0]?.label).toBe("尺寸");
    expect(DESKTOP_SIZE_OPTIONS).toEqual([
      { label: "小（75%）", userScale: 0.75 },
      { label: "中（100%）", userScale: 1 },
      { label: "大（125%）", userScale: 1.25 },
    ]);
    expect(submenu).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "小（75%）", type: "radio", checked: false }),
      expect.objectContaining({ label: "中（100%）", type: "radio", checked: true }),
      expect.objectContaining({ label: "大（125%）", type: "radio", checked: false }),
    ]));
  });

  it("forwards the selected user scale", () => {
    const onSelect = vi.fn();
    const template = desktopContextMenuTemplate(0.75, onSelect);
    const submenu = template[0]?.submenu;
    if (!Array.isArray(submenu)) throw new Error("Expected a concrete size submenu");

    submenu[2]?.click?.({} as never, {} as never, {} as never);

    expect(onSelect).toHaveBeenCalledWith(1.25);
  });
});
