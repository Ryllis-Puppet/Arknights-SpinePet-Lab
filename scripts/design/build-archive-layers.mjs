import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const root=process.cwd(),base='docs/product/experiments/r20-baseline/depth-08/',out='docs/product/experiments/r20-baseline/depth-09/';
fs.mkdirSync(out,{recursive:true});
const source=fs.readFileSync(base+'index.html','utf8');
if(!source.includes('id="glass-reflection-motion"'))throw Error('A8 reflection source missing');
const defs=`<linearGradient id="a9-rear-sheet" x1="0" y1="0" x2="1" y2=".7"><stop stop-color="#e8efeb" stop-opacity=".67"/><stop offset="1" stop-color="#829b91" stop-opacity=".24"/></linearGradient><linearGradient id="a9-front-sheet" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f8f5e8" stop-opacity=".62"/><stop offset=".65" stop-color="#eef3ec" stop-opacity=".24"/><stop offset="1" stop-color="#f8f5e8" stop-opacity=".1"/></linearGradient><filter id="a9-sheet-shadow" x="-15%" y="-10%" width="140%" height="125%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="2.1"/><feOffset dx="2.5" dy="3.5"/></filter><filter id="a9-far-ink"><feGaussianBlur stdDeviation=".55"/></filter><filter id="a9-near-ink"><feGaussianBlur stdDeviation=".2"/></filter>`;
// Plate edges and typography sit behind the transparent portrait, inside the fixed window clip.
const layers=`<g id="archive-layers" clip-path="url(#a5-window)" pointer-events="none"><rect x="537" y="175" width="194" height="382" rx="1" fill="#435a50" opacity=".16" filter="url(#a9-sheet-shadow)"/><rect x="537" y="175" width="194" height="382" rx="1" fill="url(#a9-rear-sheet)"/><path d="M537.5 557V175.5H731" fill="none" stroke="#f9fff7" stroke-opacity=".58" stroke-width=".8"/><g font-family="Manrope" fill="#425c51" opacity=".6" filter="url(#a9-far-ink)"><text x="547" y="191" font-size="8.5" font-weight="400" letter-spacing="1">RHODES ISLAND</text><text x="547" y="205" font-size="7" font-weight="400" letter-spacing=".55">OPERATOR ARCHIVE</text></g><rect x="558" y="220" width="207" height="349" rx="1" fill="#3d5147" opacity=".12" filter="url(#a9-sheet-shadow)"/><rect x="558" y="220" width="207" height="349" rx="1" fill="url(#a9-front-sheet)"/><path d="M558.5 569V220.5H765" fill="none" stroke="#fffff7" stroke-opacity=".65" stroke-width=".85"/><g font-family="Manrope" fill="#506252" filter="url(#a9-near-ink)"><text x="744" y="267" font-size="45" font-weight="300" text-anchor="end" opacity=".23">001</text><text x="744" y="283" font-size="7.5" font-weight="400" text-anchor="end" letter-spacing=".8" opacity=".42">ELITE 0 PORTRAIT</text></g></g>`;
const anchor='<g clip-path="url(#a5-window)"><g transform="translate(0 11.5)">';
if(!source.includes(anchor))throw Error('Portrait insertion boundary missing');
let html=source.replaceAll('A8 · 玻璃微反射','A9 · 半透明档案夹层').replace('</defs>',defs+'</defs>').replace(anchor,layers+anchor);
html=html.replace('<button id="reflection-toggle"','<button id="archive-toggle" aria-pressed="true">档案夹层：开启</button><button id="reflection-toggle"');
html=html.replace('<a href="http://127.0.0.1:48727/?v=a7-5">A7.5 原稿</a>','<a href="http://127.0.0.1:48728/?v=a8-1">A8 原稿</a>');
html=html.replace('</html>',`<script>document.querySelector('#archive-toggle').addEventListener('click',event=>{const layer=document.querySelector('#archive-layers');const on=layer.getAttribute('display')==='none';layer.setAttribute('display',on?'inline':'none');event.currentTarget.setAttribute('aria-pressed',String(on));event.currentTarget.textContent=on?'档案夹层：开启':'档案夹层：关闭';});</script></html>`);
fs.writeFileSync(out+'index.html',html);
fs.writeFileSync(out+'experiment.json',JSON.stringify({revision:9,sourceSHA256:createHash('sha256').update(source).digest('hex'),direction:'Two offset translucent archive sheets behind the official portrait',layers:{rear:[537,175,194,382],front:[558,220,207,349],rearInkBlur:.55,frontInkBlur:.2},content:'Terminal wordmark, current sample archive number 001, existing E0 portrait description. No affiliation claim or new logo.',scope:'Independent test. A8 and A7.5 preserved. Original glass motion, portrait and outer assembly unchanged.'},null,2));
const require=createRequire(path.join(root,'.cache/design-runtime/package.json')),{Resvg}=require('@resvg/resvg-js');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const a=html.indexOf('<svg xmlns='),b=html.indexOf('</svg></div><div class="toolbar"',a)+6;
const original=html.slice(a,b);
const render=svg=>new Resvg(svg,{font:{fontFiles,loadSystemFonts:false}}).render().asPng();
for(const width of [1280,1152,960]){
 let svg=original.replace('width="1280" height="720" viewBox="0 0 1280 720"',`width="${width}" height="${width*9/16}" viewBox="0 0 1280 720"`);
 svg=svg.replace(/font-size="[^"]+" data-base-font="([^"]+)" data-min-font="([^"]+)"/g,(_,base,min)=>`font-size="${Math.max(+base,+min/(width/1280))}" data-base-font="${base}" data-min-font="${min}"`);
 if(width<1100)svg=svg.replace('data-compact-shift="26" transform="translate(0 0)"','data-compact-shift="26" transform="translate(26 0)"');
 fs.writeFileSync(out+`integrated-${width}.png`,render(svg));
}
const detail=render(original.replace('width="1280" height="720" viewBox="0 0 1280 720"','width="2560" height="1440" viewBox="0 0 1280 720"')).toString('base64');
fs.writeFileSync(out+'section.png',render(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1000" viewBox="490 112 300 500"><image width="1280" height="720" href="data:image/png;base64,${detail}"/></svg>`));
console.log('A9 archive layers: http://127.0.0.1:48729/');
