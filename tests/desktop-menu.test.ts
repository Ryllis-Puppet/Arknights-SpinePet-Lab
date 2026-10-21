import { describe, expect, it, vi } from "vitest";
import {
  DESKTOP_SIZE_OPTIONS,
  desktopContextMenuTemplate,
} from "../src/main/desktop-menu.js";

describe("desktop context menu", () => {
  function menuOptions(currentScale: 0.75 | 1 | 1.25) {
    return {
      currentScale,
      currentActivityAreaMode: "FREE" as const,
      manualDnd: false,
      switchAllowed: true,
      skins: [{ id: "default", label: "默认", checked: true, onSelect: vi.fn() }],
      onChangeCharacter: vi.fn(),
      onSelectScale: vi.fn(),
      onSelectActivityAreaMode: vi.fn(),
      onToggleManualDnd: vi.fn(),
      onExit: vi.fn(),
    };
  }

  it("offers three radio size choices and checks the current size", () => {
    const template = desktopContextMenuTemplate(menuOptions(1));
    const submenu = template[2]?.submenu;

    expect(template.map((item) => item.label).filter(Boolean)).toEqual([
      "角色",
      "皮肤",
      "尺寸",
      "活动范围",
      "请勿打扰",
      "退出",
    ]);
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

  it("checks only the manual DND source and toggles it", () => {
    const options = menuOptions(1);
    options.manualDnd = true;
    const template = desktopContextMenuTemplate(options);
    const item = template.find((candidate) => candidate.label === "请勿打扰");

    expect(item).toMatchObject({ type: "checkbox", checked: true });
    item?.click?.({} as never, {} as never, {} as never);
    expect(options.onToggleManualDnd).toHaveBeenCalledWith(false);
  });

  it("offers FREE and NEARBY as checked runtime activity-area choices", () => {
    const options = menuOptions(1);
    const template = desktopContextMenuTemplate(options);
    const item = template.find((candidate) => candidate.label === "活动范围");
    if (!Array.isArray(item?.submenu)) throw new Error("Expected an activity-area submenu");

    expect(item.submenu).toEqual([
      expect.objectContaining({ label: "自由活动", type: "radio", checked: true }),
      expect.objectContaining({ label: "附近活动", type: "radio", checked: false }),
    ]);
    item.submenu[1]?.click?.({} as never, {} as never, {} as never);
    expect(options.onSelectActivityAreaMode).toHaveBeenCalledWith("NEARBY");
  });

  it("forwards the selected user scale", () => {
    const options = menuOptions(0.75);
    const template = desktopContextMenuTemplate(options);
    const submenu = template[2]?.submenu;
    if (!Array.isArray(submenu)) throw new Error("Expected a concrete size submenu");

    submenu[2]?.click?.({} as never, {} as never, {} as never);

    expect(options.onSelectScale).toHaveBeenCalledWith(1.25);
  });

  it("uses discovered skins and disables the current skin", () => {
    const options = menuOptions(1);
    options.skins.push({ id: "special", label: "寰宇独奏", checked: false, onSelect: vi.fn() });
    const template = desktopContextMenuTemplate(options);
    const submenu = template[1]?.submenu;
    if (!Array.isArray(submenu)) throw new Error("Expected a concrete skin submenu");

    expect(submenu).toEqual([
      expect.objectContaining({ id: "default", checked: true, enabled: false }),
      expect.objectContaining({ id: "special", checked: false, enabled: true }),
    ]);
  });
});
