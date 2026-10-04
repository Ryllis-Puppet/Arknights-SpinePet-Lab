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
  initialDesktopPosition,
} from "./desktop-window.js";
import { BEHAVIOR_CONFIG, type MoveDirection } from "./fsm.js";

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

async function prepare(name: string) {
  console.log(`[resolve] PRTS 角色页: ${characterPageUrl(name)}`);
  const page = await resolveViaPage(name);
  console.log(`[resolve] ${page.title} -> ${page.internalId}`);
  const resolved = await hydrateResolved(page.title, page.sourcePage, page.internalId);
  const models = Object.entries(resolved.meta.skin).flatMap(([skin, entries]) =>
    Object.keys(entries).map((kind) => `${skin}/${kind}`),
  );
  console.log(`[resolve] 可用模型: ${models.join(", ")}`);
  const result = await downloadCharacter(resolved, join(projectRoot, "assets", "characters"));
  console.log(`[download] ${result.manifest.files.map((file) => file.file).join(", ")}`);
  console.log(`[cache] ${result.cacheHits}/${result.manifest.files.length} files reused`);
  console.log(`[validate] ${result.manifest.validation.status}; Spine ${result.manifest.spineVersion ?? "unknown"}`);
  console.log(`[manifest] ${result.manifestPath}`);
  return result;
}

async function loadDebugPackage(name: string) {
  const manifestPath = localManifestPath(
    join(projectRoot, "assets", "characters"),
    name,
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
): Promise<void> {
  const localPackage = await loadDebugPackage(name);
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
  renderedBounds: { x: number; y: number; width: number; height: number };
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
  interactFromSitState: string;
  sleepState: string;
  sleepAnimation: string;
  sleepLoop: boolean;
  interactFromSleepState: string;
  specialAvailable: boolean;
  specialSchedulerEvent: string | null;
  completedState: string;
  completedAnimation: string;
  runtimeErrors: string[];
}

function installDesktopMovement(win: BrowserWindow): () => void {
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
    }
    if (step.reachedBoundary) stop(true);
  }, 16);

  return () => {
    clearInterval(timer);
    ipcMain.removeListener("desktop:set-movement", onMovement);
  };
}

async function openDesktopPreview(name: string, verifyOnly: boolean): Promise<void> {
  const localPackage = await loadDebugPackage(name);
  const preload = join(projectRoot, "dist", "renderer", "desktop-preload.cjs");
  const win = new BrowserWindow(desktopWindowOptions(preload));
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
  console.log(`[desktop] ${diagnostics.characterName}; ${diagnostics.animation}; Spine ${diagnostics.spineVersion}`);
  console.log(`[desktop] ${diagnostics.logicalSize.width}x${diagnostics.logicalSize.height} logical; ${diagnostics.pixelSize.width}x${diagnostics.pixelSize.height} pixels; DPR ${diagnostics.devicePixelRatio}`);
  console.log(`[desktop] WebGL alpha=${diagnostics.contextAlpha}; premultipliedAlpha=${diagnostics.premultipliedAlpha}; transparent surfaces=${diagnostics.transparentSurfaces}`);
  console.log(`[desktop] bounds=${JSON.stringify(diagnostics.renderedBounds)}; padding=${diagnostics.safePadding}`);
  const disposeMovement = installDesktopMovement(win);
  win.once("closed", disposeMovement);

  if (!verifyOnly) {
    quitWhenWindowsClose = true;
    win.show();
    return;
  }

  if (diagnostics.animation !== "Relax") throw new Error(`desktop default animation is ${diagnostics.animation}, expected Relax`);
  if (!diagnostics.webgl || !diagnostics.contextAlpha || !diagnostics.transparentSurfaces) {
    throw new Error(`desktop transparency prerequisites failed: ${JSON.stringify(diagnostics)}`);
  }
  if (diagnostics.rendererResolution !== diagnostics.devicePixelRatio) {
    throw new Error(`renderer resolution ${diagnostics.rendererResolution} does not match DPR ${diagnostics.devicePixelRatio}`);
  }
  if (!win.isAlwaysOnTop()) throw new Error("desktop window is not always on top");
  const contentBounds = win.getContentBounds();
  if (contentBounds.width !== diagnostics.logicalSize.width || contentBounds.height !== diagnostics.logicalSize.height) {
    throw new Error(`window/content geometry mismatch: ${JSON.stringify(contentBounds)} vs ${JSON.stringify(diagnostics.logicalSize)}`);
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
    || behavior.interactFromSitState !== "INTERACT"
    || behavior.sleepState !== "SLEEP"
    || behavior.sleepAnimation !== "Sleep"
    || !behavior.sleepLoop
    || behavior.interactFromSleepState !== "INTERACT"
    || behavior.specialAvailable
    || behavior.specialSchedulerEvent !== "IDLE_TIMEOUT"
    || behavior.completedState !== "IDLE"
    || behavior.completedAnimation !== "Relax"
    || behavior.runtimeErrors.length) {
    throw new Error(`desktop behavior verification failed: ${JSON.stringify(behavior)}`);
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
  console.log(`[verify-desktop] Relax+Move+Sleep loop / Interact+Sit completion / optional SPECIAL disabled for this model`);
  console.log(`[verify-desktop] content size stable / window moved within workArea / WebGL alpha / mixed-alpha frame / 0 runtime errors`);
  console.log(`[verify-desktop] transparent=${transparentPixels}; visible=${visiblePixels}; screenshot: ${screenshotPath}`);
  win.destroy();
  app.quit();
}

async function main(): Promise<void> {
  const [command = "desktop", name = "阿米娅(医疗)"] = cliArgs();
  if (["resolve", "fetch", "validate", "run", "desktop", "debug", "verify-player", "verify-desktop"].includes(command)) {
    if (command === "validate") {
      const manifestPath = localManifestPath(join(projectRoot, "assets", "characters"), name);
      const result = await validateManifestFile(manifestPath);
      console.log(`[validate] ${result.errors.length ? "invalid" : "valid"}; ${result.manifest.characterName}; Spine ${result.manifest.spineVersion ?? "unknown"}`);
      for (const error of result.errors) console.error(`[validate:error] ${error}`);
      app.exit(result.errors.length ? 1 : 0);
      return;
    }
    if (command === "debug" || command === "verify-player") {
      await openDebugPlayer(name, command === "verify-player");
      return;
    }
    if (command === "run" || command === "desktop" || command === "verify-desktop") {
      await openDesktopPreview(name, command === "verify-desktop");
      return;
    }
    if (command === "resolve" || command === "fetch") {
      await prepare(name);
      app.quit();
      return;
    }
  }
  throw new Error(`未知命令 ${command}。用法: spinepet <resolve|fetch|validate|debug|desktop|verify-player|verify-desktop> <角色名>`);
}

app.whenReady().then(main).catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  app.exit(1);
});

app.on("window-all-closed", () => {
  if (quitWhenWindowsClose) app.quit();
});

