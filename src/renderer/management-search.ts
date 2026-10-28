import type { InstalledCatalogEntrySummary } from "../main/product/installed-catalog";
import type {
  ProductDownloadState,
  ProductSearchInstallation,
  ProductSearchState,
} from "../main/product/product-state";
import type { ModelIdentity } from "../main/types";

export interface ManagementSearchModelView {
  key: string;
  identity: ModelIdentity;
  modelType: string;
  installationLabel: string;
  installationKind: "valid" | "invalid" | "missing";
  capabilityLabel: string;
  action: "download" | "retry" | "activate" | "progress" | "blocked";
  actionLabel: string;
  actionDisabled: boolean;
  progressLabel: string;
  canCancel: boolean;
  jobId: string | null;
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

export function toManagementSearchView(
  search: ProductSearchState,
  catalog: readonly InstalledCatalogEntrySummary[] = [],
  download: ProductDownloadState = idleDownload(),
  hasActiveSession = false,
): ManagementSearchView {
  const busy = isBusy(download);
  const skins = search.result?.skins.map((skin) => ({
    skinId: skin.skinId,
    skinName: skin.skinName,
    models: skin.models.map((model) => {
      const installation = currentInstallation(model.identity, catalog);
      const ownJob = sameIdentity(download.identity, model.identity);
      return {
        key: model.identity.modelId,
        identity: { ...model.identity },
        modelType: model.modelType,
        ...installationView(installation),
        capabilityLabel: model.capabilitySummary.length
          ? model.capabilitySummary.join("、")
          : "未提供可靠能力摘要",
        ...actionView(installation, download, ownJob, busy, hasActiveSession),
      };
    }),
  })) ?? [];
  return {
    phase: search.phase,
    message: searchMessage(search),
    canCancel: search.phase === "SEARCHING",
    characterName: search.result?.characterName ?? "",
    skins,
  };
}

function actionView(
  installation: ProductSearchInstallation,
  download: ProductDownloadState,
  ownJob: boolean,
  busy: boolean,
  hasActiveSession: boolean,
): Pick<
  ManagementSearchModelView,
  "action" | "actionLabel" | "actionDisabled" | "progressLabel" | "canCancel" | "jobId"
> {
  if (installation === "VALID") {
    return {
      action: "activate",
      actionLabel: hasActiveSession ? "切换" : "启动",
      actionDisabled: false,
      progressLabel: ownJob ? progressText(download) : "",
      canCancel: false,
      jobId: null,
    };
  }
  if (ownJob && busy) {
    return {
      action: "progress",
      actionLabel: phaseLabel(download.phase),
      actionDisabled: true,
      progressLabel: progressText(download),
      canCancel: download.canCancel,
      jobId: download.jobId,
    };
  }
  if (ownJob && (download.phase === "FAILED" || download.phase === "CANCELLED")) {
    return {
      action: "retry",
      actionLabel: "重试",
      actionDisabled: false,
      progressLabel: progressText(download),
      canCancel: false,
      jobId: null,
    };
  }
  if (busy) {
    return {
      action: "blocked",
      actionLabel: "等待当前安装",
      actionDisabled: true,
      progressLabel: "",
      canCancel: false,
      jobId: null,
    };
  }
  return {
    action: "download",
    actionLabel: installation === "INVALID" ? "重新安装" : "下载",
    actionDisabled: false,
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

function isBusy(download: ProductDownloadState): boolean {
  return download.phase === "QUEUED"
    || download.phase === "DOWNLOADING"
    || download.phase === "VERIFYING"
    || download.phase === "COMMITTING";
}

function progressText(download: ProductDownloadState): string {
  if (download.phase === "QUEUED") return "等待开始下载";
  if (download.phase === "VERIFYING") return "正在校验资源完整性与 Runtime";
  if (download.phase === "COMMITTING") return "正在安全提交，当前不可取消";
  if (download.phase === "INSTALLED") return "安装完成，请主动启动或切换";
  if (download.phase === "FAILED") return download.error?.message ?? "安装失败";
  if (download.phase === "CANCELLED") return "下载已取消，未提交任何新 generation";
  if (download.phase !== "DOWNLOADING") return "";
  const files = download.filesTotal > 0
    ? `${download.filesCompleted}/${download.filesTotal} 个文件`
    : `${download.filesCompleted} 个文件`;
  const bytes = download.bytesTotal === null
    ? `已接收 ${formatBytes(download.bytesReceived)}（总大小未知）`
    : `${formatBytes(download.bytesReceived)} / ${formatBytes(download.bytesTotal)}`;
  return `下载中 · ${files} · ${bytes}`;
}

function phaseLabel(phase: ProductDownloadState["phase"]): string {
  if (phase === "QUEUED") return "排队中";
  if (phase === "DOWNLOADING") return "下载中";
  if (phase === "VERIFYING") return "校验中";
  if (phase === "COMMITTING") return "提交中";
  return "处理中";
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

function installationView(installation: ProductSearchInstallation): {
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
