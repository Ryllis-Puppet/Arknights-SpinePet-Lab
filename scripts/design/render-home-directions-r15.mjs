import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(),out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const source=fs.readFileSync(path.join(root,'.cache/design-review/portrait-tone-a-r13-1280.svg'),'utf8');
const start=source.indexOf('<g transform="scale(1)">');
if(start<0)throw Error('R13 Amiya central assembly missing');
let depth=0,end=-1;const tags=/<g\b[^>]*>|<\/g>/g;tags.lastIndex=start;
for(let m;(m=tags.exec(source));){depth+=m[0].startsWith('</')?-1:1;if(!depth){end=tags.lastIndex;break;}}
if(end<0)throw Error('Unbalanced central assembly');
const box=source.slice(start,end),filter=source.match(/<filter id="portrait"[^>]*>[\s\S]*?<\/filter>/)[0];
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const render=(svg,file)=>fs.writeFileSync(path.join(out,file),new Resvg(svg,{font:{fontFiles,loadSystemFonts:true}}).render().asPng());
function scene(variant,W){
 const k=W/1280;
 const t=(s,x,y,size=14,color='#303733',weight=400,spacing=0)=>`<text x="${x}" y="${y}" font-size="${size<=16?size/k:size}" fill="${color}" font-weight="${weight}" letter-spacing="${spacing}">${s}</text>`;
 const line=(x1,y1,x2,y2,color='#bbbfb5')=>`<path d="M${x1} ${y1}H${x2}" stroke="${color}"/>`;
 const arrow=(x,y,color='#303733')=>`<path d="M${x} ${y}h20m-6-6 6 6-6 6" fill="none" stroke="${color}" stroke-width="1.3"/>`;
 const cn=`<text x="64" y="686" font-family="Noto Sans SC" font-size="${12/k}" fill="#48514b">罗德岛干员驻留终端</text>`;
 let content='';
 if(variant==='a'){
 content=`<rect width="1280" height="720" fill="#f3f2ec"/>
 <rect x="448" y="104" width="384" height="512" fill="#dcdcd4"/>
 <path d="M448 104V616M832 104V616" stroke="#b4b9ae"/>
 ${line(64,104,1216,104,'#4c5650')}${line(64,616,1216,616,'#4c5650')}
 ${t('RHODES ISLAND',64,47,15,'#252e28',400,1.3)}
 ${t('R&amp;D DEPT. PRODUCT',64,70,10,'#596159',400,.5)}
 ${t('OPERATOR / RESIDENCE',448,62,25,'#252e28',300,.2)}
 ${t('VER. 0.6',1105,48,11,'#596159',400,.5)}
 ${t('LOCAL TERMINAL',1057,71,11,'#596159',400,.5)}
 ${t('AMIYA',64,300,52,'#252e28',300,-.8)}
 ${t('CURRENT DESKTOP OPERATOR',67,339,12,'#596159')}
 ${line(67,367,350,367)}
 ${t('001',67,395,13,'#596159',400,.8)}
 <circle cx="244" cy="390" r="3" fill="#a47432"/>${t('ACTIVE',260,395,13,'#39463c',400,.7)}
 ${t('VIEW DETAILS',67,459,14,'#252e28',400,.4)}${arrow(319,454)}
 ${line(67,477,350,477,'#5a655d')}
 ${t('ELITE 0 PORTRAIT',67,531,11,'#596159',400,.6)}
 ${['PRESENCE','OPERATORS','ADD OPERATOR','SYSTEM'].map((s,i)=>{
  const y=275+i*63;return `${i===0?'<rect x="913" y="259" width="4" height="20" fill="#35493b"/>':''}${t(String(i+1).padStart(2,'0'),936,y,11,'#596159',400,.5)}${t(s,982,y,i===0?16:14,i===0?'#252e28':'#596159',400,.1)}${line(936,y+22,1216,y+22,i===0?'#4c5650':'#c7cbc1')}`;
 }).join('')}
 ${box}
 ${t('RHODES ISLAND TERMINAL',64,654,12,'#3b463e',400,.8)}${cn}
 ${t('LOCAL / ACTIVE',1065,672,12,'#3b463e',400,.5)}<circle cx="1046" cy="668" r="3" fill="#a47432"/>`;
 }else{
 content=`<rect width="1280" height="720" fill="#eeefe9"/>
 <rect width="1280" height="90" fill="#262d2e"/>
 <rect x="446" y="90" width="390" height="540" fill="#d9dcd4"/>
 <rect x="900" y="90" width="380" height="540" fill="#30383a"/>
 <path d="M446 90V630M836 90V630" stroke="#adb5ac"/>
 ${t('OPERATOR / RESIDENCE',64,55,26,'#f1f1e9',300,.3)}
 ${t('RHODES ISLAND',956,42,14,'#f1f1e9',400,1.1)}
 ${t('R&amp;D DEPT. PRODUCT',956,66,10,'#c8cfca',400,.8)}
 ${t('AMIYA',64,277,49,'#273130',400,-1)}
 ${t('001 / ACTIVE',67,315,13,'#4b5a51',400,.7)}
 ${line(67,341,346,341,'#aab4a9')}
 ${t('CURRENT DESKTOP',67,376,14,'#4b5a51')}
 ${t('OPERATOR',67,376+24/k,14,'#4b5a51')}
 <rect x="64" y="440" width="286" height="54" fill="#30383a"/>
 ${t('VIEW DETAILS',85,473,14,'#f1f1e9',400,.45)}${arrow(307,467,'#f1f1e9')}
 ${t('ELITE 0 PORTRAIT',67,537,11,'#4b5a51',400,.5)}
 ${['PRESENCE','OPERATORS','ADD OPERATOR','SYSTEM'].map((s,i)=>{
 const y=254+i*65;return `${i===0?'<path d="M928 223H1218V268H928Z" fill="#f1f1e9"/>':''}${t(String(i+1).padStart(2,'0'),947,y,11,i===0?'#35423b':'#b9c5be',400,.5)}${t(s,994,y,14,i===0?'#273130':'#e2e7df',400,.3)}${i>0?line(947,y+19,1218,y+19,'#596760'):''}`;
 }).join('')}
 ${t('LOCAL / ACTIVE',947,588,12,'#e2e7df',400,.5)}<circle cx="1208" cy="583" r="3" fill="#c79e5e"/>
 ${box}
 ${line(64,630,1216,630,'#adb5ac')}
 ${t('RHODES ISLAND TERMINAL',64,660,12,'#35423b',400,.8)}${cn}
 ${t('VER. 0.6',1127,678,11,'#4b5a51',400,.5)}`;
 }
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W*9/16}" viewBox="0 0 1280 720"><title>罗德岛干员驻留终端 / R15 ${variant.toUpperCase()}</title><desc>Static art direction comparison using Amiya E0 and the same soft natural color filter. No live status binding.</desc><defs>${filter}</defs><g font-family="Manrope">${content}</g></svg>`;
}
for(const v of ['a','b'])for(const w of [1280,1152,960]){
 const svg=scene(v,w);fs.writeFileSync(path.join(root,`.cache/design-review/home-${v}-r15-${w}.svg`),svg);render(svg,`residence-home-${v}-r15-${w}.png`);
}
console.log('Rendered two homepage art directions at three sizes; identical R13 Amiya assembly.');
