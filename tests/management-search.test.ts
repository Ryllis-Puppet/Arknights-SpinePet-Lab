import { describe, expect, it } from "vitest";
import { toManagementSearchView } from "../src/renderer/management-search.js";
import type {
  ProductDownloadState,
  ProductSearchState,
} from "../src/main/product/product-state.js";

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

    const catalog = [{
      id: "model:amiya",
      identity: search.result!.skins[0]!.models[0]!.identity,
      characterName: "阿米娅(医疗)",
      skinName: "默认",
      modelType: "战斗" as const,
      validity: "VALID" as const,
      launchable: true,
      errors: [],
    }];
    expect(toManagementSearchView(search, catalog, idleDownload(), false)).toEqual({
      phase: "SUCCEEDED",
      message: "找到 阿米娅(医疗)，共 1 个皮肤、1 个模型。",
      canCancel: false,
      characterName: "阿米娅(医疗)",
      skins: [{
        skinId: "char_002_amiya/default",
        skinName: "默认",
        models: [{
          key: "char_002_amiya/default/battle",
          identity: {
            characterId: "char_002_amiya",
            skinId: "char_002_amiya/default",
            modelId: "char_002_amiya/default/battle",
          },
          modelType: "战斗",
          installationLabel: "已安装（校验有效）",
          installationKind: "valid",
          capabilityLabel: "idle、move",
          action: "activate",
          actionLabel: "启动",
          actionDisabled: false,
          progressLabel: "",
          canCancel: false,
          jobId: null,
        }],
      }],
    });
    expect(JSON.stringify(toManagementSearchView(search, catalog, idleDownload(), false)))
      .not.toMatch(/https?:|[A-Z]:\\|manifest/i);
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

  it("derives committed installation from catalog and exposes an explicit user activation", () => {
    const search = missingSearch();
    const identity = search.result!.skins[0]!.models[0]!.identity;

    const view = toManagementSearchView(search, [{
      id: "model:installed",
      identity,
      characterName: "银灰",
      skinName: "默认",
      modelType: "基建",
      validity: "VALID",
      launchable: true,
      errors: [],
    }], idleDownload(), true);

    expect(view.skins[0]!.models[0]).toMatchObject({
      installationKind: "valid",
      action: "activate",
      actionLabel: "切换",
      identity,
    });
  });

  it("shows indeterminate real progress, cancellation boundary, failure, and retry", () => {
    const search = missingSearch();
    const identity = search.result!.skins[0]!.models[0]!.identity;
    const downloading: ProductDownloadState = {
      phase: "DOWNLOADING",
      requestId: "install-1",
      jobId: "job-1",
      searchId: search.searchId,
      identity,
      filesCompleted: 1,
      filesTotal: 3,
      bytesReceived: 2048,
      bytesTotal: null,
      error: null,
      canCancel: true,
    };

    expect(toManagementSearchView(search, [], downloading, false).skins[0]!.models[0])
      .toMatchObject({
        action: "progress",
        progressLabel: "下载中 · 1/3 个文件 · 已接收 2.0 KiB（总大小未知）",
        canCancel: true,
        jobId: "job-1",
      });

    const committing = { ...downloading, phase: "COMMITTING" as const, canCancel: false };
    expect(toManagementSearchView(search, [], committing, false).skins[0]!.models[0])
      .toMatchObject({ action: "progress", progressLabel: "正在安全提交，当前不可取消", canCancel: false });

    const failed: ProductDownloadState = {
      ...downloading,
      phase: "FAILED",
      canCancel: false,
      error: { code: "FAILED", message: "资源校验或安全提交失败，旧版本未受影响。" },
    };
    expect(toManagementSearchView(search, [], failed, false).skins[0]!.models[0])
      .toMatchObject({
        action: "retry",
        actionLabel: "重试",
        progressLabel: "资源校验或安全提交失败，旧版本未受影响。",
      });
  });
});

function idleDownload(): ProductDownloadState {
  return {
    phase: "IDLE",
    requestId: null,
    jobId: null,
    searchId: null,
    identity: null,
    filesCompleted: 0,
    filesTotal: 0,
    bytesReceived: 0,
    bytesTotal: null,
    error: null,
    canCancel: false,
  };
}

function missingSearch(): ProductSearchState {
  return {
    phase: "SUCCEEDED",
    requestId: "search-request",
    query: "银灰",
    searchId: "trusted-search",
    error: null,
    result: {
      characterId: "char_172_svrash",
      characterName: "银灰",
      skins: [{
        skinId: "char_172_svrash/default",
        skinName: "默认",
        models: [{
          identity: {
            characterId: "char_172_svrash",
            skinId: "char_172_svrash/default",
            modelId: "char_172_svrash/default/基建",
          },
          modelType: "基建",
          installation: "NOT_INSTALLED",
          capabilitySummary: [],
        }],
      }],
    },
  };
}
