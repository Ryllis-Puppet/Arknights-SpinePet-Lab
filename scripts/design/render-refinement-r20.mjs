import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(),out='docs/product/visuals/';
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const source=fs.readFileSync('.cache/design-review/adjustments-muelsyse-r18-1280.svg','utf8');
const defs=source.match(/<defs>[\s\S]*?<\/defs>/)[0];
const filter=source.match(/<filter id="portrait"[^>]*>[\s\S]*?<\/filter>/)[0];
const portrait=source.match(/<g clip-path="url\(#r12Portrait\)">(<image [^>]+\/>)/)[1];
const first=source.indexOf('<g transform="scale(1)">');
// The first post-cassette label is RHODES ISLAND; preserve the complete cassette as a unit.
const boundary=source.indexOf('</g><text x="45"',first);
if(first<0||boundary<first)throw Error('Cassette source anchor missing');
let cassette=source.slice(first,boundary+4);
cassette=cassette.replace(/<text x="530" y="568"[^>]*>MUELSYSE<\/text>/,'').replace(/<text x="750" y="568"[^>]*>001<\/text>/,'');
const fonts=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'];
const fontFiles=fonts.map(f=>path.join(root,'.cache/design-assets',f));
const texture=`<svg xmlns="http://www.w3.org/2000/svg" width="440" height="716" viewBox="530 178 220 358"><defs>${filter}</defs>${portrait}</svg>`;
const textureData='data:image/svg+xml;base64,'+Buffer.from(texture).toString('base64');
const line=(x,y,x2,y2,c='#a4a69b',width=.8)=>`<path d="M${x} ${y}L${x2} ${y2}" stroke="${c}" stroke-width="${width}"/>`;
function compose(w,live=false){
 const scale=w/1280;
 const text=(s,x,y,base=14,min=13,weight=400,color='#50564c',extra='')=>`<text x="${x}" y="${y}" font-size="${Math.max(base,min/scale)}" data-base-font="${base}" data-min-font="${min}" font-weight="${weight}" fill="${color}" ${extra}>${s}</text>`;
 let box=cassette;
 if(live){box=box.replace('<g clip-path="url(#r12Portrait)">','<g class="static-portrait" clip-path="url(#r12Portrait)">');box+='<foreignObject x="530" y="178" width="220" height="358"><div xmlns="http://www.w3.org/1999/xhtml" style="width:100%;height:100%;overflow:hidden"><canvas id="portrait-canvas" width="440" height="716" style="width:220px;height:358px;display:block"></canvas></div></foreignObject>';}
 let ui=text('RHODES ISLAND',45,67,11.5,11.5,400,'#50564c','letter-spacing=".25"');
 ui+=`<g data-compact-shift="26" transform="translate(${w<1100?26:0} 0)">${line(180,43,180,81,'#93978b')}${text('OPERATOR / RESIDENCE',209,70,25,19,300,'#383b35','letter-spacing=".3"')}</g>`;
 ui+=text('MUELSYSE',109,317.5,29,24,300,'#383b35','letter-spacing=".15"');
 ui+=text('ACTIVE',109,349,12,12,400,'#50564c','letter-spacing=".6"');
 ui+=text('DESKTOP OPERATOR',109,390,14,13);
 ui+='<g class="details">'+text('VIEW DETAILS',109,435,14,13,400,'#383b35','letter-spacing=".15"')+'<path d="M270 430h19m-6-5 6 5-6 5" stroke="#50564c" stroke-width="1.1" fill="none"/>'+line(109,449,289,449,'#6c7561')+'</g>';
 ui+=line(1005,299,1005,463);
 ui+='<path d="M1005 306V324" stroke="#9d6d2b" stroke-width="1.8"/>';
 ['PRESENCE','OPERATORS','ADD OPERATOR','SYSTEM'].forEach((label,i)=>{
  const y=317.5+i*44;
  ui+=text(`0${i+1}`,1024,y,11,11,400,'#59614f');
  ui+=`<g class="nav-row" ${i===0?'aria-current="page"':''}>${text(label,1060,y,15,14,400,i===0?'#383b35':'#50564c')}</g>`;
 });
 ui+=text('MUELSYSE',530,583.5,11,11,400,'#50564c','letter-spacing=".2"');
 ui+=text('001',750,583.5,11,11,400,'#50564c','text-anchor="end"');
 ui+=text('罗德岛干员驻留终端',45,664,12,12,400,'#50564c','font-family="Noto Sans SC"');
 ui+='<circle cx="1150" cy="660" r="2.8" fill="#bf873e"/>';
 ui+=text('LOCAL',1164,664,12,12,400,'#50564c','letter-spacing=".3"');
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w*9/16}" viewBox="0 0 1280 720"><title>罗德岛干员驻留终端 · R20 · 比例与排版精修</title>${defs}<g font-family="Manrope"><rect width="1280" height="720" fill="url(#wall)"/><g stroke="#a4a69b" stroke-width="1"><path d="M0 124.5H1280 M0 595.5H504 M776 595.5H1280"/></g><g transform="translate(0 11.5)">${box}</g>${ui}</g></svg>`;
}
for(const w of [1280,1152,960]){const svg=compose(w);fs.writeFileSync(`.cache/design-review/refinement-r20-${w}.svg`,svg);fs.writeFileSync(out+`residence-muelsyse-r20-${w}.png`,new Resvg(svg,{font:{fontFiles,loadSystemFonts:false}}).render().asPng());}
const fontCSS=fonts.map((f,i)=>`@font-face{font-family:'${i===2?'Noto Sans SC':'Manrope'}';font-weight:${i===0?300:400};src:url(data:font/ttf;base64,${fs.readFileSync(fontFiles[i]).toString('base64')})}`).join('');
const fitScript=`const preview=document.querySelector('.preview'),tools=document.querySelector('.toolbar');function fit(){const reserve=tools.getBoundingClientRect().height+12;const width=Math.min(1280,innerWidth-24,Math.max(240,(innerHeight-24-reserve)*16/9));preview.style.width=width+'px';const s=width/1280;document.querySelectorAll('[data-base-font]').forEach(t=>t.setAttribute('font-size',Math.max(Number(t.dataset.baseFont),Number(t.dataset.minFont)/s)));document.querySelectorAll('[data-compact-shift]').forEach(g=>g.setAttribute('transform','translate('+(width<1100?g.dataset.compactShift:0)+' 0)'));}new ResizeObserver(fit).observe(tools);addEventListener('resize',fit);document.fonts.ready.then(fit);fit();`;
const runtime=fs.readFileSync('scripts/design/portrait-breath-r19.js','utf8').replace('R19 · 缪尔赛思局部呼吸 / 5.2 秒一轮','R20 · 比例与排版精修');
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>R20 · 比例与排版精修</title><style>${fontCSS}*{box-sizing:border-box}body{margin:0;background:#e0ddd6;color:#383b35;font-family:Manrope,'Microsoft YaHei',sans-serif}main{height:100svh;display:flex;align-items:center;justify-content:center;padding:12px}.preview{width:min(1280px,calc(100vw - 24px))}#scene>svg{display:block;width:100%;height:auto}.mesh-ready .static-portrait{visibility:hidden}.toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;margin-top:12px}#status{margin-right:auto}button,a{font:inherit;color:inherit}button{background:transparent;border:1px solid #969e8e;padding:8px 11px;cursor:pointer}button[aria-pressed=true]{background:#cbd1c1}button:hover{background:#d2d6c9}button:focus-visible,a:focus-visible{outline:2px solid #8a652f;outline-offset:4px}a{text-underline-offset:4px}::selection{background:#d8c59e}@media(max-width:700px){.toolbar{font-size:11px;gap:5px}#status{flex-basis:100%}}</style><main><div class="preview"><div id="scene">${compose(1280,true)}</div><div class="toolbar" aria-label="设计评审工具"><span id="status">正在加载…</span><button data-mode="0" aria-pressed="true">局部呼吸</button><button data-mode="1" aria-pressed="false">整体拉伸对照</button><button data-mode="2" aria-pressed="false">静止</button><button id="pause" aria-pressed="false">暂停播放</button><a href="residence-breath-r19-live.html">R19 原稿</a></div></div></main><script id="texture" type="text/plain">${textureData}</script><script>${fitScript}\n${runtime}</script></html>`;
fs.writeFileSync(out+'residence-refinement-r20-live.html',html);
console.log('R20: proportional layout, responsive type, three PNG sizes and live preview generated.');
