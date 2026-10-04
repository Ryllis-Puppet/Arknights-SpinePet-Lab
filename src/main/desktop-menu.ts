import type { MenuItemConstructorOptions } from "electron";
import type { UserScale } from "./scale-model.js";

export const DESKTOP_SIZE_OPTIONS = [
  { label: "小（75%）", userScale: 0.75 },
  { label: "中（100%）", userScale: 1 },
  { label: "大（125%）", userScale: 1.25 },
] as const satisfies ReadonlyArray<{ label: string; userScale: UserScale }>;

export function desktopContextMenuTemplate(
  currentScale: UserScale,
  onSelectScale: (userScale: UserScale) => void,
): MenuItemConstructorOptions[] {
  return [{
    label: "尺寸",
    submenu: DESKTOP_SIZE_OPTIONS.map((option) => ({
      label: option.label,
      type: "radio" as const,
      checked: option.userScale === currentScale,
      click: () => onSelectScale(option.userScale),
    })),
  }];
}
