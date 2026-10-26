import type { ProductSnapshot } from "../main/product/product-state";
import {
  connectRevisionedSnapshots,
  type SnapshotTransport,
} from "./management-snapshot";
import { toInstalledCatalogRows } from "./management-catalog";
import "./management-style.css";

interface ProductBridge extends SnapshotTransport<ProductSnapshot> {
  requestExit(): Promise<{ accepted: true }>;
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
}

function renderCatalog(snapshot: ProductSnapshot): void {
  const rows = toInstalledCatalogRows(snapshot.catalog.entries);
  catalogBody.replaceChildren(...rows.map((row) => {
    const tr = document.createElement("tr");
    tr.dataset.catalogId = row.id;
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
