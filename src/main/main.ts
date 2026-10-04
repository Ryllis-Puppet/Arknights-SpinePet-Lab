import { app, BrowserWindow, ipcMain, net, protocol, screen } from "electron";
import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";
import { loadLocalCharacterPackage, localManifestPath } from "./local-package.js";
import { characterPageUrl, parseCharacterPage } from "./prts.js";
import { downloadCharacter, hydrateResolved } from "./package-manager.js";
import { inspectAndExerciseRuntime, type RuntimeDiagnostics } from "./runtime-validator.js";
import { validateManifestFile } from "./validator.js";
import {
  advanceHorizontalPosition,
  DESKTOP_WINDOW_GEOMETRY,
  desktopWindowOptions,
  expandedContentBounds,
  initialDesktopPosition,
  type ViewportOverflow,
} from "./desktop-window.js";
import { BEHAVIOR_CONFIG, type MoveDirection } from "./fsm.js";
import { parseCliOptions } from "./cli.js";
import { DEFAULT_USER_SCALE, PRODUCTION_SCALE } from "./pose-ground.js";
import {
  containsInteractionPoint,
  MousePassthroughController,
  screenPointToContent,
  type InteractionBounds,
  type Point,
} from "./desktop-interaction.js";
import type { ModelKind, ResolvedCharacter } from "./types.js";

const projectRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
let quitWhenWindowsClose = false;
let activeAssetRoot = "";
let assetProtocolInstalled = false;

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

async function resolveViaPage(name: string): Promise<{ internalId: string; title: string; sourcePage: string }> {
  const sourcePage = characterPageUrl(name);
  const probe = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    await probe.loadURL(sourcePage);
    const html = await probe.webContents.executeJavaScript("document.documentElement.outerHTML", true);
    const parsed = parseCharacterPage(String(html), name);
    return { ...parsed, sourcePage };
  } finally {
    probe.destroy();
  }
}

async function discover(name: string): Promise<ResolvedCharacter> {
  const assetsRoot = join(projectRoot, "assets", "characters");
  console.log(`[resolve] PRTS 角色页: ${characterPageUrl(name)}`);
  const page = await resolveViaPage(name);
  console.log(`[resolve] ${page.title} -> ${page.internalId}`);
  const resolved = await hydrateResolved(
    page.title,
    page.sourcePage,
    page.internalId,
    assetsRoot,
  );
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
    return net.fetch(pathToFileURL(target).href);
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
    quitWhenWindowsClose = true;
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
  sitState: string;
  sitAnimation: string;
  sitLoop: boolean;
  sitCompletedState: string;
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
  interactFromSitState: string;
  sleepState: string;
  sleepAnimation: string;
  sleepLoop: boolean;
  interactFromSleepState: string;
  specialAvailable: boolean;
  specialSchedulerEvent: string | null;
  specialState: string | null;
  specialAnimation: string | null;
  specialLoop: boolean | null;
  specialDuration: number | null;
  specialProtectedState: string | null;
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

interface DesktopMousePassthrough {
  readonly ignoringMouse: boolean;
  refresh(): void;
  dispose(): void;
}

interface SpecialWindowSnapshot {
  expanded: boolean;
  normalContentBounds: Electron.Rectangle;
  contentBounds: Electron.Rectangle;
  normalWindowBounds: Electron.Rectangle;
  windowBounds: Electron.Rectangle;
  offset: Point;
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
  ipcMain.on("desktop:update-pointer", onPointer);
  ipcMain.on("desktop:clear-pointer", onPointerCleared);

  return {
    get ignoringMouse() {
      return controller.ignoringMouse;
    },
    refresh,
    dispose: () => {
      ipcMain.removeListener("desktop:set-interaction-bounds", onInteractionBounds);
      ipcMain.removeListener("desktop:update-pointer", onPointer);
      ipcMain.removeListener("desktop:clear-pointer", onPointerCleared);
    },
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
  onWindowChanged?: () => void,
): () => void {
  let normalContentBounds: Electron.Rectangle | undefined;
  let normalWindowBounds: Electron.Rectangle | undefined;

  const snapshot = (expanded: boolean): SpecialWindowSnapshot => {
    const contentBounds = win.getContentBounds();
    const windowBounds = win.getBounds();
    const normalContent = normalContentBounds ?? contentBounds;
    return {
      expanded,
      normalContentBounds: { ...normalContent },
      contentBounds: { ...contentBounds },
      normalWindowBounds: { ...(normalWindowBounds ?? windowBounds) },
      windowBounds: { ...windowBounds },
      offset: {
        x: normalContent.x - contentBounds.x,
        y: normalContent.y - contentBounds.y,
      },
    };
  };

  ipcMain.handle("desktop:expand-special-window", (event, value: unknown) => {
    if (event.sender !== win.webContents || !isViewportOverflow(value)) {
      throw new Error("Invalid Special window expansion request");
    }
    if (normalContentBounds) return snapshot(true);
    normalContentBounds = { ...win.getContentBounds() };
    normalWindowBounds = { ...win.getBounds() };
    const target = expandedContentBounds(normalContentBounds, value);
    const expanded = target.x !== normalContentBounds.x
      || target.y !== normalContentBounds.y
      || target.width !== normalContentBounds.width
      || target.height !== normalContentBounds.height;
    if (expanded) {
      win.setContentBounds(target, false);
      onWindowChanged?.();
    }
    const result = snapshot(expanded);
    if (!expanded) {
      normalContentBounds = undefined;
      normalWindowBounds = undefined;
    }
    return result;
  });

  ipcMain.handle("desktop:restore-special-window", (event) => {
    if (event.sender !== win.webContents) {
      throw new Error("Invalid Special window restore request");
    }
    if (!normalContentBounds) return snapshot(false);
    const restoreBounds = normalContentBounds;
    win.setContentBounds(restoreBounds, false);
    normalContentBounds = undefined;
    normalWindowBounds = undefined;
    onWindowChanged?.();
    const contentBounds = win.getContentBounds();
    const windowBounds = win.getBounds();
    return {
      expanded: false,
      normalContentBounds: { ...restoreBounds },
      contentBounds: { ...contentBounds },
      normalWindowBounds: { ...windowBounds },
      windowBounds: { ...windowBounds },
      offset: { x: 0, y: 0 },
    } satisfies SpecialWindowSnapshot;
  });

  return () => {
    ipcMain.removeHandler("desktop:expand-special-window");
    ipcMain.removeHandler("desktop:restore-special-window");
  };
}

function isViewportOverflow(value: unknown): value is ViewportOverflow {
  if (!value || typeof value !== "object") return false;
  const overflow = value as Partial<ViewportOverflow>;
  return [overflow.left, overflow.right, overflow.top, overflow.bottom].every((amount) =>
    Number.isInteger(amount) && (amount ?? -1) >= 0 && (amount ?? Infinity) <= 8_192);
}

function installDesktopMovement(win: BrowserWindow, onWindowMoved?: () => void): () => void {
  let direction: MoveDirection | 0 = 0;
  const lockedWindowBounds = win.getBounds();
  const lockedContentBounds = win.getContentBounds();
  const contentOffset = {
    x: lockedContentBounds.x - lockedWindowBounds.x,
    y: lockedContentBounds.y - lockedWindowBounds.y,
  };
  let exactX = lockedWindowBounds.x;
  let lastTick = performance.now();

  const stop = (notifyRenderer: boolean): void => {
    direction = 0;
    if (notifyRenderer && !win.isDestroyed()) win.webContents.send("desktop:movement-ended");
  };

  const onMovement = (event: Electron.IpcMainEvent, requestedDirection: unknown): void => {
    if (event.sender !== win.webContents) return;
    if (requestedDirection !== -1 && requestedDirection !== 0 && requestedDirection !== 1) return;
    direction = requestedDirection;
    exactX = win.getBounds().x;
    lastTick = performance.now();
  };
  ipcMain.on("desktop:set-movement", onMovement);

  const timer = setInterval(() => {
    const now = performance.now();
    const deltaSeconds = Math.min(0.1, Math.max(0, now - lastTick) / 1_000);
    lastTick = now;
    if (!direction || win.isDestroyed()) return;
    const bounds = win.getBounds();
    const displayWorkArea = screen.getPrimaryDisplay().workArea;
    const workArea = {
      x: displayWorkArea.x + 2,
      y: displayWorkArea.y + 2,
      width: Math.max(0, displayWorkArea.width - 4),
      height: Math.max(0, displayWorkArea.height - 4),
    };
    const step = advanceHorizontalPosition(
      exactX,
      lockedWindowBounds.width,
      workArea,
      direction,
      BEHAVIOR_CONFIG.moveSpeedPixelsPerSecond,
      deltaSeconds,
    );
    exactX = step.x;
    const x = Math.round(exactX);
    const y = Math.min(
      workArea.y + workArea.height - lockedWindowBounds.height,
      Math.max(workArea.y, bounds.y),
    );
    const contentBounds = win.getContentBounds();
    if (x !== bounds.x || y !== bounds.y
      || contentBounds.width !== lockedContentBounds.width
      || contentBounds.height !== lockedContentBounds.height) {
      win.setContentBounds({
        x: x + contentOffset.x,
        y: y + contentOffset.y,
        width: lockedContentBounds.width,
        height: lockedContentBounds.height,
      }, false);
      onWindowMoved?.();
    }
    if (step.reachedBoundary) stop(true);
  }, 16);

  return () => {
    clearInterval(timer);
    ipcMain.removeListener("desktop:set-movement", onMovement);
  };
}

async function openDesktopPreview(
  name: string,
  verifyOnly: boolean,
  skin?: string,
  modelType?: ModelKind,
): Promise<void> {
  const localPackage = await loadDebugPackage(name, skin, modelType);
  const preload = join(projectRoot, "dist", "renderer", "desktop-preload.cjs");
  const win = new BrowserWindow(desktopWindowOptions(preload));
  const mousePassthrough = installDesktopMousePassthrough(win);
  win.once("closed", mousePassthrough.dispose);
  const displayWorkArea = screen.getPrimaryDisplay().workArea;
  const placementArea = {
    x: displayWorkArea.x + 2,
    y: displayWorkArea.y + 2,
    width: Math.max(0, displayWorkArea.width - 4),
    height: Math.max(0, displayWorkArea.height - 4),
  };
  const initialPosition = initialDesktopPosition(win.getBounds(), placementArea);
  const initialWindowBounds = win.getBounds();
  const initialContentBounds = win.getContentBounds();
  win.setContentBounds({
    x: initialPosition.x + initialContentBounds.x - initialWindowBounds.x,
    y: initialPosition.y + initialContentBounds.y - initialWindowBounds.y,
    width: DESKTOP_WINDOW_GEOMETRY.width,
    height: DESKTOP_WINDOW_GEOMETRY.height,
  }, false);
  win.setAlwaysOnTop(true);
  win.setSkipTaskbar(true);
  win.setMenuBarVisibility(false);
  const disposeSpecialWindow = installDesktopSpecialWindow(win, mousePassthrough.refresh);
  win.once("closed", disposeSpecialWindow);
  const renderer = join(projectRoot, "dist", "renderer", "desktop.html");
  await win.loadFile(renderer, {
    query: {
      assetBase: "spine-asset://model/",
      ...(process.env.SPINEPET_DEBUG_TIMING === "1" ? { behaviorTiming: "debug" } : {}),
    },
  });
  const diagnostics = await win.webContents.executeJavaScript(
    "window.spineDesktopReady",
    true,
  ) as DesktopDiagnostics;
  if (diagnostics.runtimeErrors.length) {
    throw new Error(`desktop renderer runtime errors:\n${diagnostics.runtimeErrors.join("\n")}`);
  }
  console.log(`[desktop] ${diagnostics.characterName} / ${diagnostics.skin} / ${diagnostics.modelType}; ${diagnostics.animation}; Spine ${diagnostics.spineVersion}`);
  console.log(`[desktop] ${diagnostics.logicalSize.width}x${diagnostics.logicalSize.height} logical; ${diagnostics.pixelSize.width}x${diagnostics.pixelSize.height} pixels; DPR ${diagnostics.devicePixelRatio}`);
  console.log(`[desktop] WebGL alpha=${diagnostics.contextAlpha}; premultipliedAlpha=${diagnostics.premultipliedAlpha}; transparent surfaces=${diagnostics.transparentSurfaces}`);
  console.log(`[desktop] render bounds=${JSON.stringify(diagnostics.renderBounds)}; interaction bounds=${JSON.stringify(diagnostics.interactionBounds)}; window bounds=${JSON.stringify(diagnostics.windowBounds)}`);
  console.log(`[desktop] scale=${diagnostics.productionScale}*${diagnostics.userScale}=${diagnostics.effectiveScale}; Relax bottom=${diagnostics.relaxBottom.toFixed(3)}; Sit bottom=${diagnostics.sitBottom.toFixed(3)}; delta=${diagnostics.groundDelta.toFixed(3)}; Sit offset=${diagnostics.sitPoseOffsetY.toFixed(3)}px`);
  const disposeMovement = installDesktopMovement(win, mousePassthrough.refresh);
  win.once("closed", disposeMovement);

  if (!verifyOnly) {
    quitWhenWindowsClose = true;
    win.show();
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
    || diagnostics.userScale !== DEFAULT_USER_SCALE
    || diagnostics.effectiveScale !== PRODUCTION_SCALE * DEFAULT_USER_SCALE
    || Math.abs(diagnostics.sitPoseOffsetY + diagnostics.groundDelta * diagnostics.effectiveScale) > 1e-6) {
    throw new Error(`desktop scale/pose correction mismatch: ${JSON.stringify(diagnostics)}`);
  }
  if (!win.isAlwaysOnTop()) throw new Error("desktop window is not always on top");
  const contentBounds = win.getContentBounds();
  if (contentBounds.width !== diagnostics.logicalSize.width || contentBounds.height !== diagnostics.logicalSize.height) {
    throw new Error(`window/content geometry mismatch: ${JSON.stringify(contentBounds)} vs ${JSON.stringify(diagnostics.logicalSize)}`);
  }
  if (!boundsInsideWindow(diagnostics.interactionBounds, diagnostics.windowBounds)
    || diagnostics.interactionBounds.width * diagnostics.interactionBounds.height
      >= diagnostics.windowBounds.width * diagnostics.windowBounds.height * 0.75) {
    throw new Error(`desktop interaction bounds are not a bounded character region: ${JSON.stringify(diagnostics)}`);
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
  if (afterMove.x < verifiedWorkArea.x
    || afterMove.x + afterMove.width > verifiedWorkArea.x + verifiedWorkArea.width
    || afterMove.y < verifiedWorkArea.y
    || afterMove.y + afterMove.height > verifiedWorkArea.y + verifiedWorkArea.height) {
    throw new Error(`desktop window escaped workArea: ${JSON.stringify(afterMove)} vs ${JSON.stringify(verifiedWorkArea)}`);
  }
  const specialWindowVerificationPassed = behavior.specialAvailable
    ? behavior.specialWindowCycles.length === 10
      && behavior.specialWindowCycles.every((cycle) => {
        const expectedExpanded = expandedContentBounds(cycle.normalContentBounds, cycle.overflow);
        const shiftedRenderBounds = {
          ...cycle.renderBounds,
          x: cycle.renderBounds.x + cycle.overflow.left,
          y: cycle.renderBounds.y + cycle.overflow.top,
        };
        const shouldExpand = Object.values(cycle.overflow).some((amount) => amount > 0);
        return cycle.expanded === shouldExpand
          && sameBounds(cycle.expandedContentBounds, expectedExpanded, 1)
          && cycle.restoredContentBounds.width === DESKTOP_WINDOW_GEOMETRY.width
          && cycle.restoredContentBounds.height === DESKTOP_WINDOW_GEOMETRY.height
          && sameBounds(cycle.restoredContentBounds, cycle.normalContentBounds, 1)
          && sameBounds(cycle.restoredWindowBounds, cycle.normalWindowBounds, 1)
          && cycle.expandedLogicalSize.width === cycle.expandedContentBounds.width
          && cycle.expandedLogicalSize.height === cycle.expandedContentBounds.height
          && cycle.restoredLogicalSize.width === DESKTOP_WINDOW_GEOMETRY.width
          && cycle.restoredLogicalSize.height === DESKTOP_WINDOW_GEOMETRY.height
          && cycle.expandedPixelSize.width
            === Math.round(cycle.expandedLogicalSize.width * diagnostics.devicePixelRatio)
          && cycle.expandedPixelSize.height
            === Math.round(cycle.expandedLogicalSize.height * diagnostics.devicePixelRatio)
          && cycle.restoredPixelSize.width === diagnostics.pixelSize.width
          && cycle.restoredPixelSize.height === diagnostics.pixelSize.height
          && samePoint(cycle.normalDesktopAnchor, cycle.expandedDesktopAnchor, 1)
          && samePoint(cycle.normalDesktopAnchor, cycle.restoredDesktopAnchor, 1)
          && cycle.scaleBefore === diagnostics.effectiveScale
          && cycle.scaleDuring === diagnostics.effectiveScale
          && cycle.scaleAfter === diagnostics.effectiveScale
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
      && behavior.specialState === "SPECIAL"
      && behavior.specialAnimation === "Special"
      && behavior.specialLoop === false
      && behavior.specialDuration !== null
      && behavior.specialDuration > 0
      && behavior.specialProtectedState === "SPECIAL"
      && behavior.specialCompletedState === "IDLE"
      && specialWindowVerificationPassed
    : behavior.specialSchedulerEvent === "IDLE_TIMEOUT"
      && behavior.specialState === null
      && behavior.specialAnimation === null
      && behavior.specialLoop === null
      && behavior.specialDuration === null
      && behavior.specialProtectedState === null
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
  if (behavior.initialState !== "IDLE"
    || behavior.moveState !== "MOVE"
    || behavior.moveAnimation !== "Move"
    || behavior.interactFromMoveState !== "INTERACT"
    || behavior.interactAnimation !== "Interact"
    || behavior.interactLoop
    || behavior.inactivityAfterClickMs > 100
    || behavior.sitState !== "SIT"
    || behavior.sitAnimation !== "Sit"
    || behavior.sitLoop
    || behavior.sitCompletedState !== "SIT"
    || !sitGroundVerificationPassed
    || behavior.interactFromSitState !== "INTERACT"
    || behavior.sleepState !== "SLEEP"
    || behavior.sleepAnimation !== "Sleep"
    || !behavior.sleepLoop
    || behavior.interactFromSleepState !== "INTERACT"
    || !specialVerificationPassed
    || !interactionBoundsVerificationPassed
    || behavior.completedState !== "IDLE"
    || behavior.completedAnimation !== "Relax"
    || behavior.runtimeErrors.length) {
    throw new Error(`desktop behavior verification failed: ${JSON.stringify(behavior)}`);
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
  console.log(`[verify-desktop] IDLE -> MOVE -> INTERACT / IDLE -> SIT -> SLEEP / click wake-up`);
  console.log(`[verify-desktop] Sit ground correction ${diagnostics.sitPoseOffsetY.toFixed(3)}px; endpoints ${behavior.relaxBeforeSitBottom.toFixed(3)} -> ${behavior.sitStartBottom.toFixed(3)} -> ${behavior.sitEndBottom.toFixed(3)} -> ${behavior.relaxAfterSitBottom.toFixed(3)}`);
  console.log(`[verify-desktop] ground transition ranges: Relax->Sit ${behavior.sitTransitionBottomMin.toFixed(3)}..${behavior.sitTransitionBottomMax.toFixed(3)}; Sit->Relax ${behavior.relaxTransitionBottomMin.toFixed(3)}..${behavior.relaxTransitionBottomMax.toFixed(3)}`);
  console.log(`[verify-desktop] mouse passthrough outside -> capture inside -> Interact -> Relax -> passthrough outside`);
  console.log(`[verify-desktop] Relax+Move+Sleep loop / Interact+Sit completion / optional SPECIAL ${behavior.specialAvailable ? `completed (${behavior.specialDuration?.toFixed(3)}s)` : "disabled for this model"}`);
  if (behavior.specialWindowCycles.length) {
    const specialWindow = behavior.specialWindowCycles[0]!;
    console.log(`[verify-desktop] Special window ${specialWindow.normalContentBounds.width}x${specialWindow.normalContentBounds.height} -> ${specialWindow.expandedContentBounds.width}x${specialWindow.expandedContentBounds.height} -> ${specialWindow.restoredContentBounds.width}x${specialWindow.restoredContentBounds.height}; 10 cycles stable`);
  }
  console.log(`[verify-desktop] content size stable / window moved within workArea / WebGL alpha / mixed-alpha frame / 0 runtime errors`);
  console.log(`[verify-desktop] transparent=${transparentPixels}; visible=${visiblePixels}; screenshot: ${screenshotPath}`);
  win.destroy();
  app.quit();
}

async function main(): Promise<void> {
  const { command, characterName: name, skin, modelType } = parseCliOptions(cliArgs());
  if (["resolve", "fetch", "validate", "run", "desktop", "debug", "verify-player", "verify-desktop"].includes(command)) {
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
      await openDesktopPreview(name, command === "verify-desktop", skin, modelType);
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
  throw new Error(`未知命令 ${command}。用法: spinepet <resolve|fetch|validate|debug|desktop|verify-player|verify-desktop> <角色名> [--skin <皮肤名>] [--model <模型类型>]`);
}

app.whenReady().then(main).catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  app.exit(1);
});

app.on("window-all-closed", () => {
  if (quitWhenWindowsClose) app.quit();
});

