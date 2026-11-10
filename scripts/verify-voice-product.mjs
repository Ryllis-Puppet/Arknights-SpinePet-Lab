// Uses a separate userData directory. Real management window, IPC, source parser,
// optional downloads and AudioHost; desktop factory is inert (model regression is separate).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
if (!process.versions.electron) {
  const { default: electron } = await import("electron");
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { cwd: root, env, stdio: "inherit", windowsHide: true });
  child.on("exit", code => { process.exitCode = code ?? 1; });
  child.on("error", error => { console.error(error); process.exitCode = 1; });
} else {
  const { app, BrowserWindow } = await import("electron");
  const medical = process.argv.includes("--medical");
  const outfit = process.argv.includes("--kalts") ? { id:"char_003_kalts", skin:"残余" }
    : process.argv.includes("--cetsyr") ? { id:"char_4134_cetsyr", skin:"追悼" }
    : process.argv.includes("--mlyss") ? { id:"char_249_mlyss", skin:"新枝" } : null;
  const characterId = outfit?.id ?? (medical ? "char_1037_amiya3" : "char_2015_dusk");
  const sourceFile = medical ? "voice-source-%E9%98%BF%E7%B1%B3%E5%A8%85%28%E5%8C%BB%E7%96%97%29.html" : "voice-dusk-source.html";
  const evidence = join(root, ".cache", outfit ? `voice-outfit-${characterId}-acceptance` : medical ? "voice-medical-acceptance" : "voice-product-acceptance");
  await mkdir(join(evidence, "voice", "sources"), { recursive: true });
  app.setPath("userData", evidence);
  await writeFile(join(evidence, "product-settings.json"), JSON.stringify({ version: 1 }));
  await writeFile(join(evidence, "voice-settings.json"), JSON.stringify({ schemaVersion: 1, enabled: true, volume: 0.01, autoChatEnabled: false, defaultLocale: "中文-普通话", characterOverrides: {} }));
  const html = outfit ? await readFile(join(process.env.APPDATA, "Electron", "voice", "sources", characterId+".json"), "utf8").then(JSON.parse).catch(async error => {
    if (characterId !== "char_249_mlyss") throw error;
    return readFile(join(root,".cache","voice-muelsyse-source.html"),"utf8");
  }) : await readFile(join(root, ".cache", sourceFile), "utf8");
  await writeFile(join(evidence, "voice", "sources", characterId+".json"), JSON.stringify(html));
  let packagesRoot = join(root,"assets","characters");
  if(outfit){
    // Clone only this character's two already committed packages; never write to user packages.
    const source=join(process.env.APPDATA,"Electron","character-packages",".gs");
    const destination=join(evidence,"character-packages",".gs");
    const copied=new Set();
    for(const entry of await readdir(source,{withFileTypes:true})){
      if(!entry.isDirectory()||!/^[A-Za-z0-9_-]{43}$/.test(entry.name))continue;
      const pointer=await readFile(join(source,entry.name,"committed.json"),"utf8").then(JSON.parse).catch(()=>null);
      if(pointer?.identity?.characterId!==characterId||!["默认",outfit.skin].includes(pointer.identity.skinId))continue;
      await mkdir(destination,{recursive:true});
      await cp(join(source,entry.name),join(destination,entry.name),{recursive:true});
      copied.add(pointer.identity.skinId);
    }
    if(copied.has("默认")&&copied.has(outfit.skin))packagesRoot=join(evidence,"character-packages");
  }
  if (process.argv.includes("--interrupted")) {
    const key = createHash("sha256").update(JSON.stringify([characterId, "中文-普通话", null])).digest("hex");
    await mkdir(join(evidence, "voice", "jobs"), { recursive: true });
    await mkdir(join(evidence, "voice", "content"), { recursive: true });
    await writeFile(join(evidence, "voice", "jobs", key+".json"), JSON.stringify({schemaVersion:1,characterId,locale:"中文-普通话",variant:null}));
    await writeFile(join(evidence, "voice", "content", `.${key}.11111111-2222-4333-8444-555555555555.tmp`), "abandoned partial write");
  }
  app.on("window-all-closed", () => {});
  app.whenReady().then(async () => {
    let product;
    let desktopEvents;
    try {
      const { startProductMode } = await import("../dist/main/product/product-entry.js");
      product = await startProductMode({ projectRoot: root, characterPackagesRoot: packagesRoot,
        setVoiceEvents: listener => { desktopEvents = listener; },
        desktopFactory: { create: async prepared => ({ prepared, beginSwitch: async () => ({ allowed: true }), cancelSwitch: async () => {}, savePosition: async () => {}, dispose() {} }) },
        hostLifecycle: { beginSessionReplacement: () => ({ release() {} }) },
        requestDesktopExit: async () => {}, setSessionExitStop() {}, setExitRequest() {}, setRecoveryRequest() {}, setDesktopMenu() {},
        createCharacterResolver: () => ({ resolve: async () => { throw Error("unused"); } }),
      });
      const win = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes("management.html"));
      assert.ok(win, "management window exists");
      win.webContents.on("console-message", (_event, _level, message) => { if (/error|failed/i.test(String(message))) console.log("[management]", message); });
      const js = code => win.webContents.executeJavaScript(code, true);
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const snapshot = await js("window.spinePetProduct.getSnapshot()");
      const entry = snapshot.catalog.entries.find(entry => entry.identity?.characterId === characterId && entry.skinName === (outfit?.skin ?? "默认") && entry.launchable);
      assert.ok(entry, "requested local character/outfit package exists");
      const activated = await js(`window.spinePetProduct.activate(${JSON.stringify(entry.identity)})`);
      assert.equal(activated.accepted, true);
      await wait(1500);
      await js("document.querySelector('[data-go=detail]').click()"); await wait(800);
      await js("document.querySelector('[data-action=voice]').click()"); await wait(500);
      let voice = await js("window.spinePetProduct.voice({command:'snapshot'})");
      for(let i=0;i<100&&voice.clips.length===0;i++){await wait(100);voice=await js("window.spinePetProduct.voice({command:'snapshot'})");}
      assert.equal(voice.clips.length, 15);
      assert.equal(voice.locales.length, medical || outfit ? 4 : 5);
      if(outfit)assert.equal(voice.voiceVariant,outfit.skin,"current model is strictly associated with its voice set");
      if (process.argv.includes("--interrupted")) {
        assert.deepEqual(voice.interruptedLocales, ["中文-普通话"]);
        assert.equal((await readdir(join(evidence, "voice", "content"))).some(name => name.endsWith(".tmp")), false);
        await writeFile(join(evidence, "voice-interrupted.png"), (await win.webContents.capturePage()).toPNG());
        await js("document.querySelector('[data-voice-resume]').click()");
        for (let i=0;i<150;i++) {
          await wait(1000); voice=await js("window.spinePetProduct.voice({command:'snapshot'})");
          if (!voice.pendingLocale) break;
        }
        assert.equal(voice.status, "READY");
        assert.deepEqual(voice.interruptedLocales, []);
        assert.deepEqual(await readdir(join(evidence, "voice", "jobs")), []);
        console.log("[voice-product] interrupted download continuation and stale temporary cleanup passed");
      }
      await writeFile(join(evidence, "voice-page.png"), (await win.webContents.capturePage()).toPNG());
      if (process.argv.includes("--download")) {
        // Dedicated outfits must auto-install on use; an explicit download would mask a missing hook.
        if(!outfit)await js("window.spinePetProduct.voice({command:'download'})");
        for (let i = 0; i < 150; i++) {
          await wait(1000); voice = await js("window.spinePetProduct.voice({command:'snapshot'})");
          if (voice.status !== "DOWNLOADING") break;
          if (i % 10 === 0) console.log("[voice-product]", voice.status, voice.clips.filter(c => c.ready).length, "/", voice.clips.length);
        }
        assert.ok(voice.clips.some(clip => clip.ready), "at least one real recording is verified");
        if(outfit){
          assert.equal(voice.status,"READY");
          const {parseVoicePage,voiceClipUrl}=await import("../dist/main/voice/voice-source.js");
          const c=parseVoicePage(html,characterId);
          const key=createHash("sha256").update(JSON.stringify([characterId,"中文-普通话",outfit.skin])).digest("hex");
          const pack=JSON.parse(await readFile(join(evidence,"voice","packages",key+".json"),"utf8"));
          assert.equal(pack.variant,outfit.skin);assert.equal(pack.clips.length,15);
          for(const clip of pack.clips)assert.equal(clip.mediaUrl,voiceClipUrl(c,clip.id,"中文-普通话",outfit.skin));
          assert.equal(voice.clips[0].texts.中文,c.clips[0].texts[`中文(${outfit.skin})`],"outfit dialogue is displayed");
          console.log(`[voice-product] ${outfit.skin}: auto-installed 15 real outfit clips and verified their exact source paths and text`);
        }
        const clip = voice.clips.find(clip => clip.ready);
        await js(`window.spinePetProduct.voice({command:'preview',clipId:${JSON.stringify(clip.id)}})`);
        const playing = await js("window.spinePetProduct.voice({command:'snapshot'})");
        assert.equal(playing.playingClipId, clip.id);
        assert.equal(BrowserWindow.getAllWindows().filter(w => w.webContents.getURL().includes("audio.html")).length, 1);
        await js("window.spinePetProduct.voice({command:'stop'})");
        assert.equal((await js("window.spinePetProduct.voice({command:'snapshot'})")).playingClipId, null);
        await writeFile(join(evidence, "voice-ready.png"), (await win.webContents.capturePage()).toPNG());
        win.minimize(); await wait(300);
        desktopEvents({kind:"interaction",behavior:"IDLE",dragging:false,menuOpen:false,visible:true,dnd:false});
        await wait(100);
        assert.ok((await js("window.spinePetProduct.voice({command:'snapshot'})")).playingClipId, "minimized voice page must release preview suppression");
        await js("window.spinePetProduct.voice({command:'stop'})");
        win.restore(); await wait(300);
        if(outfit){
          const base=snapshot.catalog.entries.find(e=>e.identity?.characterId===characterId&&e.skinName==="默认"&&e.launchable);
          assert.ok(base);
          assert.equal((await js(`window.spinePetProduct.activate(${JSON.stringify(base.identity)})`)).accepted,true);
          for(let i=0;i<100;i++){voice=await js("window.spinePetProduct.voice({command:'snapshot'})");if(voice.clips.length)break;await wait(100);}
          assert.equal(voice.voiceVariant,null,"default model releases outfit voice binding");
          assert.equal(voice.clips[0].ready,false,"outfit cache cannot masquerade as a default package");
          assert.equal((await js(`window.spinePetProduct.activate(${JSON.stringify(entry.identity)})`)).accepted,true);
          for(let i=0;i<100;i++){voice=await js("window.spinePetProduct.voice({command:'snapshot'})");if(voice.status==="READY")break;await wait(100);}
          assert.equal(voice.voiceVariant,outfit.skin);assert.equal(voice.status,"READY","returning to the outfit reuses verified cache");
          console.log(`[voice-product] ${outfit.skin}: default/outfit isolation and cached return passed`);
        }
      }
      await js("document.querySelector('[data-go=system]').click()"); await wait(300);
      assert.equal(await js("document.querySelector('#voice-volume').value"), "1");
      await writeFile(join(evidence, "voice-system.png"), (await win.webContents.capturePage()).toPNG());
      await product.requestExit();
      assert.equal(BrowserWindow.getAllWindows().length, 0);
      console.log(`[voice-product] management, source filtering, IPC, optional audio and exit passed: ${evidence}`);
      app.exit(0);
    } catch (error) { console.error(error); if (product) await product.requestExit().catch(() => {}); app.exit(1); }
  });
}
