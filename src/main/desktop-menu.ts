import type { MenuItemConstructorOptions } from "electron";
import type { UserScale } from "./scale-model.js";
import type { ActivityAreaMode } from "./desktop-activity-area.js";

export const DESKTOP_SIZE_OPTIONS = [
  { label: "小（75%）", userScale: 0.75 },
  { label: "中（100%）", userScale: 1 },
  { label: "大（125%）", userScale: 1.25 },
] as const satisfies ReadonlyArray<{ label: string; userScale: UserScale }>;

export interface DesktopSkinMenuItem {
  id: string;
  label: string;
  checked: boolean;
  onSelect(): void;
}

export interface DesktopContextMenuOptions {
  voice?: { enabled: boolean; playing: boolean; toggle(): void; stop(): void } | undefined;
  currentScale: UserScale;
  currentActivityAreaMode: ActivityAreaMode;
  manualDnd: boolean;
  switchAllowed: boolean;
  skins: readonly DesktopSkinMenuItem[];
  onChangeCharacter(): void;
  onSelectScale(userScale: UserScale): void;
  onSelectActivityAreaMode(mode: ActivityAreaMode): void;
  onToggleManualDnd(enabled: boolean): void;
  onExit(): void;
}

export function desktopContextMenuTemplate(
  options: DesktopContextMenuOptions,
): MenuItemConstructorOptions[] {
  const skinSubmenu: MenuItemConstructorOptions[] = options.skins.length
    ? options.skins.map((skin) => ({
      id: skin.id,
      label: skin.label,
      type: "radio" as const,
      checked: skin.checked,
      enabled: options.switchAllowed && !skin.checked,
      click: skin.onSelect,
    }))
    : [{ label: "正在获取可用皮肤…", enabled: false }];
  return [
    {
      label: "角色",
      submenu: [{
        label: "更换角色…",
        enabled: options.switchAllowed,
        click: options.onChangeCharacter,
      }],
    },
    { label: "皮肤", submenu: skinSubmenu },
    {
      label: "尺寸",
      submenu: DESKTOP_SIZE_OPTIONS.map((option) => ({
        label: option.label,
        type: "radio" as const,
        checked: option.userScale === options.currentScale,
        click: () => options.onSelectScale(option.userScale),
      })),
    },
    {
      label: "活动范围",
      submenu: [
        {
          label: "自由活动",
          type: "radio" as const,
          checked: options.currentActivityAreaMode === "FREE",
          click: () => options.onSelectActivityAreaMode("FREE"),
        },
        {
          label: "附近活动",
          type: "radio" as const,
          checked: options.currentActivityAreaMode === "NEARBY",
          click: () => options.onSelectActivityAreaMode("NEARBY"),
        },
      ],
    },
    {
      label: "请勿打扰",
      type: "checkbox",
      checked: options.manualDnd,
      click: () => options.onToggleManualDnd(!options.manualDnd),
    },
    { type: "separator" },
    ...(options.voice ? [
      { label: "语音静音", type: "checkbox" as const, checked: !options.voice.enabled, click: () => options.voice!.toggle() },
      { label: "停止当前语音", enabled: options.voice.playing, click: () => options.voice!.stop() },
    ] : []),
    { label: "退出", click: options.onExit },
  ];
}
