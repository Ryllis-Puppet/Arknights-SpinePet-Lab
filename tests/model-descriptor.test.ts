import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectAnimationCapabilities } from "../src/main/animation-capabilities.js";
import {
  modelIdentityFromManifest,
  normalizePrtsCharacter,
} from "../src/main/model-descriptor.js";
import { selectModel } from "../src/main/package-manager.js";
import type { PrtsSpineMeta } from "../src/main/types.js";

const meta: PrtsSpineMeta = {
  prefix: "https://torappu.prts.wiki/assets/char_spine/char_fixture/",
  name: "测试角色",
  skin: {
    "主题皮肤": {
      "正面": { file: "theme/front/char_fixture_theme" },
      "基建": { file: "theme/build/build_char_fixture_theme" },
    },
    "默认": {
      "基建": { file: "defaultskin/build/build_char_fixture" },
      "背面": { file: "defaultskin/back/char_fixture" },
    },
  },
};

function character() {
  return normalizePrtsCharacter(
    "测试角色",
    "https://prts.wiki/w/test",
    "char_fixture",
    "https://torappu.prts.wiki/assets/char_spine/char_fixture/meta.json",
    meta,
    join(process.cwd(), "assets", "characters"),
  );
}

describe("standardized character, skin and model discovery", () => {
  it("uses manifest internal IDs as the stable model identity", () => {
    expect(modelIdentityFromManifest({
      internalId: "char_fixture",
      skin: "显示皮肤",
      skinId: "skin_fixture",
      modelType: "基建",
      modelId: "model_fixture",
    })).toEqual({
      characterId: "char_fixture",
      skinId: "skin_fixture",
      modelId: "model_fixture",
    });
  });

  it("keeps schema v1 packages addressable with descriptor-compatible fallback IDs", () => {
    expect(modelIdentityFromManifest({
      internalId: "char_fixture",
      skin: "默认",
      modelType: "基建",
    })).toEqual({
      characterId: "char_fixture",
      skinId: "默认",
      modelId: "默认/基建",
    });
  });

  it("returns every skin and only the models actually present in PRTS meta", () => {
    const resolved = character();
    expect(resolved.skins.map((skin) => skin.name)).toEqual(["主题皮肤", "默认"]);
    expect(resolved.skins[0]?.models.map((model) => model.modelType)).toEqual(["正面", "基建"]);
    expect(resolved.skins[1]?.models.map((model) => model.modelType)).toEqual(["基建", "背面"]);
    expect(resolved.skins.flatMap((skin) => skin.models).some((model) => model.modelType === "不存在"))
      .toBe(false);
  });

  it("defaults to the base model but rejects explicitly missing skins and models", () => {
    const resolved = character();
    expect(selectModel(resolved).modelType).toBe("基建");
    expect(selectModel(resolved, "主题皮肤").assetPath)
      .toBe("theme/build/build_char_fixture_theme");
    expect(selectModel(resolved, "主题皮肤", "正面").assetPath)
      .toBe("theme/front/char_fixture_theme");
    expect(() => selectModel(resolved, "不存在")).toThrow(/没有皮肤/);
    expect(() => selectModel(resolved, "主题皮肤", "背面")).toThrow(/没有模型/);
  });

  it("keeps undiscovered runtime facts unknown until a skeleton is inspected", () => {
    const model = character().skins[0]?.models[0];
    expect(model?.spineVersion).toBeNull();
    expect(model?.animations).toEqual([]);
    expect(model?.capabilities.special).toEqual({ status: "unknown", animation: null });
  });
});

describe("animation capability detection", () => {
  it("derives capabilities only from real animation names and ignores Default", () => {
    const capabilities = detectAnimationCapabilities([
      "Default",
      "Relax",
      "Move",
      "Interact",
      "Sit",
      "Sleep",
    ]);
    expect(capabilities.relax).toEqual({ status: "available", animation: "Relax" });
    expect(capabilities.special).toEqual({ status: "unavailable", animation: null });
    expect(Object.values(capabilities).some((capability) => capability.animation === "Default"))
      .toBe(false);
  });

  it("exposes Special when and only when the selected model lists it", () => {
    expect(detectAnimationCapabilities(["Relax", "Special"]).special)
      .toEqual({ status: "available", animation: "Special" });
    expect(detectAnimationCapabilities(["Relax"]).special)
      .toEqual({ status: "unavailable", animation: null });
  });
});
