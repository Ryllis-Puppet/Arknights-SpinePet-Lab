import type { ProductSnapshot } from "../main/product/product-state";
import {
  connectRevisionedSnapshots,
  type SnapshotTransport,
} from "./management-snapshot";
import { toInstalledCatalogRows } from "./management-catalog";
import "./management-style.css";

interface ProductBridge extends SnapshotTransport<ProductSnapshot> {
  requestExit(): Promise<{ accepted: true }>;
  activate(identity: NonNullable<ProductSnapshot["catalog"]["entries"][number]["identity"]>): Promise<{
    accepted: boolean;
    outcome?: string;
    reason?: string;
  }>;
}

declare global {
  interface Window {
    spinePetProduct: ProductBridge;
  }
}

const status = required<HTMLElement>("#status");
const phase = required<HTMLElement>("#app-phase");
const session = required<HTMLElement>("#session-phase");
const scheduler = required<HTMLElement>("#scheduler-mode");
const settings = required<HTMLElement>("#settings-status");
const revision = required<HTMLElement>("#revision");
const catalogStatus = required<HTMLElement>("#catalog-status");
const catalogEmpty = required<HTMLElement>("#catalog-empty");
const catalogTable = required<HTMLTableElement>("#catalog-table");
const catalogBody = required<HTMLTableSectionElement>("#catalog-body");
const exitButton = required<HTMLButtonElement>("#exit-button");
const activateButton = required<HTMLButtonElement>("#activate-button");
const sessionTitle = required<HTMLElement>("#empty-title");
const sessionSummary = required<HTMLElement>("#session-summary");
let selectedIdentity: ProductSnapshot["catalog"]["entries"][number]["identity"] = null;
let latestSnapshot: ProductSnapshot | undefined;

activateButton.addEventListener("click", () => {
  if (!selectedIdentity || !latestSnapshot) return;
  activateButton.disabled = true;
  status.textContent = latestSnapshot.session.active ? "正在切换桌宠…" : "正在启动桌宠…";
  void window.spinePetProduct.activate(selectedIdentity).then((result) => {
    if (!result.accepted) status.textContent = `操作未完成：${result.reason ?? "未知错误"}`;
  }).catch((error: unknown) => {
    status.textContent = `启动请求失败：${String(error)}`;
    activateButton.disabled = false;
  });
});

exitButton.addEventListener("click", () => {
  exitButton.disabled = true;
  void window.spinePetProduct.requestExit().catch((error: unknown) => {
    exitButton.disabled = false;
    status.textContent = `退出请求失败：${String(error)}`;
  });
});

void connectRevisionedSnapshots(window.spinePetProduct, render).catch((error: unknown) => {
  status.textContent = `无法连接应用状态：${String(error)}`;
  status.dataset.kind = "error";
});

function render(snapshot: ProductSnapshot): void {
  latestSnapshot = snapshot;
  phase.textContent = snapshot.app.phase;
  session.textContent = snapshot.session.phase;
  scheduler.textContent = snapshot.scheduler;
  settings.textContent = settingsLabel(snapshot.app.settingsStatus);
  revision.textContent = String(snapshot.revision);
  renderCatalog(snapshot);
  if (snapshot.app.phase === "EXITING") {
    status.textContent = "正在安全退出…";
    exitButton.disabled = true;
  } else if (snapshot.session.phase === "NONE") {
    status.textContent = "当前没有运行中的桌宠";
  } else {
    status.textContent = `桌宠状态：${snapshot.session.phase}`;
  }
  if (snapshot.session.active) {
    sessionTitle.textContent = `${snapshot.session.active.characterName} · ${snapshot.session.active.skinName}`;
    sessionSummary.textContent = `正在运行 ${snapshot.session.active.modelType} 模型。关闭管理中心不会停止桌宠。`;
  } else {
    sessionTitle.textContent = "当前没有运行中的桌宠";
    sessionSummary.textContent = "请选择下方已校验的本地模型启动桌宠。关闭管理中心不会停止运行中的桌宠。";
  }
  activateButton.textContent = snapshot.session.active ? "桌宠已运行" : "启动桌宠";
  activateButton.disabled = Boolean(snapshot.session.active) || !selectedIdentity
    || snapshot.session.phase === "ACTIVATING"
    || snapshot.session.phase === "SWITCH_PREPARING"
    || snapshot.session.phase === "SWITCH_ACTIVATING"
    || snapshot.session.phase === "ROLLING_BACK";
  if (snapshot.session.error) status.textContent = snapshot.session.error.message;
}

function renderCatalog(snapshot: ProductSnapshot): void {
  const rows = toInstalledCatalogRows(snapshot.catalog.entries);
  catalogBody.replaceChildren(...rows.map((row) => {
    const tr = document.createElement("tr");
    tr.dataset.catalogId = row.id;
    if (row.launchable && row.identity) {
      tr.tabIndex = 0;
      tr.dataset.selectable = "true";
      const select = () => {
        selectedIdentity = row.identity ? { ...row.identity } : null;
        for (const candidate of catalogBody.querySelectorAll("tr")) {
          candidate.dataset.selected = candidate === tr ? "true" : "false";
        }
        activateButton.disabled = false;
      };
      tr.addEventListener("click", select);
      tr.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") select();
      });
    }
    tr.append(
      cell(row.characterName),
      cell(row.skinName),
      cell(row.modelType),
      statusCell(row.validityLabel, row.validityKind),
      cell(row.failureReason, "failure-reason"),
    );
    return tr;
  }));
  catalogTable.hidden = rows.length === 0;
  catalogEmpty.hidden = rows.length > 0;
  if (selectedIdentity && !rows.some((row) => row.identity
    && row.identity.characterId === selectedIdentity?.characterId
    && row.identity.skinId === selectedIdentity?.skinId
    && row.identity.modelId === selectedIdentity?.modelId)) {
    selectedIdentity = null;
  }
  if (snapshot.catalog.status === "LOADING") {
    catalogStatus.textContent = "正在扫描受控资源目录…";
  } else if (snapshot.catalog.status === "ERROR") {
    catalogStatus.textContent = snapshot.catalog.scanErrors.join("；") || "扫描失败";
  } else if (snapshot.catalog.scanErrors.length) {
    catalogStatus.textContent = `扫描完成，但有 ${snapshot.catalog.scanErrors.length} 项目录错误：${snapshot.catalog.scanErrors.join("；")}`;
  } else {
    catalogStatus.textContent = rows.length
      ? `已发现 ${rows.length} 个模型；校验失败的模型不可启动。`
      : "受控资源目录中尚无已安装角色。";
  }
}

function cell(value: string, className?: string): HTMLTableCellElement {
  const td = document.createElement("td");
  td.textContent = value;
  if (className) td.className = className;
  return td;
}

function statusCell(value: string, kind: "valid" | "invalid"): HTMLTableCellElement {
  const td = cell(value);
  td.dataset.kind = kind;
  return td;
}

function settingsLabel(value: ProductSnapshot["app"]["settingsStatus"]): string {
  if (value === "MISSING") return "首次启动（使用默认设置）";
  if (value === "CORRUPT") return "设置损坏（已安全回退）";
  if (value === "VALID") return "已加载";
  return "正在加载";
}

function required<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element ${selector}`);
  return element;
}
