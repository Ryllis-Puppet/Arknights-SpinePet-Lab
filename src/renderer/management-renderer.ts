import type { ProductSnapshot } from "../main/product/product-state";
import {
  connectRevisionedSnapshots,
  type SnapshotTransport,
} from "./management-snapshot";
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
  if (snapshot.app.phase === "EXITING") {
    status.textContent = "正在安全退出…";
    exitButton.disabled = true;
  } else if (snapshot.session.phase === "NONE") {
    status.textContent = "当前没有运行中的桌宠";
  } else {
    status.textContent = `桌宠状态：${snapshot.session.phase}`;
  }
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
