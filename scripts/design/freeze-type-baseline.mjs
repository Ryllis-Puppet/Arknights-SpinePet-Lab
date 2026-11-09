import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const source='docs/product/experiments/r20-baseline/depth-11/';
const target='docs/product/design-baselines/t1-2-2026-11-05/';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
if(fs.existsSync(target))throw Error('Frozen baseline already exists. Verify its manifest; do not overwrite it.');
const html=fs.readFileSync(source+'index.html','utf8');
if(!html.includes('<title>T1.2 · A方案双行姓名'))throw Error('Unexpected approved design version');
const files=[
 ['index.html',source+'index.html'],
 ...[1280,1152,960].map(w=>[`integrated-${w}.png`,source+`integrated-${w}.png`]),
 ['experiment.json',source+'experiment.json'],
 ['type-tokens.json','scripts/design/residence-type-tokens.json'],
 ['TYPE_SYSTEM.md',source+'README.md'],
 ['source/build-type-system.mjs','scripts/design/build-type-system.mjs'],
 ['source/glass-reflection.js','scripts/design/glass-reflection.js']
];
// Read and validate every source before creating the snapshot.
const prepared=files.map(([name,origin])=>({name,origin,bytes:fs.readFileSync(origin)}));
fs.mkdirSync(target,{recursive:true});
for(const file of prepared){fs.mkdirSync(path.dirname(target+file.name),{recursive:true});fs.writeFileSync(target+file.name,file.bytes,{flag:'wx'});}
const manifest={id:'T1.2-2026-11-05',version:'T1.2',status:'frozen',date:'2026-11-05',timezone:'Asia/Shanghai',approval:'User: 视觉效果验证通过，冻结当前版本设计',entry:'index.html',preview:'http://127.0.0.1:48732/',source,scope:'Approved independent design prototype, not an integration into the production Electron window',policy:'Frozen files are immutable. Future changes must use a new experiment directory and baseline version.',runtime:'HTML embeds fonts, portrait, material images and motion scripts; review/comparison hyperlinks may refer to earlier local previews.',files:prepared.map(f=>({path:f.name,source:f.origin,bytes:f.bytes.length,sha256:digest(f.bytes)}))};
fs.writeFileSync(target+'freeze.json',JSON.stringify(manifest,null,2),{flag:'wx'});
for(const file of manifest.files){if(digest(fs.readFileSync(target+file.path))!==file.sha256)throw Error('Snapshot verification failed: '+file.path);}
if(digest(fs.readFileSync(source+'index.html'))!==manifest.files[0].sha256)throw Error('Source changed during freeze');
console.log(JSON.stringify({baseline:target,files:manifest.files.length,htmlSHA256:manifest.files[0].sha256,verified:true},null,2));
