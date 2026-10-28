import { describe, expect, it } from "vitest";
import { toManagementSearchView } from "../src/renderer/management-search.js";
import type { ProductSearchState } from "../src/main/product/product-state.js";

describe("management search view model", () => {
  it("renders a successful Character → Skin → Model catalog without internal resources", () => {
    const search: ProductSearchState = {
      phase: "SUCCEEDED",
      requestId: "request-1",
      query: "阿米娅(医疗)",
      searchId: "trusted-search-1",
      error: null,
      result: {
        characterId: "char_002_amiya",
        characterName: "阿米娅(医疗)",
        skins: [{
          skinId: "char_002_amiya/default",
          skinName: "默认",
          models: [{
            identity: {
              characterId: "char_002_amiya",
              skinId: "char_002_amiya/default",
              modelId: "char_002_amiya/default/battle",
            },
            modelType: "战斗",
            installation: "VALID",
            capabilitySummary: ["idle", "move"],
          }],
        }],
      },
    };

    expect(toManagementSearchView(search)).toEqual({
      phase: "SUCCEEDED",
      message: "找到 阿米娅(医疗)，共 1 个皮肤、1 个模型。",
      canCancel: false,
      characterName: "阿米娅(医疗)",
      skins: [{
        skinId: "char_002_amiya/default",
        skinName: "默认",
        models: [{
          key: "char_002_amiya/default/battle",
          modelType: "战斗",
          installationLabel: "已安装（校验有效）",
          installationKind: "valid",
          capabilityLabel: "idle、move",
        }],
      }],
    });
    expect(JSON.stringify(toManagementSearchView(search))).not.toMatch(/https?:|[A-Z]:\\|manifest/i);
  });

  it.each([
    ["IDLE", "输入 PRTS 中的准确角色名称。", false],
    ["SEARCHING", "正在查询“银灰”…", true],
    ["CANCELLED", "已取消查询“银灰”。", false],
    ["NOT_FOUND", "没有找到该角色", false],
    ["FAILED", "PRTS 暂时不可达", false],
  ] as const)("maps %s to an explicit status", (phase, message, canCancel) => {
    const state: ProductSearchState = {
      phase,
      requestId: phase === "IDLE" ? null : "request-1",
      query: phase === "IDLE" ? "" : "银灰",
      searchId: null,
      result: null,
      error: phase === "NOT_FOUND"
        ? { code: "NOT_FOUND", message }
        : phase === "FAILED" ? { code: "FAILED", message } : null,
    };
    expect(toManagementSearchView(state)).toMatchObject({ phase, message, canCancel });
  });
});
