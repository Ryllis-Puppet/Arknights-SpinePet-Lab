import { app, BrowserWindow } from "electron";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { characterPageUrl, parseCharacterPage } from "./prts.js";
import { downloadCharacter, hydrateResolved } from "./package-manager.js";
import { validateManifestFile } from "./validator.js";

const projectRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
let quitWhenWindowsClose = false;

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

async function main(): Promise<void> {
  const [command = "run", name = "阿米娅(医疗)"] = cliArgs();
  if (["resolve", "fetch", "validate", "run", "debug"].includes(command)) {
    if (command === "validate") {
      const manifestPath = join(projectRoot, "assets", "characters", name, "默认", "基建", "manifest.json");
      const result = await validateManifestFile(manifestPath);
      console.log(`[validate] ${result.errors.length ? "invalid" : "valid"}; ${result.manifest.characterName}; Spine ${result.manifest.spineVersion ?? "unknown"}`);
      for (const error of result.errors) console.error(`[validate:error] ${error}`);
      app.exit(result.errors.length ? 1 : 0);
      return;
    }
    const result = await prepare(name);
    if (command === "resolve" || command === "fetch") {
      app.quit();
      return;
    }
    const win = new BrowserWindow({
      width: command === "debug" ? 920 : 520,
      height: command === "debug" ? 720 : 520,
      transparent: command !== "debug",
      frame: command === "debug",
      backgroundColor: command === "debug" ? "#15181d" : "#00000000",
      alwaysOnTop: command !== "debug",
      resizable: command === "debug",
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
        mode: command,
      },
    });
    quitWhenWindowsClose = true;
    if (command !== "debug") win.setSkipTaskbar(true);
    return;
  }
  throw new Error(`未知命令 ${command}。用法: spinepet <resolve|fetch|validate|debug|run> <角色名>`);
}

app.whenReady().then(main).catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  app.exit(1);
});

app.on("window-all-closed", () => {
  if (quitWhenWindowsClose) app.quit();
});

