import { describe, expect, it } from "vitest";
import { toManagementSearchView } from "../src/renderer/management-search.js";
import type {
  ProductCharacterInstallState,
  ProductSearchState,
} from "../src/main/product/product-state.js";

describe("management search view model", () => {
  it("shows keyword candidates without enabling an install until one is resolved", () => {
    const view = toManagementSearchView({ phase: "MATCHES", query: "阿米", requestId: "r", searchId: "names",
      candidates: ["阿米娅", "阿米娅(医疗)"], result: null, error: null });
    expect(view.message).toBe("找到 2 位匹配干员，请选择一位查看可安装资源。");
    expect(view.install.actionDisabled).toBe(true);
    expect(view.skins).toEqual([]);
  });
  it("renders Character → Skin with only base models and one character install action", () => {
    const search = baseSearch();
    expect(toManagementSearchView(search, [], idleInstall(), false)).toEqual({
      phase: "SUCCEEDED",
      message: "找到 阿米娅(医疗)，共 3 套时装、3 个可用基建模型，1 套无基建模型。",
      canCancel: false,
      characterName: "阿米娅(医疗)",
      install: {
        action: "install",
        actionLabel: "下载该干员全部基建时装",
        actionDisabled: false,
        progressLabel: "",
        canCancel: false,
        jobId: null,
      },
      skins: [
        {
          skinId: "默认",
          skinName: "默认",
          availability: "AVAILABLE",
          availabilityLabel: "1 个基建模型",
          models: [{
            key: "默认/基建",
            identity: { characterId: "char_002_amiya", skinId: "默认", modelId: "默认/基建" },
            modelLabel: "基建",
            showModelChoice: false,
            installationLabel: "未安装",
            installationKind: "missing",
            capabilityLabel: "未提供可靠能力摘要",
            taskLabel: "",
            canActivate: false,
            activationLabel: "启动",
          }],
        },
        {
          skinId: "主题",
          skinName: "主题时装",
          availability: "AVAILABLE",
          availabilityLabel: "2 个基建模型",
          models: [
            expect.objectContaining({
              key: "主题/基建-a",
              modelLabel: "基建 · 主题/基建-a",
              showModelChoice: true,
            }),
            expect.objectContaining({
              key: "主题/基建-b",
              modelLabel: "基建 · 主题/基建-b",
              showModelChoice: true,
            }),
          ],
        },
        {
          skinId: "无基建",
          skinName: "无基建时装",
          availability: "UNAVAILABLE",
          availabilityLabel: "该时装没有可用基建模型",
          models: [],
        },
      ],
    });
    expect(JSON.stringify(toManagementSearchView(search, [], idleInstall(), false)))
      .not.toMatch(/https?:|[A-Z]:\\|manifest|正面|背面/i);
  });

  it("uses the refreshed catalog to enable direct activation for an installed skin", () => {
    const search = baseSearch();
    const identity = search.result!.skins[0]!.models[0]!.identity;
    const catalog = [{
      id: "model:amiya",
      identity,
      characterName: "阿米娅(医疗)",
      skinName: "默认",
      modelType: "基建",
      validity: "VALID" as const,
      launchable: true,
      errors: [],
    }];

    const view = toManagementSearchView(search, catalog, idleInstall(), true);

    expect(view.skins[0]!.models[0]).toMatchObject({
      installationKind: "valid",
      canActivate: true,
      activationLabel: "切换",
    });
    expect(view.install).toMatchObject({
      action: "install",
      actionLabel: "下载该干员全部基建时装",
    });
  });

  it("shows batch counts, current skin progress, delayed commit cancellation, and partial retry", () => {
    const search = baseSearch();
    const installing: ProductCharacterInstallState = {
      ...idleInstall(),
      phase: "DOWNLOADING",
      requestId: "install-1",
      jobId: "batch-1",
      searchId: search.searchId,
      characterId: search.result!.characterId,
      characterName: search.result!.characterName,
      modelsTotal: 3,
      installedCount: 1,
      completedCount: 1,
      failedCount: 0,
      currentIdentity: search.result!.skins[1]!.models[0]!.identity,
      currentSkinName: "主题时装",
      filesCompleted: 1,
      filesTotal: 3,
      bytesReceived: 2048,
      bytesTotal: null,
      canCancel: true,
      currentCanCancel: true,
    };

    expect(toManagementSearchView(search, [], installing, false).install).toEqual({
      action: "progress",
      actionLabel: "正在安装全部基建时装",
      actionDisabled: true,
      progressLabel: "主题时装 · 下载中 · 1/3 个文件 · 已接收 2.0 KiB（总大小未知） · 已完成 1/3，失败 0",
      canCancel: true,
      jobId: "batch-1",
    });

    const committing = {
      ...installing,
      phase: "COMMITTING" as const,
      currentCanCancel: false,
    };
    expect(toManagementSearchView(search, [], committing, false).install).toMatchObject({
      progressLabel: "主题时装 · 正在安全提交；取消将于当前时装完成后停止 · 已完成 1/3，失败 0",
      canCancel: true,
    });

    const partial = {
      ...installing,
      phase: "PARTIAL" as const,
      installedCount: 2,
      completedCount: 3,
      failedCount: 1,
      currentIdentity: null,
      currentSkinName: null,
      canCancel: false,
      currentCanCancel: false,
      error: { code: "FAILED" as const, message: "部分基建时装安装失败，可重试未成功项目。" },
    };
    expect(toManagementSearchView(search, [], partial, false).install).toEqual({
      action: "retry",
      actionLabel: "重试缺失或失败的基建时装",
      actionDisabled: false,
      progressLabel: "部分基建时装安装失败，可重试未成功项目。 · 已安装 2/3，失败 1",
      canCancel: false,
      jobId: null,
    });
  });
});

function baseSearch(): ProductSearchState {
  const model = (skinId: string, modelId: string) => ({
    identity: { characterId: "char_002_amiya", skinId, modelId },
    modelType: "基建",
    installation: "NOT_INSTALLED" as const,
    capabilitySummary: [] as string[],
  });
  return {
    phase: "SUCCEEDED",
    requestId: "search-request",
    query: "阿米娅(医疗)",
    searchId: "trusted-search",
    error: null,
    result: {
      characterId: "char_002_amiya",
      characterName: "阿米娅(医疗)",
      skins: [
        {
          skinId: "默认",
          skinName: "默认",
          availability: "AVAILABLE",
          models: [model("默认", "默认/基建")],
        },
        {
          skinId: "主题",
          skinName: "主题时装",
          availability: "AVAILABLE",
          models: [model("主题", "主题/基建-a"), model("主题", "主题/基建-b")],
        },
        {
          skinId: "无基建",
          skinName: "无基建时装",
          availability: "UNAVAILABLE",
          models: [],
        },
      ],
    },
  };
}

function idleInstall(): ProductCharacterInstallState {
  return {
    phase: "IDLE",
    requestId: null,
    jobId: null,
    searchId: null,
    characterId: null,
    characterName: "",
    modelsTotal: 0,
    installedCount: 0,
    completedCount: 0,
    failedCount: 0,
    currentIdentity: null,
    currentSkinName: null,
    filesCompleted: 0,
    filesTotal: 0,
    bytesReceived: 0,
    bytesTotal: null,
    error: null,
    canCancel: false,
    currentCanCancel: false,
    items: [],
  };
}
