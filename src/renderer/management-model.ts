import type { ProductSnapshot, ProductSearchState, ProductSearchSkin } from "../main/product/product-state";
import type { ModelIdentity } from "../main/types";
import { toInstalledCatalogRows } from "./management-catalog";

const metadata: Record<string, { english: string; code: string; color: string; portrait: boolean }> = {
  "缪尔赛思": { english: "MUELSYSE", code: "RL09", color: "#88936b", portrait: true },
  "阿米娅(医疗)": { english: "AMIYA", code: "R001", color: "#688b93", portrait: false },
  "塑心": { english: "VIRTUOSA", code: "LT22", color: "#897b9e", portrait: false },
  "予愿安洁莉娜": { english: "ANGELINA THE MELLOW WISH", code: "R102", color: "#c58b62", portrait: false },
};
const operatorNames=new Map<string,string>();
const operatorCodes = new Map<string, string>();
export function registerOperatorCode(name: string, code: string): void {
  if (/^[A-Z0-9-]{2,12}$/.test(code)) operatorCodes.set(name, code);
}
export function registerOperatorName(name:string, english:string):void {
  if(english.trim()&&english.length<=160&&!/[<>\u0000-\u001f]/.test(english))operatorNames.set(name,english.trim().toUpperCase());
}
export const operatorMetadata = (name: string) => ({...(metadata[name] ?? {
  english: "", code: "—", color: "#88936b", portrait: false,
}),...(operatorNames.has(name)?{english:operatorNames.get(name)!}:{}), ...(operatorCodes.has(name) ? {code:operatorCodes.get(name)!} : {})});
export function detailRenderKey(s: ProductSnapshot): string {
  return JSON.stringify([s.app.phase, s.session, s.catalog]);
}

/** Reconstruct the task's own display from authoritative install items, even after another search. */
export function installTaskSearch(s: ProductSnapshot): ProductSearchState {
  const task = s.characterInstall;
  if (!task.searchId || !task.characterId) return s.search;
  if (task.searchId === s.search.searchId) return s.search;
  const skins = new Map<string, ProductSearchSkin>();
  for (const item of task.items) {
    const skin = skins.get(item.identity.skinId) ?? { skinId: item.identity.skinId, skinName: item.skinName, availability: "AVAILABLE", models: [] };
    skin.models.push({ identity: item.identity, modelType: "基建", installation: "NOT_INSTALLED", capabilitySummary: [] });
    skins.set(skin.skinId, skin);
  }
  return { phase: "SUCCEEDED", requestId: null, query: task.characterName, searchId: task.searchId, error: null,
    result: { characterId: task.characterId, characterName: task.characterName, skins: [...skins.values()] } };
}
export function sameIdentity(a: ModelIdentity | null | undefined, b: ModelIdentity | null | undefined): boolean {
  return !!a && !!b && a.characterId === b.characterId && a.skinId === b.skinId && a.modelId === b.modelId;
}
export function projectOperators(snapshot: ProductSnapshot) {
  const groups = new Map<string, ReturnType<typeof toInstalledCatalogRows>>();
  const rows = toInstalledCatalogRows(snapshot.catalog.entries);
  for (const row of rows) {
    const key = row.identity?.characterId
      ?? rows.find(other => other.characterName === row.characterName && other.identity)?.identity?.characterId
      ?? `name:${row.characterName}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups].map(([id, rows]) => {
    const active = rows.find(row => sameIdentity(row.identity, snapshot.session.active?.identity));
    const preferred = active
      ?? rows.find(row => row.skinName === "默认" && row.launchable && row.validityKind === "valid" && row.identity)
      ?? rows.find(row => row.launchable && row.validityKind === "valid" && row.identity) ?? rows[0]!;
    return { id, name: preferred.characterName, rows, preferred, active: !!active, ...operatorMetadata(preferred.characterName) };
  });
}
export function sessionLabel(snapshot: ProductSnapshot): string {
  return { NONE: "尚无驻留干员", ACTIVE: "正在驻留", ACTIVATING: "正在启动", SWITCH_PREPARING: "正在准备切换", SWITCH_ACTIVATING: "正在启动目标干员", ROLLING_BACK: "正在恢复原干员", ERROR: "启动失败，请选择有效模型重试", DEGRADED: "恢复失败，当前没有运行中的桌宠" }[snapshot.session.phase];
}
export const activationBusy = (snapshot: ProductSnapshot) => snapshot.app.phase !== "READY" || ["ACTIVATING", "SWITCH_PREPARING", "SWITCH_ACTIVATING", "ROLLING_BACK"].includes(snapshot.session.phase);

export function homePhase(snapshot: ProductSnapshot): string {
  if (snapshot.app.phase === "EXITING") return "SHUTTING DOWN";
  if (snapshot.app.phase === "BOOTING") return "INITIALIZING";
  return { NONE: "IDLE", ACTIVE: "ACTIVE", ACTIVATING: "ACTIVATING", SWITCH_PREPARING: "SWITCHING", SWITCH_ACTIVATING: "SWITCHING", ROLLING_BACK: "RESTORING", ERROR: "ACTIVATION FAILED", DEGRADED: "NEEDS ATTENTION" }[snapshot.session.phase];
}
