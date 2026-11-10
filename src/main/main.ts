import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  protocol,
  screen,
  Tray,
} from "electron";
import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_ICON_PATH } from "./app-icons.js";
import { assetFileResponse } from "./asset-protocol.js";
import { loadLocalCharacterPackage, localManifestPath } from "./local-package.js";
import { assertPrtsUrl } from "./prts.js";
import { downloadCharacter, selectModel } from "./package-manager.js";
import {
  PrtsCharacterResolver,
  type PrtsCharacterPageLoader,
} from "./prts-character-resolver.js";
import { inspectAndExerciseRuntime, type RuntimeDiagnostics } from "./runtime-validator.js";
import { validateManifestFile } from "./validator.js";
import {
  advanceHorizontalPosition,
  initialDesktopPosition,
  DESKTOP_WINDOW_GEOMETRY,
  desktopWindowOptions,
  expandedContentBounds,
  translateBoundsWithContentMove,
  type ViewportOverflow,
} from "./desktop-window.js";
import { BEHAVIOR_CONFIG, type MoveDirection } from "./fsm.js";
import { schedulerQueryFromEnvironment } from "./scheduler-mode.js";
import { parseStartupOptions } from "./cli.js";
import { DEFAULT_USER_SCALE, PRODUCTION_SCALE } from "./pose-ground.js";
import {
  calculateEffectiveScale,
  effectiveMoveSpeed,
  groundInset,
  normalWindowGeometry,
  type UserScale,
} from "./scale-model.js";
import {
  CommittedUserScale,
  type ScaleChangeAccepted,
  type ScaleChangeRequest,
  type ScaleChangeResult,
  type ScaleStateSnapshot,
} from "./desktop-scale.js";
import {
  containsInteractionPoint,
  MousePassthroughController,
  screenPointToContent,
  type InteractionBounds,
  type Point,
} from "./desktop-interaction.js";
import type { CharacterManifest, ModelKind, ResolvedCharacter } from "./types.js";
import {
  desktopContextMenuTemplate,
  type DesktopSkinMenuItem,
} from "./desktop-menu.js";
import {
  DESKTOP_DRAG_THRESHOLD,
  DesktopWindowDragController,
  dragContentBounds,
  type DesktopDragSnapshot,
} from "./desktop-drag.js";
import {
  loadActivityAreaMode,
  loadDesktopPosition,
  restoreDesktopPosition,
  saveActivityAreaMode,
  saveDesktopPlacement,
  saveDesktopPosition,
} from "./desktop-position-store.js";
import {
  advanceActivityAreaPosition,
  ActivityAreaPreference,
  DesktopActivityAreaSession,
  type ActivityAreaMode,
} from "./desktop-activity-area.js";
import { modelIdentityFromManifest } from "./model-descriptor.js";
import { DesktopSession, SingleDesktopSessionGuard } from "./desktop-session.js";
import {
  DesktopModelSwitchTransaction,
  sameModelIdentity,
  type ModelSwitchRequest,
} from "./desktop-switch.js";
import {
  DisturbanceState,
  type DisturbanceSnapshot,
} from "./disturbance-policy.js";
import { DesktopFullscreenOwner } from "./desktop-fullscreen-owner.js";
import {
  DesktopPresenceController,
  DesktopVisibilityState,
} from "./desktop-presence.js";
import {
  DesktopTrayController,
  type DesktopTrayHandle,
} from "./desktop-tray.js";
import {
  DesktopExitController,
  type DesktopExitSession,
} from "./desktop-exit.js";
import { DesktopHostLifecycle } from "./desktop-host-lifecycle.js";
import {
  ProductionDesktopSessionFactory,
  type ProductionDesktopSessionRuntime,
} from "./production-desktop-session-factory.js";
import { recoverSpecialSession as runSpecialSessionRecovery } from "./desktop-special-session-recovery.js";
import {
  DesktopSpecialWindowTransaction,
  type SpecialWindowTransactionSnapshot as SpecialWindowSnapshot,
} from "./desktop-special-window-transaction.js";
import { DesktopWindowTransactionGuard } from "./desktop-window-transaction.js";
import { startProductMode } from "./product/product-entry.js";
import type { DesktopVoiceEvent } from "./voice/product-voice.js";
import { claimProductSingleInstance } from "./product/product-single-instance.js";
import { createAcceptanceDownloadFetch } from "./product/acceptance-download-proxy.js";
import type { ProductDesktopMenuController } from "./product/product-desktop-menu.js";
import type { PreparedDesktopModel } from "./prepared-desktop-model.js";

const projectRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
let activeAssetRoot = "";
let assetProtocolInstalled = false;
const desktopSessionGuard = new SingleDesktopSessionGuard();

protocol.registerSchemesAsPrivileged([
  {
    scheme: "spine-asset",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function cliArgs(): string[] {
  const marker = process.argv.findIndex((arg) => /dist[\\/]main[\\/]main\.js$/i.test(arg));
  return marker >= 0 ? process.argv.slice(marker + 1) : process.argv.slice(1);
}

const startupOptions = parseStartupOptions(cliArgs(), app.isPackaged);
if (app.isPackaged) {
  app.setPath("userData", app.commandLine.getSwitchValue("user-data-dir")
    || join(app.getPath("appData"), "rhodes-island-operator-residence-terminal"));
  app.setAppUserModelId("local.spinepet.rhodes-island-terminal");
}
if (startupOptions.command.startsWith("verify-installed")) {
  app.setPath("userData", join(projectRoot, ".cache", `installed-audit-${Date.now()}`));
}
const desktopHostLifecycle = new DesktopHostLifecycle({
  owner: startupOptions.command === "product" ? "TRAY" : "EXPLICIT",
  hasOpenWindows: () => BrowserWindow.getAllWindows().length > 0,
  quit: () => app.quit(),
});
const productSingleInstanceAcquired = startupOptions.command !== "product"
  || claimProductSingleInstance({
    requestSingleInstanceLock: () => app.requestSingleInstanceLock(),
    quit: () => app.quit(),
  });

const loadPrtsCharacterPage: PrtsCharacterPageLoader = async (sourcePage, signal) => {
  signal?.throwIfAborted();
  assertPrtsUrl(sourcePage);
  const probe = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  let redirectError: Error | undefined;
  const onRedirect = (event: Electron.Event, url: string) => {
    try {
      assertPrtsUrl(url);
    } catch (error) {
      event.preventDefault();
      redirectError = error instanceof Error ? error : new Error(String(error));
      probe.webContents.stop();
    }
  };
  const onAbort = () => probe.webContents.stop();
  probe.webContents.on("will-redirect", onRedirect);
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    await probe.loadURL(sourcePage);
    if (redirectError) throw redirectError;
    signal?.throwIfAborted();
    const finalUrl = probe.webContents.getURL();
    assertPrtsUrl(finalUrl);
    const html = await probe.webContents.executeJavaScript("document.documentElement.outerHTML", true);
    signal?.throwIfAborted();
    return { html: String(html), finalUrl };
  } catch (error) {
    if (redirectError) throw redirectError;
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    probe.webContents.removeListener("will-redirect", onRedirect);
    probe.destroy();
  }
};

const cliCharacterResolver = new PrtsCharacterResolver({
  assetsRoot: join(projectRoot, "assets", "characters"),
  loadPage: loadPrtsCharacterPage,
});

async function discover(name: string): Promise<ResolvedCharacter> {
  const resolved = await cliCharacterResolver.resolve(name);
  console.log(`[resolve] PRTS 角色页: ${resolved.sourcePage}`);
  console.log(`[resolve] ${resolved.name} -> ${resolved.id}`);
  for (const skin of resolved.skins) {
    console.log(`[resolve] skin ${skin.name} (${skin.id})`);
    for (const model of skin.models) {
      console.log(`  - ${model.modelType}: ${model.assetPath}`);
    }
  }
  return resolved;
}

async function prepare(name: string, skin?: string, modelType?: ModelKind) {
  const assetsRoot = join(projectRoot, "assets", "characters");
  const resolved = await discover(name);
  const result = await downloadCharacter(resolved, assetsRoot, skin, modelType);
  console.log(`[download] ${result.manifest.files.map((file) => file.file).join(", ")}`);
  console.log(`[cache] ${result.cacheHits}/${result.manifest.files.length} files reused`);
  console.log(`[validate] ${result.manifest.validation.status}; Spine ${result.manifest.spineVersion ?? "unknown"}`);
  console.log(`[model] ${result.model.skinName}/${result.model.modelType}; ${result.model.assetPath}`);
  console.log(`[capabilities] ${Object.entries(result.model.capabilities)
    .map(([name, capability]) => `${name}=${capability.status}`)
    .join(", ")}`);
  console.log(`[manifest] ${result.manifestPath}`);
  return result;
}

async function loadDebugPackage(name: string, skin?: string, modelType?: ModelKind) {
  const manifestPath = localManifestPath(
    join(projectRoot, "assets", "characters"),
    name,
    skin,
    modelType,
  );
  const localPackage = await loadLocalCharacterPackage(manifestPath);
  const diagnostics = await inspectAndExerciseRuntime(
    localPackage.manifest,
    localPackage.modelDir,
  );
  printDiagnostics(localPackage.manifest.characterName, diagnostics);
  installAssetProtocol(localPackage.modelDir);
  return { ...localPackage, diagnostics };
}

function installAssetProtocol(modelDir: string): void {
  activeAssetRoot = resolve(modelDir);
  if (assetProtocolInstalled) return;
  protocol.handle("spine-asset", (request) => {
    const url = new URL(request.url);
    if (url.hostname !== "model") return new Response("Not found", { status: 404 });
    let requestedPath: string;
    try {
      requestedPath = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    } catch {
      return new Response("Bad path", { status: 400 });
    }
    const target = resolve(activeAssetRoot, requestedPath);
    const fromRoot = relative(activeAssetRoot, target);
    if (!fromRoot || fromRoot.startsWith("..") || isAbsolute(fromRoot)) {
      return new Response("Forbidden", { status: 403 });
    }
    return assetFileResponse(target);
  });
  assetProtocolInstalled = true;
}

function printDiagnostics(characterName: string, diagnostics: RuntimeDiagnostics): void {
  console.log(`[runtime] ${diagnostics.runtime}`);
  console.log(`[skeleton] ${characterName} / ${diagnostics.skeleton} / Spine ${diagnostics.spineVersion}`);
  console.log(`[textures] ${diagnostics.texturePages.join(", ")}`);
  console.log(`[skins] ${diagnostics.skins.join(", ")}`);
  console.log(`[animations] ${diagnostics.animations.length}`);
  for (const animation of diagnostics.animations) {
    console.log(`  - ${animation.name}: ${animation.duration.toFixed(3)}s (${animation.timelines} timelines)`);
  }
  console.log(`[features] attachments=${JSON.stringify(diagnostics.attachments)}; weightedMeshes=${diagnostics.weightedMeshes}; IK=${diagnostics.ikConstraints}; transform=${diagnostics.transformConstraints}; path=${diagnostics.pathConstraints}`);
  console.log(`[warnings] ${diagnostics.warnings.length ? diagnostics.warnings.join("; ") : "none"}`);
}

async function openDebugPlayer(
  name: string,
  verifyOnly: boolean,
  skin?: string,
  modelType?: ModelKind,
): Promise<void> {
  const localPackage = await loadDebugPackage(name, skin, modelType);
  const win = new BrowserWindow({
    width: 1120,
    icon: APP_ICON_PATH,
    height: 760,
    show: false,
    backgroundColor: "#15181d",
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
    },
  });
  const renderer = join(projectRoot, "dist", "renderer", "debug.html");
  await win.loadFile(renderer, {
    query: {
      assetBase: "spine-asset://model/",
      mode: "debug",
    },
  });
  const rendererDiagnostics = await win.webContents.executeJavaScript(
    "window.spineDebugReady",
    true,
  ) as RuntimeDiagnostics;
  console.log(`[renderer] WebGL loaded ${rendererDiagnostics.animations.length} animations`);

  if (!verifyOnly) {
    desktopHostLifecycle.setOwner("WINDOW");
    win.show();
    return;
  }

  const verification = await win.webContents.executeJavaScript(
    "window.spineDebug.verifyAllAnimations()",
    true,
  ) as { animations: string[]; frames: number; runtimeErrors: string[] };
  if (verification.runtimeErrors.length) {
    throw new Error(`renderer runtime errors:\n${verification.runtimeErrors.join("\n")}`);
  }
  await win.webContents.executeJavaScript(
    "new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
    true,
  );
  const outputDir = join(projectRoot, ".cache");
  await mkdir(outputDir, { recursive: true });
  const screenshotPath = join(outputDir, "amiya-debug-smoke.png");
  await writeFile(screenshotPath, (await win.capturePage()).toPNG());
  console.log(`[verify-player] ${verification.animations.length} animations / ${verification.frames} rendered frames / 0 runtime errors`);
  console.log(`[verify-player] screenshot: ${screenshotPath}`);
  win.destroy();
  app.quit();
}

interface DesktopDiagnostics {
  characterName: string;
  skin: string;
  modelType: string;
  animation: string;
  animations: string[];
  spineVersion: string;
  webgl: true;
  contextAlpha: boolean;
  premultipliedAlpha: boolean;
  devicePixelRatio: number;
  rendererResolution: number;
  logicalSize: { width: number; height: number };
  pixelSize: { width: number; height: number };
  relaxLocalBounds: InteractionBounds;
  renderBounds: InteractionBounds;
  windowBounds: InteractionBounds;
  interactionBounds: InteractionBounds;
  productionScale: number;
  modelFitScale: number;
  userScale: number;
  effectiveScale: number;
  groundY: number;
  relaxBottom: number;
  sitBottom: number;
  groundDelta: number;
  sitPoseOffsetY: number;
  safePadding: number;
  transparentSurfaces: boolean;
  runtimeErrors: string[];
}

interface DesktopBehaviorVerification {
  initialState: string;
  moveState: string;
  moveAnimation: string;
  interactFromMoveState: string;
  interactAnimation: string;
  interactLoop: boolean;
  inactivityAfterClickMs: number;
  autoMovePlacementAfterClick: string;
  repeatClick: {
    state: string;
    sameTrackEntry: boolean;
    sameCompletionListener: boolean;
    animationRevisionPreserved: boolean;
    timelinePreserved: boolean;
    completionTransitionCount: number;
  };
  sitState: string;
  sitAnimation: string;
  sitLoop: boolean;
  sitLoopedState: string;
  sitTrackEntryPreserved: boolean;
  sitCompletionListenerAttached: boolean;
  sitDecisionDeadlinePreserved: boolean;
  sitScheduledExitState: string;
  sitScheduledExitAnimation: string;
  relaxBeforeSitBottom: number;
  sitStartBottom: number;
  sitEndBottom: number;
  sitTransitionBottomMin: number;
  sitTransitionBottomMax: number;
  relaxAfterSitBottom: number;
  relaxTransitionBottomMin: number;
  relaxTransitionBottomMax: number;
  initialScaleY: number;
  sitScaleY: number;
  sitWakeState: string;
  sitInactivityAfterClickMs: number;
  sitPostWakeAutomaticEvent: string | null;
  sleepState: string;
  sleepAnimation: string;
  sleepLoop: boolean;
  sleepWakeState: string;
  sleepInactivityAfterClickMs: number;
  sleepPostWakeAutomaticEvent: string | null;
  sleepWakeScalePreserved: boolean;
  sleepWakeAnchorPreserved: boolean;
  committedDrag: {
    interactStateDuring: string;
    interactAnimationDuring: string;
    interactCompletionState: string;
    interactCompletionKeptDrag: boolean;
    interactStateAfter: string;
    sitStateDuring: string;
    sitAnimationDuring: string;
    sitStateAfter: string;
    sitAnimationAfter: string;
    sleepStateDuring: string;
    sleepAnimationDuring: string;
    sleepStateAfter: string;
    sleepAnimationAfter: string;
  };
  specialAvailable: boolean;
  specialUserScale: UserScale | null;
  specialScaleChangeRejected: boolean | null;
  specialSchedulerEvent: string | null;
  specialState: string | null;
  specialAnimation: string | null;
  specialLoop: boolean | null;
  specialDuration: number | null;
  specialProtectedState: string | null;
  specialInactivityAfterClickMs: number | null;
  specialDragAllowed: boolean | null;
  specialCompletedState: string | null;
  specialWindowCycles: Array<{
    overflow: ViewportOverflow;
    renderBounds: InteractionBounds;
    expanded: boolean;
    normalContentBounds: InteractionBounds;
    expandedContentBounds: InteractionBounds;
    restoredContentBounds: InteractionBounds;
    normalWindowBounds: InteractionBounds;
    expandedWindowBounds: InteractionBounds;
    restoredWindowBounds: InteractionBounds;
    expandedLogicalSize: { width: number; height: number };
    restoredLogicalSize: { width: number; height: number };
    expandedPixelSize: { width: number; height: number };
    restoredPixelSize: { width: number; height: number };
    normalDesktopAnchor: Point;
    expandedDesktopAnchor: Point;
    restoredDesktopAnchor: Point;
    scaleBefore: number;
    scaleDuring: number;
    scaleAfter: number;
    interactionBoundsBefore: InteractionBounds;
    interactionBoundsDuring: InteractionBounds;
    interactionBoundsAfter: InteractionBounds;
  }>;
  completedState: string;
  completedAnimation: string;
  animationScaleChecks: Array<{
    state: string;
    animation: string;
    effectiveScale: number;
    displayScale: number;
    animationRevisionPreserved: boolean;
  }>;
  interactionBounds: {
    initial: InteractionBounds;
    move: InteractionBounds;
    sit: InteractionBounds;
    sleep: InteractionBounds;
    special: InteractionBounds | null;
  };
  runtimeErrors: string[];
}

interface InteractionSnapshot {
  state: string;
  animation: string;
  loop: boolean;
  bounds: InteractionBounds;
}

interface BehaviorPlacementSnapshot extends InteractionSnapshot {
  placement: string;
}

interface DesktopDragVerification {
  stateBefore: string;
  stateAfter: string;
  stateAfterCooldownProbe: string;
  animationAfter: string;
  interactionBoundsBefore: InteractionBounds;
  interactionBoundsAfter: InteractionBounds;
  userScaleBefore: UserScale;
  userScaleAfter: UserScale;
  displayScaleBefore: number;
  displayScaleAfter: number;
  localAnchorBefore: Point;
  localAnchorAfter: Point;
  facingBefore: MoveDirection;
  facingAfter: MoveDirection;
  runtimeErrors: string[];
}

interface UserScaleSnapshot {
  previousUserScale: UserScale;
  userScale: UserScale;
  effectiveScale: number;
  displayScale: number;
  state: string;
  animation: string;
  animationRevisionBefore: number;
  animationRevisionAfter: number;
  normalContentBounds: InteractionBounds;
  logicalSize: { width: number; height: number };
  pixelSize: { width: number; height: number };
  desktopAnchorBefore: Point;
  desktopAnchorAfter: Point;
  interactionBoundsBefore: InteractionBounds;
  interactionBoundsAfter: InteractionBounds;
  sitPoseOffsetY: number;
}

interface UserScaleVerification {
  sequence: UserScaleSnapshot[];
  runtimeErrors: string[];
}

interface ScaleTransitionSnapshot {
  userScale: UserScale;
  effectiveScale: number;
  displayScale: number;
  state: string;
  animationRevision: number;
  animationSamples: number[];
  logicalSize: { width: number; height: number };
}

interface Stage3TransactionVerification {
  fault: string;
  specialBlockedWhileScalePending: boolean;
  finalScaleBeforeSpecial: UserScale;
  specialStarted: boolean;
  specialScale: number | null;
  completedState: string;
  transactionState: string;
  runtimeErrors: string[];
}

interface DesktopMousePassthrough {
  readonly ignoringMouse: boolean;
  readonly interactionBounds: InteractionBounds | undefined;
  readonly relaxInteractionBounds: InteractionBounds | undefined;
  setDragging(dragging: boolean): void;
  setPresenceHidden(hidden: boolean): void;
  refresh(): void;
  dispose(): void;
}

interface DesktopSpecialWindowController {
  readonly expanded: boolean;
  readonly normalPosition: Point;
  trackContentMove(previous: Electron.Rectangle, current: Electron.Rectangle): void;
  dispose(): void;
}

interface DesktopScaleController {
  readonly userScale: UserScale;
  dispose(): void;
}

type Stage3AcceptanceFault =
  | "scale-delay"
  | "expand-before"
  | "expand-after"
  | "restore-before"
  | "restore-after"
  | "restore-fail-all";

class Stage3AcceptanceFaultPlan {
  #consumed = false;

  constructor(readonly fault: Stage3AcceptanceFault) {}

  consume(fault: Stage3AcceptanceFault): boolean {
    if (this.#consumed || this.fault !== fault) return false;
    this.#consumed = true;
    return true;
  }

  rejectRestoreBeforeMutation(): boolean {
    return this.fault === "restore-fail-all" || this.consume("restore-before");
  }
}

interface DesktopDisturbanceController {
  snapshot(): DisturbanceSnapshot;
  setManualDnd(enabled: boolean): void;
  whenFullscreenSettled(): Promise<DisturbanceSnapshot>;
  dispose(): void;
}

interface DesktopMovementController {
  stop(): void;
  dispose(): void;
}

interface DesktopDragController {
  readonly dragging: boolean;
  dispose(): void;
}

function boundsInsideWindow(bounds: InteractionBounds, windowBounds: InteractionBounds): boolean {
  return bounds.width > 0
    && bounds.height > 0
    && bounds.x >= windowBounds.x - 1
    && bounds.y >= windowBounds.y - 1
    && bounds.x + bounds.width <= windowBounds.x + windowBounds.width + 1
    && bounds.y + bounds.height <= windowBounds.y + windowBounds.height + 1;
}

function sameBounds(left: InteractionBounds, right: InteractionBounds, tolerance = 0.01): boolean {
  return Math.abs(left.x - right.x) <= tolerance
    && Math.abs(left.y - right.y) <= tolerance
    && Math.abs(left.width - right.width) <= tolerance
    && Math.abs(left.height - right.height) <= tolerance;
}

function samePoint(left: Point, right: Point, tolerance = 0.01): boolean {
  return Math.abs(left.x - right.x) <= tolerance
    && Math.abs(left.y - right.y) <= tolerance;
}

function installDesktopMousePassthrough(win: BrowserWindow): DesktopMousePassthrough {
  const controller = new MousePassthroughController((ignore, forward) => {
    if (win.isDestroyed()) return;
    if (ignore) win.setIgnoreMouseEvents(true, { forward });
    else win.setIgnoreMouseEvents(false);
  });
  let interactionBounds: InteractionBounds | undefined;
  let relaxInteractionBounds: InteractionBounds | undefined;
  let pointerScreenPosition: Point | undefined;

  const refresh = (): void => {
    if (!interactionBounds || !pointerScreenPosition || win.isDestroyed()) {
      controller.setInteractive(false);
      return;
    }
    const contentBounds = win.getContentBounds();
    controller.setInteractive(containsInteractionPoint(
      interactionBounds,
      screenPointToContent(pointerScreenPosition, contentBounds),
    ));
  };
  const onInteractionBounds = (event: Electron.IpcMainEvent, value: unknown): void => {
    if (event.sender !== win.webContents || !isInteractionBounds(value)) return;
    interactionBounds = value;
    refresh();
  };
  const onRelaxInteractionBounds = (event: Electron.IpcMainEvent, value: unknown): void => {
    if (event.sender !== win.webContents || !isInteractionBounds(value)) return;
    relaxInteractionBounds = value;
  };
  const onPointer = (event: Electron.IpcMainEvent, value: unknown): void => {
    if (event.sender !== win.webContents || !isPoint(value)) return;
    const contentBounds = win.getContentBounds();
    pointerScreenPosition = {
      x: contentBounds.x + value.x,
      y: contentBounds.y + value.y,
    };
    refresh();
  };
  const onPointerCleared = (event: Electron.IpcMainEvent): void => {
    if (event.sender !== win.webContents) return;
    pointerScreenPosition = undefined;
    refresh();
  };
  ipcMain.on("desktop:set-interaction-bounds", onInteractionBounds);
  ipcMain.on("desktop:set-relax-interaction-bounds", onRelaxInteractionBounds);
  ipcMain.on("desktop:update-pointer", onPointer);
  ipcMain.on("desktop:clear-pointer", onPointerCleared);

  return {
    get ignoringMouse() {
      return controller.ignoringMouse;
    },
    get interactionBounds() {
      return interactionBounds ? { ...interactionBounds } : undefined;
    },
    get relaxInteractionBounds() {
      return relaxInteractionBounds ? { ...relaxInteractionBounds } : undefined;
    },
    setDragging: (dragging) => controller.setDragging(dragging),
    setPresenceHidden: (hidden) => {
      if (hidden) {
        pointerScreenPosition = undefined;
        controller.setInteractive(false);
      }
      controller.setSuppressed(hidden);
      if (!hidden) refresh();
    },
    refresh,
    dispose: () => {
      ipcMain.removeListener("desktop:set-interaction-bounds", onInteractionBounds);
      ipcMain.removeListener("desktop:set-relax-interaction-bounds", onRelaxInteractionBounds);
      ipcMain.removeListener("desktop:update-pointer", onPointer);
      ipcMain.removeListener("desktop:clear-pointer", onPointerCleared);
    },
  };
}

function installDesktopPresence(
  win: BrowserWindow,
  mousePassthrough: DesktopMousePassthrough,
  visibility: DesktopVisibilityState,
): DesktopPresenceController {
  return new DesktopPresenceController({
    isDestroyed: () => win.isDestroyed(),
    hide: () => win.hide(),
    show: () => win.show(),
    showInactive: () => win.showInactive(),
    setAlwaysOnTop: (enabled) => win.setAlwaysOnTop(enabled),
    setBackgroundThrottling: (allowed) => {
      if (!win.isDestroyed()) win.webContents.setBackgroundThrottling(allowed);
    },
  }, visibility, {
    onVisibilityChange: (visible) => mousePassthrough.setPresenceHidden(!visible),
  });
}

function createDesktopTrayHandle(): DesktopTrayHandle {
  const tray = new Tray(APP_ICON_PATH);
  return {
    setToolTip: (tooltip) => tray.setToolTip(tooltip),
    setMenu: (items) => tray.setContextMenu(Menu.buildFromTemplate(items.map((item) => {
      if (item.type === "separator") return { type: "separator" as const };
      return {
        ...(item.label === undefined ? {} : { label: item.label }),
        ...(item.enabled === undefined ? {} : { enabled: item.enabled }),
        ...(item.click === undefined ? {} : { click: () => item.click?.() }),
      };
    }))),
    destroy: () => tray.destroy(),
  };
}

function isPoint(value: unknown): value is Point {
  if (!value || typeof value !== "object") return false;
  const point = value as Partial<Point>;
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function isInteractionBounds(value: unknown): value is InteractionBounds {
  if (!isPoint(value)) return false;
  const bounds = value as Partial<InteractionBounds>;
  return Number.isFinite(bounds.width)
    && Number.isFinite(bounds.height)
    && (bounds.width ?? 0) > 0
    && (bounds.height ?? 0) > 0;
}

function installDesktopSpecialWindow(
  win: BrowserWindow,
  transactions: DesktopWindowTransactionGuard,
  onWindowChanged?: () => void,
  faultPlan?: Stage3AcceptanceFaultPlan,
  onSessionRecoveryRequired?: (request: { transactionId: number; errors: string[] }) => void,
): DesktopSpecialWindowController {
  const transaction = new DesktopSpecialWindowTransaction(
    win,
    transactions,
    onWindowChanged,
  );
  ipcMain.handle("desktop:expand-special-window", (event, value: unknown) => {
    if (event.sender !== win.webContents
      || !value
      || typeof value !== "object"
      || !("transactionId" in value)
      || !("overflow" in value)
      || !Number.isSafeInteger(value.transactionId)
      || !isViewportOverflow(value.overflow)) {
      throw new Error("Invalid Special window expansion request");
    }
    if (faultPlan?.consume("expand-before")) {
      throw new Error("Stage 3 injected expand IPC failure before window mutation");
    }
    const result = transaction.expand(value.transactionId as number, value.overflow);
    if (faultPlan?.consume("expand-after")) {
      throw new Error("Stage 3 injected expand IPC failure after window mutation");
    }
    return result;
  });

  ipcMain.handle("desktop:restore-special-window", (event, value: unknown) => {
    if (event.sender !== win.webContents
      || !value
      || typeof value !== "object"
      || !("transactionId" in value)
      || !Number.isSafeInteger(value.transactionId)) {
      throw new Error("Invalid Special window restore request");
    }
    if (faultPlan?.rejectRestoreBeforeMutation()) {
      throw new Error(faultPlan.fault === "restore-fail-all"
        ? "Stage 3 injected continuous restore IPC failure before window mutation"
        : "Stage 3 injected restore IPC failure before window mutation");
    }
    const result = transaction.restore(value.transactionId as number);
    if (faultPlan?.consume("restore-after")) {
      throw new Error("Stage 3 injected restore IPC failure after window mutation");
    }
    return result;
  });
  ipcMain.handle("desktop:recover-special-window", (event, value: unknown) => {
    if (event.sender !== win.webContents
      || !value
      || typeof value !== "object"
      || !("transactionId" in value)
      || !Number.isSafeInteger(value.transactionId)) {
      throw new Error("Invalid Special window terminal recovery request");
    }
    return transaction.recover(value.transactionId as number);
  });
  let recoveryScheduled = false;
  let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
  ipcMain.handle("desktop:request-special-session-recovery", (event, value: unknown) => {
    if (event.sender !== win.webContents
      || !value
      || typeof value !== "object"
      || !("transactionId" in value)
      || !("errors" in value)
      || !Number.isSafeInteger(value.transactionId)
      || !Array.isArray(value.errors)
      || !value.errors.every((error) => typeof error === "string")) {
      throw new Error("Invalid Special Session recovery request");
    }
    const transactionId = value.transactionId as number;
    if (!transaction.owns(transactionId)) {
      throw new Error(`Special Session recovery rejected for stale transaction ${transactionId}`);
    }
    if (!onSessionRecoveryRequired) {
      throw new Error("Special Session recovery is unavailable for this desktop session");
    }
    if (recoveryScheduled) return { scheduled: false };
    recoveryScheduled = true;
    recoveryTimer = setTimeout(() => {
      recoveryTimer = undefined;
      if (!win.isDestroyed()) {
        onSessionRecoveryRequired({
          transactionId,
          errors: [...value.errors as string[]],
        });
      }
    }, 0);
    return { scheduled: true };
  });

  return {
    get expanded() {
      return transaction.expanded;
    },
    get normalPosition() {
      return transaction.normalPosition;
    },
    trackContentMove: (previous, current) => transaction.trackContentMove(previous, current),
    dispose: () => {
      ipcMain.removeHandler("desktop:expand-special-window");
      ipcMain.removeHandler("desktop:restore-special-window");
      ipcMain.removeHandler("desktop:recover-special-window");
      ipcMain.removeHandler("desktop:request-special-session-recovery");
      if (recoveryTimer !== undefined) clearTimeout(recoveryTimer);
      transaction.dispose();
    },
  };
}

function installDesktopScale(
  win: BrowserWindow,
  transactions: DesktopWindowTransactionGuard,
  owner = new CommittedUserScale(),
  faultPlan?: Stage3AcceptanceFaultPlan,
): DesktopScaleController {
  ipcMain.handle("desktop:set-user-scale", async (event, value: unknown) => {
    if (event.sender !== win.webContents) throw new Error("Invalid desktop scale request");
    if (!value
      || typeof value !== "object"
      || !("userScale" in value)
      || !("transactionId" in value)
      || !Number.isSafeInteger(value.transactionId)) {
      throw new Error("Invalid desktop scale request payload");
    }
    const transactionId = value.transactionId as number;
    const transaction = transactions.beginScale(transactionId);
    if (!transaction.accepted) {
      return {
        accepted: false,
        previousUserScale: owner.current,
        committedUserScale: owner.current,
        reason: transaction.reason,
      } satisfies ScaleChangeResult;
    }
    let decision;
    try {
      decision = owner.request(value as ScaleChangeRequest, true);
    } catch (error) {
      transactions.completeScale(transactionId);
      throw error;
    }
    const nextUserScale = decision.committedUserScale;
    const previousUserScale = decision.previousUserScale;
    const previousContentBounds = win.getContentBounds();
    if (nextUserScale === previousUserScale) {
      const result = {
        accepted: true,
        transactionId,
        previousUserScale,
        committedUserScale: owner.current,
        previousContentBounds: { ...previousContentBounds },
        contentBounds: { ...previousContentBounds },
        desktopAnchor: {
          x: previousContentBounds.x + previousContentBounds.width / 2,
          y: previousContentBounds.y + previousContentBounds.height - groundInset(owner.current),
        },
      } satisfies ScaleChangeAccepted;
      if (faultPlan?.consume("scale-delay")) {
        await new Promise<void>((resolve) => setTimeout(resolve, 150));
      }
      return result;
    }

    const desktopAnchor = {
      x: previousContentBounds.x + previousContentBounds.width / 2,
      y: previousContentBounds.y
        + previousContentBounds.height
        - groundInset(previousUserScale),
    };
    const result = {
      accepted: true,
      transactionId,
      previousUserScale,
      committedUserScale: owner.current,
      previousContentBounds: { ...previousContentBounds },
      contentBounds: { ...previousContentBounds },
      desktopAnchor,
    } satisfies ScaleChangeAccepted;
    if (faultPlan?.consume("scale-delay")) {
      await new Promise<void>((resolve) => setTimeout(resolve, 150));
    }
    return result;
  });
  ipcMain.handle("desktop:complete-user-scale", (event, value: unknown) => {
    if (event.sender !== win.webContents
      || !value
      || typeof value !== "object"
      || !("transactionId" in value)
      || !Number.isSafeInteger(value.transactionId)) {
      throw new Error("Invalid desktop scale completion request");
    }
    return { completed: transactions.completeScale(value.transactionId as number) };
  });
  ipcMain.handle("desktop:get-user-scale", (event): ScaleStateSnapshot => {
    if (event.sender !== win.webContents) throw new Error("Invalid desktop scale state request");
    return owner.snapshot();
  });

  return {
    get userScale() {
      return owner.current;
    },
    dispose: () => {
      ipcMain.removeHandler("desktop:set-user-scale");
      ipcMain.removeHandler("desktop:complete-user-scale");
      ipcMain.removeHandler("desktop:get-user-scale");
    },
  };
}

function installDesktopContextMenu(
  win: BrowserWindow,
  getUserScale: () => UserScale,
  getActivityAreaMode: () => ActivityAreaMode,
  disturbance: DesktopDisturbanceController,
  options: {
    getSwitchAllowed?: () => Promise<boolean>;
    getSkins?: () => DesktopSkinMenuItem[];
    onChangeCharacter?: () => void;
    onSelectActivityAreaMode?: (mode: ActivityAreaMode) => void;
    onExit?: () => void;
    getVoice?: () => ReturnType<ProductDesktopMenuController["voiceControls"]>;
  } = {},
): () => void {
  const onShowContextMenu = async (event: Electron.IpcMainEvent): Promise<void> => {
    if (event.sender !== win.webContents) return;
    const switchAllowed = await options.getSwitchAllowed?.() ?? true;
    if (win.isDestroyed()) return;
    const menu = Menu.buildFromTemplate(desktopContextMenuTemplate(
      {
        currentScale: getUserScale(),
        voice: options.getVoice?.(),
        currentActivityAreaMode: getActivityAreaMode(),
        manualDnd: disturbance.snapshot().manualDnd,
        switchAllowed,
        skins: options.getSkins?.() ?? [],
        onChangeCharacter: options.onChangeCharacter ?? (() => undefined),
        onSelectScale: (userScale) => {
        if (!win.isDestroyed()) win.webContents.send("desktop:user-scale-selected", userScale);
        },
        onSelectActivityAreaMode: options.onSelectActivityAreaMode ?? (() => undefined),
        onToggleManualDnd: (enabled) => disturbance.setManualDnd(enabled),
        onExit: options.onExit ?? (() => app.quit()),
      },
    ));
    win.webContents.send("desktop:context-menu-visibility", true);
    menu.popup({
      window: win,
      callback: () => {
        if (!win.isDestroyed()) {
          win.webContents.send("desktop:context-menu-visibility", false);
        }
      },
    });
  };
  ipcMain.on("desktop:show-context-menu", onShowContextMenu);
  return () => ipcMain.removeListener("desktop:show-context-menu", onShowContextMenu);
}

function installDesktopDisturbance(
  win: BrowserWindow,
  owner: DesktopFullscreenOwner,
): DesktopDisturbanceController {
  const debug = process.env.SPINEPET_DEBUG_TIMING === "1";
  const unsubscribe = owner.subscribe((snapshot, previousMode) => {
    if (debug) {
      console.log(`[DND] manual=${snapshot.manualDnd ? "on" : "off"} fullscreen=${snapshot.autoFullscreenDnd ? "on" : "off"} effective=${snapshot.effectiveMode}`);
    }
    if (snapshot.effectiveMode !== previousMode && !win.isDestroyed()) {
      win.webContents.send("desktop:disturbance-mode-changed", snapshot.effectiveMode);
    }
  });
  ipcMain.handle("desktop:get-disturbance-state", (event): DisturbanceSnapshot => {
    if (event.sender !== win.webContents) throw new Error("Invalid disturbance state request");
    return owner.snapshot();
  });
  return {
    snapshot: () => owner.snapshot(),
    setManualDnd: (enabled) => owner.setManualDnd(enabled),
    whenFullscreenSettled: () => owner.whenFullscreenSettled(),
    dispose: () => {
      unsubscribe();
      ipcMain.removeHandler("desktop:get-disturbance-state");
    },
  };
}

function createDesktopFullscreenOwner(
  state: DisturbanceState,
  visibility: DesktopVisibilityState,
): DesktopFullscreenOwner {
  const debug = process.env.SPINEPET_DEBUG_TIMING === "1";
  return new DesktopFullscreenOwner(state, visibility, {
    onError: (error) => {
      if (debug) console.warn(`[DND] fullscreen detector: ${error.message}`);
    },
    onStateChange: (detectorState) => {
      if (debug) console.log(`[DND] fullscreen detector state=${detectorState}`);
    },
    onHelperStarted: (pid) => {
      if (debug) {
        console.log(
          `[DND] fullscreen helper started pid=${pid ?? "unknown"} ownerPid=${process.pid}`,
        );
      }
    },
  });
}

function installDesktopBehaviorTimeline(win: BrowserWindow): () => void {
  const onTimeline = (event: Electron.IpcMainEvent, entry: unknown): void => {
    if (event.sender !== win.webContents || typeof entry !== "string") return;
    if (!/^\[behavior-timeline\] \d{2}:\d{2} (Relax|Move|Interact|Sit|Sleep|Special)$/.test(entry)) return;
    console.log(entry);
  };
  const onDisturbanceDebug = (event: Electron.IpcMainEvent, entry: unknown): void => {
    if (process.env.SPINEPET_DEBUG_TIMING !== "1"
      || event.sender !== win.webContents
      || typeof entry !== "string"
      || !entry.startsWith("[DND] ")) return;
    console.log(entry);
  };
  ipcMain.on("desktop:behavior-timeline", onTimeline);
  ipcMain.on("desktop:disturbance-debug", onDisturbanceDebug);
  return () => {
    ipcMain.removeListener("desktop:behavior-timeline", onTimeline);
    ipcMain.removeListener("desktop:disturbance-debug", onDisturbanceDebug);
  };
}

function isViewportOverflow(value: unknown): value is ViewportOverflow {
  if (!value || typeof value !== "object") return false;
  const overflow = value as Partial<ViewportOverflow>;
  return [overflow.left, overflow.right, overflow.top, overflow.bottom].every((amount) =>
    Number.isInteger(amount) && (amount ?? -1) >= 0 && (amount ?? Infinity) <= 8_192);
}

function installDesktopMovement(
  win: BrowserWindow,
  getUserScale: () => UserScale,
  getInteractionBounds: () => InteractionBounds | undefined,
  getActivityArea: () => DesktopActivityAreaSession | undefined,
  getRelaxInteractionBounds?: () => InteractionBounds | undefined,
  onWindowMoved?: () => void,
  sessionRevision?: number,
): DesktopMovementController {
  let direction: MoveDirection | 0 = 0;
  let exactX = win.getContentBounds().x;
  let lastTick = performance.now();

  const stop = (notifyRenderer: boolean): void => {
    direction = 0;
    if (notifyRenderer && !win.isDestroyed()) win.webContents.send("desktop:movement-ended");
  };

  const onMovement = (event: Electron.IpcMainEvent, requestedDirection: unknown): void => {
    if (event.sender !== win.webContents) return;
    if (requestedDirection !== -1 && requestedDirection !== 0 && requestedDirection !== 1) return;
    direction = requestedDirection;
    exactX = win.getContentBounds().x;
    lastTick = performance.now();
  };
  ipcMain.on("desktop:set-movement", onMovement);
  if (process.env.SPINEPET_DEBUG_TIMING === "1") {
    console.log(`[desktop-session:${sessionRevision ?? "verify"}] ipc register desktop:request-auto-move window=${win.id}`);
  }
  ipcMain.handle("desktop:request-auto-move", (event, preferredDirection: unknown) => {
    if (process.env.SPINEPET_DEBUG_TIMING === "1") {
      console.log(`[desktop-session:${sessionRevision ?? "verify"}] ipc request desktop:request-auto-move window=${win.id}`);
    }
    if (event.sender !== win.webContents || (preferredDirection !== -1 && preferredDirection !== 1)) {
      throw new Error("Invalid autonomous movement request");
    }
    const activityArea = getActivityArea();
    if (!activityArea || activityArea.mode === "FREE") return preferredDirection;
    const relaxBounds = getRelaxInteractionBounds?.();
    if (relaxBounds) activityArea.updateRelaxInteractionBounds(relaxBounds);
    const contentBounds = win.getContentBounds();
    const displayWorkArea = screen.getPrimaryDisplay().workArea;
    return activityArea.planAutonomousMove({
      currentX: contentBounds.x,
      preferredDirection,
      workArea: {
        x: displayWorkArea.x + 2,
        y: displayWorkArea.y + 2,
        width: Math.max(0, displayWorkArea.width - 4),
        height: Math.max(0, displayWorkArea.height - 4),
      },
    }).direction;
  });

  const timer = setInterval(() => {
    const now = performance.now();
    const deltaSeconds = Math.min(0.1, Math.max(0, now - lastTick) / 1_000);
    lastTick = now;
    if (!direction || win.isDestroyed()) return;
    const contentBounds = win.getContentBounds();
    if (Math.abs(contentBounds.x - Math.round(exactX)) > 1) exactX = contentBounds.x;
    const displayWorkArea = screen.getPrimaryDisplay().workArea;
    const workArea = {
      x: displayWorkArea.x + 2,
      y: displayWorkArea.y + 2,
      width: Math.max(0, displayWorkArea.width - 4),
      height: Math.max(0, displayWorkArea.height - 4),
    };
    const speed = effectiveMoveSpeed(BEHAVIOR_CONFIG.moveSpeedPixelsPerSecond, getUserScale());
    const activityArea = getActivityArea();
    const relaxBounds = getRelaxInteractionBounds?.();
    if (activityArea && relaxBounds) activityArea.updateRelaxInteractionBounds(relaxBounds);
    const step = activityArea && activityArea.mode === "NEARBY"
      ? advanceActivityAreaPosition(
        exactX,
        activityArea.planAutonomousMove({
          currentX: exactX,
          preferredDirection: direction,
          workArea,
        }).range,
        direction,
        speed,
        deltaSeconds,
      )
      : advanceHorizontalPosition(
        exactX,
        contentBounds.width,
        workArea,
        direction,
        speed,
        deltaSeconds,
        getInteractionBounds(),
      );
    exactX = step.x;
    const x = Math.round(exactX);
    const y = contentBounds.y;
    if (x !== contentBounds.x) {
      win.setContentBounds({
        x,
        y,
        width: contentBounds.width,
        height: contentBounds.height,
      }, false);
      onWindowMoved?.();
    }
    if (step.reachedBoundary) stop(true);
  }, 16);

  return {
    stop: () => stop(false),
    dispose: () => {
      clearInterval(timer);
      ipcMain.removeListener("desktop:set-movement", onMovement);
      ipcMain.removeHandler("desktop:request-auto-move");
      if (process.env.SPINEPET_DEBUG_TIMING === "1") {
        console.log(`[desktop-session:${sessionRevision ?? "verify"}] ipc remove desktop:request-auto-move window=${win.id}`);
      }
    },
  };
}

function installDesktopDrag(
  win: BrowserWindow,
  specialWindow: DesktopSpecialWindowController,
  movement: DesktopMovementController,
  mousePassthrough: DesktopMousePassthrough,
  savePosition?: (position: Point) => Promise<void>,
): DesktopDragController {
  const placementArea = (): Electron.Rectangle => {
    const workArea = screen.getPrimaryDisplay().workArea;
    return {
      x: workArea.x + 2,
      y: workArea.y + 2,
      width: Math.max(0, workArea.width - 4),
      height: Math.max(0, workArea.height - 4),
    };
  };
  const controller = new DesktopWindowDragController(
    win,
    placementArea,
    (previous, current) => {
      specialWindow.trackContentMove(previous, current);
      mousePassthrough.refresh();
    },
  );
  const onPrepare = (event: Electron.IpcMainInvokeEvent, value: unknown): boolean => {
    if (event.sender !== win.webContents || !isDragPrepareRequest(value)) {
      return false;
    }
    controller.prepare(value.point, value.interactionBounds);
    return true;
  };
  const onStart = (event: Electron.IpcMainInvokeEvent, value: unknown): DesktopDragSnapshot => {
    if (event.sender !== win.webContents || !isPoint(value)) {
      throw new Error("Desktop drag is unavailable");
    }
    movement.stop();
    mousePassthrough.setDragging(true);
    try {
      return controller.start(value);
    } catch (error) {
      mousePassthrough.setDragging(false);
      mousePassthrough.refresh();
      throw error;
    }
  };
  const onUpdate = (event: Electron.IpcMainInvokeEvent, value: unknown): DesktopDragSnapshot => {
    if (event.sender !== win.webContents || !isPoint(value) || !controller.dragging) {
      throw new Error("Invalid desktop drag update request");
    }
    return controller.update(value);
  };
  const onEnd = async (
    event: Electron.IpcMainInvokeEvent,
    value: unknown,
  ): Promise<DesktopDragSnapshot> => {
    if (event.sender !== win.webContents || !isPoint(value)) {
      throw new Error("Invalid desktop drag end request");
    }
    if (controller.dragging) controller.update(value);
    const result = controller.end();
    mousePassthrough.setDragging(false);
    mousePassthrough.refresh();
    if (savePosition) {
      try {
        await savePosition(specialWindow.normalPosition);
      } catch (error) {
        console.error(`[desktop] failed to save position: ${String(error)}`);
      }
    }
    return result;
  };
  const onCancel = (event: Electron.IpcMainInvokeEvent): DesktopDragSnapshot => {
    if (event.sender !== win.webContents) throw new Error("Invalid desktop drag cancel request");
    controller.cancel();
    mousePassthrough.setDragging(false);
    mousePassthrough.refresh();
    return { ...win.getContentBounds(), dragging: false };
  };

  ipcMain.handle("desktop:prepare-drag", onPrepare);
  ipcMain.handle("desktop:start-drag", onStart);
  ipcMain.handle("desktop:update-drag", onUpdate);
  ipcMain.handle("desktop:end-drag", onEnd);
  ipcMain.handle("desktop:cancel-drag", onCancel);
  return {
    get dragging() {
      return controller.dragging;
    },
    dispose: () => {
      controller.cancel();
      mousePassthrough.setDragging(false);
      ipcMain.removeHandler("desktop:prepare-drag");
      ipcMain.removeHandler("desktop:start-drag");
      ipcMain.removeHandler("desktop:update-drag");
      ipcMain.removeHandler("desktop:end-drag");
      ipcMain.removeHandler("desktop:cancel-drag");
    },
  };
}

function isDragPrepareRequest(value: unknown): value is {
  point: Point;
  interactionBounds: InteractionBounds;
} {
  if (!value || typeof value !== "object") return false;
  const request = value as { point?: unknown; interactionBounds?: unknown };
  return isPoint(request.point) && isInteractionBounds(request.interactionBounds);
}

type ActiveDesktopRuntime = ProductionDesktopSessionRuntime<PreparedDesktopModel, BrowserWindow>;

interface ProductDesktopBootstrap {
  start(services: {
    factory: Pick<ProductionDesktopSessionFactory<PreparedDesktopModel, BrowserWindow>, "create">;
    requestDesktopExit(): Promise<void>;
    setSessionExitStop(stop: () => void): void;
    setExitRequest(request: () => void): void;
    setRecoveryRequest(request: () => Promise<{ accepted: boolean; reason?: string }>): void;
    setDesktopMenu(controller: ProductDesktopMenuController): void;
    setVoiceEvents(listener: (event: DesktopVoiceEvent) => void): void;
    setVoicePlayback(active: boolean): Promise<void>;
  }): Promise<void>;
}

interface RendererSwitchPreparation {
  accepted: boolean;
  reason?: "drag-active" | "interact-active" | "special-active";
}

function switchRequestFromManifest(manifest: CharacterManifest): ModelSwitchRequest {
  return {
    ...modelIdentityFromManifest(manifest),
    characterName: manifest.characterName,
    skinName: manifest.skin,
    modelType: manifest.modelType,
  };
}

function switchRequestFromResolved(
  resolved: ResolvedCharacter,
  requestedSkin?: string,
): ModelSwitchRequest {
  const model = selectModel(resolved, requestedSkin);
  return {
    characterId: model.characterId,
    skinId: model.skinId,
    modelId: model.id,
    characterName: model.characterName,
    skinName: model.skinName,
    modelType: model.modelType,
  };
}

async function loadPreparedDesktopModel(
  name: string,
  skin?: string,
  modelType?: ModelKind,
): Promise<PreparedDesktopModel> {
  const manifestPath = localManifestPath(
    join(projectRoot, "assets", "characters"),
    name,
    skin,
    modelType,
  );
  const localPackage = await loadLocalCharacterPackage(manifestPath);
  const diagnostics = await inspectAndExerciseRuntime(
    localPackage.manifest,
    localPackage.modelDir,
  );
  printDiagnostics(localPackage.manifest.characterName, diagnostics);
  return {
    request: switchRequestFromManifest(localPackage.manifest),
    localPackage,
    diagnostics,
  };
}

async function promptForCharacterName(parent: BrowserWindow): Promise<string | undefined> {
  if (parent.isDestroyed()) return undefined;
  const promptWindow = new BrowserWindow({
    parent,
    icon: APP_ICON_PATH,
    modal: true,
    width: 390,
    height: 190,
    show: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    title: "更换角色",
    backgroundColor: "#f5f5f5",
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  const html = `<!doctype html><meta charset="utf-8"><title>更换角色</title>
    <style>body{font:14px system-ui;margin:24px;background:#f5f5f5;color:#202124}label{display:block;margin-bottom:8px}input{box-sizing:border-box;width:100%;padding:8px;border:1px solid #aaa;border-radius:4px}footer{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}button{padding:6px 18px}</style>
    <form id="form"><label for="name">输入 PRTS 角色中文名</label><input id="name" autofocus placeholder="例如：塑心、阿米娅(医疗)、缄默德克萨斯"><footer><button id="cancel" type="button">取消</button><button type="submit">切换</button></footer></form>`;
  await promptWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  const closed = new Promise<null>((resolveClosed) => promptWindow.once("closed", () => resolveClosed(null)));
  const entered = promptWindow.webContents.executeJavaScript(`new Promise((resolve) => {
    const form = document.getElementById('form');
    const input = document.getElementById('name');
    document.getElementById('cancel').addEventListener('click', () => resolve(null), { once: true });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      resolve(input.value.trim() || null);
    }, { once: true });
  })`, true).catch(() => null) as Promise<string | null>;
  promptWindow.show();
  const result = await Promise.race([entered, closed]);
  if (!promptWindow.isDestroyed()) promptWindow.destroy();
  return typeof result === "string" && result ? result : undefined;
}

async function showSwitchMessage(
  parent: BrowserWindow | undefined,
  title: string,
  message: string,
): Promise<void> {
  const options = { type: "warning" as const, title, message, buttons: ["确定"] };
  if (parent && !parent.isDestroyed()) await dialog.showMessageBox(parent, options);
  else await dialog.showMessageBox(options);
}

async function openSwitchableDesktopPreview(
  name: string,
  skin?: string,
  modelType?: ModelKind,
  verificationSequence?: string,
  productBootstrap?: ProductDesktopBootstrap,
): Promise<void> {
  const scaleOwner = new CommittedUserScale();
  const disturbanceState = new DisturbanceState();
  const visibilityState = new DesktopVisibilityState();
  const fullscreenOwner = createDesktopFullscreenOwner(disturbanceState, visibilityState);
  app.once("will-quit", () => fullscreenOwner.stop());
  fullscreenOwner.start();
  const catalogs = new Map<string, ResolvedCharacter>();
  const assetsRoot = join(projectRoot, "assets", "characters");
  const positionFile = join(app.getPath("userData"), "desktop-positions.json");
  const activityAreaPreference = new ActivityAreaPreference(
    verificationSequence ? "FREE" : await loadActivityAreaMode(positionFile),
  );
  let transaction: DesktopModelSwitchTransaction<PreparedDesktopModel>;
  let pendingExitSession: DesktopExitSession | undefined;
  let trayController: DesktopTrayController | undefined;
  let productExitRequest: (() => void) | undefined;
  let productSessionExitStop: (() => void) | undefined;
  let productRecoveryRequest: (() => Promise<{ accepted: boolean; reason?: string }>) | undefined;
  let productDesktopMenu: ProductDesktopMenuController | undefined;
  let productVoiceEvents: ((event: DesktopVoiceEvent) => void) | undefined;
  let activeVoiceWindow: BrowserWindow | undefined;
  const exitController = new DesktopExitController({
    stopSessionRebuild: () => {
      transaction?.stop();
      productSessionExitStop?.();
      fullscreenOwner.stop();
    },
    stopListeners: () => { desktopHostLifecycle.beginExit(); },
    getActiveSession: () => transaction?.current ?? pendingExitSession,
    getPendingSession: () => {
      const active = transaction?.current;
      return pendingExitSession && pendingExitSession !== active
        ? pendingExitSession
        : undefined;
    },
    destroyTray: () => trayController?.dispose(),
    quit: () => app.quit(),
    reportError: (error) => console.error("[desktop] exit cleanup failed", error),
  });
  if (!verificationSequence && !productBootstrap) {
    trayController = new DesktopTrayController(
      visibilityState,
      createDesktopTrayHandle,
      () => exitController.requestExit(),
    );
    trayController.start();
    app.once("will-quit", () => trayController?.dispose());
  }

  const prepareSwitch = async (
    request: ModelSwitchRequest,
    signal: AbortSignal,
  ): Promise<PreparedDesktopModel> => {
    signal.throwIfAborted();
    const resolved = catalogs.get(request.characterId);
    if (!resolved) throw new Error(`缺少角色 ${request.characterName} 的已解析 PRTS metadata`);
    const result = await downloadCharacter(
      resolved,
      assetsRoot,
      request.skinId,
      request.modelType,
      { signal },
    );
    signal.throwIfAborted();
    const identity = modelIdentityFromManifest(result.manifest);
    if (!sameModelIdentity(identity, request)) {
      throw new Error(`准备结果 identity 与切换请求不一致: ${JSON.stringify(identity)}`);
    }
    const localPackage = await loadLocalCharacterPackage(result.manifestPath, signal);
    const diagnostics = await inspectAndExerciseRuntime(
      localPackage.manifest,
      localPackage.modelDir,
      signal,
    );
    signal.throwIfAborted();
    if (diagnostics.warnings.length) {
      console.warn(`[switch] runtime warnings: ${diagnostics.warnings.join("; ")}`);
    }
    return { request, localPackage, diagnostics };
  };

  const reportResult = async (
    result: Awaited<ReturnType<DesktopModelSwitchTransaction<PreparedDesktopModel>["switch"]>>,
  ): Promise<void> => {
    if (result.switched) {
      const current = transaction.current.prepared.request;
      console.log(`[switch] committed ${current.characterName} / ${current.skinName} / ${current.modelType}`);
      return;
    }
    if (result.reason === "exiting" || exitController.exiting) return;
    const activeWindow = (transaction.current as ActiveDesktopRuntime).window;
    const messages = {
      busy: "另一个角色切换仍在进行中。",
      "drag-active": "拖拽期间不能切换角色或皮肤。",
      "interact-active": "互动动画播放期间不能切换，请稍后重试。",
      "special-active": "Special 播放期间不能切换，请稍后重试。",
      "prepare-failed": `新模型准备失败，当前桌宠保持运行。\n\n${String(result.error)}`,
      "activation-failed": `新桌宠启动失败，已恢复原桌宠。\n\n${String(result.error)}`,
      "rollback-failed": `新桌宠与原桌宠均无法启动。应用将安全退出，请重新启动。\n\n${String(result.error)}`,
    } as const;
    console.error(`[switch] ${result.reason}`, result.error ?? "");
    await showSwitchMessage(activeWindow, "切换未完成", messages[result.reason]);
    if (result.reason === "rollback-failed") await exitController.requestExit();
  };

  const performSwitch = async (request: ModelSwitchRequest) => {
    if (exitController.exiting) return { switched: false, reason: "exiting" } as const;
    try {
      return await transaction.switch(request);
    } finally {
      if (pendingExitSession === transaction.current) pendingExitSession = undefined;
    }
  };

  const recoverSpecialSession = (request: { transactionId: number; errors: string[] }): void => {
    if (productBootstrap) {
      void productRecoveryRequest?.().then((result) => {
        if (!result.accepted) productExitRequest?.();
      }).catch((error) => {
        console.error("[special-recovery] product Session rebuild failed", error);
        productExitRequest?.();
      });
      return;
    }
    void runSpecialSessionRecovery({
      rebuild: async () => {
        console.error(
          `[special-recovery] transaction=${request.transactionId} rebuilding current Session`,
          request.errors.join(" | "),
        );
        if (exitController.exiting || !transaction) {
          return { switched: false, reason: "exiting" } as const;
        }
        const currentRequest = transaction.current.prepared.request;
        return performSwitch(currentRequest);
      },
      report: reportResult,
      controlledFailure: async (failure) => {
        console.error("[special-recovery] controlled Session failure", failure);
        const activeWindow = transaction
          ? (transaction.current as ActiveDesktopRuntime).window
          : undefined;
        await showSwitchMessage(
          activeWindow,
          "桌宠恢复失败",
          `Special 窗口与 Session 均无法恢复。应用将安全退出，请重新启动。\n\n${String(failure)}`,
        );
        await exitController.requestExit();
      },
    });
  };

  const resolveAndSwitch = async (
    characterName: string,
    requestedSkin?: string,
  ): Promise<void> => {
    if (exitController.exiting) return;
    let resolved: ResolvedCharacter;
    try {
      resolved = await discover(characterName);
      if (exitController.exiting) return;
      catalogs.set(resolved.id, resolved);
    } catch (error) {
      await showSwitchMessage(
        (transaction.current as ActiveDesktopRuntime).window,
        "找不到角色",
        `无法从 PRTS 解析“${characterName}”。当前桌宠保持运行。\n\n${String(error)}`,
      );
      return;
    }
    let request: ModelSwitchRequest;
    try {
      request = switchRequestFromResolved(resolved, requestedSkin);
    } catch (error) {
      await showSwitchMessage(
        (transaction.current as ActiveDesktopRuntime).window,
        "皮肤不可用",
        `${String(error)}\n\n当前桌宠保持运行。`,
      );
      return;
    }
    if (sameModelIdentity(request, transaction.current.prepared.request)) return;
    await reportResult(await performSwitch(request));
  };

  let activationExitSession: DesktopExitSession | undefined;
  const sessionFactory = new ProductionDesktopSessionFactory<PreparedDesktopModel, BrowserWindow>({
    guard: desktopSessionGuard,
    reportCleanupError: (error) => console.error("[desktop] controller cleanup failed", error),
    buildPlan: async ({ prepared, session }) => {
      if (exitController.exiting) throw new Error("Desktop application is exiting");
      installAssetProtocol(prepared.localPackage.modelDir);
      const preload = join(projectRoot, "dist", "renderer", "desktop-preload.cjs");
      const win = session.start(() => new BrowserWindow({ ...desktopWindowOptions(preload), icon: APP_ICON_PATH }));
      activationExitSession = {
        stopListeners: () => session.stopControllers(),
        savePosition: async () => {
          if (win.isDestroyed()) return;
          const bounds = win.getContentBounds();
          await saveDesktopPosition(
            positionFile,
            prepared.request,
            { x: bounds.x, y: bounds.y },
          );
        },
        dispose: () => session.abort(),
      };
      pendingExitSession = activationExitSession;
      session.installDisposer(() => installDesktopBehaviorTimeline(win));
      const mousePassthrough = session.install(() => installDesktopMousePassthrough(win));
      const presence = session.install(() => installDesktopPresence(
        win,
        mousePassthrough,
        visibilityState,
      ));
      const displayWorkArea = screen.getPrimaryDisplay().workArea;
      const placementArea = {
        x: displayWorkArea.x + 2,
        y: displayWorkArea.y + 2,
        width: Math.max(0, displayWorkArea.width - 4),
        height: Math.max(0, displayWorkArea.height - 4),
      };
      if (exitController.exiting) throw new Error("Desktop application is exiting");
      const initialPosition = initialDesktopPosition(
        DESKTOP_WINDOW_GEOMETRY,
        placementArea,
      );
      win.setContentBounds({ ...initialPosition, ...DESKTOP_WINDOW_GEOMETRY }, false);
      win.setAlwaysOnTop(true);
      win.setSkipTaskbar(true);
      win.setMenuBarVisibility(false);
      const windowTransactions = session.install(() => new DesktopWindowTransactionGuard());
      const specialWindow = session.install(() => (
        installDesktopSpecialWindow(
          win,
          windowTransactions,
          mousePassthrough.refresh,
          undefined,
          recoverSpecialSession,
        )
      ));
      const scaleController = session.install(() => (
        installDesktopScale(win, windowTransactions, scaleOwner)
      ));
      const disturbance = session.install(() => (
        installDesktopDisturbance(
          win,
          fullscreenOwner,
        )
      ));
      session.install(() => {
        let state = { behavior: "IDLE", dragging: false, menuOpen: false };
        const publish = (kind: DesktopVoiceEvent["kind"] = "state") => {
          if (!win.isDestroyed()) productVoiceEvents?.({ ...state, kind, visible: win.isVisible(), dnd: disturbance.snapshot().effectiveMode === "DND" });
        };
        const receive = (event: Electron.IpcMainEvent, value: unknown) => {
          if (event.sender !== win.webContents || !value || typeof value !== "object") return;
          const record = value as Record<string, unknown>;
          if (!["IDLE", "MOVE", "INTERACT", "SIT", "SLEEP", "SPECIAL"].includes(String(record.behavior))
            || typeof record.dragging !== "boolean" || typeof record.menuOpen !== "boolean"
            || (record.kind !== "state" && record.kind !== "interaction")) return;
          state = { behavior: String(record.behavior), dragging: record.dragging, menuOpen: record.menuOpen };
          publish(record.kind);
        };
        ipcMain.on("desktop:voice-event", receive);
        const publishState = () => publish();
        win.on("hide", publishState); win.on("show", publishState);
        const timer = setInterval(publish, 500);
        return { dispose: () => { if (activeVoiceWindow === win) activeVoiceWindow = undefined; clearInterval(timer); ipcMain.removeListener("desktop:voice-event", receive); win.removeListener("hide", publishState); win.removeListener("show", publishState); } };
      });
      const renderer = join(projectRoot, "dist", "renderer", "desktop.html");
      let activityArea: DesktopActivityAreaSession | undefined;
      let movement: DesktopMovementController | undefined;
      let desktopDiagnostics: DesktopDiagnostics | undefined;
      return {
        window: win,
        installRequiredHandlers: () => {
          movement = session.install(() => installDesktopMovement(
            win,
            () => scaleController.userScale,
            () => mousePassthrough.interactionBounds,
            () => activityArea,
            () => mousePassthrough.relaxInteractionBounds,
            mousePassthrough.refresh,
            session.revision,
          ));
        },
        bootRenderer: async () => {
          await win.loadFile(renderer, {
            query: {
              assetBase: "spine-asset://model/",
              ...(process.env.SPINEPET_DEBUG_TIMING === "1" ? { behaviorTiming: "debug" } : {}),
              ...schedulerQueryFromEnvironment(process.env),
            },
          });
          if (exitController.exiting) throw new Error("Desktop application is exiting");
          desktopDiagnostics = await win.webContents.executeJavaScript(
            "window.spineDesktopReady",
            true,
          ) as DesktopDiagnostics;
          if (exitController.exiting) throw new Error("Desktop application is exiting");
          if (desktopDiagnostics.runtimeErrors.length) {
            throw new Error(`desktop renderer runtime errors:\n${desktopDiagnostics.runtimeErrors.join("\n")}`);
          }
          activeVoiceWindow = win;
        },
        complete: async () => {
      if (!desktopDiagnostics) throw new Error("Desktop renderer did not publish diagnostics");
      const relaxBounds = mousePassthrough.relaxInteractionBounds ?? desktopDiagnostics.interactionBounds;
      const defaultPosition = initialDesktopPosition(DESKTOP_WINDOW_GEOMETRY, placementArea, relaxBounds);
      const currentBounds = win.getContentBounds();
      if (currentBounds.x !== defaultPosition.x || currentBounds.y !== defaultPosition.y) {
        win.setContentBounds({ ...currentBounds, ...defaultPosition }, false);
        mousePassthrough.refresh();
      }
      const currentNormalBounds = win.getContentBounds();
      activityArea = new DesktopActivityAreaSession(
        activityAreaPreference,
        { x: currentNormalBounds.x, y: currentNormalBounds.y },
        relaxBounds,
        undefined,
        scaleController.userScale,
      );
      if (!movement) throw new Error("Desktop movement handler was not installed before Renderer boot");
      const activeArea = activityArea;
      const activeMovement = movement;
      const drag = session.install(() => installDesktopDrag(
        win,
        specialWindow,
        activeMovement,
        mousePassthrough,
        async (position) => {
          const relaxBounds = mousePassthrough.relaxInteractionBounds;
          if (relaxBounds) activeArea.updateRelaxInteractionBounds(relaxBounds);
          activeArea.recordManualDragEnd(position);
          await saveDesktopPlacement(positionFile, prepared.request, {
            position: activeArea.homePlacement,
            homeAnchor: activeArea.homeAnchor,
          });
        },
      ));
      session.installDisposer(() => installDesktopContextMenu(
        win,
        () => scaleController.userScale,
        () => activityAreaPreference.mode,
        disturbance,
        {
          getSwitchAllowed: async () => {
            if (exitController.exiting
              || transaction?.switching
              || drag.dragging
              || win.isDestroyed()) return false;
            const snapshot = await win.webContents.executeJavaScript(
              "window.spineDesktop.getInteractionSnapshot()",
              true,
            ) as InteractionSnapshot;
            return snapshot.state !== "SPECIAL" && snapshot.state !== "INTERACT";
          },
          getVoice: () => productDesktopMenu?.voiceControls(),
          getSkins: () => {
            if (productBootstrap) {
              return productDesktopMenu?.skinOptions(prepared.request).map((option) => ({
                id: option.id,
                label: option.label,
                checked: option.checked,
                onSelect: () => { void option.select(); },
              })) ?? [];
            }
            const resolved = catalogs.get(prepared.request.characterId);
            if (!resolved) return [];
            return resolved.skins.map((candidate) => ({
              id: candidate.id,
              label: candidate.name,
              checked: candidate.id === prepared.request.skinId,
              onSelect: () => { void resolveAndSwitch(resolved.name, candidate.id); },
            }));
          },
          onChangeCharacter: () => {
            if (productBootstrap) {
              productDesktopMenu?.openCharacterSelection();
              return;
            }
            if (exitController.exiting) return;
            void promptForCharacterName(win).then((characterName) => {
              if (characterName && !exitController.exiting) return resolveAndSwitch(characterName);
              return undefined;
            });
          },
          onSelectActivityAreaMode: (mode) => {
            if (exitController.exiting || win.isDestroyed()) return;
            activeMovement.stop();
            const relaxBounds = mousePassthrough.relaxInteractionBounds;
            if (relaxBounds) activeArea.updateRelaxInteractionBounds(relaxBounds);
            const changed = activeArea.changeMode(mode, specialWindow.normalPosition);
            if (!changed.changed) return;
            win.webContents.send("desktop:activity-area-mode-changed", mode);
            void (async () => {
              await saveActivityAreaMode(positionFile, mode);
              if (changed.reanchored) {
                await saveDesktopPlacement(positionFile, prepared.request, {
                  position: activeArea.homePlacement,
                  homeAnchor: activeArea.homeAnchor,
                });
              }
            })().catch((error) => console.error(
              `[desktop] failed to save activity area: ${String(error)}`,
            ));
          },
          onExit: () => {
            if (productExitRequest) productExitRequest();
            else void exitController.requestExit();
          },
        },
      ));
      console.log(`[desktop] ${desktopDiagnostics.characterName} / ${desktopDiagnostics.skin} / ${desktopDiagnostics.modelType}; ${desktopDiagnostics.animation}; Spine ${desktopDiagnostics.spineVersion}`);
      console.log(`[desktop] userScale=${scaleController.userScale}; identity=${JSON.stringify(prepared.request)}`);
      if (!productBootstrap) desktopHostLifecycle.setOwner("WINDOW");
      await disturbance.whenFullscreenSettled();
      if (exitController.exiting) throw new Error("Desktop application is exiting");
      presence.present();
      return {
        beginSwitch: async () => {
          if (drag.dragging) return { allowed: false, reason: "drag-active" };
          const response = await win.webContents.executeJavaScript(
            "window.spineDesktop.setSwitchPreparing(true)",
            true,
          ) as RendererSwitchPreparation;
          return response.accepted
            ? { allowed: true }
            : { allowed: false, reason: response.reason ?? "interact-active" };
        },
        cancelSwitch: async () => {
          if (win.isDestroyed()) return;
          await win.webContents.executeJavaScript(
            "window.spineDesktop.setSwitchPreparing(false)",
            true,
          );
        },
        savePosition: async () => {
          if (win.isDestroyed()) return;
          await saveDesktopPlacement(positionFile, prepared.request, {
            position: activeArea.homePlacement,
            homeAnchor: activeArea.homeAnchor,
          });
        },
      };
        },
      };
    },
  });

  const activate = async (prepared: PreparedDesktopModel): Promise<ActiveDesktopRuntime> => {
    if (exitController.exiting) throw new Error("Desktop application is exiting");
    activationExitSession = undefined;
    try {
      const runtime = await sessionFactory.create(prepared);
      pendingExitSession = runtime;
      return runtime;
    } catch (error) {
      if (pendingExitSession === activationExitSession) {
        pendingExitSession = undefined;
      }
      throw error;
    }
  };

  if (productBootstrap) {
    await productBootstrap.start({
      factory: { create: activate },
      requestDesktopExit: () => exitController.requestExit(),
      setSessionExitStop: (stop) => { productSessionExitStop = stop; },
      setExitRequest: (request) => { productExitRequest = request; },
      setRecoveryRequest: (request) => { productRecoveryRequest = request; },
      setDesktopMenu: (controller) => { productDesktopMenu = controller; },
      setVoiceEvents: listener => { productVoiceEvents = listener; },
      setVoicePlayback: async active => {
        const win = activeVoiceWindow;
        if (!win || win.isDestroyed()) { if (active) throw new Error("Desktop voice target unavailable"); return; }
        await win.webContents.executeJavaScript(`window.spineDesktop.setVoicePlaybackActive(${active ? "true" : "false"})`, true);
      },
    });
    return;
  }

  const initial = await loadPreparedDesktopModel(name, skin, modelType);
  const initialRuntime = await activate(initial);
  transaction = new DesktopModelSwitchTransaction(
    initialRuntime,
    prepareSwitch,
    activate,
    desktopHostLifecycle,
  );
  if (pendingExitSession === initialRuntime) pendingExitSession = undefined;
  console.log("[desktop] tray: 显示/隐藏桌宠 / 退出罗德岛干员驻留终端");
  console.log("[desktop] right-click: 角色 / 皮肤 / 尺寸 / 活动范围 / 请勿打扰 / 退出");
  if (verificationSequence) {
    scaleOwner.request({ userScale: 1.25 }, true);
    const targets = verificationSequence.split("|").map((target) => {
      const separator = target.lastIndexOf("/");
      if (separator <= 0 || separator === target.length - 1) {
        throw new Error(`invalid switch verification target: ${target}`);
      }
      return {
        characterName: target.slice(0, separator),
        skinName: target.slice(separator + 1),
      };
    });
    const specialStatuses = new Set<string>();
    const verifyTarget = async (characterName: string, skinName?: string): Promise<void> => {
      const resolved = await discover(characterName);
      catalogs.set(resolved.id, resolved);
      const request = switchRequestFromResolved(resolved, skinName);
      const result = await performSwitch(request);
      if (!result.switched) {
        const detail = "error" in result ? result.error ?? result.reason : result.reason;
        throw new Error(`switch verification failed for ${characterName}/${skinName ?? "default"}: ${String(detail)}`);
      }
      if (!sameModelIdentity(transaction.current.prepared.request, request)) {
        throw new Error("active desktop model identity did not match committed switch request");
      }
      if (scaleOwner.current !== 1.25) {
        throw new Error(`committed userScale was lost during switch: ${scaleOwner.current}`);
      }
      const specialStatus = transaction.current.prepared.localPackage.manifest.capabilities
        ?.special.status;
      if (specialStatus) specialStatuses.add(specialStatus);
    };
    for (const target of targets) {
      await verifyTarget(target.characterName, target.skinName);
    }
    if (!specialStatuses.has("unavailable") || !specialStatuses.has("available")) {
      throw new Error(`switch verification must cover models without and with Special: ${[...specialStatuses].join(", ")}`);
    }
    console.log(`[verify-switch] ${initial.request.characterName}/${initial.request.skinName} -> ${targets.map((target) => `${target.characterName}/${target.skinName}`).join(" -> ")}`);
    console.log("[verify-switch] stable identity / single session / 125% scale / capability refresh / rollback transaction passed");
    transaction.current.dispose();
    app.quit();
    return;
  }
  void discover(initial.request.characterName)
    .then((resolved) => catalogs.set(resolved.id, resolved))
    .catch((error) => console.warn(`[desktop] initial skin discovery failed: ${String(error)}`));
}

async function openDesktopPreview(
  name: string,
  verifyOnly: boolean,
  skin?: string,
  modelType?: ModelKind,
  stage3Fault?: Stage3AcceptanceFault,
): Promise<void> {
  if (!verifyOnly) {
    await openSwitchableDesktopPreview(name, skin, modelType);
    return;
  }
  const session = new DesktopSession(
    desktopSessionGuard,
    (error) => console.error("[desktop] controller cleanup failed", error),
  );
  session.begin();
  try {
  const faultPlan = stage3Fault ? new Stage3AcceptanceFaultPlan(stage3Fault) : undefined;
  const disturbanceState = new DisturbanceState();
  const visibilityState = new DesktopVisibilityState();
  const fullscreenOwner = createDesktopFullscreenOwner(disturbanceState, visibilityState);
  app.once("will-quit", () => fullscreenOwner.stop());
  fullscreenOwner.start();
  const localPackage = await loadDebugPackage(name, skin, modelType);
  const preload = join(projectRoot, "dist", "renderer", "desktop-preload.cjs");
  const win = session.start(() => new BrowserWindow({ ...desktopWindowOptions(preload), icon: APP_ICON_PATH }));
  const mousePassthrough = session.install(() => installDesktopMousePassthrough(win));
  const presence = session.install(() => installDesktopPresence(
    win,
    mousePassthrough,
    visibilityState,
  ));
  const displayWorkArea = screen.getPrimaryDisplay().workArea;
  const placementArea = {
    x: displayWorkArea.x + 2,
    y: displayWorkArea.y + 2,
    width: Math.max(0, displayWorkArea.width - 4),
    height: Math.max(0, displayWorkArea.height - 4),
  };
  const positionFile = join(app.getPath("userData"), "desktop-positions.json");
  const positionIdentity = modelIdentityFromManifest(localPackage.manifest);
  const positionDisplayIdentity = {
    characterName: localPackage.manifest.characterName,
    skinName: localPackage.manifest.skin,
    modelName: localPackage.manifest.modelType,
  };
  const savedPosition = verifyOnly
    ? undefined
    : await loadDesktopPosition(positionFile, positionIdentity, positionDisplayIdentity);
  const initialPosition = restoreDesktopPosition(
    savedPosition,
    DESKTOP_WINDOW_GEOMETRY,
    placementArea,
  );
  win.setContentBounds({
    x: initialPosition.x,
    y: initialPosition.y,
    width: DESKTOP_WINDOW_GEOMETRY.width,
    height: DESKTOP_WINDOW_GEOMETRY.height,
  }, false);
  win.setAlwaysOnTop(true);
  win.setSkipTaskbar(true);
  win.setMenuBarVisibility(false);
  const windowTransactions = session.install(() => new DesktopWindowTransactionGuard());
  const specialWindow = session.install(() => (
    installDesktopSpecialWindow(win, windowTransactions, mousePassthrough.refresh, faultPlan)
  ));
  const scaleController = session.install(() => installDesktopScale(
    win,
    windowTransactions,
    new CommittedUserScale(),
    faultPlan,
  ));
  const disturbance = session.install(() => installDesktopDisturbance(
    win,
    fullscreenOwner,
  ));
  session.installDisposer(
    () => installDesktopContextMenu(
      win,
      () => scaleController.userScale,
      () => "FREE",
      disturbance,
    ),
  );
  session.installDisposer(() => installDesktopBehaviorTimeline(win));
  const renderer = join(projectRoot, "dist", "renderer", "desktop.html");
  await win.loadFile(renderer, {
    query: {
      assetBase: "spine-asset://model/",
      ...(process.env.SPINEPET_DEBUG_TIMING === "1" ? { behaviorTiming: "debug" } : {}),
       ...(stage3Fault ? { stage3Fault } : {}),
      ...schedulerQueryFromEnvironment(process.env),
    },
  });
  const diagnostics = await win.webContents.executeJavaScript(
    "window.spineDesktopReady",
    true,
  ) as DesktopDiagnostics;
  if (savedPosition) {
    const restoredPosition = restoreDesktopPosition(
      savedPosition,
      DESKTOP_WINDOW_GEOMETRY,
      placementArea,
      diagnostics.interactionBounds,
    );
    const restoredContentBounds = win.getContentBounds();
    if (restoredContentBounds.x !== restoredPosition.x
      || restoredContentBounds.y !== restoredPosition.y) {
      win.setContentBounds({
        ...restoredContentBounds,
        ...restoredPosition,
      }, false);
      mousePassthrough.refresh();
    }
  }
  if (diagnostics.runtimeErrors.length) {
    throw new Error(`desktop renderer runtime errors:\n${diagnostics.runtimeErrors.join("\n")}`);
  }
  console.log(`[desktop] ${diagnostics.characterName} / ${diagnostics.skin} / ${diagnostics.modelType}; ${diagnostics.animation}; Spine ${diagnostics.spineVersion}`);
  console.log(`[desktop] ${diagnostics.logicalSize.width}x${diagnostics.logicalSize.height} logical; ${diagnostics.pixelSize.width}x${diagnostics.pixelSize.height} pixels; DPR ${diagnostics.devicePixelRatio}`);
  console.log(`[desktop] WebGL alpha=${diagnostics.contextAlpha}; premultipliedAlpha=${diagnostics.premultipliedAlpha}; transparent surfaces=${diagnostics.transparentSurfaces}`);
  console.log(`[desktop] render bounds=${JSON.stringify(diagnostics.renderBounds)}; interaction bounds=${JSON.stringify(diagnostics.interactionBounds)}; window bounds=${JSON.stringify(diagnostics.windowBounds)}`);
  console.log(`[desktop] scale=${diagnostics.productionScale}*fit(${diagnostics.modelFitScale})*${diagnostics.userScale}=${diagnostics.effectiveScale}; Relax bottom=${diagnostics.relaxBottom.toFixed(3)}; Sit bottom=${diagnostics.sitBottom.toFixed(3)}; delta=${diagnostics.groundDelta.toFixed(3)}; Sit offset=${diagnostics.sitPoseOffsetY.toFixed(3)}px`);
  const movement = session.install(() => installDesktopMovement(
    win,
    () => scaleController.userScale,
    () => mousePassthrough.interactionBounds,
    () => undefined,
    undefined,
    mousePassthrough.refresh,
    session.revision,
  ));
  session.install(() => installDesktopDrag(
    win,
    specialWindow,
    movement,
    mousePassthrough,
    verifyOnly
      ? undefined
      : (position) => saveDesktopPosition(positionFile, positionIdentity, position),
  ));

  if (!verifyOnly) {
    console.log("[desktop] size control: right-click the character, then choose 小（75%）/ 中（100%）/ 大（125%）");
    desktopHostLifecycle.setOwner("WINDOW");
    await disturbance.whenFullscreenSettled();
    presence.present();
    return;
  }

  if (stage3Fault) {
    const verification = await win.webContents.executeJavaScript(
      "window.spineDesktop.verifyStage3Transactions()",
      true,
    ) as Stage3TransactionVerification;
    const finalBounds = win.getContentBounds();
    const expectsSpecialStart = stage3Fault === "scale-delay"
      || stage3Fault === "restore-before"
      || stage3Fault === "restore-after"
      || stage3Fault === "restore-fail-all";
    if (verification.fault !== stage3Fault
      || verification.finalScaleBeforeSpecial !== 1.25
      || verification.specialStarted !== expectsSpecialStart
      || verification.completedState !== "IDLE"
      || verification.transactionState !== "idle"
      || scaleController.userScale !== 1
      || finalBounds.width !== DESKTOP_WINDOW_GEOMETRY.width
      || finalBounds.height !== DESKTOP_WINDOW_GEOMETRY.height) {
      throw new Error(`Stage 3 transaction fault verification failed: ${JSON.stringify({ verification, finalBounds })}`);
    }
    if (stage3Fault === "scale-delay") {
      if (!verification.specialBlockedWhileScalePending
        || verification.specialScale === null
        || Math.abs(verification.specialScale - calculateEffectiveScale(1.25)) > 1e-6
        || verification.runtimeErrors.length) {
        throw new Error(`Stage 3 Scale/Special ordering failed: ${JSON.stringify(verification)}`);
      }
    } else if (!verification.runtimeErrors.some((error) => error.includes("Stage 3 injected"))) {
      throw new Error(`Stage 3 injected IPC failure was not observed: ${JSON.stringify(verification)}`);
    }
    console.log(`[verify-stage3] ${stage3Fault}: real IPC ordering/recovery passed; final ${finalBounds.width}x${finalBounds.height}; state=${verification.completedState}; transaction=${verification.transactionState}`);
    win.destroy();
    app.quit();
    return;
  }

  if (diagnostics.animation !== "Relax") throw new Error(`desktop default animation is ${diagnostics.animation}, expected Relax`);
  if (!mousePassthrough.ignoringMouse) {
    throw new Error("desktop window did not start with mouse events ignored");
  }
  if (!diagnostics.webgl || !diagnostics.contextAlpha || !diagnostics.transparentSurfaces) {
    throw new Error(`desktop transparency prerequisites failed: ${JSON.stringify(diagnostics)}`);
  }
  if (diagnostics.rendererResolution !== diagnostics.devicePixelRatio) {
    throw new Error(`renderer resolution ${diagnostics.rendererResolution} does not match DPR ${diagnostics.devicePixelRatio}`);
  }
  if (diagnostics.productionScale !== PRODUCTION_SCALE
    || !Number.isFinite(diagnostics.modelFitScale)
    || diagnostics.modelFitScale <= 0 || diagnostics.modelFitScale > 1
    || diagnostics.userScale !== DEFAULT_USER_SCALE
    || diagnostics.effectiveScale !== PRODUCTION_SCALE * (DEFAULT_USER_SCALE * diagnostics.modelFitScale)
    || Math.abs(diagnostics.sitPoseOffsetY + diagnostics.groundDelta * diagnostics.effectiveScale) > 1e-6) {
    throw new Error(`desktop scale/pose correction mismatch: ${JSON.stringify(diagnostics)}`);
  }
  const contentBounds = win.getContentBounds();
  if (contentBounds.width !== diagnostics.logicalSize.width || contentBounds.height !== diagnostics.logicalSize.height) {
    throw new Error(`window/content geometry mismatch: ${JSON.stringify(contentBounds)} vs ${JSON.stringify(diagnostics.logicalSize)}`);
  }
  if (!boundsInsideWindow(diagnostics.interactionBounds, diagnostics.windowBounds)
    || diagnostics.interactionBounds.width * diagnostics.interactionBounds.height
      >= diagnostics.windowBounds.width * diagnostics.windowBounds.height * 0.75) {
    throw new Error(`desktop interaction bounds are not a bounded character region: ${JSON.stringify(diagnostics)}`);
  }
  const scaleBefore = await win.webContents.executeJavaScript(
    "window.spineDesktop.getScaleSnapshot()",
    true,
  ) as ScaleTransitionSnapshot;
  const scaleLarge = await win.webContents.executeJavaScript(
    "window.spineDesktop.selectUserScale(1.25)",
    true,
  ) as ScaleTransitionSnapshot;
  const scaleSmall = await win.webContents.executeJavaScript(
    "window.spineDesktop.selectUserScale(0.75)",
    true,
  ) as ScaleTransitionSnapshot;
  const scaleNormal = await win.webContents.executeJavaScript(
    "window.spineDesktop.selectUserScale(1)",
    true,
  ) as ScaleTransitionSnapshot;
  const fixedLogicalSize = (snapshot: ScaleTransitionSnapshot): boolean =>
    snapshot.logicalSize.width === scaleBefore.logicalSize.width
      && snapshot.logicalSize.height === scaleBefore.logicalSize.height;
  if (scaleBefore.userScale !== 1
    || scaleLarge.userScale !== 1.25
    || scaleLarge.effectiveScale !== PRODUCTION_SCALE * (1.25 * diagnostics.modelFitScale)
    || scaleLarge.displayScale !== scaleLarge.effectiveScale
    || scaleLarge.state !== scaleBefore.state
    || scaleLarge.animationRevision !== scaleBefore.animationRevision
    || !fixedLogicalSize(scaleLarge)
    || scaleLarge.animationSamples.length < 4
    || !scaleLarge.animationSamples.every((sample, index, samples) =>
      sample >= 1 && sample <= 1.25 && (index === 0 || sample >= samples[index - 1]!))
    || scaleSmall.userScale !== 0.75
    || scaleSmall.effectiveScale !== PRODUCTION_SCALE * (0.75 * diagnostics.modelFitScale)
    || scaleSmall.displayScale !== scaleSmall.effectiveScale
    || scaleSmall.state !== scaleBefore.state
    || scaleSmall.animationRevision !== scaleBefore.animationRevision
    || !fixedLogicalSize(scaleSmall)
    || scaleSmall.animationSamples.length < 4
    || !scaleSmall.animationSamples.every((sample, index, samples) =>
      sample >= 0.75 && sample <= 1.25 && (index === 0 || sample <= samples[index - 1]!))
    || scaleNormal.userScale !== 1
    || scaleNormal.effectiveScale !== diagnostics.effectiveScale
    || scaleNormal.displayScale !== diagnostics.effectiveScale
    || scaleNormal.state !== scaleBefore.state
    || scaleNormal.animationRevision !== scaleBefore.animationRevision
    || !fixedLogicalSize(scaleNormal)
    || scaleNormal.animationSamples.length < 4
    || !scaleNormal.animationSamples.every((sample, index, samples) =>
      sample >= 0.75 && sample <= 1 && (index === 0 || sample >= samples[index - 1]!))) {
    throw new Error(`desktop context-menu scale verification failed: ${JSON.stringify({
      scaleBefore,
      scaleLarge,
      scaleSmall,
      scaleNormal,
    })}`);
  }
  const scaleVerification = await win.webContents.executeJavaScript(
    "window.spineDesktop.verifyUserScale()",
    true,
  ) as UserScaleVerification;
  const expectedScaleSequence: UserScale[] = [0.75, 1.25, 1];
  const scaleAnchor = scaleVerification.sequence[0]?.desktopAnchorBefore;
  const scaleVerificationPassed = scaleVerification.sequence.length === expectedScaleSequence.length
    && scaleVerification.runtimeErrors.length === 0
    && scaleVerification.sequence.every((snapshot, index) => {
      const expectedUserScale = expectedScaleSequence[index]!;
      const expectedGeometry = normalWindowGeometry(expectedUserScale);
      const interactionRatio = expectedUserScale / snapshot.previousUserScale;
      return snapshot.userScale === expectedUserScale
        && snapshot.effectiveScale === PRODUCTION_SCALE * (expectedUserScale * diagnostics.modelFitScale)
        && snapshot.displayScale === snapshot.effectiveScale
        && snapshot.state === "IDLE"
        && snapshot.animation === "Relax"
        && snapshot.animationRevisionBefore === snapshot.animationRevisionAfter
        && snapshot.normalContentBounds.width === expectedGeometry.width
        && snapshot.normalContentBounds.height === expectedGeometry.height
        && snapshot.logicalSize.width === expectedGeometry.width
        && snapshot.logicalSize.height === expectedGeometry.height
        && snapshot.pixelSize.width
          === Math.round(expectedGeometry.width * diagnostics.devicePixelRatio)
        && snapshot.pixelSize.height
          === Math.round(expectedGeometry.height * diagnostics.devicePixelRatio)
        && samePoint(snapshot.desktopAnchorBefore, snapshot.desktopAnchorAfter, 0.01)
        && scaleAnchor !== undefined
        && samePoint(snapshot.desktopAnchorAfter, scaleAnchor, 0.01)
        && Math.abs(
          snapshot.interactionBoundsAfter.width
            - snapshot.interactionBoundsBefore.width * interactionRatio,
        ) <= 0.02
        && Math.abs(
          snapshot.interactionBoundsAfter.height
            - snapshot.interactionBoundsBefore.height * interactionRatio,
        ) <= 0.02
        && Math.abs(
          snapshot.sitPoseOffsetY + diagnostics.groundDelta * snapshot.effectiveScale,
        ) <= 1e-6;
    });
  const restoredScaleBounds = win.getContentBounds();
  if (!scaleVerificationPassed
    || restoredScaleBounds.width !== DESKTOP_WINDOW_GEOMETRY.width
    || restoredScaleBounds.height !== DESKTOP_WINDOW_GEOMETRY.height) {
    throw new Error(`desktop userScale verification failed: ${JSON.stringify(scaleVerification)}`);
  }
  const beforeMove = win.getBounds();
  const beforeMoveContent = win.getContentBounds();
  const behavior = await win.webContents.executeJavaScript(
    "window.spineDesktop.verifyBehavior()",
    true,
  ) as DesktopBehaviorVerification;
  const afterMove = win.getBounds();
  const afterMoveContent = win.getContentBounds();
  if (afterMoveContent.width !== beforeMoveContent.width
    || afterMoveContent.height !== beforeMoveContent.height) {
    throw new Error(`desktop MOVE changed content size: ${JSON.stringify(beforeMoveContent)} -> ${JSON.stringify(afterMoveContent)}`);
  }
  if (afterMove.x <= beforeMove.x) {
    throw new Error(`desktop MOVE did not change window x: ${beforeMove.x} -> ${afterMove.x}`);
  }
  const verifiedWorkArea = screen.getPrimaryDisplay().workArea;
  // Movement is constrained by the visible character; transparent padding may leave the screen.
  const body = mousePassthrough.interactionBounds;
  if (!body
    || afterMoveContent.x + body.x < verifiedWorkArea.x - 1
    || afterMoveContent.x + body.x + body.width > verifiedWorkArea.x + verifiedWorkArea.width + 1
    || afterMoveContent.y + body.y < verifiedWorkArea.y - 1
    || afterMoveContent.y + body.y + body.height > verifiedWorkArea.y + verifiedWorkArea.height + 1) {
    throw new Error(`desktop character escaped workArea: ${JSON.stringify({ content: afterMoveContent, body })} vs ${JSON.stringify(verifiedWorkArea)}`);
  }
  const specialVerificationUserScale = 1.25;
  const specialNormalGeometry = normalWindowGeometry(specialVerificationUserScale);
  const specialEffectiveScale = PRODUCTION_SCALE * (specialVerificationUserScale * diagnostics.modelFitScale);
  const specialWindowVerificationPassed = behavior.specialAvailable
    ? behavior.specialWindowCycles.length === 10
      && behavior.specialWindowCycles.every((cycle, cycleIndex) => {
        const expectedExpanded = expandedContentBounds(cycle.normalContentBounds, cycle.overflow);
        const dragDelta = cycleIndex === 0 && behavior.specialDragAllowed
          ? { x: 20, y: 0 }
          : { x: 0, y: 0 };
        const expectedRestoredContentBounds = {
          ...cycle.normalContentBounds,
          x: cycle.normalContentBounds.x + dragDelta.x,
          y: cycle.normalContentBounds.y + dragDelta.y,
        };
        const expectedRestoredWindowBounds = {
          ...cycle.normalWindowBounds,
          x: cycle.normalWindowBounds.x + dragDelta.x,
          y: cycle.normalWindowBounds.y + dragDelta.y,
        };
        const expectedRestoredAnchor = {
          x: cycle.normalDesktopAnchor.x + dragDelta.x,
          y: cycle.normalDesktopAnchor.y + dragDelta.y,
        };
        const shiftedRenderBounds = {
          ...cycle.renderBounds,
          x: cycle.renderBounds.x + cycle.overflow.left,
          y: cycle.renderBounds.y + cycle.overflow.top,
        };
        const shouldExpand = Object.values(cycle.overflow).some((amount) => amount > 0);
        return cycle.expanded === shouldExpand
          && sameBounds(cycle.expandedContentBounds, expectedExpanded, 1)
          && cycle.restoredContentBounds.width === specialNormalGeometry.width
          && cycle.restoredContentBounds.height === specialNormalGeometry.height
          && sameBounds(cycle.restoredContentBounds, expectedRestoredContentBounds, 1)
          && sameBounds(cycle.restoredWindowBounds, expectedRestoredWindowBounds, 1)
          && cycle.expandedLogicalSize.width === cycle.expandedContentBounds.width
          && cycle.expandedLogicalSize.height === cycle.expandedContentBounds.height
          && cycle.restoredLogicalSize.width === specialNormalGeometry.width
          && cycle.restoredLogicalSize.height === specialNormalGeometry.height
          && cycle.expandedPixelSize.width
            === Math.round(cycle.expandedLogicalSize.width * diagnostics.devicePixelRatio)
          && cycle.expandedPixelSize.height
            === Math.round(cycle.expandedLogicalSize.height * diagnostics.devicePixelRatio)
          && cycle.restoredPixelSize.width
            === Math.round(specialNormalGeometry.width * diagnostics.devicePixelRatio)
          && cycle.restoredPixelSize.height
            === Math.round(specialNormalGeometry.height * diagnostics.devicePixelRatio)
          && samePoint(cycle.normalDesktopAnchor, cycle.expandedDesktopAnchor, 1)
          && samePoint(expectedRestoredAnchor, cycle.restoredDesktopAnchor, 1)
          && cycle.scaleBefore === specialEffectiveScale
          && cycle.scaleDuring === specialEffectiveScale
          && cycle.scaleAfter === specialEffectiveScale
          && boundsInsideWindow(shiftedRenderBounds, {
            x: 0,
            y: 0,
            width: cycle.expandedContentBounds.width,
            height: cycle.expandedContentBounds.height,
          })
          && sameBounds(cycle.interactionBoundsBefore, cycle.interactionBoundsAfter)
          && sameBounds(cycle.interactionBoundsDuring, {
            ...cycle.interactionBoundsBefore,
            x: cycle.interactionBoundsBefore.x + cycle.overflow.left,
            y: cycle.interactionBoundsBefore.y + cycle.overflow.top,
          }, 1);
      })
    : behavior.specialWindowCycles.length === 0;
  const specialVerificationPassed = behavior.specialAvailable
    ? behavior.specialSchedulerEvent === "SPECIAL_TRIGGER"
      && behavior.specialUserScale === specialVerificationUserScale
      && behavior.specialScaleChangeRejected === true
      && behavior.specialState === "SPECIAL"
      && behavior.specialAnimation === "Special"
      && behavior.specialLoop === false
      && behavior.specialDuration !== null
      && behavior.specialDuration > 0
      && behavior.specialProtectedState === "SPECIAL"
      && behavior.specialInactivityAfterClickMs !== null
      && behavior.specialInactivityAfterClickMs <= 100
      && behavior.specialDragAllowed === true
      && behavior.specialCompletedState === "IDLE"
      && specialWindowVerificationPassed
    : behavior.specialSchedulerEvent === "IDLE_TIMEOUT"
      && behavior.specialUserScale === null
      && behavior.specialScaleChangeRejected === null
      && behavior.specialState === null
      && behavior.specialAnimation === null
      && behavior.specialLoop === null
      && behavior.specialDuration === null
      && behavior.specialProtectedState === null
      && behavior.specialInactivityAfterClickMs === null
      && behavior.specialDragAllowed === null
      && behavior.specialCompletedState === null;
  const groundTolerance = 1.5;
  const sitGroundVerificationPassed =
    Math.abs(behavior.sitStartBottom - behavior.relaxBeforeSitBottom) <= groundTolerance
    && Math.abs(behavior.sitEndBottom - diagnostics.groundY) <= groundTolerance
    && behavior.sitTransitionBottomMax <= diagnostics.groundY + groundTolerance
    && Math.abs(behavior.relaxAfterSitBottom - behavior.relaxBeforeSitBottom) <= groundTolerance
    && behavior.relaxTransitionBottomMax <= diagnostics.groundY + groundTolerance
    && behavior.initialScaleY === diagnostics.effectiveScale
    && behavior.sitScaleY === diagnostics.effectiveScale;
  const behaviorInteractionBounds = [
    behavior.interactionBounds.initial,
    behavior.interactionBounds.move,
    behavior.interactionBounds.sit,
    behavior.interactionBounds.sleep,
  ];
  const interactionBoundsVerificationPassed = behaviorInteractionBounds.every((bounds) =>
    boundsInsideWindow(bounds, diagnostics.windowBounds))
    && (behavior.specialAvailable
      ? behavior.interactionBounds.special !== null
        && behavior.specialWindowCycles.length > 0
        && sameBounds(
          behavior.interactionBounds.special,
          behavior.specialWindowCycles[0]!.interactionBoundsDuring,
        )
      : behavior.interactionBounds.special === null);
  const expectedScaleAnimations = ["Relax", "Move", "Interact", "Sit", "Sleep"];
  const sharedAnimationScaleVerificationPassed =
    behavior.animationScaleChecks.length === expectedScaleAnimations.length
    && behavior.animationScaleChecks.every((check, index) =>
      check.animation === expectedScaleAnimations[index]
      && check.effectiveScale === specialEffectiveScale
      && check.displayScale === specialEffectiveScale
      && check.animationRevisionPreserved);
  const committedDragVerificationPassed =
    behavior.committedDrag.interactStateDuring === "INTERACT"
    && behavior.committedDrag.interactAnimationDuring === "Interact"
    && behavior.committedDrag.interactCompletionState === "IDLE"
    && behavior.committedDrag.interactCompletionKeptDrag
    && behavior.committedDrag.interactStateAfter === "IDLE"
    && behavior.committedDrag.sitStateDuring === "SIT"
    && behavior.committedDrag.sitAnimationDuring === "Sit"
    && behavior.committedDrag.sitStateAfter === "SIT"
    && behavior.committedDrag.sitAnimationAfter === "Sit"
    && behavior.committedDrag.sleepStateDuring === "SLEEP"
    && behavior.committedDrag.sleepAnimationDuring === "Sleep"
    && behavior.committedDrag.sleepStateAfter === "SLEEP"
    && behavior.committedDrag.sleepAnimationAfter === "Sleep";
  if (behavior.initialState !== "IDLE"
    || behavior.moveState !== "MOVE"
    || behavior.moveAnimation !== "Move"
    || behavior.interactFromMoveState !== "INTERACT"
    || behavior.interactAnimation !== "Interact"
    || behavior.interactLoop
    || behavior.inactivityAfterClickMs > 100
    || behavior.autoMovePlacementAfterClick !== "STATIONARY"
    || behavior.repeatClick.state !== "INTERACT"
    || !behavior.repeatClick.sameTrackEntry
    || !behavior.repeatClick.sameCompletionListener
    || !behavior.repeatClick.animationRevisionPreserved
    || !behavior.repeatClick.timelinePreserved
    || behavior.repeatClick.completionTransitionCount !== 1
    || behavior.sitState !== "SIT"
    || behavior.sitAnimation !== "Sit"
    || !behavior.sitLoop
    || behavior.sitLoopedState !== "SIT"
    || !behavior.sitTrackEntryPreserved
    || behavior.sitCompletionListenerAttached
    || !behavior.sitDecisionDeadlinePreserved
    || behavior.sitScheduledExitState !== "IDLE"
    || behavior.sitScheduledExitAnimation !== "Relax"
    || !sitGroundVerificationPassed
    || behavior.sitWakeState !== "IDLE"
    || behavior.sitInactivityAfterClickMs > 100
    || behavior.sitPostWakeAutomaticEvent !== "IDLE_TIMEOUT"
    || behavior.sleepState !== "SLEEP"
    || behavior.sleepAnimation !== "Sleep"
    || !behavior.sleepLoop
    || behavior.sleepWakeState !== "IDLE"
    || behavior.sleepInactivityAfterClickMs > 100
    || behavior.sleepPostWakeAutomaticEvent !== "IDLE_TIMEOUT"
    || !behavior.sleepWakeScalePreserved
    || !behavior.sleepWakeAnchorPreserved
    || !committedDragVerificationPassed
    || !specialVerificationPassed
    || !sharedAnimationScaleVerificationPassed
    || !interactionBoundsVerificationPassed
    || behavior.completedState !== "IDLE"
    || behavior.completedAnimation !== "Relax"
    || behavior.runtimeErrors.length) {
    throw new Error(`desktop behavior verification failed: ${JSON.stringify(behavior)}`);
  }

  const autoMoveStartBounds = win.getContentBounds();
  const autoMoveDirection: MoveDirection =
    autoMoveStartBounds.x + autoMoveStartBounds.width / 2
      < verifiedWorkArea.x + verifiedWorkArea.width / 2 ? 1 : -1;
  const autoMoveStart = await win.webContents.executeJavaScript(
    `window.spineDesktop.startAutoMoveForVerification(${autoMoveDirection})`,
    true,
  ) as BehaviorPlacementSnapshot;
  await new Promise<void>((resolve) => setTimeout(resolve, 250));
  const autoMoveMovingBounds = win.getContentBounds();
  const autoMoveClick = await win.webContents.executeJavaScript(
    "window.spineDesktop.clickForVerification()",
    true,
  ) as BehaviorPlacementSnapshot;
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  const autoMoveStoppedBounds = win.getContentBounds();
  await new Promise<void>((resolve) => setTimeout(resolve, 300));
  const autoMoveStableBounds = win.getContentBounds();
  const autoMoveCompletion = await win.webContents.executeJavaScript(
    "window.spineDesktop.completeInteractionForVerification()",
    true,
  ) as InteractionSnapshot;
  await new Promise<void>((resolve) => setTimeout(resolve, 300));
  const autoMovePostCompletionBounds = win.getContentBounds();
  if (autoMoveStart.state !== "MOVE"
    || autoMoveStart.placement !== "AUTO_MOVING"
    || autoMoveMovingBounds.x === autoMoveStartBounds.x
    || autoMoveClick.state !== "INTERACT"
    || autoMoveClick.placement !== "STATIONARY"
    || !sameBounds(autoMoveStoppedBounds, autoMoveStableBounds, 1)
    || autoMoveCompletion.state !== "IDLE"
    || !sameBounds(autoMoveStableBounds, autoMovePostCompletionBounds, 1)) {
    throw new Error(`Auto Move click ownership verification failed: ${JSON.stringify({
      autoMoveStart,
      autoMoveClick,
      autoMoveCompletion,
      autoMoveStartBounds,
      autoMoveMovingBounds,
      autoMoveStoppedBounds,
      autoMoveStableBounds,
      autoMovePostCompletionBounds,
    })}`);
  }
  const dndMoveStartBounds = win.getContentBounds();
  const dndMoveDirection: MoveDirection =
    dndMoveStartBounds.x + dndMoveStartBounds.width / 2 < verifiedWorkArea.x + verifiedWorkArea.width / 2
      ? 1
      : -1;
  await win.webContents.executeJavaScript(
    `window.spineDesktop.startAutoMoveForVerification(${dndMoveDirection})`,
    true,
  );
  await new Promise<void>((resolve) => setTimeout(resolve, 100));
  const dndMovingBounds = win.getContentBounds();
  const dndCancellation = await win.webContents.executeJavaScript(
    "window.spineDesktop.setDisturbanceModeForVerification('DND')",
    true,
  ) as BehaviorPlacementSnapshot;
  const dndStoppedBounds = win.getContentBounds();
  await new Promise<void>((resolve) => setTimeout(resolve, 100));
  const dndStableBounds = win.getContentBounds();
  await win.webContents.executeJavaScript(
    "window.spineDesktop.setDisturbanceModeForVerification('NORMAL')",
    true,
  );
  if (dndMovingBounds.x === dndMoveStartBounds.x
    || dndCancellation.state !== "IDLE"
    || dndCancellation.placement !== "STATIONARY"
    || !sameBounds(dndStoppedBounds, dndStableBounds, 1)) {
    throw new Error(`DND Auto Move cancellation verification failed: ${JSON.stringify({
      dndMoveStartBounds,
      dndMovingBounds,
      dndCancellation,
      dndStoppedBounds,
      dndStableBounds,
    })}`);
  }

  for (const dragScale of [0.75, 1.25, 1] as const) {
    await win.webContents.executeJavaScript(
      `window.spineDesktop.setUserScale(${dragScale})`,
      true,
    );
    const beforeDrag = win.getContentBounds();
    const dragInteractionBounds = await win.webContents.executeJavaScript(
      "window.spineDesktop.getInteractionSnapshot().bounds",
      true,
    ) as InteractionBounds;
    const startClient = {
      x: Math.round(dragInteractionBounds.x + dragInteractionBounds.width / 2),
      y: Math.round(dragInteractionBounds.y + dragInteractionBounds.height / 2),
    };
    const startScreen = {
      x: beforeDrag.x + startClient.x,
      y: beforeDrag.y + startClient.y,
    };
    const delta = {
      x: beforeDrag.x + beforeDrag.width + 48
        <= verifiedWorkArea.x + verifiedWorkArea.width ? 48 : -48,
      y: beforeDrag.y - 30 >= verifiedWorkArea.y ? -30 : 30,
    };
    const thresholdScreen = {
      x: startScreen.x + DESKTOP_DRAG_THRESHOLD,
      y: startScreen.y,
    };
    const endScreen = {
      x: startScreen.x + delta.x,
      y: startScreen.y + delta.y,
    };
    const request = { startClient, startScreen, thresholdScreen, endScreen };
    const dragVerification = await win.webContents.executeJavaScript(
      `window.spineDesktop.verifyPointerDrag(${JSON.stringify(request)})`,
      true,
    ) as DesktopDragVerification;
    const afterDrag = win.getContentBounds();
    const expectedDragBounds = dragContentBounds(
      beforeDrag,
      startScreen,
      endScreen,
      {
        x: verifiedWorkArea.x + 2,
        y: verifiedWorkArea.y + 2,
        width: Math.max(0, verifiedWorkArea.width - 4),
        height: Math.max(0, verifiedWorkArea.height - 4),
      },
      dragVerification.interactionBoundsBefore,
    );
    // Reversing facing mirrors the skeleton origin around the content center.
    const expectedLocalAnchor = {
      x: dragVerification.facingAfter === dragVerification.facingBefore
        ? dragVerification.localAnchorBefore.x
        : beforeDrag.width - dragVerification.localAnchorBefore.x,
      y: dragVerification.localAnchorBefore.y,
    };
    if (dragVerification.stateBefore !== "MOVE"
      || dragVerification.stateAfter !== "IDLE"
      || dragVerification.stateAfterCooldownProbe !== "IDLE"
      || dragVerification.animationAfter !== "Relax"
      || dragVerification.userScaleBefore !== dragScale
      || dragVerification.userScaleAfter !== dragScale
      || dragVerification.displayScaleBefore !== PRODUCTION_SCALE * (dragScale * diagnostics.modelFitScale)
      || dragVerification.displayScaleAfter !== PRODUCTION_SCALE * (dragScale * diagnostics.modelFitScale)
      || !samePoint(expectedLocalAnchor, dragVerification.localAnchorAfter, 0.01)
      || !sameBounds(afterDrag, expectedDragBounds, 1)
      || afterDrag.width !== beforeDrag.width
      || afterDrag.height !== beforeDrag.height
      || !boundsInsideWindow(dragVerification.interactionBoundsAfter, {
        x: 0,
        y: 0,
        width: afterDrag.width,
        height: afterDrag.height,
      })
      || dragVerification.runtimeErrors.length) {
      throw new Error(`desktop drag verification failed at ${dragScale}: ${JSON.stringify({
        beforeDrag,
        afterDrag,
        expectedDragBounds,
        dragVerification,
      })}`);
    }
  }

  const pointerBounds = await win.webContents.executeJavaScript(
    "window.spineDesktop.getInteractionSnapshot().bounds",
    true,
  ) as InteractionBounds;
  const dispatchRendererMouseMove = async (point: { x: number; y: number }): Promise<void> => {
    await win.webContents.executeJavaScript(
      `window.dispatchEvent(new MouseEvent("mousemove", { clientX: ${point.x}, clientY: ${point.y} }))`,
      true,
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  };
  const outsidePoint = { x: 1, y: 1 };
  await dispatchRendererMouseMove(outsidePoint);
  if (!mousePassthrough.ignoringMouse) {
    throw new Error("transparent window area unexpectedly captured mouse events");
  }

  const insidePoint = {
    x: Math.round(pointerBounds.x + pointerBounds.width / 2),
    y: Math.round(pointerBounds.y + pointerBounds.height / 2),
  };
  await dispatchRendererMouseMove(insidePoint);
  if (mousePassthrough.ignoringMouse) {
    throw new Error(`character interaction bounds did not capture mouse at ${JSON.stringify(insidePoint)}`);
  }
  win.webContents.sendInputEvent({
    type: "mouseDown",
    ...insidePoint,
    button: "left",
    clickCount: 1,
  });
  win.webContents.sendInputEvent({
    type: "mouseUp",
    ...insidePoint,
    button: "left",
    clickCount: 1,
  });
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  const pointerInteraction = await win.webContents.executeJavaScript(
    "window.spineDesktop.getInteractionSnapshot()",
    true,
  ) as InteractionSnapshot;
  if (pointerInteraction.state !== "INTERACT"
    || pointerInteraction.animation !== "Interact"
    || pointerInteraction.loop) {
    throw new Error(`character pointer click did not start Interact: ${JSON.stringify(pointerInteraction)}`);
  }
  const pointerCompletion = await win.webContents.executeJavaScript(
    "window.spineDesktop.completeInteractionForVerification()",
    true,
  ) as InteractionSnapshot;
  if (pointerCompletion.state !== "IDLE" || pointerCompletion.animation !== "Relax") {
    throw new Error(`character pointer Interact did not complete to Relax: ${JSON.stringify(pointerCompletion)}`);
  }
  await dispatchRendererMouseMove(outsidePoint);
  if (!mousePassthrough.ignoringMouse) {
    throw new Error("mouse passthrough was not restored after leaving interaction bounds");
  }
  await win.webContents.executeJavaScript(
    "new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
    true,
  );
  const image = await win.capturePage();
  const bitmap = image.toBitmap();
  let transparentPixels = 0;
  let visiblePixels = 0;
  for (let index = 3; index < bitmap.length; index += 4) {
    const alpha = bitmap[index]!;
    if (alpha === 0) transparentPixels++;
    else visiblePixels++;
  }
  if (!transparentPixels || !visiblePixels) {
    throw new Error(`captured desktop frame lacks mixed alpha: transparent=${transparentPixels}, visible=${visiblePixels}`);
  }
  const outputDir = join(projectRoot, ".cache");
  await mkdir(outputDir, { recursive: true });
  const screenshotPath = join(outputDir, "amiya-desktop-smoke.png");
  await writeFile(screenshotPath, image.toPNG());
  console.log(`[verify-desktop] Relax click -> Interact / Auto Move click cancellation / Sit+Sleep click -> Relax`);
  console.log("[verify-desktop] DND cancels Auto Move in place and preserves committed Special");
  console.log(`[verify-desktop] Sit ground correction ${diagnostics.sitPoseOffsetY.toFixed(3)}px; endpoints ${behavior.relaxBeforeSitBottom.toFixed(3)} -> ${behavior.sitStartBottom.toFixed(3)} -> ${behavior.sitEndBottom.toFixed(3)} -> ${behavior.relaxAfterSitBottom.toFixed(3)}`);
  console.log(`[verify-desktop] ground transition ranges: Relax->Sit ${behavior.sitTransitionBottomMin.toFixed(3)}..${behavior.sitTransitionBottomMax.toFixed(3)}; Sit->Relax ${behavior.relaxTransitionBottomMin.toFixed(3)}..${behavior.relaxTransitionBottomMax.toFixed(3)}`);
  console.log(`[verify-desktop] mouse passthrough outside -> capture inside -> Interact -> Relax -> passthrough outside`);
  console.log("[verify-desktop] smooth menu scale 100% -> 125% -> 75% -> 100%; fixed canvas and state/animation preserved");
  console.log("[verify-desktop] userScale 75% -> 125% -> 100%; anchor/state/DPI/interaction bounds stable");
  console.log(`[verify-desktop] Relax+Move+Sit+Sleep loop / Interact completion / optional SPECIAL ${behavior.specialAvailable ? `completed (${behavior.specialDuration?.toFixed(3)}s)` : "disabled for this model"}`);
  console.log("[verify-desktop] Sit loop keeps one TrackEntry, no completion listener, and one Scheduler deadline");
  console.log("[verify-desktop] Sit exits through its Scheduler deadline to Relax without immediate re-entry");
  console.log("[verify-desktop] repeated Interact clicks preserve timeline/listener; committed Drag preserves Interact/Sit/Sleep");
  if (behavior.specialWindowCycles.length) {
    const specialWindow = behavior.specialWindowCycles[0]!;
    console.log(`[verify-desktop] Special window ${specialWindow.normalContentBounds.width}x${specialWindow.normalContentBounds.height} -> ${specialWindow.expandedContentBounds.width}x${specialWindow.expandedContentBounds.height} -> ${specialWindow.restoredContentBounds.width}x${specialWindow.restoredContentBounds.height}; drag +20px; 10 cycles stable`);
  }
  console.log(`[verify-desktop] content size stable / window moved within workArea / WebGL alpha / mixed-alpha frame / 0 runtime errors`);
  console.log(`[verify-desktop] transparent=${transparentPixels}; visible=${visiblePixels}; screenshot: ${screenshotPath}`);
  win.destroy();
  app.quit();
  } catch (error) {
    session.abort();
    throw error;
  }
}

async function main(): Promise<void> {
  const {
    command,
    characterName: name,
    skin,
    modelType,
    switchSequence,
    stage3Fault,
  } = startupOptions;
  if (command === "verify-installed-assets") {
    const {verifyInstalledAssets}=await import("./verify-installed-assets.js");
    app.exit(await verifyInstalledAssets(projectRoot)?0:1);return;
  }
  if (command === "verify-installed") {
    await openSwitchableDesktopPreview("", undefined, undefined, undefined, {
      start: async ({ factory, requestDesktopExit }) => {
        const { verifyInstalledModels } = await import("./verify-installed-models.js");
        const passed = await verifyInstalledModels(factory, desktopHostLifecycle);
        await requestDesktopExit();
        app.exit(passed ? 0 : 1);
      },
    });
    return;
  }
  if (command === "product") {
    const acceptanceActivationFaultAtCreate = positiveInteger(
      process.env.SPINEPET_PRODUCT_ACCEPTANCE_FAIL_CREATE_AT,
    );
    const acceptanceDownloadFetch = createAcceptanceDownloadFetch(
      process.env.SPINEPET_PRODUCT_ACCEPTANCE_DOWNLOAD_BASE_URL,
    );
    await openSwitchableDesktopPreview("", undefined, undefined, undefined, {
      start: async ({
        factory,
        requestDesktopExit,
        setSessionExitStop,
        setExitRequest,
        setRecoveryRequest,
        setDesktopMenu,
        setVoiceEvents,
        setVoicePlayback,
      }) => {
        await startProductMode({
          projectRoot,
          desktopFactory: factory,
          requestDesktopExit,
          setSessionExitStop,
          setExitRequest,
          setRecoveryRequest,
          setDesktopMenu,
          setVoiceEvents,
          setVoicePlayback,
          createCharacterResolver: (assetsRoot) => new PrtsCharacterResolver({
            assetsRoot,
            loadPage: loadPrtsCharacterPage,
          }),
          loadCharacterPage: loadPrtsCharacterPage,
          hostLifecycle: desktopHostLifecycle,
          ...(acceptanceActivationFaultAtCreate !== undefined
            ? { acceptanceActivationFaultAtCreate }
            : {}),
          ...(acceptanceDownloadFetch ? { acceptanceDownloadFetch } : {}),
          ...(process.env.SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT
            ? { characterPackagesRoot: process.env.SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT }
            : {}),
        });
      },
    });
    return;
  }
  if (["resolve", "fetch", "validate", "run", "desktop", "debug", "verify-player", "verify-desktop", "verify-switch"].includes(command)) {
    if (command === "validate") {
      const manifestPath = localManifestPath(
        join(projectRoot, "assets", "characters"),
        name,
        skin,
        modelType,
      );
      const result = await validateManifestFile(manifestPath);
      console.log(`[validate] ${result.errors.length ? "invalid" : "valid"}; ${result.manifest.characterName}; Spine ${result.manifest.spineVersion ?? "unknown"}`);
      for (const error of result.errors) console.error(`[validate:error] ${error}`);
      app.exit(result.errors.length ? 1 : 0);
      return;
    }
    if (command === "debug" || command === "verify-player") {
      await openDebugPlayer(name, command === "verify-player", skin, modelType);
      return;
    }
    if (command === "run" || command === "desktop" || command === "verify-desktop") {
      const acceptedStage3Faults: Stage3AcceptanceFault[] = [
        "scale-delay",
        "expand-before",
        "expand-after",
        "restore-before",
        "restore-after",
        "restore-fail-all",
      ];
      if (stage3Fault && command !== "verify-desktop") {
        throw new Error("--stage3-fault is restricted to verify-desktop");
      }
      if (stage3Fault && !acceptedStage3Faults.includes(stage3Fault as Stage3AcceptanceFault)) {
        throw new Error(`Unknown Stage 3 acceptance fault ${stage3Fault}`);
      }
      await openDesktopPreview(
        name,
        command === "verify-desktop",
        skin,
        modelType,
        stage3Fault as Stage3AcceptanceFault | undefined,
      );
      return;
    }
    if (command === "verify-switch") {
      if (!switchSequence) throw new Error("verify-switch requires --sequence <角色/皮肤|...>");
      await openSwitchableDesktopPreview(name, skin, modelType, switchSequence);
      return;
    }
    if (command === "resolve") {
      await discover(name);
      app.quit();
      return;
    }
    if (command === "fetch") {
      await prepare(name, skin, modelType);
      app.quit();
      return;
    }
  }
  throw new Error(`未知命令 ${command}。用法: spinepet <resolve|fetch|validate|debug|desktop|verify-player|verify-desktop|verify-switch> <角色名> [--skin <皮肤名>] [--model <模型类型>]`);
}

function positiveInteger(value: string | undefined): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

if (productSingleInstanceAcquired) {
  app.whenReady().then(main).catch((error) => {
    console.error(error instanceof Error ? error.stack : error);
    app.exit(1);
  });
}

app.on("window-all-closed", () => {
  desktopHostLifecycle.onWindowAllClosed();
});

