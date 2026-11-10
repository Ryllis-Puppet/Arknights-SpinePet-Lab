import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const root = fileURLToPath(new URL("..", import.meta.url));
if (!process.versions.electron) {
  const { default: electron } = await import("electron");
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const result = await promisify(execFile)(electron, [fileURLToPath(import.meta.url)], {
    cwd: root, env, timeout: 60_000, windowsHide: true,
  });
  process.stdout.write(result.stdout); process.stderr.write(result.stderr);
} else {
  const { app, BrowserWindow, Menu, screen } = await import("electron");
  const evidence = await mkdtemp(join(root, ".cache", "activity-area-"));
  app.setPath("userData", evidence);
  const packages = join(evidence, "packages");
  await mkdir(packages, { recursive: true });
  await cp(join(root, "assets/characters/阿米娅(医疗)/默认/基建"), join(packages, "default"), { recursive: true });
  await cp(join(root, "assets/characters/阿米娅(医疗)/寰宇独奏/基建"), join(packages, "outfit"), { recursive: true });
  process.env.SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT = packages;
  const identity = { characterId: "char_1037_amiya3", skinId: "默认", modelId: "默认/基建" };
  const key = JSON.stringify(Object.values(identity));
  await writeFile(join(evidence, "desktop-positions.json"), JSON.stringify({ version: 2,
    positions: { [key]: { x: 100, y: 100 } }, legacyPositions: {}, activityAreaMode: "NEARBY",
    homeAnchors: { [key]: { x: 400, y: 400 } } }));
  await writeFile(join(evidence, "voice-settings.json"), JSON.stringify({ schemaVersion: 1, enabled: false,
    volume: 0, autoChatEnabled: false, defaultLocale: "日语", characterOverrides: {} }));
  let runtime, menuTemplate, lastRange;
  const build = Menu.buildFromTemplate;
  Menu.buildFromTemplate = function (template) {
    if (template.some(item => item.label === "活动范围")) menuTemplate = template;
    const menu = build.call(this, template);
    menu.popup = ({ callback }) => callback?.();
    return menu;
  };
  const { DesktopActivityAreaSession } = await import("../dist/main/desktop-activity-area.js");
  const plan = DesktopActivityAreaSession.prototype.planAutonomousMove;
  DesktopActivityAreaSession.prototype.planAutonomousMove = function (input) {
    const result = plan.call(this, input); lastRange = result.range; return result;
  };
  const { ProductionDesktopSessionFactory } = await import("../dist/main/production-desktop-session-factory.js");
  const create = ProductionDesktopSessionFactory.prototype.create;
  ProductionDesktopSessionFactory.prototype.create = async function (prepared) {
    runtime = await create.call(this, prepared); return runtime;
  };
  process.argv = [process.argv[0], join(root, "dist/main/main.js"), "product"];
  await import("../dist/main/main.js");
  void app.whenReady().then(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const deadline = setTimeout(() => app.exit(1), 50_000);
    try {
      let manager, snapshot;
      for (let i = 0; i < 300; i++) {
        manager = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes("management.html"));
        snapshot = await manager?.webContents.executeJavaScript("window.spinePetProduct?.getSnapshot()").catch(() => null);
        if (snapshot?.app.phase === "READY") break;
        await wait(50);
      }
      assert.equal(snapshot?.app.phase, "READY");
      const activate = async selected => {
        const result = await manager.webContents.executeJavaScript(`window.spinePetProduct.activate(${JSON.stringify(selected)})`, true);
        assert.equal(result.accepted, true);
        await runtime.window.webContents.executeJavaScript("window.spineDesktop.setDisturbanceModeForVerification('DND')", true);
      };
      const primary = screen.getPrimaryDisplay().workArea;
      const right = primary.x + primary.width - 2, bottom = primary.y + primary.height - 2;
      const assertCorner = async () => {
        const bounds = runtime.window.getContentBounds();
        const body = await runtime.window.webContents.executeJavaScript("window.spineDesktop.getInteractionSnapshot().bounds", true);
        assert.ok(Math.abs(bounds.x + body.x + body.width - right) <= 1, "body must start at workArea right edge");
        assert.ok(Math.abs(bounds.y + body.y + body.height - bottom) <= 1, "body must start above taskbar");
      };
      await activate(identity); await assertCorner();
      const win = runtime.window, js = source => win.webContents.executeJavaScript(source, true);
      win.setContentBounds({ ...win.getContentBounds(), x: Math.round(primary.x + primary.width / 2 - 300) });
      const choose = async mode => {
        menuTemplate = null; await js("window.desktopPet.showContextMenu()");
        for (let i = 0; i < 100 && !menuTemplate; i++) await wait(10);
        assert.ok(menuTemplate);
        menuTemplate.find(item => item.label === "活动范围").submenu
          .find(item => item.label === (mode === "FREE" ? "自由活动" : "附近活动")).click();
        await wait(100);
      };
      await choose("FREE"); await choose("NEARBY");
      let firstRange;
      const ranges = [];
      for (const scale of [0.75, 1, 1.25]) {
        await js(`window.spineDesktop.selectUserScale(${scale})`); await wait(100);
        await js("window.desktopPet.requestAutoMove(1)");
        const range = { ...lastRange };
        assert.ok(Math.abs(range.maxX - range.minX - 300) < 0.01);
        firstRange ??= range;
        assert.deepEqual(range, firstRange, "all sizes must use identical movement boundaries");
        for (const direction of [1, -1]) {
          const edge = direction === 1 ? range.maxX : range.minX;
          win.setContentBounds({ ...win.getContentBounds(), x: Math.round(edge - direction * 5) });
          await js(`window.spineDesktop.startAutoMoveForVerification(${direction})`);
          await wait(500);
          await js("window.spineDesktop.setDisturbanceModeForVerification('DND')");
          const x = win.getContentBounds().x;
          assert.ok(x >= range.minX - 1 && x <= range.maxX + 1, "real movement must stop at fixed boundary");
        }
        ranges.push({ scale, ...range });
      }
      const outfit = snapshot.catalog.entries.find(entry => entry.launchable && entry.skinName === "寰宇独奏");
      assert.ok(outfit?.identity);
      await activate(outfit.identity); await assertCorner();
      await activate(identity); await assertCorner();
      await writeFile(join(evidence, "ranges.json"), JSON.stringify(ranges, null, 2));
      app.on("before-quit", event => event.preventDefault());
      void manager.webContents.executeJavaScript("window.spinePetProduct.requestExit()", true).catch(() => {});
      for (let i = 0; i < 200 && !runtime.window.isDestroyed(); i++) await wait(20);
      assert.ok(runtime.window.isDestroyed()); clearTimeout(deadline);
      console.log(`[activity-area] fixed boundaries at all sizes and bottom-right spawn across switches passed; ${evidence}`);
      app.exit(0);
    } catch (error) { console.error(error); clearTimeout(deadline); app.exit(1); }
  });
}
