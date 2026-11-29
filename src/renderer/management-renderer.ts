import type { ProductSnapshot } from "../main/product/product-state";
import type { ModelIdentity } from "../main/types";
import type { ManagementPreviewAssets } from "../main/product/management-preview";
import { connectRevisionedSnapshots, type SnapshotTransport } from "./management-snapshot";
import { toManagementSearchView } from "./management-search";
import { projectOperators, operatorMetadata, activationBusy, sameIdentity, sessionLabel, homePhase, detailRenderKey } from "./management-model";
import { createManagementPreview } from "./management-preview";
import { createPortraitEditor } from "./portrait-editor";
import { PortraitImageCache } from "./portrait-image-cache";
import { DEFAULT_PORTRAIT_LAYOUT, type PortraitLayout } from "../main/product/portrait-layout";
import { registerOperatorName, registerOperatorCode } from "./management-model";
import type { OperatorAppearance } from "../main/product/operator-appearance";
import "./management-style.css";
import { renderVoicePage, renderVoiceSettings } from "./management-voice";
import type { VoiceSnapshot } from "../main/voice/voice-service";
import type { VoiceCommand } from "../main/voice/voice-commands";
import { managementErrorMessage, managementRejectionMessage, managementSessionErrorMessage } from "./management-errors";

interface ProductBridge extends SnapshotTransport<ProductSnapshot> {
  voice(command: VoiceCommand): Promise<VoiceSnapshot>;
  onVoice(listener: (snapshot: VoiceSnapshot) => void): () => void;
  operatorName(identity:ModelIdentity):Promise<string>;
  operatorInfo(identity:ModelIdentity):Promise<OperatorAppearance>;
  minimize():Promise<{accepted:boolean}>;
  closeManagement(): Promise<{ accepted: true }>;
  portraitLayout(identity:ModelIdentity,layout?:PortraitLayout,portraitKey?:string):Promise<PortraitLayout|null>;
  portrait(identity: ModelIdentity,portraitKey?:string): Promise<string>;
  selectPortrait(identity:ModelIdentity,portraitKey:string):Promise<void>;
  requestExit(): Promise<{ accepted: true }>;
  activate(identity: ModelIdentity): Promise<{ accepted: boolean; outcome?: string; reason?: string }>;
  search(requestId: string, name: string): Promise<{ accepted: boolean; reason?: string }>;
  chooseSearchResult(requestId: string, searchId: string, name: string): Promise<{ accepted: boolean; reason?: string }>;
  cancelSearch(requestId: string): Promise<{ accepted: boolean; reason?: string }>;
  installCharacter(requestId: string, searchId: string): Promise<{ accepted: boolean; jobId?: string; reason?: string }>;
  cancelInstall(jobId: string): Promise<{ accepted: boolean; reason?: string }>;
  preview(identity: ModelIdentity): Promise<ManagementPreviewAssets>;
}
declare global { interface Window { spinePetProduct: ProductBridge; refreshThemedSelects?: () => void } }
type Page = "home" | "detail" | "operators" | "add" | "system" | "voice";
const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing management element: ${selector}`);
  return element;
};
const panel = $("#panel"), viewport = $("#viewport"), frame = $<HTMLIFrameElement>("#scene"), previewLayer = $("#preview-layer");
let snapshot: ProductSnapshot | undefined, page: Page = "home", history: Page[] = [], renderedPage: Page | undefined;
let voiceSnapshot: VoiceSnapshot | undefined, voicePageOpen = false;
let query = "", searchEditing = false, issue: string | null = null, localError = "", pending = false;
let previousDetailKey = "";
let sceneDocument: Document | null = null;
let dragWallImage='';
function syncDragBackground():void {
  if(!dragWallImage)return;
  const rect=viewport.getBoundingClientRect();
  Object.assign($('#window-drag').style,{backgroundImage:dragWallImage,backgroundSize:`${rect.width}px ${rect.height}px`,backgroundPosition:`${rect.left}px ${rect.top}px`,backgroundRepeat:'no-repeat'});
}
const nameRequests=new Map<string,Promise<void>>();
const appearanceProfiles = new Map<string, OperatorAppearance>();
const portraitSelections = new Map<string, string>();
const appearanceKey = (identity: ModelIdentity) => JSON.stringify([identity.characterId, identity.skinId]);
const portraitChoice = (identity: ModelIdentity): string | undefined => portraitSelections.get(appearanceKey(identity));
function syncOperatorNames():void {
  if(!snapshot)return;
  const entries=page==='operators'?snapshot.catalog.entries:snapshot.catalog.entries.filter(entry=>entry.identity?.characterId===snapshot?.session.active?.identity.characterId);
  for(const entry of entries){
    if(!entry.launchable||!entry.identity||nameRequests.has(appearanceKey(entry.identity)))continue;
    const identity={...entry.identity},name=entry.characterName;
    const request=window.spinePetProduct.operatorInfo(identity).then(info=>{
      registerOperatorName(name, info.english); registerOperatorCode(name, info.code);
      appearanceProfiles.set(identity.characterId, info);
      if (!portraitSelections.has(appearanceKey(identity))) portraitSelections.set(appearanceKey(identity), info.selected);
      previousDetailKey='';render();
    }).catch(()=>{});
    nameRequests.set(appearanceKey(identity),request);
  }
}
let portraitKey = "", portraitUrl = "", portraitError = false;
let portraitRequestRevision=0;
let portraitOwner = "", portraitLoadedKey = "", portraitLoading = false;
const portraitImages=new PortraitImageCache(
  (identity,choice)=>window.spinePetProduct.portrait(identity,choice),
  async url=>{const image=new Image();image.src=url;await image.decode();return image;},
);
let catalogGraphicsKey="";
let portraitAnimation:Animation|undefined;
let portraitLayout:PortraitLayout={...DEFAULT_PORTRAIT_LAYOUT};
let portraitDefaultLayout:PortraitLayout={...DEFAULT_PORTRAIT_LAYOUT};
let editIdentity:ModelIdentity|null=null;
let editPortraitKey: string | undefined;
const portraitEditor=createPortraitEditor({viewport,panel,
  defaults:()=>portraitDefaultLayout,
  apply:()=>paintScene(),
  save:async layout=>{if(!editIdentity)throw new Error("No portrait selected");const saved=await window.spinePetProduct.portraitLayout(editIdentity,layout,editPortraitKey);if(!saved)throw new Error("Portrait layout was not saved");return saved;},
  close:saved=>{if(saved)portraitLayout=saved;editIdentity=null;previousDetailKey="";render();document.querySelector<HTMLElement>('#adjust-portrait')?.focus();},
});
function openPortraitEditor():void {
  if(page!=="detail"||!snapshot?.session.active||!portraitUrl||portraitLoading||portraitLoadedKey!==portraitKey||activationBusy(snapshot)||portraitEditor.active)return;
  editIdentity={...snapshot.session.active.identity};
  editPortraitKey = portraitChoice(editIdentity);
  portraitEditor.open(portraitLayout);syncEditorNavigation();previewLayer.hidden=true;paintScene();
}
function syncEditorNavigation():void {
  for(const selector of ['#navigation button','#back','#home-return'])document.querySelectorAll<HTMLButtonElement>(selector).forEach(b=>b.disabled=portraitEditor.active||snapshot?.app.phase==='EXITING');
  syncPortraitTool();
}
function syncPortraitTool():void {
  const tool=$<HTMLButtonElement>('#adjust-portrait'), active=snapshot?.session.active;
  tool.hidden=page!=='detail'||!active||portraitEditor.active;
  tool.dataset.action=portraitError?'retry-portrait':'adjust-portrait';
  tool.ariaLabel=portraitError?'重试加载立绘':'调整立绘';
  tool.querySelector('.adjust-icon')?.toggleAttribute('hidden',portraitError);
  tool.querySelector('.retry-icon')?.toggleAttribute('hidden',!portraitError);
  tool.disabled=!snapshot||!active||pending||portraitLoading||activationBusy(snapshot)||snapshot.app.phase==='EXITING'||(!portraitError&&(!portraitUrl||portraitLoadedKey!==JSON.stringify([active.identity,portraitChoice(active.identity)])));
}
function updatePortrait(identity: ModelIdentity | null): void {
  const choice = identity ? portraitChoice(identity) : undefined;
  const key = JSON.stringify([identity, choice]);
  if (portraitKey === key) return;
  const request=++portraitRequestRevision;
  portraitKey = key; portraitError = false;
  if (!identity) { portraitUrl = ""; portraitOwner="";portraitLayout={...DEFAULT_PORTRAIT_LAYOUT}; portraitLoadedKey=""; }
  portraitLoading = !!identity;
  if (!identity) return;
  void Promise.all([portraitImages.get(identity,choice),window.spinePetProduct.portraitLayout(identity,undefined,choice)]).then(([image,layout]) => {
    if(portraitKey!==key||request!==portraitRequestRevision)return;
    // Keep the source canvas intact: the frozen scene owns portrait cropping and tone.
    portraitDefaultLayout={...DEFAULT_PORTRAIT_LAYOUT};
    portraitUrl=image.src;portraitOwner=identity.characterId;portraitLayout=layout??{...portraitDefaultLayout};portraitLoadedKey=key;portraitLoading=false;previousDetailKey="";render();
  }).catch(()=>{if(portraitKey===key&&request===portraitRequestRevision){portraitError=true;portraitLoading=false;if(portraitOwner!==identity.characterId){portraitUrl="";portraitLoadedKey="";}previousDetailKey="";render();}});
}
let openingTimer: ReturnType<typeof setTimeout> | undefined;
let previewState = { phase: "empty", message: "" };
const preview = createManagementPreview(previewLayer, { load: identity => window.spinePetProduct.preview(identity), onState: state => { previewState = state; paintPreviewStatus(); } });
const escape = (value: unknown): string => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const translations: Record<string,string> = { "ADD OPERATOR": "添加干员", "CHANGE OPERATOR": "更换干员", "SELECT OPERATOR": "选择干员", "INSTALL OPERATOR": "安装干员", "EXIT TERMINAL": "退出终端", "RETRY": "重试", "VOICE": "语音" };
function button(label: string, action: string, disabled = false, cls = "", id = ""): string {
  return `<button type="button" ${id ? `id="${id}"` : ""} class="${cls}" data-action="${escape(action)}" aria-label="${escape(translations[label] ? `${label} · ${translations[label]}` : label)}" ${disabled ? "disabled" : ""}>${escape(label)}</button>`;
}
const heading = (title: string, description = "", action = "") => `<header class="panel-heading"><div><h1 id="page-title" tabindex="-1">${title}</h1>${description ? `<p>${escape(description)}</p>` : ""}</div>${action}</header>`;
function status(): string {
  const text = localError || (snapshot?.session.error ? managementSessionErrorMessage(snapshot.session.error.code) : "") || (portraitError && page === "detail" ? "立绘加载失败，请重试。桌宠可继续使用。" : snapshot ? sessionLabel(snapshot) : "正在连接终端…");
  return `<p id="operation-status" class="operator-status${localError || snapshot?.session.error ? " error" : ""}" role="status" aria-live="polite" tabindex="-1">${escape(text)}</p>`;
}
function go(next: Page): void { if (portraitEditor.active || page === next) return; history.push(page); page = next; localError = ""; issue = null; render(); document.querySelector<HTMLElement>("#page-title")?.focus(); }
function back(): void { if(portraitEditor.active)return; page = history.pop() ?? "home"; issue = null; localError = ""; render(); document.querySelector<HTMLElement>(page === "home" ? ".detail-hit" : "#page-title")?.focus(); }
async function command(action: () => Promise<{accepted: boolean; reason?: string}>, after?: () => void): Promise<void> {
  if (pending) return;
  pending = true; localError = ""; render();
  try { const result = await action(); if (!result.accepted) localError = snapshot?.session.error && ["prepare-failed","activation-failed","rollback-failed"].includes(result.reason ?? "") ? managementSessionErrorMessage(snapshot.session.error.code) : managementRejectionMessage(result.reason); else after?.(); }
  catch (error) { console.error("[management] operation failed", error);localError = managementErrorMessage(error); }
  finally { pending = false; render(); }
}
function activate(identity: ModelIdentity): void {
  if (!snapshot || activationBusy(snapshot)) return;
  const origin = page;
  void portraitImages.get(identity,portraitChoice(identity)).catch(()=>{});
  void preview.preload(identity).catch(()=>{});
  void command(() => window.spinePetProduct.activate(identity), () => {
    if (page === origin && origin === "operators" && sameIdentity(snapshot?.session.active?.identity, identity)) go("detail");
  });
}
function appearanceOptions(s: ProductSnapshot): string {
  const active = s.session.active;
  if (!active) return "";
  const rows = projectOperators(s).find(g => g.id === active.identity.characterId)?.rows ?? [];
  const info = appearanceProfiles.get(active.identity.characterId);
  if (!info) return rows.map(row => `<option value="model:${escape(row.id)}" ${sameIdentity(row.identity,active.identity)?"selected":""}>${escape(row.skinName === "默认" ? "基础" : row.skinName)}</option>`).join("");
  const selected = portraitChoice(active.identity);
  return info.portraits.map(p => {
    const row = rows.find(r => r.launchable && r.identity && r.skinName === p.skinName);
    return `<option value="${escape(p.key)}" ${p.key === selected ? "selected" : ""} ${row ? "" : "disabled"}>${escape(p.label)}${p.key === selected ? " · 当前" : ""}${row ? "" : " · 未安装"}</option>`;
  }).join("");
}
function renderDetail(s: ProductSnapshot): string {
  const active = s.session.active, meta = operatorMetadata(active?.characterName ?? "");
  const rows = projectOperators(s).flatMap(group => group.rows).filter(row => row.identity?.characterId === active?.identity.characterId && row.launchable && row.validityKind === "valid");
  const empty = !projectOperators(s).some(group => group.rows.some(row => row.launchable));
  return heading("OPERATOR") + `<div class="operator-content">${active ? `<div class="operator-info"><h2>${escape(active.characterName)}<br>${meta.english}</h2>${status()}<div class="outfit-field"><label for="outfit">OUTFIT <span>时装</span></label><select id="outfit" ${pending || activationBusy(s) ? "disabled" : ""}>${appearanceOptions(s)}</select></div></div><figure class="spine-window" style="--operator-accent:${meta.color}"><div class="spine-stage"></div><figcaption id="preview-status" role="status" tabindex="-1"></figcaption></figure>` : `<div class="empty"><h2>NO OPERATOR</h2><p>${empty ? "还没有已安装的干员。添加一位干员后即可开始驻留。" : "当前没有运行中的桌宠。请选择有效的已安装干员。"}</p>${status()}</div>`}</div><div class="bottom">${active ? button("VOICE", "voice", pending || activationBusy(s)) : "<span></span>"}${button(active ? "CHANGE OPERATOR" : empty ? "ADD OPERATOR" : "SELECT OPERATOR", empty ? "add" : "operators", pending || activationBusy(s), "primary", "detail-action")}</div>`;
}
function renderOperators(s: ProductSnapshot): string {
  const groups = projectOperators(s);
  let content = "";
  if (s.catalog.status === "LOADING") content = '<div class="empty"><h2>正在读取本地档案</h2><p role="status">正在扫描已安装的基建模型…</p></div>';
  else if (s.catalog.status === "ERROR") content = `<div class="empty"><h2>目录暂时不可用</h2><p class="error">本地资源扫描失败，请查看系统诊断。</p>${button("SYSTEM · 系统诊断", "system")}</div>`;
  else if (!groups.length) content = `<div class="empty"><h2>YOUR FIRST OPERATOR</h2><p>输入干员名称片段查找，安装基建时装后选择启动。</p>${button("ADD OPERATOR", "add", false, "primary")}</div>`;
  else content = groups.map(group => `<div class="record catalog-record"><div><strong>${escape(group.name)}</strong><p>${group.english}</p>${!group.preferred.launchable ? '<p class="error">资源不完整</p>' : ""}</div>${button(group.active ? "当前使用" : sameIdentity(group.preferred.identity, s.session.target) ? "切换中" : group.preferred.launchable ? "选择" : "查看原因", `select:${group.id}`, group.active || pending || activationBusy(s))}${issue === group.id ? `<div class="row-error" role="status"><p>${escape(group.rows.map(row => row.failureReason).filter(reason => reason !== "—").join("；") || "基建资源不完整，重新查询并安装即可修复。")}</p>${button("查询该干员", `query:${group.id}`, false, "", "catalog-recovery")}</div>` : ""}</div>`).join("");
  return heading("OPERATORS", "", button("ADD OPERATOR", "add", s.app.phase !== "READY")) + `<div class="scroll">${content}</div>${status()}`;
}
function renderAdd(s: ProductSnapshot): string {
  const view = toManagementSearchView(s.search, s.catalog.entries, s.characterInstall, !!s.session.active);
  const result = s.search.phase === "SUCCEEDED" && !searchEditing;
  const help = localError || (searchEditing ? "" : view.message);
  const task = s.characterInstall;
  const installing = ["QUEUED", "DOWNLOADING", "VERIFYING", "COMMITTING"].includes(task.phase);
  const matches = s.search.phase === "MATCHES" && !searchEditing
    ? `<div class="search-matches">${(s.search.candidates ?? []).map((name, index) => `<div class="record catalog-record"><strong>${escape(name)}</strong>${button("查看资源", `choose-search:${index}`, pending || installing)}</div>`).join("")}</div>` : "";
  const rows = result ? view.skins.map(skin => `<div class="record install-record"><strong>${escape(skin.skinName)}</strong><small>${skin.models.length ? skin.models.map(model => `${model.showModelChoice ? escape(model.modelLabel) + " · " : ""}${escape(model.taskLabel || model.installationLabel)}`).join("<br>") : escape(skin.availabilityLabel)}</small></div>`).join("") : "";
  const progress = result && view.install.progressLabel ? `<div class="status-line" role="status" aria-live="polite"><p>${escape(view.install.progressLabel)}</p>${installing ? `<progress aria-label="当前时装资源进度" ${task.phase === "DOWNLOADING" && task.bytesTotal !== null && task.bytesTotal > 0 ? `value="${task.bytesReceived}" max="${task.bytesTotal}"` : ""}></progress>` : ""}</div>` : "";
  const action = !result ? button("返回干员目录", "operators", false, "", "install-action") : view.install.canCancel ? button(task.phase === "COMMITTING" ? "完成当前时装后停止" : "取消安装", "cancel-install", pending, "", "install-action") : view.install.action === "complete" ? button("SELECT OPERATOR", "operators", false, "primary", "install-action") : button(view.install.action === "install" ? "INSTALL OPERATOR" : view.install.actionLabel, "install", pending || view.install.actionDisabled, "primary", "install-action");
  return heading("ADD OPERATOR", result ? `添加干员 · ${view.characterName} / ${view.skins.reduce((sum, skin) => sum + skin.models.length, 0)} 个基建模型` : "添加干员 · 名称关键词查找", result ? button("重新查找", "new-search", installing) : "") + `<form id="search-form" ${result ? "hidden" : ""}><div class="search-row"><input id="query" aria-label="干员名称" maxlength="80" value="${escape(query)}" aria-describedby="search-help" ${installing ? "disabled" : ""}><button id="search-submit" type="submit" aria-label="SEARCH · 查找" ${pending || view.canCancel || installing ? "disabled" : ""}>SEARCH</button>${view.canCancel ? button("取消查询", "cancel-search", pending, "", "search-cancel") : ""}</div><p id="search-help" class="search-help${localError || s.search.error ? " error" : ""}" role="status" ${help ? "" : "hidden"}>${escape(help)}</p></form>${progress}${result && task.voiceStatus ? `<p class="quiet" role="status">${({DOWNLOADING:"角色资源已就绪，正在下载语音",READY:"语音资源已就绪",PARTIAL:"角色已安装，部分语音未下载完成",FAILED:"角色已安装，语音暂未下载完成",CANCELLED:"语音下载已取消，已安装角色仍可使用"})[task.voiceStatus]} ${task.voiceStatus === "DOWNLOADING" ? button("取消语音下载", "cancel-install", pending) : ["PARTIAL","FAILED","CANCELLED"].includes(task.voiceStatus) ? button("重试语音下载", "install", pending) : ""}</p>` : ""}<div class="scroll">${matches}${rows}</div>${result && localError ? status() : ""}<div class="bottom"><p>${result ? view.install.action === "complete" ? "资源已就绪，请选择干员启动。" : "整干员安装，有效项自动跳过。" : ""}</p>${action}</div>`;
}
function renderSystem(s: ProductSnapshot): string {
  return heading("SYSTEM", "系统 · 运行状态与诊断") + `<div class="scroll">${renderVoiceSettings(voiceSnapshot)}<h2>${s.app.phase === "EXITING" ? "正在安全退出" : s.app.phase === "DEGRADED" || s.session.phase === "DEGRADED" || s.catalog.status === "ERROR" ? "需要处理的问题" : "终端运行中"}</h2><dl><div><dt>当前驻留</dt><dd>${sessionLabel(s)}</dd></div><div><dt>本地目录</dt><dd>${s.catalog.status === "ERROR" ? "扫描失败" : s.catalog.status === "LOADING" ? "正在扫描" : `${projectOperators(s).reduce((sum, group) => sum + group.rows.length, 0)} 个基建模型`}</dd></div><div><dt>设置</dt><dd>${{CORRUPT:"设置损坏，已使用安全默认值",MISSING:"首次启动，使用默认设置",LOADING:"正在加载",VALID:"已加载"}[s.app.settingsStatus]}</dd></div></dl>${s.session.error ? `<p class="error">${escape(managementSessionErrorMessage(s.session.error.code))}</p>` : ""}${s.catalog.scanErrors.map(error => `<p class="error">${escape(error)}</p>`).join("")}<p class="quiet">关闭管理窗口后，桌宠与安装任务仍会继续。可通过系统托盘重新打开。</p><details><summary>TECHNICAL DETAILS · 技术详情</summary><pre>${escape(`App: ${s.app.phase}\nSession: ${s.session.phase}\nScheduler: ${s.scheduler}（只读）\nSettings: ${s.app.settingsStatus}\nCatalog: ${s.catalog.status}\nRevision: ${s.revision}\nInstall: ${s.characterInstall.phase}`)}</pre></details>${localError ? status() : ""}</div><div class="bottom"><p>退出终端会停止桌宠及后台任务。</p>${button("EXIT TERMINAL", "exit", pending || s.app.phase === "EXITING", "danger")}</div>`;
}
function render(): void {
  if (!snapshot) { $("#notice").textContent = localError || "正在连接终端…"; return; }
  const graphicsKey=JSON.stringify(snapshot.catalog.entries.map(entry=>[entry.id,entry.validity,entry.launchable]));
  if(graphicsKey!==catalogGraphicsKey){
    catalogGraphicsKey=graphicsKey;preview.invalidate();portraitImages.clear();
    portraitRequestRevision++;portraitKey="";
  }
  syncOperatorNames();
  if(portraitEditor.active) {
    if(!sameIdentity(editIdentity,snapshot.session.active?.identity)||snapshot.app.phase==='EXITING')portraitEditor.cancel();
    else {syncEditorNavigation();paintScene();return;}
  }
  if (renderedPage === "home" && page !== "home") {
    if (openingTimer) clearTimeout(openingTimer);
    viewport.classList.add("opening");
    openingTimer = setTimeout(() => { viewport.classList.remove("opening"); openingTimer = undefined; }, 580);
  } else if (page === "home") {
    if (openingTimer) clearTimeout(openingTimer);
    openingTimer = undefined;
    viewport.classList.remove("opening");
  }
  const active = document.activeElement as HTMLInputElement | null;
  const focusKey = renderedPage === page && active && panel.contains(active) ? (active.dataset.selectFor ? `[data-select-for="${CSS.escape(active.dataset.selectFor)}"]` : active.id ? `#${active.id}` : active.dataset.action ? `[data-action="${CSS.escape(active.dataset.action)}"]` : "") : "";
  const selection = active?.id === "query" ? [active.selectionStart, active.selectionEnd] : null;
  const scroll = panel.querySelector(".scroll")?.scrollTop ?? 0;
  const expandedVoice = [...panel.querySelectorAll<HTMLDetailsElement>("[data-voice-detail][open]")].map(element => element.dataset.voiceDetail);
  viewport.classList.toggle("voice-page", page === "voice");
  viewport.classList.toggle("secondary", page !== "home"); viewport.classList.toggle("operator-page", (page === "detail" || page === "voice")); viewport.classList.toggle("install-page", page === "add" && snapshot.search.phase === "SUCCEEDED" && !searchEditing);
  $("#home-return").hidden = page === "home"; $("#home-actions").hidden = page !== "home"; panel.hidden = page === "home"; $("#back").hidden = page === "home";
  document.querySelectorAll<HTMLButtonElement>("#home-actions button").forEach(b => { b.dataset.go = snapshot!.session.active ? "detail" : projectOperators(snapshot!).length ? "operators" : "add"; b.ariaLabel = snapshot!.session.active ? "查看当前干员详情" : "选择或添加干员"; });
  document.querySelectorAll<HTMLButtonElement>("#navigation button").forEach(b => { b.setAttribute("aria-current", page === b.dataset.go || page === "add" && b.dataset.go === "operators" ? "page" : "false"); b.disabled = snapshot!.app.phase === "EXITING"; });
  const nextDetailKey = detailRenderKey(snapshot) + JSON.stringify([pending, localError,operatorMetadata(snapshot.session.active?.characterName??'').english]);
  if (page === "detail" && (renderedPage !== page || previousDetailKey !== nextDetailKey)) panel.innerHTML = renderDetail(snapshot);
  previousDetailKey = nextDetailKey;
  if (page === "operators") panel.innerHTML = renderOperators(snapshot);
  if (page === "add") panel.innerHTML = renderAdd(snapshot);
  if (page === "system") panel.innerHTML = renderSystem(snapshot);
  if (page === "voice") panel.innerHTML = renderVoicePage(voiceSnapshot, snapshot.session.active?.characterName ?? "暂无驻留干员");
  if (page === "voice") panel.querySelectorAll<HTMLDetailsElement>("[data-voice-detail]").forEach(element => { element.open = expandedVoice.includes(element.dataset.voiceDetail); });
  const wantsPreviewPage = page === "voice" && !document.hidden;
  if (voicePageOpen !== wantsPreviewPage) { voicePageOpen = wantsPreviewPage; void sendVoice({command: "preview-page", active: voicePageOpen}); }
  $("#notice").textContent = snapshot.app.phase === "EXITING" ? "正在停止任务并安全退出…" : page === "home" ? localError || (snapshot.session.error ? managementSessionErrorMessage(snapshot.session.error.code) : "") : "";
  window.refreshThemedSelects?.(); positionPreview(); preview.show(page === "detail" ? snapshot.session.active?.identity ?? null : null); paintPreviewStatus(); paintScene();
  const scrollElement = panel.querySelector(".scroll"); if (scrollElement) scrollElement.scrollTop = renderedPage === page ? scroll : 0;
  if (focusKey) {
    let target = panel.querySelector<HTMLElement>(focusKey);
    if (!target || (target as HTMLButtonElement).disabled || target.closest("[hidden]")) target = panel.querySelector("#search-cancel, #operation-status, #install-action, #page-title");
    target?.focus({preventScroll:true});
    if (target?.id === "query" && selection) (target as HTMLInputElement).setSelectionRange(selection[0] ?? null, selection[1] ?? null);
  }
  renderedPage = page;
  syncEditorNavigation();
}
function positionPreview(): void {
  const stage = panel.querySelector<HTMLElement>(".spine-stage");
  previewLayer.hidden = page !== "detail" || !snapshot?.session.active || !stage;
  if (!stage || previewLayer.hidden) return;
  const r = stage.getBoundingClientRect(), v = viewport.getBoundingClientRect();
  Object.assign(previewLayer.style, { left: `${r.left-v.left}px`, top: `${r.top-v.top}px`, width: `${r.width}px`, height: `${r.height}px` });
}
function paintPreviewStatus(): void {
  const caption = document.querySelector<HTMLElement>("#preview-status"); if (!caption) return;
  caption.classList.toggle("error", previewState.phase === "error");
  const active = snapshot?.session.active;
  const label = active ? appearanceProfiles.get(active.identity.characterId)?.portraits.find(p => p.key === portraitChoice(active.identity))?.label ?? (active.skinName === "默认" ? "基础" : active.skinName) : "";
  caption.textContent = previewState.phase === "ready" ? `当前时装 · ${label}` : previewState.message;
  if (previewState.phase === "error") caption.insertAdjacentHTML("beforeend", button("RETRY", "retry-preview", false, "preview-retry", "preview-retry"));
}
document.addEventListener("input", event => {
  if ((event.target as HTMLElement).id !== "query") return;
  query = (event.target as HTMLInputElement).value;
  searchEditing = true;
  document.querySelector<HTMLElement>(".search-matches")?.setAttribute("hidden", "");
});
document.addEventListener("submit", event => {
  if ((event.target as HTMLElement).id !== "search-form") return; event.preventDefault();
  if (!query.trim()) { localError = "请输入干员名称的部分文字。"; render(); $("#query").focus(); return; }
  searchEditing = false; void command(() => window.spinePetProduct.search(crypto.randomUUID(), query.trim()));
});
document.addEventListener("change", event => {
  if ((event.target as HTMLElement).id !== "outfit" || !snapshot) return;
  const value = (event.target as HTMLSelectElement).value;
  if (value.startsWith("model:")) {
    const row = projectOperators(snapshot).flatMap(group => group.rows).find(row => row.id === value.slice(6));
    if (row?.identity) activate(row.identity); return;
  }
  const active = snapshot.session.active;
  if (!active) return;
  const choice = appearanceProfiles.get(active.identity.characterId)?.portraits.find(p => p.key === value);
  const row = projectOperators(snapshot).find(g => g.id === active.identity.characterId)?.rows.find(r => r.launchable && r.identity && r.skinName === choice?.skinName);
  if (!choice || !row?.identity) return;
  const identity = { ...row.identity };
  void preview.preload(identity).catch(()=>{});
  void command(async () => {
    // Resolve the image first; failed downloads preserve the running model.
    await portraitImages.get(identity, choice.key);
    if (!sameIdentity(snapshot?.session.active?.identity, identity)) {
      const result = await window.spinePetProduct.activate(identity);
      if (!result.accepted) return result;
    }
    await window.spinePetProduct.selectPortrait(identity,choice.key);
    portraitSelections.set(appearanceKey(identity), choice.key);
    previousDetailKey = "";
    return { accepted: true };
  });
});
document.addEventListener("click", event => {
  const b = (event.target as HTMLElement).closest<HTMLButtonElement>("button"); if (!b || b.disabled) return;
  if(b.id==='window-minimize'){void window.spinePetProduct.minimize().catch(()=>{localError='最小化失败，请重试。';render();});return;}
  if (b.id === "window-close") {
    void window.spinePetProduct.closeManagement().catch(() => {
      localError = "关闭管理中心失败，请重试。";
      render();
    });
    return;
  }
  if (b.dataset.go) { go(b.dataset.go as Page); return; }
  const action = b.dataset.action;
  if (action?.startsWith("choose-search:") && snapshot?.search.phase === "MATCHES" && snapshot.search.searchId && !searchEditing) {
    const index = Number(action.slice("choose-search:".length));
    const name = snapshot.search.candidates?.[index], searchId = snapshot.search.searchId;
    if (name) void command(() => window.spinePetProduct.chooseSearchResult(crypto.randomUUID(), searchId, name));
    return;
  }
  if(action==='adjust-portrait'){openPortraitEditor();return;}
  if(action==='retry-portrait'){
    if(portraitLoading)return;
    portraitImages.clear();portraitKey="";portraitError=false;portraitLoading=true;localError="";previousDetailKey="";
    if(snapshot?.session.active)nameRequests.delete(appearanceKey(snapshot.session.active.identity));
    render();return;
  }
  if (action && ["operators", "add", "system", "voice"].includes(action)) { go(action as Page); return; }
  if (action?.startsWith("select:") && snapshot) {
    const group = projectOperators(snapshot).find(group => group.id === action.slice(7)); if (!group) return;
    if (!group.preferred.launchable || !group.preferred.identity) { issue = group.id; render(); $("#catalog-recovery").focus(); }
    else activate(group.preferred.identity);
  }
  if (action?.startsWith("query:") && snapshot) { query = projectOperators(snapshot).find(group => group.id === action.slice(6))?.name ?? ""; searchEditing = true; go("add"); $("#query").focus(); }
  if (action === "new-search") { searchEditing = true; localError = ""; render(); $("#query").focus(); }
  if (action === "install" && snapshot) { const id = snapshot.search.searchId; if (id) void command(() => window.spinePetProduct.installCharacter(crypto.randomUUID(), id)); }
  if (action === "cancel-install" && snapshot?.characterInstall.jobId) { const id = snapshot.characterInstall.jobId; void command(() => window.spinePetProduct.cancelInstall(id)); }
  if (action === "cancel-search" && snapshot?.search.requestId) { const id = snapshot.search.requestId; void command(() => window.spinePetProduct.cancelSearch(id)); }
  if (action === "retry-preview") { $("#preview-status").focus(); preview.retry(); }
  if (action === "exit") void command(() => window.spinePetProduct.requestExit());
});
$("#back").onclick = back;
$("#home-return").onclick = () => { if(portraitEditor.active)return;history = []; page = "home"; render(); $(".detail-hit").focus(); };
function rightClickBack(event: MouseEvent): void {
  event.preventDefault();
  if (page === "home" || portraitEditor.active || snapshot?.app.phase === "EXITING") return;
  back();
}
document.addEventListener("contextmenu", rightClickBack);
document.addEventListener("keydown", event => { if (event.key === "Escape" && page !== "home") back(); });
new ResizeObserver(positionPreview).observe(viewport);
new ResizeObserver(syncDragBackground).observe(viewport);
window.addEventListener("resize", positionPreview);
frame.tabIndex = -1;
let homeIdentityKey="";
function paintHomeIdentity(doc: Document, name: string, label: string): void {
  const width = Math.min(1280, doc.defaultView!.innerWidth, doc.defaultView!.innerHeight * 16 / 9), scale = width / 1280;
  const key=JSON.stringify([name,label,width]);if(homeIdentityKey===key)return;homeIdentityKey=key;
  const chinese = doc.querySelector<SVGTextElement>("[data-identity-above]");
  const english = [...doc.querySelectorAll<SVGTextElement>("text")].find(t => t.getAttribute("x") === "109" && t.getAttribute("y") === "317.5");
  if (!chinese || !english) return;
  const leading = (width < 1100 ? 30 : 32) / scale, maxWidth = 250;
  function wrap(node: SVGTextElement, value: string): string[] {
    const lines: string[] = []; let line = "";
    const measure = (text: string) => { node.textContent = text; return node.getComputedTextLength(); };
    for (const word of value.trim().split(/\s+/)) {
      if (measure(word) > maxWidth) {
        if (line) { lines.push(line); line = ""; }
        for (const character of word) { if (line && measure(line + character) > maxWidth) { lines.push(line); line = ""; } line += character; }
      } else if (line && measure(line + " " + word) > maxWidth) { lines.push(line); line = word; }
      else line += (line ? " " : "") + word;
    }
    if (line) lines.push(line); return lines;
  }
  const chineseLines = wrap(chinese, name), englishLines = wrap(english, label);
  if(!englishLines.length)englishLines.push('');
  chinese.setAttribute("aria-label", name); english.setAttribute("aria-label", label);
  function write(node: SVGTextElement, lines: string[], bottom: number): void {
    node.textContent = "";
    lines.forEach((line, index) => { const span = doc.createElementNS("http://www.w3.org/2000/svg", "tspan"); span.setAttribute("x", "109"); span.setAttribute("y", String(bottom - (lines.length - 1 - index) * leading)); span.textContent = line; node.append(span); });
  }
  write(chinese, chineseLines, 317.5 - englishLines.length * leading); write(english, englishLines, 317.5);
}
function paintScene(): void {
  const doc = sceneDocument; if (!doc || !snapshot) return;
  const secondary = page !== "home", active = snapshot.session.active, meta = operatorMetadata(active?.characterName ?? "");
  updatePortrait(active?.identity ?? null);
  doc.querySelector<SVGElement>("#rail-carriage")!.style.transform = secondary ? "translateX(-300px)" : "translateX(0)";
  doc.querySelector<SVGElement>(".details")!.style.visibility = secondary ? "hidden" : "visible";
  for (const t of doc.querySelectorAll<SVGTextElement>("text")) {
    if (t.textContent === "ELITE 0 PORTRAIT" || t.dataset.portraitLabel) {
      t.dataset.portraitLabel = "true";
      t.textContent = active && portraitChoice(active.identity) === "elite2" ? "ELITE II PORTRAIT" : "OPERATOR PORTRAIT";
    }
    if (t.getAttribute("x") === "109") {
      t.style.visibility = secondary ? "hidden" : "visible";
      const y = t.getAttribute("y");
      if (t.dataset.typeRole === "body" && y === "435") t.textContent = active ? "VIEW DETAILS" : projectOperators(snapshot).length ? "SELECT OPERATOR" : "ADD OPERATOR";
      if (y === "349" || t.dataset.homeStatus) { t.dataset.homeStatus = "true"; t.setAttribute("y", "349"); t.textContent = homePhase(snapshot); }
    }
    if (t.getAttribute("x") === "530" && (t.getAttribute("y") === "584.5" || t.dataset.nameplate)) { t.dataset.nameplate = "true"; t.textContent = ""; t.style.display = "none"; }
    if (t.getAttribute("x") === "750" && t.getAttribute("y") === "584.5" || t.dataset.typeRole === "archive-number") t.textContent = active ? meta.code : "—";
  }
  paintHomeIdentity(doc, active?.characterName ?? "暂无驻留干员", active ? meta.english : "NO OPERATOR");
  const layout=portraitEditor.layout??portraitLayout;
  const baselinePortrait = active?.characterName === "缪尔赛思" && active.skinName === "默认" && portraitChoice(active.identity) !== "elite2" && !portraitEditor.active && layout.scale===1 && layout.x===0 && layout.y===0;
  const canvas = doc.querySelector<HTMLElement>("#portrait-canvas")!;
  const staticLayer = doc.querySelector<SVGElement>(".static-portrait")!;
  const portrait = staticLayer.querySelector<SVGImageElement>("image:not([data-portrait-outgoing])")!;
  if (portraitUrl && portrait.getAttribute("href") !== portraitUrl) {
    portraitAnimation?.cancel();
    staticLayer.querySelector('[data-portrait-outgoing]')?.remove();
    const animate=portrait.hasAttribute('data-loaded-portrait')&&!portraitEditor.active&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(animate){
      const previous=portrait.cloneNode(false) as SVGImageElement;
      previous.setAttribute('data-portrait-outgoing','');staticLayer.insertBefore(previous,portrait);
      const fade=previous.animate([{opacity:1},{opacity:0}],{duration:220,easing:'ease-out'});
      void fade.finished.then(()=>previous.remove(),()=>previous.remove());
    }
    portrait.setAttribute("href", portraitUrl);portrait.setAttribute('data-loaded-portrait','');
    if(animate)portraitAnimation=portrait.animate([{opacity:0},{opacity:1}],{duration:220,easing:'ease-out'});
  }
  portrait.setAttribute("transform",`translate(${640+layout.x*226} ${341.6+layout.y*387.2}) scale(${layout.scale}) translate(-640 -341.6)`);
  syncPortraitTool();
  // Muelsyse's approved local breathing mesh stays byte-for-byte in the scene.
  // Other assets use that same image slot, clip, tone and shadow beneath the glass.
  canvas.style.opacity = baselinePortrait ? "1" : "0";
  staticLayer.style.visibility = baselinePortrait ? "" : "visible";
  staticLayer.style.opacity = baselinePortrait || portraitUrl ? ".99" : "0";
  const fallback = doc.querySelector<SVGTextElement>("#portrait-fallback")!;
  fallback.textContent = active ? portraitError ? "PORTRAIT UNAVAILABLE" : "LOADING PORTRAIT" : "NO OPERATOR"; fallback.style.opacity = baselinePortrait || portraitUrl ? "0" : "1"; fallback.setAttribute("aria-hidden", String(baselinePortrait || !!portraitUrl));
}
function initializeScene(): void {
  const doc = frame.contentDocument;
  // The iframe can expose the cassette before the remaining SVG has been parsed.
  // Wait for a complete document before publishing it to snapshot rendering.
  if (!doc || doc.readyState === "loading" || !doc.querySelector("#rail-carriage") || doc === sceneDocument) return;
  sceneDocument = doc;
  homeIdentityKey="";
  // Paint the exact same wall beneath the native drag hit area, with no separate title-bar color.
  const wall=doc.querySelector('#wall')?.outerHTML, daylight=doc.querySelector('#exp-daylight')?.outerHTML;
  if(wall&&daylight){
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs>${wall}${daylight}</defs><rect width="1280" height="720" fill="url(#wall)"/><rect width="1280" height="720" fill="url(#exp-daylight)"/></svg>`;
    dragWallImage=`url("data:image/svg+xml,${encodeURIComponent(svg)}")`;syncDragBackground();
  }
  // Scene SVG titles were prototype inspection labels and produce native hover tooltips.
  doc.querySelectorAll('svg title').forEach(node=>node.remove());
  doc.querySelectorAll('[title]').forEach(node=>node.removeAttribute('title'));
  const style = doc.createElement("style");
  style.textContent = 'main{padding:0;height:100vh}.toolbar{display:none!important}.preview{width:100%!important}#rail-carriage{cursor:default;transition:transform 560ms cubic-bezier(.16,1,.3,1)}#primary-menu{visibility:hidden}#portrait-canvas,.static-portrait,#portrait-fallback{transition:opacity 360ms cubic-bezier(.22,1,.36,1)}@media(prefers-reduced-motion:reduce){#rail-carriage,#portrait-canvas,.static-portrait,#portrait-fallback{transition:none}}'; doc.head.append(style);
  const fallback = doc.createElementNS("http://www.w3.org/2000/svg", "text"); fallback.id = "portrait-fallback"; fallback.setAttribute("x", "640"); fallback.setAttribute("y", "370"); fallback.setAttribute("text-anchor", "middle"); fallback.setAttribute("font-size", "12"); fallback.setAttribute("fill", "#50564c"); doc.querySelector("#rail-carriage")!.append(fallback);
  doc.querySelector("#scene")?.classList.remove("test-a"); doc.querySelectorAll<HTMLElement>("button,a").forEach(el => { el.tabIndex = -1; });
  doc.addEventListener("keydown", event => { if (event.key === "Escape" && page !== "home") back(); });
  doc.addEventListener("contextmenu", rightClickBack);
  doc.defaultView?.addEventListener("resize", paintScene); void doc.fonts.ready.then(paintScene); paintScene();
}
frame.addEventListener("load", initializeScene); initializeScene();
let unsubscribe: (() => void) | undefined;
let disposed = false;
void connectRevisionedSnapshots(window.spinePetProduct, next => { if (!snapshot) query = next.search.query; snapshot = next; render(); }).then(stop => { if (disposed) stop(); else unsubscribe = stop; }).catch(error => { localError = `终端连接失败：${String(error)}`; render(); });
window.addEventListener("beforeunload", () => { disposed = true; unsubscribe?.(); preview.dispose();portraitImages.clear();portraitEditor.dispose(); });
render();

async function sendVoice(command: VoiceCommand): Promise<void> {
  try { voiceSnapshot = await window.spinePetProduct.voice(command); if (!disposed) render(); }
  catch { localError = command.command === "preferences" ? "设置未保存，请重试。" : "语音操作未完成，请重试。"; if (!disposed) render(); }
}
const unsubscribeVoice = window.spinePetProduct.onVoice(next => { voiceSnapshot = next; if (page === "voice" || page === "system") render(); });
void sendVoice({command: "snapshot"});
document.addEventListener("click", event => {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-voice-play],[data-voice-command],[data-voice-resume]");
  if (!target || target.disabled) return;
  if (target.dataset.voiceResume) void sendVoice({command:"locale",locale:target.dataset.voiceResume});
  else if (target.dataset.voicePlay) {
    if (!voiceSnapshot?.settings.enabled || voiceSnapshot.settings.volume === 0) { go("system"); return; }
    void sendVoice({command:"preview",clipId:target.dataset.voicePlay});
  } else if (target.dataset.voiceCommand === "download") void sendVoice({command:"download"});
  else if (target.dataset.voiceCommand === "cancel") void sendVoice({command:"cancel"});
  else if (target.dataset.voiceCommand === "stop") void sendVoice({command:"stop"});
});
document.addEventListener("input", event => {
  const input = event.target as HTMLInputElement;
  if (input.id === "voice-volume") { const output=document.querySelector("#voice-volume-value"); if(output)output.textContent=input.value+"%"; }
});
document.addEventListener("change", event => {
  const input = event.target as HTMLInputElement;
  if(input.id === "voice-enabled") void sendVoice({command:"preferences",patch:{enabled:input.checked}});
  if(input.id === "voice-auto-chat") void sendVoice({command:"preferences",patch:{autoChatEnabled:input.checked}});
  if(input.id === "voice-volume") void sendVoice({command:"preferences",patch:{volume:Number(input.value)/100}});
  if(input.id === "voice-default-locale") void sendVoice({command:"preferences",patch:{defaultLocale:input.value}});
  if(input.id === "voice-locale" && input.value) void sendVoice({command:"locale",locale:input.value});
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { voicePageOpen=false; void sendVoice({command:"preview-page",active:false}); }
  else if(page === "voice") { voicePageOpen=true; void sendVoice({command:"preview-page",active:true}); }
});
window.addEventListener("beforeunload",()=>{unsubscribeVoice();});
