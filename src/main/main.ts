import { app, BrowserWindow, net, protocol } from "electron";
import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";
import { loadLocalCharacterPackage, localManifestPath } from "./local-package.js";
import { characterPageUrl, parseCharacterPage } from "./prts.js";
import { downloadCharacter, hydrateResolved } from "./package-manager.js";
import { inspectAndExerciseRuntime, type RuntimeDiagnostics } from "./runtime-validator.js";
import { validateManifestFile } from "./validator.js";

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

async function main(): Promise<void> {
  const [command = "run", name = "阿米娅(医疗)"] = cliArgs();
  if (["resolve", "fetch", "validate", "run", "debug", "verify-player"].includes(command)) {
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
    const result = await prepare(name);
    if (command === "resolve" || command === "fetch") {
      app.quit();
      return;
    }
    const win = new BrowserWindow({
      width: 520,
      height: 520,
      transparent: true,
      frame: false,
      backgroundColor: "#00000000",
      alwaysOnTop: true,
      resizable: false,
      hasShadow: false,
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
      },
    });
    const renderer = join(projectRoot, "dist", "renderer", "index.html");
    await win.loadFile(renderer, {
      query: {
        manifest: result.manifestPath,
        mode: "run",
      },
    });
    quitWhenWindowsClose = true;
    win.setSkipTaskbar(true);
    return;
  }
  throw new Error(`未知命令 ${command}。用法: spinepet <resolve|fetch|validate|debug|run|verify-player> <角色名>`);
}

app.whenReady().then(main).catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  app.exit(1);
});

app.on("window-all-closed", () => {
  if (quitWhenWindowsClose) app.quit();
});

