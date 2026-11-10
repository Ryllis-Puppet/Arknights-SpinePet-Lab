import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(".");
await mkdir(join(root, ".cache"), { recursive: true });
const directory = await mkdtemp(join(root, ".cache", "voice-audio-"));
const require = createRequire(import.meta.url);
const electron = require("electron");
const main = join(directory, "main.mjs");
await writeFile(main, `
import { app, BrowserWindow } from "electron";
app.on('window-all-closed',()=>{});
import { AudioHost } from ${JSON.stringify(pathToFileURL(join(root,"dist/main/voice/audio-host.js")).href)};
const frames=8000, bytes=Buffer.alloc(44+frames*2);
bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(16000,24);bytes.writeUInt32LE(32000,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(frames*2,40);
for(let i=0;i<frames;i++) bytes.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*440/16000)*800),44+i*2);
app.whenReady().then(async()=>{
let finished;
const receipts=[];
const failures=[];
let releaseRead, readStarted;
const reading=new Promise(resolve=>readStarted=resolve);
const ended=new Promise(resolve=>finished=resolve);
const host=new AudioHost({projectRoot:${JSON.stringify(root)},readResource:async id=>{if(id==='deferred'){readStarted();return new Promise(resolve=>releaseRead=()=>resolve(bytes));}if(id!=='synthetic')throw Error('untrusted');return bytes;},onFinished:request=>{receipts.push(request.requestId);finished(request);},onFailed:request=>failures.push(request.requestId)});
try {
 const info=await host.verify(bytes);
 if(Math.abs(info.duration-0.5)>0.02)throw Error('bad duration');
 let rejected=false;try{await host.verify(new Uint8Array([60,104,116,109,108,62]));}catch{rejected=true;}
 if(!rejected)throw Error('HTML accepted as audio');
 await host.warm('synthetic');
 const request={epoch:1,requestId:1,voiceSetKey:'synthetic-set',clipId:'tone',resourceId:'synthetic',kind:'preview',volume:0.01};
 await host.play(request);
 const receipt=await Promise.race([ended,new Promise((_,reject)=>setTimeout(()=>reject(Error('no ended event')),3000))]);
 if(receipt.requestId!==1)throw Error('wrong receipt');
 await host.play({...request,requestId:2});
 try{await host.verify(new Uint8Array([60,104,116,109,108,62]));}catch{}
 await new Promise(resolve=>setTimeout(resolve,600));
 if(!receipts.includes(2))throw Error('failed background verification interrupted playback');
 await host.play({...request,requestId:3});
 const started=performance.now();await host.stop();
 console.log(JSON.stringify({duration:info.duration,stopMs:performance.now()-started,invalidRejected:rejected,windows:host.windowCount}));
 const pending=host.play({...request,requestId:4,resourceId:'deferred'}).then(()=>false,()=>true);
 await reading;await host.stop();releaseRead();
 if(!await pending)throw Error('stopped file preparation started playing');
 for(let id=5;id<=6;id++){
   await host.play({...request,requestId:id,kind:'chat'});
   const audio=BrowserWindow.getAllWindows().find(win=>win.webContents.getURL().includes('audio.html'));
   audio.webContents.forcefullyCrashRenderer();
   for(let i=0;i<30&&!failures.includes(id);i++)await new Promise(resolve=>setTimeout(resolve,50));
   if(!failures.includes(id))throw Error('crash not reported');
 }
 let paused=false;try{await host.play({...request,requestId:7,kind:'chat'});}catch{paused=true;}
 if(!paused)throw Error('repeated crashes did not pause host');
 host.recover();await host.verify(bytes);
 await host.play({...request,requestId:8});await host.stop();
 await host.dispose();
 console.log('[voice-audio] native decode, playback completion, stop and teardown passed');
 app.exit(0);
}catch(error){console.error(error);await host.dispose();app.exit(1);}
}).catch(error=>{console.error(error);app.exit(1);});
`);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const result = await promisify(execFile)(electron, [main], { cwd: root, env, timeout: 25000, windowsHide: true });
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
if (!result.stdout.includes("native decode, playback completion, stop and teardown passed")) throw Error("Audio verification did not reach its completion checks");
