import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
if (!process.versions.electron) {
  const { default: electron } = await import("electron");
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const result = await promisify(execFile)(electron, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { cwd: root, env, timeout: 30_000, windowsHide: true });
  process.stdout.write(result.stdout); process.stderr.write(result.stderr);
} else {
  const { app, BrowserWindow, ipcMain } = await import("electron");
  const directory = await mkdtemp(join(root, ".cache", "keyword-search-ui-"));
  app.setPath("userData", directory);
  void app.whenReady().then(async () => {
    let win, dispose;
    try {
      const { ProductStateStore } = await import("../dist/main/product/product-state.js");
      const { ProductSearchController } = await import("../dist/main/product/product-search-controller.js");
      const { PrtsOperatorSearch } = await import("../dist/main/prts-operator-search.js");
      const { installProductIpc } = await import("../dist/main/product/product-ipc.js");
      const { normalizePrtsCharacter } = await import("../dist/main/model-descriptor.js");
      const state = new ProductStateStore("legacy");
      state.update(current => ({ ...current, app: { ...current.app, phase: "READY", managementWindowOpen: true },
        catalog: { status: "READY", entries: [], scanErrors: [] } }));
      const originalSession = state.snapshot().session;
      const names = ["阿米娅", "阿米娅(近卫)", "阿米娅(医疗)", "银灰"];
      let finishNames;
      const namesReady = new Promise(resolve => { finishNames = resolve; });
      const index = new PrtsOperatorSearch({ cacheFile: join(directory, "names.json"), loadPage: async url => ({ finalUrl: url,
        html: await namesReady.then(() => `<div id="mw-pages"><div class="mw-category-group"><ul>${names.map(name => `<li><a title="${name}" href="/w/${encodeURIComponent(name)}">${name}</a></li>`).join("")}</ul></div></div>`) }) });
      const resolutions = [];
      const search = new ProductSearchController({ state, findCandidates: (query, signal) => index.find(query, signal),
        resolver: { resolve: async name => {
          resolutions.push(name);
          return normalizePrtsCharacter(name, "https://prts.wiki/w/" + encodeURIComponent(name), "char_1037_amiya3",
            "https://torappu.prts.wiki/assets/char_spine/char_1037_amiya3/meta.json",
            { name, prefix: "https://torappu.prts.wiki/", skin: { 默认: { 基建: { file: "defaultskin/build/build_char_1037_amiya3" } } } }, join(directory, "packages"));
        } } });
      win = new BrowserWindow({ width: 1152, height: 648, useContentSize: true, frame: false, show: false,
        webPreferences: { preload: join(root, "dist/renderer/management-preload.cjs"), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
      dispose = installProductIpc({ ipcMain, state, getAuthorizedSender: () => win.webContents, requestExit() {},
        activate() { throw new Error("Search must not activate a desktop"); },
        search: (requestId, query) => search.search(requestId, query), cancelSearch: id => search.cancel(id),
        chooseSearchResult: (requestId, searchId, name) => search.choose(requestId, searchId, name) });
      ipcMain.handle("voice:command", () => undefined);
      await win.loadFile(join(root, "dist/renderer/management.html"));
      const js = source => win.webContents.executeJavaScript(source, true);
      const waitFor = async condition => { for (let i = 0; i < 100; i++) { if (await condition()) return; await new Promise(resolve => setTimeout(resolve, 30)); } throw new Error("keyword UI timed out"); };
      await waitFor(() => js("!!document.querySelector('[data-go=operators]')"));
      await js("document.querySelector('[data-go=operators]').click(); document.querySelector('[data-action=add]').click()");
      assert.equal(await js("document.querySelector('#search-form label')"), null);
      assert.equal(await js("document.querySelector('#query').getAttribute('placeholder')"), null);
      assert.equal(await js("document.querySelector('#search-help').hidden"), true);
      if (process.argv.includes("--preview")) {
        win.showInactive();
        await waitFor(() => js("!document.querySelector('#viewport').classList.contains('opening')"));
        await new Promise(resolve => setTimeout(resolve, 100));
        await writeFile(join(directory, "initial.png"), (await win.capturePage()).toPNG());
      }
      await js("{const q=document.querySelector('#query');q.value='阿米';q.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#search-form').requestSubmit()}");
      await waitFor(() => state.snapshot().search.phase === "SEARCHING");
      await js("{const q=document.querySelector('#query');q.value='银';q.dispatchEvent(new Event('input',{bubbles:true}))}");
      finishNames();
      await waitFor(() => state.snapshot().search.phase === "MATCHES");
      assert.equal(await js("!!document.querySelector('.search-matches')"), false, "late matches must not appear below edited input");
      await js("{const q=document.querySelector('#query');q.value='阿米';q.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#search-form').requestSubmit()}");
      await waitFor(() => js("document.querySelectorAll('.search-matches .record').length===3"));
      assert.equal(await js("document.querySelectorAll('.search-matches .record').length"), 3);
      assert.deepEqual(resolutions, []);
      assert.equal(await js("document.querySelector('#search-form label')"), null);
      if (process.argv.includes("--preview")) {
        win.showInactive();
        await waitFor(() => js("!document.querySelector('#viewport').classList.contains('opening')"));
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      await writeFile(join(directory, "matches.png"), (await win.capturePage()).toPNG());
      await js("[...document.querySelectorAll('.search-matches .record')].find(row=>row.textContent.includes('医疗')).querySelector('button').click()");
      await waitFor(() => state.snapshot().search.phase === "SUCCEEDED");
      assert.deepEqual(resolutions, ["阿米娅(医疗)"]);
      assert.equal(state.snapshot().search.result.characterName, "阿米娅(医疗)");
      await waitFor(() => js("!!document.querySelector('[data-action=install]')"));
      assert.deepEqual(state.snapshot().session, originalSession);
      search.dispose(); dispose(); win.destroy(); app.quit();
      console.log(`[keyword-search] fragment candidates, trusted selection, install view and unchanged residence passed; ${directory}`);
    } catch (error) { console.error(error); dispose?.(); win?.destroy(); app.exit(1); }
  });
}
