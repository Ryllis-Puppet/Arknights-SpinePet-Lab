import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const root=process.cwd(),folder='docs/product/experiments/r20-baseline/',out=folder+'depth-01/';
fs.mkdirSync(out,{recursive:true});
const baseline=fs.readFileSync(folder+'baseline/residence-refinement-r20-live.html','utf8');
const sha=s=>createHash('sha256').update(s).digest('hex');
const baselineHash=sha(baseline);
const svgStart=baseline.indexOf('<svg xmlns='),svgEnd=baseline.indexOf('</svg></div><div class="toolbar"')+6;
if(svgStart<0||svgEnd<svgStart)throw Error('Frozen SVG anchors missing');
const sourceSVG=baseline.slice(svgStart,svgEnd);
const portraitDepth=sourceSVG.match(/<filter id="portrait"[^>]*>[\s\S]*?<\/filter>/)[0].replace('id="portrait"','id="exp-portrait-depth"').replace('</filter>','<feDropShadow dx="1" dy="2" stdDeviation="2" flood-color="#2b3225" flood-opacity=".2"/></filter>');
const defs=`<linearGradient id="exp-cut" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#aaa99e"/><stop offset="1" stop-color="#cbc8bf"/></linearGradient><linearGradient id="exp-reveal" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#b3b2a7"/><stop offset="1" stop-color="#d7d3ca"/></linearGradient><linearGradient id="exp-daylight" x1="0" y1="0" x2="1" y2=".8"><stop stop-color="#fffdf7" stop-opacity=".42"/><stop offset=".65" stop-color="#fffdf7" stop-opacity=".08"/><stop offset="1" stop-color="#fffdf7" stop-opacity="0"/></linearGradient><linearGradient id="exp-bezel-light" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fffaf0" stop-opacity=".38"/><stop offset=".5" stop-color="#fffaf0" stop-opacity=".04"/><stop offset="1" stop-color="#343c32" stop-opacity=".12"/></linearGradient><linearGradient id="exp-occlusion" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#242b23" stop-opacity=".28"/><stop offset="1" stop-color="#242b23" stop-opacity="0"/></linearGradient><linearGradient id="exp-glass" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#fffefa" stop-opacity=".24"/><stop offset=".3" stop-color="#fffefa" stop-opacity=".04"/><stop offset="1" stop-color="#fffefa" stop-opacity="0"/></linearGradient><clipPath id="exp-window"><rect x="528" y="159" width="224" height="389" rx="3"/></clipPath><filter id="exp-soft"><feGaussianBlur stdDeviation="3"/></filter><filter id="exp-contact"><feGaussianBlur stdDeviation=".7"/></filter>`;
const wallA=`<g class="experiment-layer variant-a"><path d="M0 124.5H1280V130.5H0Z" fill="url(#exp-cut)"/><path d="M0 123.5H1280" stroke="#f2eee5" stroke-width="1.3"/><path d="M0 130.5H1280" stroke="#777d70" stroke-opacity=".25"/><path d="M0 595.5H1280V600.5H0Z" fill="url(#exp-cut)"/><path d="M0 595H1280" stroke="#f1ede4" stroke-width="1.1"/><rect x="0" y="130.5" width="4" height="465" fill="url(#exp-reveal)"/><rect x="1276" y="130.5" width="4" height="465" fill="url(#exp-reveal)"/></g>`;
const wallB=`<g class="experiment-layer variant-b"><rect width="1280" height="720" fill="url(#exp-daylight)"/><path d="M0 127H1280" stroke="#4a5144" stroke-width="7" opacity=".13" filter="url(#exp-soft)"/><path d="M0 123.5H1280" stroke="#fffaf0" stroke-opacity=".62" stroke-width="1"/></g>`;
const overlayA=`<g class="experiment-layer variant-a"><path d="M504 125V595.5H776" stroke="#585f51" stroke-width="1" opacity=".45" fill="none"/><path d="M505 125H775V595" stroke="#f5f0e6" stroke-width=".7" opacity=".7" fill="none"/><g clip-path="url(#exp-window)"><rect x="528" y="159" width="224" height="11" fill="url(#exp-occlusion)"/><rect x="528" y="159" width="3" height="389" fill="#5e6656" opacity=".2"/></g></g>`;
const overlayB=`<g class="experiment-layer variant-b"><path d="M504 125H776V595.5H504Z M528 159V548H752V159Z" fill-rule="evenodd" fill="url(#exp-bezel-light)"/><g clip-path="url(#exp-window)"><path d="M527 162H751" stroke="#2c3527" stroke-width="8" opacity=".16" filter="url(#exp-soft)"/><path d="M530 163V548" stroke="#fff8e7" stroke-opacity=".18"/></g></g>`;
const overlayC=`<g class="experiment-layer variant-c" clip-path="url(#exp-window)"><path d="M530 160H751V547" stroke="#fdfbf4" stroke-opacity=".48" stroke-width="1" fill="none"/><path d="M528 162V548H750" stroke="#4c5846" stroke-opacity=".28" stroke-width="1" fill="none"/><path d="M531 160H565L536 548H530Z" fill="url(#exp-glass)"/><path d="M532 163V542" stroke="#fffdf7" stroke-width="1.5" stroke-opacity=".17"/></g>`;
function buildSVG(variant){let s=sourceSVG.replace('</defs>',defs+portraitDepth+'</defs>');if(variant==='c')s=s.replace('filter="url(#portrait)" opacity=".99"','filter="url(#exp-portrait-depth)" opacity=".99"');s=s.replace('<rect width="1280" height="720" fill="url(#wall)"/>',`<rect width="1280" height="720" fill="url(#wall)"/>${variant==='a'?wallA:variant==='b'?wallB:''}`);const end=s.lastIndexOf('</svg>');return s.slice(0,end)+(variant==='a'?overlayA:variant==='b'?overlayB:variant==='c'?overlayC:'')+s.slice(end);}
// One scene and one portrait canvas stay mounted; only isolated geometry/light layers toggle.
let svg=sourceSVG.replace('</defs>',defs+portraitDepth+'</defs>');
svg=svg.replace('<rect width="1280" height="720" fill="url(#wall)"/>',`<rect width="1280" height="720" fill="url(#wall)"/>${wallA}${wallB}`);
const end=svg.lastIndexOf('</svg>');svg=svg.slice(0,end)+overlayA+overlayB+overlayC+svg.slice(end);
let html=baseline.slice(0,svgStart)+svg+baseline.slice(svgEnd);
html=html.replace('<title>R20 · 比例与排版精修</title>','<title>空间隔离实验 · R20 基线 / A / B / C</title>');
html=html.replace('</style>',`.experiment-layer{display:none;pointer-events:none}.test-a .variant-a,.test-b .variant-b,.test-c .variant-c{display:block}.test-c #portrait-canvas{filter:drop-shadow(1px 2px 2px rgba(43,50,37,.2))}.test-c .static-portrait image{filter:url(#exp-portrait-depth)}.toolbar [data-test]{padding:8px 12px}.test-note{display:none}@media(max-width:800px){#status{flex-basis:100%}}</style>`);
const toolbarStart=html.indexOf('<div class="toolbar"'),toolbarEnd=html.indexOf('</div></div></main>',toolbarStart);
html=html.slice(0,toolbarStart)+`<div class="toolbar" aria-label="隔离实验控制"><span id="status">A · 结构厚度</span><button data-test="base" aria-pressed="false">R20 基线</button><button data-test="a" aria-pressed="true">A 结构</button><button data-test="b" aria-pressed="false">B 光照</button><button data-test="c" aria-pressed="false">C 玻璃</button><button id="pause" aria-pressed="true">继续播放</button>`+html.slice(toolbarEnd);
html=html.replace('let mode=0,paused=false','let mode=0,paused=true');
html=html.replace("status.textContent='R20 · 比例与排版精修'","status.textContent='A · 结构厚度'");
html=html.replace('<div id="scene">','<div id="scene" class="test-a">');
const controls=`const descriptions={base:'R20 · 冻结基线',a:'A · 结构厚度',b:'B · 统一光照',c:'C · 玻璃与内腔'};document.querySelectorAll('[data-test]').forEach(button=>button.addEventListener('click',()=>{const scene=document.querySelector('#scene');['base','a','b','c'].forEach(id=>scene.classList.remove('test-'+id));scene.classList.add('test-'+button.dataset.test);document.querySelectorAll('[data-test]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));document.querySelector('#status').textContent=descriptions[button.dataset.test];}));`;
html=html.replace('</html>',`<script>${controls}</script></html>`);
fs.writeFileSync(out+'index.html',html);
const require=createRequire(path.join(root,'.cache/design-runtime/package.json')),{Resvg}=require('@resvg/resvg-js');
const fonts=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
for(const variant of ['base','a','b','c'])for(const width of [1280,1152,960]){
 let s=buildSVG(variant).replace('width="1280" height="720" viewBox="0 0 1280 720"',`width="${width}" height="${width*9/16}" viewBox="0 0 1280 720"`);
 const scale=width/1280;
 s=s.replace(/font-size="[^"]+" data-base-font="([^"]+)" data-min-font="([^"]+)"/g,(_,base,min)=>`font-size="${Math.max(+base,+min/scale)}"`);
 s=s.replace('data-compact-shift="26" transform="translate(0 0)"',`transform="translate(${width<1100?26:0} 0)"`);
 fs.writeFileSync(out+`depth-${variant}-${width}.png`,new Resvg(s,{font:{fontFiles:fonts,loadSystemFonts:false}}).render().asPng());
}
const manifest={baselineSHA256:baselineHash,baselineMatches:sha(fs.readFileSync(folder+'baseline/residence-refinement-r20-live.html'))===baselineHash,variants:{a:'Joint cross-sections, contact boundaries, reveal thickness',b:'Upper-left soft illumination, matching bezel light, soft internal shadows',c:'Glass edge reflection, limited surface reflection, portrait/backplane separation'},invariants:'Same layout, typography, portrait crop and filter; no new reference images or bitmap edits; not merged to main R20',method:'Code-native geometric surface and optical layers on the frozen scene',motion:'Paused by default; user can resume existing local breathing'};
fs.writeFileSync(out+'experiment.json',JSON.stringify(manifest,null,2));
console.log('Depth experiment: baseline + A/B/C, 12 PNGs, live switcher, verified frozen source.');
