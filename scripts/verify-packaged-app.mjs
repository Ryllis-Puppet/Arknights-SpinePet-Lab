import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { listPackage } from "@electron/asar";

const root = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const withLocalModel = args.includes("--with-local-model");
const directory = resolve(args.find(arg => arg !== "--with-local-model") ?? join(root, "release/win-unpacked"));
const files = listPackage(join(directory, "resources/app.asar")).map(file => file.replaceAll("\\", "/"));
for (const file of ["dist/main/main.js", "dist/main/asset-validation/validation-worker.js", "dist/renderer/management.html", "dist/renderer/management-preload.cjs", "dist/renderer/desktop.html", "dist/renderer/desktop-preload.cjs", "dist/renderer/audio.html", "dist/renderer/audio-preload.cjs", "assets/app/rhodes-island.ico"]) {
  assert.ok(files.includes(`/${file}`), `Missing packaged file: ${file}`);
}
for (const file of ["LICENSE", "THIRD_PARTY_NOTICES.md", "licenses/SPINE-LICENSE", "licenses/DEPENDENCY-LICENSES.txt"]) {
  assert.ok((await readFile(join(directory, "resources", file), "utf8")).length > 0, `Missing license resource: ${file}`);
}
assert.ok(!files.some(file => /^\/(?:\.cache|tests|docs|src|assets\/characters)(?:\/|$)/.test(file)), "Development or game assets included");
assert.ok(!files.includes("/node_modules/electron/package.json"), "Electron downloader must remain a dev dependency");
await runSmoke(false);
if (withLocalModel) await runSmoke(true);

async function runSmoke(seedModel) {
  await mkdir(join(root, ".cache"), { recursive: true });
  const evidence = await mkdtemp(join(root, ".cache/packaged-smoke-"));
  const userData = join(evidence, "user-data");
  if (seedModel) {
    const { localManifestPath } = await import(pathToFileURL(join(root, "dist/main/local-package.js")).href);
    const source = localManifestPath(join(root, "assets/characters"), "阿米娅(医疗)", "默认", "基建");
    const destination = localManifestPath(join(userData, "character-packages"), "阿米娅(医疗)", "默认", "基建");
    await cp(dirname(source), dirname(destination), { recursive: true, errorOnExist: true, force: false });
  }
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  delete env.SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT;
  delete env.SPINEPET_PRODUCT_ACCEPTANCE_FAIL_CREATE_AT;
  delete env.SPINEPET_PRODUCT_ACCEPTANCE_DOWNLOAD_BASE_URL;
  const child = spawn(join(directory, "RhodesIslandTerminal.exe"), [`--remote-debugging-port=${port}`, `--user-data-dir=${userData}`], { env, cwd: evidence, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  child.stdout.on("data", data => { logs += data; });
  child.stderr.on("data", data => { logs += data; });
  const exit = new Promise(resolve => child.once("exit", (code, signal) => resolve({ code, signal })));
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  let socket;
  try {
    let target;
    for (let attempt = 0; attempt < 200; attempt++) {
      if (child.exitCode !== null) throw new Error(`App exited early: ${child.exitCode}\n${logs}`);
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(result => result.json()).catch(() => []);
      target = targets.find(value => value.url.includes("management.html"));
      if (target) break;
      await delay(100);
    }
    assert.ok(target, "Packaged manager failed to open");
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
    let nextId = 0;
    const pending = new Map();
    const exceptions = [];
    socket.addEventListener("message", event => {
      const message = JSON.parse(event.data);
      if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params);
      const request = pending.get(message.id);
      if (request) { pending.delete(message.id); clearTimeout(request.timer); message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result); }
    });
    const command = (method, params = {}, timeoutMs = 10_000, sessionId) => new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
    await command("Runtime.enable");
    let result;
    for (let attempt = 0; attempt < (seedModel ? 1200 : 200); attempt++) {
      result = await command("Runtime.evaluate", { expression: "window.spinePetProduct?.getSnapshot()", awaitPromise: true, returnByValue: true });
      if (result.result?.value?.app?.phase === "READY" && result.result.value.catalog.status === "READY") break;
      await delay(100);
    }
    let snapshot = result.result?.value;
    assert.equal(snapshot?.app?.phase, "READY", JSON.stringify(result));
    assert.equal(snapshot.catalog.status, "READY", JSON.stringify(snapshot));
    assert.deepEqual(snapshot.catalog.scanErrors, [], "Catalog scan errors");
    assert.equal(snapshot.catalog.entries.length, seedModel ? 1 : 0, "Smoke test must use only isolated fixture data");
    if (seedModel) {
      const entry = snapshot.catalog.entries[0];
      assert.equal(entry.launchable, true, JSON.stringify(entry));
      assert.ok(entry.identity, "Validated model must have an identity");
      const activation = await command("Runtime.evaluate", {
        expression: `window.spinePetProduct.activate(${JSON.stringify(entry.identity)})`, awaitPromise: true, returnByValue: true,
      }, 120_000);
      assert.equal(activation.result?.value?.accepted, true, JSON.stringify(activation));
      for (let attempt = 0; attempt < 200; attempt++) {
        result = await command("Runtime.evaluate", { expression: "window.spinePetProduct.getSnapshot()", awaitPromise: true, returnByValue: true });
        snapshot = result.result?.value;
        if (snapshot?.session.phase === "ACTIVE") break;
        await delay(100);
      }
      assert.equal(snapshot?.session.phase, "ACTIVE", JSON.stringify(snapshot));
      assert.deepEqual(snapshot.session.active.identity, entry.identity);
      let desktop;
      for (let attempt = 0; attempt < 200; attempt++) {
        const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(response => response.json());
        desktop = targets.find(value => value.url.includes("desktop.html"));
        if (desktop) break;
        await delay(100);
      }
      assert.ok(desktop, "Activated packaged desktop target missing");
      const { sessionId } = await command("Target.attachToTarget", { targetId: desktop.id, flatten: true });
      await command("Runtime.enable", {}, 10_000, sessionId);
      const rendering = await command("Runtime.evaluate", {
        expression: "window.spineDesktopReady", awaitPromise: true, returnByValue: true,
      }, 30_000, sessionId);
      assert.ok(!rendering.exceptionDetails, JSON.stringify(rendering));
      assert.equal(rendering.result?.value?.webgl, true, JSON.stringify(rendering));
      assert.deepEqual(rendering.result.value.runtimeErrors, []);
      await writeFile(join(evidence, "desktop-runtime.json"), JSON.stringify(rendering.result.value, null, 2));
      const desktopScreenshot = await command("Page.captureScreenshot", {}, 10_000, sessionId);
      await writeFile(join(evidence, "desktop.png"), Buffer.from(desktopScreenshot.data, "base64"));
    }
    assert.deepEqual(exceptions, [], "Renderer runtime exceptions");
    const screenshot = await command("Page.captureScreenshot");
    await writeFile(join(evidence, "management.png"), Buffer.from(screenshot.data, "base64"));
    await writeFile(join(evidence, "snapshot.json"), JSON.stringify(snapshot, null, 2));
    await command("Runtime.evaluate", { expression: "void window.spinePetProduct.requestExit()" });
    const outcome = await Promise.race([exit, delay(10_000).then(() => { throw new Error("Packaged app did not exit normally"); })]);
    assert.equal(outcome.code, 0);
    console.log(`PASS: packaged files, isolated ${seedModel ? "local model validation, activation and WebGL desktop" : "first launch and empty catalog"}, READY IPC, renderer and normal exit; evidence=${evidence}`);
  } finally {
    socket?.close();
    if (child.exitCode === null) child.kill();
    await writeFile(join(evidence, "app.log"), logs);
  }
}
