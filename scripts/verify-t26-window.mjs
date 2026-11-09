// Runtime instrumentation of actual Electron BrowserWindows; no input/GUI automation.
// Build first: npm run build. Run: node scripts/verify-t26-window.mjs
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
if (!process.versions.electron) {
  const { default: electronPath } = await import("electron");
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electronPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { cwd: root, env, stdio: "inherit", windowsHide: true });
  child.on("error", (error) => { console.error(error); process.exitCode = 1; });
  child.on("exit", (code) => { process.exitCode = code ?? 1; });
} else {
  const { app, screen } = await import("electron");
  await mkdir(join(root, ".cache"), { recursive: true });
  const evidence = await mkdtemp(join(root, ".cache", "t26-window-"));
  app.setPath("userData", evidence);
  app.on("window-all-closed", () => {});
  app.whenReady().then(async () => { try {
    const { ProductSettingsStore } = await import("../dist/main/product/product-settings.js");
    const { productPathsFromUserData } = await import("../dist/main/product/product-paths.js");
    const { createNativeManagementWindow } = await import("../dist/main/product/native-management-window.js");
    const paths = productPathsFromUserData(evidence);
    const settings = new ProductSettingsStore(paths);
    const snapshots = [];
    const inspect = (win, label) => {
      const content = win.getContentBounds();
      const outer = win.getBounds();
      const area = screen.getDisplayMatching(outer).workArea;
      console.log(label, JSON.stringify({content, outer, area}));
      assert.ok(Math.abs(content.width / content.height - 16 / 9) < 0.005, `${label}: content ratio`);
      assert.ok(outer.x >= area.x && outer.y >= area.y, `${label}: top-left visible`);
      assert.ok(outer.x + outer.width <= area.x + area.width + 1, `${label}: right visible`);
      assert.ok(outer.y + outer.height <= area.y + area.height + 1, `${label}: bottom visible`);
      assert.equal(win.isMaximizable(), false);
      snapshots.push({ label, content, outer, minimum: win.getMinimumSize(), workArea: area });
    };
    const first = await createNativeManagementWindow(root, settings);
    inspect(first, "default");
    const identity = { characterId: "verification", skinId: "default", modelId: "base" };
    const activeWrite = settings.saveLastActiveModel(identity);
    first.close();
    await settings.flush();
    await activeWrite;
    assert.deepEqual(JSON.parse(await readFile(paths.settingsFile, "utf8")).lastActiveModel, identity);
    const second = await createNativeManagementWindow(root, settings);
    inspect(second, "close-and-reopen");
    second.destroy();
    await settings.flush();
    await settings.saveManagementWindowBounds({ x: 100000, y: -100000, width: 2200, height: 1700 });
    const third = await createNativeManagementWindow(root, settings);
    inspect(third, "offscreen-restore");
    third.destroy();
    await settings.flush();
    const report = { passed: true, platform: process.platform, displays: screen.getAllDisplays(), snapshots,
      manualOutstanding: ["eight-edge resize", "Windows Snap / Win+arrows", "physical DPI 125/150/200% and display hotplug", "tray reopen with active pet and download"] };
    await writeFile(join(evidence, "report.json"), JSON.stringify(report, null, 2));
    console.log(`T2.6 native window verification passed: ${join(evidence, "report.json")}`);
    app.quit();
  } catch (error) {
    console.error(error);
    app.exit(1);
  } });
}
