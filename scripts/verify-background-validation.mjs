import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(".");
await mkdir(join(root, ".cache"), { recursive: true });
const directory = await mkdtemp(join(root, ".cache", "background-validation-"));
const packages = join(directory, "packages");
await cp(resolve(process.argv[2] ?? "assets/characters/银灰/默认/基建"), packages, { recursive: true });
const main = join(directory, "main.mjs");
const moduleUrl = path => JSON.stringify(pathToFileURL(join(root, "dist/main", path)).href);
await writeFile(main, `
import assert from 'node:assert/strict';
import { app } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { getPriority } from 'node:os';
import { createBackgroundAssetValidator } from ${moduleUrl("asset-validation/electron-validator.js")};
import { InstalledCatalog } from ${moduleUrl("product/installed-catalog.js")};
import { GenerationStore } from ${moduleUrl("product/generation-store.js")};
import { inspectAndExerciseRuntime } from ${moduleUrl("runtime-validator.js")};
app.setPath('userData', ${JSON.stringify(join(directory, "user-data"))});
app.on('window-all-closed',()=>{});
const packages=${JSON.stringify(packages)}, results=[];
async function measure(stage, operation){
 let last=performance.now(), maxTimerGapMs=0;
 const tick=()=>{const now=performance.now();maxTimerGapMs=Math.max(maxTimerGapMs,now-last);last=now;};
 const timer=setInterval(tick,2), started=performance.now();
 try {const value=await operation();await new Promise(r=>setTimeout(r,0));tick();results.push({stage,elapsedMs:performance.now()-started,maxTimerGapMs});return value;}
 finally {clearInterval(timer);}
}
app.whenReady().then(async()=>{
const worker=createBackgroundAssetValidator();
try {
 const store=new GenerationStore({characterPackagesRoot:packages});
 const generations=await store.scan();
 const manifestPath=generations.committed[0]?.manifestPath ?? join(packages,'manifest.json');
 const manifest=JSON.parse(await readFile(manifestPath,'utf8')), modelDir=dirname(manifestPath);
 const original=await measure('in-process-single',()=>inspectAndExerciseRuntime(manifest,modelDir));
 const background=await measure('background-single-cold',()=>worker.inspectRuntime(manifest,modelDir));
 assert.deepEqual(background,original);
 const metric=app.getAppMetrics().find(m=>m.name==='Model Asset Validator');
 assert(metric,'worker process not found');
 const priority=getPriority(metric.pid);assert(priority>0,'worker priority was not reduced');
 const catalog=new InstalledCatalog({characterPackagesRoot:packages,inspectPackage:worker.inspectPackage,inspectRuntime:worker.inspectRuntime});
 const first=await measure('background-catalog-first',()=>catalog.scan());
 const second=await measure('background-catalog-repeat',()=>catalog.scan());
 assert.deepEqual(second,first);assert(first.entries.some(e=>e.launchable));
 // Both activation and package inspection must reject corruption after a warm cache.
 const identity=first.entries.find(e=>e.launchable).identity;
 await catalog.prepareInstalled(identity);
 const corruptPath=generations.committed.find(g=>JSON.stringify(g.identity)===JSON.stringify(identity))?.manifestPath ?? manifestPath;
 const corrupt=JSON.parse(await readFile(corruptPath,'utf8'));
 await writeFile(join(dirname(corruptPath),corrupt.skeleton),'corrupt after validation');
 assert((await worker.inspectPackage(corruptPath)).errors.length>0);
 await assert.rejects(()=>catalog.prepareInstalled(identity));
 const cancel=new AbortController();
 const pending=worker.inspectPackage(manifestPath,cancel.signal);
 cancel.abort();await assert.rejects(pending,{name:'AbortError'});
 // Recreate after cancellation, then dispose while a request is still active.
 const active=worker.inspectRuntime(manifest,modelDir);worker.dispose();await assert.rejects(active,/disposed/);
 for(let i=0;i<50&&app.getAppMetrics().some(m=>m.name==='Model Asset Validator');i++)await new Promise(r=>setTimeout(r,20));
 assert(!app.getAppMetrics().some(m=>m.name==='Model Asset Validator'),'validator survived disposal');
 await writeFile(${JSON.stringify(join(directory, "results.json"))},JSON.stringify({priority,models:first.entries.length,results},null,2));
 console.log(JSON.stringify({priority,models:first.entries.length,results}));
 console.log('[background-validation] runtime equivalence, hash rejection, cancellation and teardown passed');
 app.exit(0);
}catch(error){console.error(error);worker.dispose();app.exit(1);}
}).catch(error=>{console.error(error);app.exit(1);});
`);
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const electron = createRequire(import.meta.url)("electron");
const result = await promisify(execFile)(electron, [main], { cwd: root, env, timeout: 30_000, windowsHide: true });
process.stdout.write(result.stdout); process.stderr.write(result.stderr);
console.log(`[background-validation] evidence=${directory}`);
