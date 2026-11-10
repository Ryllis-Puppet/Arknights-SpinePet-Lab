import type { InstalledCatalogEntrySummary } from "../main/product/installed-catalog";
import type {
  ProductCharacterInstallState,
  ProductSearchInstallation,
  ProductSearchState,
} from "../main/product/product-state";
import type { ModelIdentity } from "../main/types";

export interface ManagementSearchModelView {
  key: string;
  identity: ModelIdentity;
  modelLabel: string;
  showModelChoice: boolean;
  installationLabel: string;
  installationKind: "valid" | "invalid" | "missing";
  capabilityLabel: string;
  taskLabel: string;
  canActivate: boolean;
  activationLabel: string;
}

export interface ManagementSearchSkinView {
  skinId: string;
  skinName: string;
  availability: "AVAILABLE" | "UNAVAILABLE";
  availabilityLabel: string;
  models: ManagementSearchModelView[];
}

export interface ManagementCharacterInstallView {
  action: "install" | "retry" | "progress" | "complete" | "blocked" | "unavailable";
  actionLabel: string;
  actionDisabled: boolean;
  progressLabel: string;
  canCancel: boolean;
  jobId: string | null;
}

export interface ManagementSearchView {
  phase: ProductSearchState["phase"];
  message: string;
  canCancel: boolean;
  characterName: string;
  install: ManagementCharacterInstallView;
  skins: ManagementSearchSkinView[];
}

export function toManagementSearchView(
  search: ProductSearchState,
  catalog: readonly InstalledCatalogEntrySummary[] = [],
  install: ProductCharacterInstallState = idleCharacterInstall(),
  hasActiveSession = false,
): ManagementSearchView {
  const skins = search.result?.skins.map((skin) => {
    const multipleModels = skin.models.length > 1;
    return {
      skinId: skin.skinId,
      skinName: skin.skinName,
      availability: skin.availability,
      availabilityLabel: skin.availability === "UNAVAILABLE"
        ? "该时装没有可用基建模型"
        : `${skin.models.length} 个基建模型`,
      models: skin.models.map((model) => {
        const installation = currentInstallation(model.identity, catalog);
        const taskItem = install.searchId === search.searchId
          ? install.items.find((item) => sameIdentity(item.identity, model.identity))
          : undefined;
        return {
          key: model.identity.modelId,
          identity: { ...model.identity },
          modelLabel: multipleModels ? `基建 · ${model.identity.modelId}` : "基建",
          showModelChoice: multipleModels,
          ...installationView(installation),
          capabilityLabel: model.capabilitySummary.length
            ? model.capabilitySummary.join("、")
            : "未提供可靠能力摘要",
          taskLabel: taskItemLabel(taskItem),
          canActivate: installation === "VALID",
          activationLabel: hasActiveSession ? "切换" : "启动",
        };
      }),
    };
  }) ?? [];
  return {
    phase: search.phase,
    message: searchMessage(search),
    canCancel: search.phase === "SEARCHING",
    characterName: search.result?.characterName ?? "",
    install: characterInstallView(search, catalog, install),
    skins,
  };
}

function taskItemLabel(
  item: ProductCharacterInstallState["items"][number] | undefined,
): string {
  if (!item) return "";
  if (item.status === "FAILED") return item.error ?? "本次安装失败";
  if (item.status === "CANCELLED") return "本次批量任务未完成";
  if (item.status === "INSTALLED") return "本次批量任务已安装";
  if (item.status === "ALREADY_INSTALLED") return "已校验有效，本次自动跳过";
  return "";
}

function characterInstallView(
  search: ProductSearchState,
  catalog: readonly InstalledCatalogEntrySummary[],
  install: ProductCharacterInstallState,
): ManagementCharacterInstallView {
  const models = search.result?.skins.flatMap((skin) => skin.models) ?? [];
  if (!models.length) {
    return action("unavailable", "没有可安装的基建模型", true);
  }
  const ownJob = install.searchId !== null && install.searchId === search.searchId;
  if (isBusy(install)) {
    if (!ownJob) return action("blocked", "等待当前干员安装完成", true);
    return {
      action: "progress",
      actionLabel: "正在安装全部基建时装",
      actionDisabled: true,
      progressLabel: installProgressText(install),
      canCancel: install.canCancel,
      jobId: install.jobId,
    };
  }
  const allInstalled = models.every((model) => currentInstallation(model.identity, catalog) === "VALID");
  if (allInstalled) return action("complete", "全部基建时装已安装", true);
  if (ownJob && (install.phase === "PARTIAL"
    || install.phase === "FAILED"
    || install.phase === "CANCELLED"
    || install.phase === "INSTALLED")) {
    return {
      ...action("retry", "重试缺失或失败的基建时装", false),
      progressLabel: terminalInstallText(install),
    };
  }
  return action("install", "下载该干员全部基建时装", false);
}

function action(
  value: ManagementCharacterInstallView["action"],
  label: string,
  disabled: boolean,
): ManagementCharacterInstallView {
  return {
    action: value,
    actionLabel: label,
    actionDisabled: disabled,
    progressLabel: "",
    canCancel: false,
    jobId: null,
  };
}

function currentInstallation(
  identity: ModelIdentity,
  catalog: readonly InstalledCatalogEntrySummary[],
): ProductSearchInstallation {
  const installed = catalog.find((entry) => sameIdentity(entry.identity, identity));
  if (!installed) return "NOT_INSTALLED";
  return installed.validity === "VALID" && installed.launchable ? "VALID" : "INVALID";
}

function installationView(installation: ProductSearchInstallation): {
  installationLabel: string;
  installationKind: "valid" | "invalid" | "missing";
} {
  if (installation === "VALID") {
    return { installationLabel: "已安装（校验有效）", installationKind: "valid" };
  }
  if (installation === "INVALID") {
    return { installationLabel: "本地安装损坏，将在批量任务中重新安装", installationKind: "invalid" };
  }
  return { installationLabel: "未安装", installationKind: "missing" };
}

function isBusy(install: ProductCharacterInstallState): boolean {
  return install.phase === "QUEUED"
    || install.phase === "DOWNLOADING"
    || install.phase === "VERIFYING"
    || install.phase === "COMMITTING";
}

function installProgressText(install: ProductCharacterInstallState): string {
  const counts = `已完成 ${install.completedCount}/${install.modelsTotal}，失败 ${install.failedCount}`;
  const skin = install.currentSkinName ? `${install.currentSkinName} · ` : "";
  if (install.phase === "QUEUED") return `正在准备安装 · ${counts}`;
  if (install.phase === "VERIFYING") return `${skin}正在校验资源完整性与 Runtime · ${counts}`;
  if (install.phase === "COMMITTING") {
    return `${skin}正在安全提交；取消将于当前时装完成后停止 · ${counts}`;
  }
  if (install.phase !== "DOWNLOADING") return counts;
  const files = install.filesTotal > 0
    ? `${install.filesCompleted}/${install.filesTotal} 个文件`
    : `${install.filesCompleted} 个文件`;
  const bytes = install.bytesTotal === null
    ? `已接收 ${formatBytes(install.bytesReceived)}（总大小未知）`
    : `${formatBytes(install.bytesReceived)} / ${formatBytes(install.bytesTotal)}`;
  return `${skin}下载中 · ${files} · ${bytes} · ${counts}`;
}

function terminalInstallText(install: ProductCharacterInstallState): string {
  const summary = `已安装 ${install.installedCount}/${install.modelsTotal}，失败 ${install.failedCount}`;
  if (install.phase === "CANCELLED") return `批量安装已取消 · ${summary}`;
  if (install.error) return `${install.error.message} · ${summary}`;
  return summary;
}

function searchMessage(search: ProductSearchState): string {
  if (search.phase === "IDLE") return "";
  if (search.phase === "MATCHES") return `找到 ${search.candidates?.length ?? 0} 位匹配干员，请选择一位查看可安装资源。`;
  if (search.phase === "SEARCHING") return `正在查询“${search.query}”…`;
  if (search.phase === "CANCELLED") return `已取消查询“${search.query}”。`;
  if (search.phase === "NOT_FOUND" || search.phase === "FAILED") {
    return search.error?.message ?? "查询失败";
  }
  const skins = search.result?.skins ?? [];
  const modelCount = skins.reduce((sum, skin) => sum + skin.models.length, 0);
  const unavailable = skins.filter((skin) => skin.availability === "UNAVAILABLE").length;
  return `找到 ${search.result?.characterName ?? search.query}，共 ${skins.length} 套时装、${modelCount} 个可用基建模型，${unavailable} 套无基建模型。`;
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MiB`;
}

function sameIdentity(left: ModelIdentity | null, right: ModelIdentity): boolean {
  return left !== null
    && left.characterId === right.characterId
    && left.skinId === right.skinId
    && left.modelId === right.modelId;
}

function idleCharacterInstall(): ProductCharacterInstallState {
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
