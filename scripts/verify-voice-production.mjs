// Stress the real product entry and real Spine session factory in isolated userData.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile, cp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const smoke = process.argv.includes("--smoke");
const chat = process.argv.includes("--chat");
const sleep = process.argv.includes("--sleep");
const operator = process.argv.includes("--kalts") ? { id:"char_003_kalts", skin:"残余" } : null;
if (!process.versions.electron) {
  const { default: electron } = await import("electron");
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  let completed = false;
  const child = spawn(electron, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { cwd: root, env, windowsHide: true, stdio: ["inherit", "pipe", "inherit"] });
  child.stdout.on("data", bytes => { const text = String(bytes); if(text.includes("actual product/session stress passed"))completed=true; process.stdout.write(bytes); });
  child.on("exit", code => { process.exitCode = completed ? code ?? 1 : 1; });
  child.on("error", error => { console.error(error); process.exitCode = 1; });
} else {
  const { app, BrowserWindow, ipcMain, screen } = await import("electron");
  if (smoke) ipcMain.on("desktop:voice-event", (_event, value) => console.log("[voice-native-event]", JSON.stringify(value)));
  const evidence = await mkdtemp(join(root, ".cache", "voice-production-"));
  app.setPath("userData", evidence);
  const fixture = operator ? `voice-outfit-${operator.id}-acceptance` : "voice-product-acceptance";
  process.env.SPINEPET_PRODUCT_CHARACTER_PACKAGES_ROOT = operator ? join(root,".cache",fixture,"character-packages") : join(root, "assets", "characters");
  await cp(join(root, ".cache", fixture, "voice"), join(evidence, "voice"), { recursive: true });
  await writeFile(join(evidence, "voice-settings.json"), JSON.stringify({ schemaVersion: 1, enabled: true, volume: 0.01, autoChatEnabled: chat, defaultLocale: "中文-普通话", characterOverrides: {} }));
  // Only this isolated fixture fixes the random boundary. Production still uses 3–5 minutes.
  let chatStarted;
  const played = [];
  let lastBehavior = "IDLE", walkingTransitions = 0;
  if(operator){
    const {AudioHost}=await import("../dist/main/voice/audio-host.js");
    const play=AudioHost.prototype.play;
    AudioHost.prototype.play=async function(request){await play.call(this,request);played.push({clipId:request.clipId,resourceId:request.resourceId,voiceSetKey:request.voiceSetKey});};
  }
  if (chat) {
    Math.random = () => 0;
    ipcMain.on("desktop:voice-event", (_event, value) => {
      if (value.behavior === "MOVE" && lastBehavior !== "MOVE") walkingTransitions++;
      lastBehavior = value.behavior;
    });
    const { AudioHost } = await import("../dist/main/voice/audio-host.js");
    const play = AudioHost.prototype.play;
    AudioHost.prototype.play = async function(request) {
      const behavior = lastBehavior;
      await play.call(this, request);
      if (request.kind === "chat") chatStarted = { clipId: request.clipId, behavior, at: performance.now() };
    };
  }
  process.argv = [process.argv[0], join(root, "dist", "main", "main.js"), "product"];
  await import("../dist/main/main.js");
  app.whenReady().then(async () => {
    const timeout = setTimeout(() => { console.error("[voice-production] timed out"); app.exit(1); }, 600000);
    try {
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      let win;
      for (let i = 0; i < 600; i++) { win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("management.html")); if (win && await win.webContents.executeJavaScript("!!window.spinePetProduct").catch(() => false)) break; await wait(50); }
      assert.ok(win, "management available");
      const js = code => win.webContents.executeJavaScript(code, true);
      let snapshot;
      for (let i = 0; i < 600; i++) { snapshot = await js("window.spinePetProduct.getSnapshot()"); if (snapshot.catalog.status === "READY") break; await wait(50); }
      const characterId=operator?.id??"char_2015_dusk";
      const entries = snapshot.catalog.entries.filter(e => e.identity?.characterId === characterId && e.launchable);
      const base = entries.find(e => e.skinName === "默认"), outfit = entries.find(e => operator ? e.skinName===operator.skin : e.skinName !== "默认");
      assert.ok(base && outfit, "two real local character models required");
      const activate = async entry => {
        const start = performance.now();
        const result = await js(`window.spinePetProduct.activate(${JSON.stringify(entry.identity)})`);
        assert.equal(result.accepted, true, JSON.stringify(result));
        for(let i=0;i<100;i++){ const voice=await js("window.spinePetProduct.voice({command:'snapshot'})"); if(voice.actualLocale)break;await wait(20); }
        return performance.now() - start;
      };
      await activate(base);
      if(operator){
        await js("window.spinePetProduct.voice({command:'download'})");
        for(let i=0;i<150;i++){const voice=await js("window.spinePetProduct.voice({command:'snapshot'})");if(voice.status==="READY")break;await wait(500);}
        assert.equal((await js("window.spinePetProduct.voice({command:'snapshot'})")).status,"READY");
      }
      if(sleep){
        const desktop=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes("desktop.html"));
        assert.ok(desktop);
        const probe=()=>desktop.webContents.executeJavaScript("window.spineDesktop.expireInactivityForVerification()",true);
        await js("window.spinePetProduct.voice({command:'preview',clipId:'2'})");
        let state=await probe();
        assert.equal(state.voicePlaybackActive,true);assert.notEqual(state.state,"SLEEP");assert.ok(state.inactivityMs>=300000);
        await wait(500);
        assert.equal((await js("window.spinePetProduct.voice({command:'snapshot'})")).playingClipId,"2","sleep deadline must not interrupt the real recording");
        await desktop.webContents.executeJavaScript("window.spineDesktop.expireInactivityForVerification(false)",true);
        const workArea=screen.getPrimaryDisplay().workArea;
        desktop.setContentBounds({...desktop.getContentBounds(),x:workArea.x+10});
        const moving=await desktop.webContents.executeJavaScript("window.spineDesktop.startAutoMoveForVerification(1)",true);
        assert.equal(moving.state,"MOVE");
        await js("window.spinePetProduct.voice({command:'stop'})");
        await wait(4500);
        assert.notEqual((await desktop.webContents.executeJavaScript("window.spineDesktop.getInteractionSnapshot()")).state,"MOVE","releasing speech must preserve the existing movement completion timer");
        for(let i=0;i<100;i++){const health=await desktop.webContents.executeJavaScript("window.spineDesktop.getRuntimeHealth()");if(!health.voicePlaybackActive)break;await wait(50);}
        assert.equal((await probe()).state,"SLEEP","stopping releases overdue sleep without resetting inactivity");
        await js("window.spinePetProduct.voice({command:'preview',clipId:'34'})");
        state=await probe();assert.equal(state.voicePlaybackActive,true);assert.notEqual(state.state,"SLEEP");
        for(let i=0;i<180;i++){await wait(250);const voice=await js("window.spinePetProduct.voice({command:'snapshot'})");if(!voice.playingClipId)break;}
        assert.equal((await js("window.spinePetProduct.voice({command:'snapshot'})")).playingClipId,null,"short real recording naturally ends");
        for(let i=0;i<100;i++){const health=await desktop.webContents.executeJavaScript("window.spineDesktop.getRuntimeHealth()");if(!health.voicePlaybackActive)break;await wait(50);}
        state=await probe();assert.equal(state.voicePlaybackActive,false);assert.equal(state.state,"SLEEP");
        console.log("[voice-production] real recording survives overdue sleep; stop and natural completion release sleep protection");
      }
      if (chat) {
        await js("window.spinePetProduct.voice({command:'stop'})");
        const start = performance.now();
        win.focus();
        while (!chatStarted && performance.now()-start < 240000) {
          await wait(500);
          const elapsed = performance.now()-start;
          if (Math.floor(elapsed/30000) !== Math.floor((elapsed-500)/30000)) console.log(`[voice-chat] waiting ${Math.round(elapsed/1000)}s; walks=${walkingTransitions}; state=${lastBehavior}`);
        }
        assert.ok(chatStarted, "daily chat must actually start under the real autonomous renderer");
        assert.ok(walkingTransitions >= 5, "the real renderer must have walked repeatedly while counting down");
        assert.ok(["IDLE", "SIT"].includes(chatStarted.behavior), "chat starts only when standing or sitting");
        const elapsedMs = chatStarted.at-start;
        assert.ok(elapsedMs >= 179500 && elapsedMs < 200000, "the 3-minute boundary survives ordinary walking");
        const report = { elapsedMs, walkingTransitions, ...chatStarted, note:"Real wall-clock 3-minute lower boundary, real production renderer and AudioHost; isolated userData and 1% volume." };
        await writeFile(join(evidence,"chat-report.json"),JSON.stringify(report,null,2));
        console.log(`[voice-production] actual product/session stress passed: daily chat ${JSON.stringify(report)}; ${evidence}`);
        clearTimeout(timeout);
        app.once("will-quit",()=>{assert.equal(BrowserWindow.getAllWindows().length,0);console.log("[voice-production] all product windows released");});
        void js("window.spinePetProduct.requestExit()").catch(()=>{});
        return;
      }
      if (smoke) {
        const desktop = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("desktop.html"));
        assert.ok(desktop, "real desktop renderer exists");
        // Electron's injected mouse packets omit screen coordinates on this host.
        // Supply measured window coordinates in the fixture, leaving product code unchanged.
        await desktop.webContents.executeJavaScript(`window.__voiceGesture=[]; for(const type of ['mousedown','mousemove','mouseup'])window.addEventListener(type,e=>{if(e.screenX===0&&e.screenY===0){Object.defineProperty(e,'screenX',{value:window.screenX+e.clientX});Object.defineProperty(e,'screenY',{value:window.screenY+e.clientY});}},true); for(const type of ['mousedown','mousemove','mouseup','mouseleave','blur'])window.addEventListener(type,e=>window.__voiceGesture.push({type,buttons:e.buttons,button:e.button,x:e.clientX,y:e.clientY,screenX:e.screenX,screenY:e.screenY}));`);
        const gesture = async drag => {
          const snapshot = await desktop.webContents.executeJavaScript("window.spineDesktop.getInteractionSnapshot()");
          const x = Math.round(snapshot.bounds.x + snapshot.bounds.width/2), y = Math.round(snapshot.bounds.y + snapshot.bounds.height/2);
          const before = desktop.getContentBounds();
          desktop.setIgnoreMouseEvents(false); desktop.focus();
          desktop.webContents.sendInputEvent({type:"mouseMove",x,y}); await wait(30);
          desktop.webContents.sendInputEvent({type:"mouseDown",button:"left",clickCount:1,x,y}); await wait(60);
          if(drag){desktop.webContents.sendInputEvent({type:"mouseMove",x:x+25,y,modifiers:["leftButtonDown"]});await wait(100);}
          const after = desktop.getContentBounds();
          desktop.webContents.sendInputEvent({type:"mouseUp",button:"left",clickCount:1,x:drag?x+25-(after.x-before.x):x,y:y-(after.y-before.y)});
          await wait(180);
          const voice = await js("window.spinePetProduct.voice({command:'snapshot'})");
          console.log("[voice-native-result]", JSON.stringify({drag, voice: {playing:voice.playingClipId,error:voice.error}, behavior:await desktop.webContents.executeJavaScript("window.spineDesktop.getInteractionSnapshot()"), bounds:desktop.getBounds(), raw:await desktop.webContents.executeJavaScript("window.__voiceGesture.splice(0)")}));
          assert.ok(["34","36"].includes(voice.playingClipId), drag ? "real drag end voice" : "real accepted click voice");
          if(drag)assert.ok(Math.abs(desktop.getContentBounds().x-before.x)>=20,"actual desktop window moved during drag");
          await js("window.spinePetProduct.voice({command:'stop'})");
        };
        await gesture(false); await gesture(true);
        for(let i=0;i<150;i++){const state=await desktop.webContents.executeJavaScript("window.spineDesktop.getInteractionSnapshot().state");if(state!=="INTERACT"&&state!=="SPECIAL")break;await wait(100);}
        win.focus();
        console.log("[voice-production] real native click and drag-end voice passed");
      }
      await js("window.spinePetProduct.voice({command:'preview',clipId:'1'})");
      assert.equal((await js("window.spinePetProduct.voice({command:'snapshot'})")).playingClipId, "1");
      await activate(outfit);
      assert.equal((await js("window.spinePetProduct.voice({command:'snapshot'})")).playingClipId, null);
      if(operator){
        assert.equal((await js("window.spinePetProduct.voice({command:'snapshot'})")).voiceVariant,operator.skin);
        const basePlayed=played.findLast(request=>request.clipId==="1");
        await js("window.spinePetProduct.voice({command:'preview',clipId:'1'})");
        const outfitPlayed=played.at(-1);
        assert.equal(outfitPlayed.clipId,"1");
        assert.notEqual(outfitPlayed.resourceId,basePlayed.resourceId);
        assert.notEqual(outfitPlayed.voiceSetKey,basePlayed.voiceSetKey);
        await js("window.spinePetProduct.voice({command:'stop'})");
        console.log(`[voice-production] real outfit model, default/outfit resource isolation and AudioHost playback passed: ${operator.skin}`);
      }
      // Remaining stress is muted; loading and session lifecycle still execute normally.
      await js("window.spinePetProduct.voice({command:'preferences',patch:{enabled:false}})");
      const timings = [], rss = []; let maxPlayers = 0;
      const count = smoke || sleep ? 4 : 100;
      for (let i = 0; i < count; i++) {
        timings.push(await activate(i % 2 ? outfit : base));
        const voice = await js("window.spinePetProduct.voice({command:'snapshot'})");
        assert.equal(voice.characterId, characterId); assert.equal(voice.playingClipId, null);
        if(operator)assert.equal(voice.voiceVariant,i%2?operator.skin:null);
        const players = BrowserWindow.getAllWindows().filter(w => w.webContents.getURL().includes("audio.html")).length;
        maxPlayers = Math.max(maxPlayers, players); assert.ok(players <= 1);
        if (i % 10 === 9) { rss.push(process.memoryUsage().rss); console.log(`[voice-production] ${i+1}/100; players=${players}`); }
      }
      const sorted = [...timings].sort((a,b)=>a-b);
      const report = { switches: count, maxPlayers, switchP50Ms: sorted[Math.floor((count-1)*0.5)], switchP95Ms: sorted[Math.floor((count-1)*0.95)], mainRssSamples: rss,
        note: "No pre-change performance comparison, so this does not establish the +10% regression target or a long-run leak conclusion." };
      await writeFile(join(evidence,"report.json"),JSON.stringify(report,null,2));
      console.log(`[voice-production] actual product/session stress passed: ${JSON.stringify(report)}; ${evidence}`);
      clearTimeout(timeout);
      app.once("will-quit",()=>{assert.equal(BrowserWindow.getAllWindows().length,0);console.log("[voice-production] all product windows released");});
      void js("window.spinePetProduct.requestExit()").catch(()=>{});
    } catch(error) {
      console.error(error); clearTimeout(timeout);
      const manager = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("management.html"));
      process.exitCode = 1;
      if (manager) void manager.webContents.executeJavaScript("window.spinePetProduct.requestExit()", true).catch(() => app.exit(1));
      else app.exit(1);
    }
  });
}
