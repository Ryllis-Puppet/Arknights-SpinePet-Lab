import { describe, expect, it, vi } from "vitest";
import { ProductDesktopMenuController } from "../src/main/product/product-desktop-menu.js";
import { ProductStateStore } from "../src/main/product/product-state.js";
import type { ModelKind } from "../src/main/types.js";

describe("product desktop context menu", () => {
  it("opens the management center for character selection", () => {
    const openManagement = vi.fn(async () => undefined);
    const menu = new ProductDesktopMenuController({
      state: new ProductStateStore("legacy"),
      openManagement,
      activate: vi.fn(),
    });

    menu.openCharacterSelection();

    expect(openManagement).toHaveBeenCalledOnce();
  });

  it("lists valid installed skin/models for the active character and routes selection", async () => {
    const state = new ProductStateStore("legacy");
    state.update((current) => ({
      ...current,
      app: { ...current.app },
      session: { ...current.session },
      catalog: {
        status: "READY",
        scanErrors: [],
        entries: [
          entry("default", "char_a", "skin_default", "skin_default/基建", "默认", "基建"),
          entry("special-base", "char_a", "skin_special", "skin_special/基建", "寰宇独奏", "基建"),
          entry("special-base-alt", "char_a", "skin_special", "skin_special/基建-alt", "寰宇独奏", "基建"),
          entry("special-front", "char_a", "skin_special", "skin_special/正面", "寰宇独奏", "正面"),
          entry("other", "char_b", "skin_default", "skin_default/基建", "默认", "基建"),
          { ...entry("invalid", "char_a", "broken", "broken/基建", "损坏", "基建"), launchable: false, validity: "INVALID", errors: ["hash mismatch"] },
        ],
      },
    }));
    const activate = vi.fn(async () => ({ accepted: true, outcome: "switched" } as const));
    const menu = new ProductDesktopMenuController({
      state,
      openManagement: vi.fn(async () => undefined),
      activate,
    });

    const options = menu.skinOptions({
      characterId: "char_a",
      skinId: "skin_default",
      modelId: "skin_default/基建",
    });

    expect(options.map(({ id, label, checked }) => ({ id, label, checked }))).toEqual([
      { id: "default", label: "默认", checked: true },
      { id: "special-base", label: "寰宇独奏 · skin_special/基建", checked: false },
      { id: "special-base-alt", label: "寰宇独奏 · skin_special/基建-alt", checked: false },
    ]);
    await options[1]!.select();
    expect(activate).toHaveBeenCalledWith({
      characterId: "char_a",
      skinId: "skin_special",
      modelId: "skin_special/基建",
    });
  });

  it("opens management when a context-menu switch is rejected", async () => {
    const state = new ProductStateStore("legacy");
    state.update((current) => ({
      ...current,
      app: { ...current.app },
      session: { ...current.session },
      catalog: {
        status: "READY",
        scanErrors: [],
        entries: [entry("special", "char_a", "skin_special", "skin_special/基建", "寰宇独奏", "基建")],
      },
    }));
    const openManagement = vi.fn(async () => undefined);
    const menu = new ProductDesktopMenuController({
      state,
      openManagement,
      activate: vi.fn(async () => ({ accepted: false, reason: "special-active" } as const)),
    });

    await menu.skinOptions({
      characterId: "char_a",
      skinId: "skin_default",
      modelId: "skin_default/基建",
    })[0]!.select();

    expect(openManagement).toHaveBeenCalledOnce();
  });
});

function entry(
  id: string,
  characterId: string,
  skinId: string,
  modelId: string,
  skinName: string,
  modelType: ModelKind,
) {
  return {
    id,
    identity: { characterId, skinId, modelId },
    characterName: characterId === "char_a" ? "角色 A" : "角色 B",
    skinName,
    modelType,
    validity: "VALID" as const,
    launchable: true,
    errors: [],
  };
}
