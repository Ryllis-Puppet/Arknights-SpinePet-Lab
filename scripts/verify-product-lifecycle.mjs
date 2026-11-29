import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { PNG } from "pngjs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
if (!process.versions.electron) {
  const { default: electron } = await import("electron");
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const result = await promisify(execFile)(electron, [fileURLToPath(import.meta.url)], { cwd: root, env, timeout: 60_000, windowsHide: true });
  process.stdout.write(result.stdout); process.stderr.write(result.stderr);
} else {
  const { app, BrowserWindow, Tray } = await import("electron");
  const evidence = await mkdtemp(join(root, ".cache", "product-lifecycle-"));
  app.setPath("userData", evidence);
  await writeFile(join(evidence, "voice-settings.json"), JSON.stringify({ schemaVersion: 1, enabled: false, volume: 0, autoChatEnabled: false, defaultLocale: "日语", characterOverrides: {} }));
  process.env.SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT = join(root, "assets", "characters");
  const { ProductionDesktopSessionFactory } = await import("../dist/main/production-desktop-session-factory.js");
  const create = ProductionDesktopSessionFactory.prototype.create;
  let runtime;
  ProductionDesktopSessionFactory.prototype.create = async function (prepared) {
    runtime = await create.call(this, prepared); return runtime;
  };
  let productTray;
  const setContextMenu = Tray.prototype.setContextMenu;
  Tray.prototype.setContextMenu = function (menu) {
    productTray = this;
    return setContextMenu.call(this, menu);
  };
  process.argv = [process.argv[0], join(root, "dist/main/main.js"), "product"];
  await import("../dist/main/main.js");
  void app.whenReady().then(async () => {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const deadline = setTimeout(() => { console.error("product lifecycle timed out"); app.exit(1); }, 50_000);
  try {
    let manager, snapshot;
    // Startup validates the entire local catalog in a lower-priority worker.
    // Allow larger local catalogs to finish within the existing 50-second guard.
    for (let i = 0; i < 800; i++) {
      manager = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes("management.html"));
      snapshot = await manager?.webContents.executeJavaScript("window.spinePetProduct?.getSnapshot()").catch(() => undefined);
      if (snapshot?.app.phase === "READY") break;
      await wait(50);
    }
    assert.equal(snapshot?.app.phase, "READY");
    assert.equal(snapshot.session.phase, "NONE");
    const firstManager = manager;
    const closing = firstManager.webContents.executeJavaScript(
      'document.querySelector("#window-controls button:last-child").click()', true,
    );
    await closing.catch(error => { if (!firstManager.isDestroyed()) throw error; });
    for (let i = 0; i < 100 && !firstManager.isDestroyed(); i++) await wait(20);
    assert.ok(firstManager.isDestroyed(), "the close button must close the management window");
    assert.ok(productTray && !productTray.isDestroyed(), "closing the management window must leave the tray running");
    Tray.prototype.setContextMenu = setContextMenu;
    productTray.emit("click");
    for (let i = 0; i < 100; i++) {
      manager = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes("management.html"));
      snapshot = await manager?.webContents.executeJavaScript("window.spinePetProduct?.getSnapshot()").catch(() => undefined);
      if (manager?.isVisible() && snapshot?.app.managementWindowOpen) break;
      await wait(20);
    }
    assert.ok(manager?.isVisible() && snapshot?.app.managementWindowOpen, "the tray must reopen the management window");
    assert.equal(snapshot.app.phase, "READY");
    console.log("[product-lifecycle] closing the management window keeps the tray open and allows reopening");
    const entry = snapshot.catalog.entries.find(e => e.launchable && e.skinName === "默认");
    assert.ok(entry, "a real installed default model is required");
    // Keep appearance requests offline and isolated from the user's portrait cache.
    const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
    const appearances = join(evidence, "appearances");
    await mkdir(appearances, { recursive: true });
    const png = PNG.sync.write({ width: 1, height: 1, data: Buffer.from([0, 0, 0, 0]) });
    const asset = join(appearances, `asset-${hash([entry.identity.characterId, "base"])}.png`);
    await writeFile(asset, png);
    await writeFile(`${asset}.json`, JSON.stringify({ sha256: createHash("sha256").update(png).digest("hex") }));
    await writeFile(join(appearances, `profile-${hash([entry.characterName, entry.identity.characterId])}.json`), JSON.stringify({
      name: entry.characterName, characterId: entry.identity.characterId, english: "Test", code: "AB01",
      portraits: [{ key: "base", label: "基础", skinName: "默认", url: "https://media.prts.wiki/test.png" }],
    }));
    const result = await manager.webContents.executeJavaScript(`window.spinePetProduct.activate(${JSON.stringify(entry.identity)})`, true);
    assert.equal(result.accepted, true);
    await runtime.savePosition();
    const path = join(evidence, "desktop-positions.json");
    const baseline = JSON.parse(await readFile(path, "utf8"));
    const ordinary = runtime.window.getContentBounds();
    const expansion = await runtime.window.webContents.executeJavaScript("window.desktopPet.expandSpecialWindow(1, {left:80,top:120,right:0,bottom:0})", true);
    assert.equal(expansion.expanded, true);
    assert.notEqual(runtime.window.getContentBounds().x, ordinary.x);
    app.on("before-quit", event => event.preventDefault());
    void manager.webContents.executeJavaScript("window.spinePetProduct.requestExit()", true).catch(() => {});
    for (let i = 0; i < 200 && !runtime.window.isDestroyed(); i++) await wait(20);
    assert.ok(runtime.window.isDestroyed(), "desktop must be disposed");
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), baseline, "exit must preserve ordinary placement and anchor during Special expansion");
    console.log("[product-lifecycle] expanded-window exit preserves home placement and anchor");
    clearTimeout(deadline); app.exit(0);
  } catch (error) { console.error(error); clearTimeout(deadline); app.exit(1); }
  });
}
