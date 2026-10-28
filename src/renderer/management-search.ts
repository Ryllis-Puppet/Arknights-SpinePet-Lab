import type { ProductSearchState } from "../main/product/product-state";

export interface ManagementSearchModelView {
  key: string;
  modelType: string;
  installationLabel: string;
  installationKind: "valid" | "invalid" | "missing";
  capabilityLabel: string;
}

export interface ManagementSearchSkinView {
  skinId: string;
  skinName: string;
  models: ManagementSearchModelView[];
}

export interface ManagementSearchView {
  phase: ProductSearchState["phase"];
  message: string;
  canCancel: boolean;
  characterName: string;
  skins: ManagementSearchSkinView[];
}

export function toManagementSearchView(search: ProductSearchState): ManagementSearchView {
  const skins = search.result?.skins.map((skin) => ({
    skinId: skin.skinId,
    skinName: skin.skinName,
    models: skin.models.map((model) => ({
      key: model.identity.modelId,
      modelType: model.modelType,
      ...installationView(model.installation),
      capabilityLabel: model.capabilitySummary.length
        ? model.capabilitySummary.join("、")
        : "未提供可靠能力摘要",
    })),
  })) ?? [];
  return {
    phase: search.phase,
    message: searchMessage(search),
    canCancel: search.phase === "SEARCHING",
    characterName: search.result?.characterName ?? "",
    skins,
  };
}

function searchMessage(search: ProductSearchState): string {
  if (search.phase === "IDLE") return "输入 PRTS 中的准确角色名称。";
  if (search.phase === "SEARCHING") return `正在查询“${search.query}”…`;
  if (search.phase === "CANCELLED") return `已取消查询“${search.query}”。`;
  if (search.phase === "NOT_FOUND" || search.phase === "FAILED") {
    return search.error?.message ?? "查询失败";
  }
  const skinCount = search.result?.skins.length ?? 0;
  const modelCount = search.result?.skins.reduce((sum, skin) => sum + skin.models.length, 0) ?? 0;
  return `找到 ${search.result?.characterName ?? search.query}，共 ${skinCount} 个皮肤、${modelCount} 个模型。`;
}

function installationView(installation: "VALID" | "INVALID" | "NOT_INSTALLED"): {
  installationLabel: string;
  installationKind: "valid" | "invalid" | "missing";
} {
  if (installation === "VALID") {
    return { installationLabel: "已安装（校验有效）", installationKind: "valid" };
  }
  if (installation === "INVALID") {
    return { installationLabel: "本地安装损坏", installationKind: "invalid" };
  }
  return { installationLabel: "未安装", installationKind: "missing" };
}
