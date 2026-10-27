import { describe, expect, it } from "vitest";
import { toInstalledCatalogRows } from "../src/renderer/management-catalog.js";

describe("management installed catalog view model", () => {
  it("maps valid and invalid summaries to read-only user-facing rows", () => {
    const rows = toInstalledCatalogRows([
      {
        id: "model:valid",
        identity: { characterId: "char_a", skinId: "skin_a", modelId: "skin_a/基建" },
        characterName: "角色 A",
        skinName: "皮肤 A",
        modelType: "基建",
        validity: "VALID",
        launchable: true,
        errors: [],
      },
      {
        id: "invalid:broken",
        identity: null,
        characterName: "损坏角色",
        skinName: "默认",
        modelType: "正面",
        validity: "INVALID",
        launchable: false,
        errors: ["model.skel SHA-256 不符", "runtime 校验失败"],
      },
    ]);

    expect(rows).toEqual([
      {
        id: "model:valid",
        characterName: "角色 A",
        skinName: "皮肤 A",
        modelType: "基建",
        validityLabel: "有效",
        validityKind: "valid",
        failureReason: "—",
        identity: { characterId: "char_a", skinId: "skin_a", modelId: "skin_a/基建" },
        launchable: true,
      },
      {
        id: "invalid:broken",
        characterName: "损坏角色",
        skinName: "默认",
        modelType: "正面",
        validityLabel: "校验失败",
        validityKind: "invalid",
        failureReason: "model.skel SHA-256 不符；runtime 校验失败",
        identity: null,
        launchable: false,
      },
    ]);
  });
});
