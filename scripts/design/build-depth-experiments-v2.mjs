import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const root=process.cwd(),folder='docs/product/experiments/r20-baseline/',out=folder+'depth-02/';
fs.mkdirSync(out,{recursive:true});
const baseline=fs.readFileSync(folder+'baseline/residence-refinement-r20-live.html','utf8');
const sha=s=>createHash('sha256').update(s).digest('hex');
const baselineHash=sha(baseline);
const svgStart=baseline.indexOf('<svg xmlns='),svgEnd=baseline.indexOf('</svg></div><div class="toolbar"')+6;
if(svgStart<0||svgEnd<svgStart)throw Error('Frozen SVG anchors missing');
let sourceSVG=baseline.slice(svgStart,svgEnd);
sourceSVG=sourceSVG.replace('<g stroke="#a4a69b" stroke-width="1">','<g class="base-wall-seams" stroke="#a4a69b" stroke-width="1">');
// Put the full cassette, live canvas and engraved labels on a single rail carriage.
const carriageStart=sourceSVG.indexOf('<g transform="translate(0 11.5)">');
let level=0,carriageEnd=-1;
const groups=/<g\b[^>]*>|<\/g>/g;groups.lastIndex=carriageStart;
for(let m;(m=groups.exec(sourceSVG));){level+=m[0].startsWith('</')?-1:1;if(level===0){carriageEnd=groups.lastIndex;break;}}
if(carriageStart<0||carriageEnd<0)throw Error('Rail carriage anchor missing');
const labels=[sourceSVG.match(/<text x="530" y="583.5"[^>]*>MUELSYSE<\/text>/)[0],sourceSVG.match(/<text x="750" y="583.5"[^>]*>001<\/text>/)[0]];
sourceSVG=sourceSVG.slice(0,carriageStart)+'<g id="rail-carriage">'+sourceSVG.slice(carriageStart,carriageEnd)+labels.join('')+'</g>'+sourceSVG.slice(carriageEnd);
for(const label of labels){const last=sourceSVG.lastIndexOf(label);sourceSVG=sourceSVG.slice(0,last)+sourceSVG.slice(last+label.length);}
const portraitDepth=sourceSVG.match(/<filter id="portrait"[^>]*>[\s\S]*?<\/filter>/)[0].replace('id="portrait"','id="exp-portrait-depth"').replace('</filter>','<feDropShadow dx="1" dy="2" stdDeviation="2" flood-color="#2b3225" flood-opacity=".2"/></filter>');
const defs=`<linearGradient id="exp-cut" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#aaa99e"/><stop offset="1" stop-color="#cbc8bf"/></linearGradient><linearGradient id="exp-reveal" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#b3b2a7"/><stop offset="1" stop-color="#d7d3ca"/></linearGradient><linearGradient id="exp-daylight" x1="0" y1="0" x2="1" y2=".8"><stop stop-color="#fffdf7" stop-opacity=".42"/><stop offset=".65" stop-color="#fffdf7" stop-opacity=".08"/><stop offset="1" stop-color="#fffdf7" stop-opacity="0"/></linearGradient><linearGradient id="exp-bezel-light" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fffaf0" stop-opacity=".38"/><stop offset=".5" stop-color="#fffaf0" stop-opacity=".04"/><stop offset="1" stop-color="#343c32" stop-opacity=".12"/></linearGradient><linearGradient id="exp-occlusion" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#242b23" stop-opacity=".28"/><stop offset="1" stop-color="#242b23" stop-opacity="0"/></linearGradient><linearGradient id="exp-glass" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#fffefa" stop-opacity=".24"/><stop offset=".3" stop-color="#fffefa" stop-opacity=".04"/><stop offset="1" stop-color="#fffefa" stop-opacity="0"/></linearGradient><clipPath id="exp-window"><rect x="528" y="159" width="224" height="389" rx="3"/></clipPath><filter id="exp-soft"><feGaussianBlur stdDeviation="3"/></filter><filter id="exp-contact"><feGaussianBlur stdDeviation=".7"/></filter>`;
const wallA=`<g class="experiment-layer variant-a"><path d="M0 124.5H1280 M0 595.5H1280" stroke="#555e50" stroke-opacity=".5" stroke-width="1.7"/><path d="M0 123.1H1280 M0 597H1280" stroke="#f2eee4" stroke-opacity=".7" stroke-width=".7"/><path d="M0 126H1280 M0 594H1280" stroke="#7a8172" stroke-opacity=".16" stroke-width=".7"/></g>`;
const wallB=`<g class="experiment-layer variant-b"><rect width="1280" height="720" fill="url(#exp-daylight)"/><path d="M0 127H1280" stroke="#4a5144" stroke-width="7" opacity=".13" filter="url(#exp-soft)"/><path d="M0 123.5H1280" stroke="#fffaf0" stroke-opacity=".62" stroke-width="1"/></g>`;
const overlayA=`<g class="experiment-layer variant-a" data-rail-follow="true"><path d="M505 125H775 M505 595H775" stroke="#faf5e9" stroke-width=".7" opacity=".6"/><path d="M506 126H519 M761 126H774 M506 594H519 M761 594H774" stroke="#525b4c" stroke-width="1" opacity=".45"/></g>`;
const overlayB=`<g class="experiment-layer variant-b"><path d="M504 125H776V595.5H504Z M528 159V548H752V159Z" fill-rule="evenodd" fill="url(#exp-bezel-light)"/><g clip-path="url(#exp-window)"><path d="M527 162H751" stroke="#2c3527" stroke-width="8" opacity=".16" filter="url(#exp-soft)"/><path d="M530 163V548" stroke="#fff8e7" stroke-opacity=".18"/></g></g>`;
const glassDefs=`<clipPath id="exp-full-glass"><rect x="527" y="159" width="226" height="389" rx="3"/></clipPath><linearGradient id="exp-glass-surface" x1="0" y1="0" x2="1" y2=".65"><stop stop-color="#f9fffa" stop-opacity=".15"/><stop offset=".25" stop-color="#f9fffa" stop-opacity=".025"/><stop offset=".41" stop-color="#f9fffa" stop-opacity=".025"/><stop offset=".46" stop-color="#f9fffa" stop-opacity=".15"/><stop offset=".6" stop-color="#f9fffa" stop-opacity=".025"/><stop offset="1" stop-color="#e3f2eb" stop-opacity=".06"/></linearGradient><linearGradient id="exp-glass-edge" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#fafff9" stop-opacity=".7"/><stop offset=".4" stop-color="#c3d9ca" stop-opacity=".28"/><stop offset="1" stop-color="#fafff9" stop-opacity=".12"/></linearGradient>`;
const overlayC=`<g class="experiment-layer variant-c" clip-path="url(#exp-full-glass)"><rect x="527" y="159" width="226" height="389" rx="3" fill="#cfe1d9" opacity=".025"/><rect x="527" y="159" width="226" height="389" rx="3" fill="url(#exp-glass-surface)"/><rect x="528" y="160" width="224" height="387" rx="3" fill="none" stroke="url(#exp-glass-edge)" stroke-width="1.7"/><path d="M531 162H749 M531 162V545" stroke="#fefff9" stroke-opacity=".38" stroke-width=".65" fill="none"/><path d="M752 162V547H529" stroke="#657d6b" stroke-opacity=".32" stroke-width="1.2" fill="none"/><path d="M531 163H578L541 544H531Z" fill="url(#exp-glass)" opacity=".45"/></g>`;
function buildSVG(variant){let s=sourceSVG.replace('</defs>',defs+portraitDepth+glassDefs+'</defs>');if(variant==='a')s=s.replace('class="base-wall-seams"','class="base-wall-seams" opacity="0"');if(variant==='c')s=s.replace('filter="url(#portrait)" opacity=".99"','filter="url(#exp-portrait-depth)" opacity=".99"');s=s.replace('<rect width="1280" height="720" fill="url(#wall)"/>',`<rect width="1280" height="720" fill="url(#wall)"/>${variant==='a'?wallA:variant==='b'?wallB:''}`);const end=s.lastIndexOf('</svg>');return s.slice(0,end)+(variant==='a'?overlayA:variant==='b'?overlayB:variant==='c'?overlayC:'')+s.slice(end);}
// One scene and one portrait canvas stay mounted; only isolated geometry/light layers toggle.
let svg=sourceSVG.replace('</defs>',defs+portraitDepth+glassDefs+'</defs>');
svg=svg.replace('<rect width="1280" height="720" fill="url(#wall)"/>',`<rect width="1280" height="720" fill="url(#wall)"/>${wallA}${wallB}`);
const end=svg.lastIndexOf('</svg>');svg=svg.slice(0,end)+overlayA+overlayB+overlayC+svg.slice(end);
let html=baseline.slice(0,svgStart)+svg+baseline.slice(svgEnd);
html=html.replace('<title>R20 · 比例与排版精修</title>','<title>空间实验 02 · 暗轨 / 光照 / 完整玻璃</title>');
html=html.replace('</style>',`.experiment-layer{display:none;pointer-events:none}.test-a .variant-a,.test-b .variant-b,.test-c .variant-c{display:block}.test-c #portrait-canvas{filter:drop-shadow(1px 2px 2px rgba(43,50,37,.2))}.test-c .static-portrait image{filter:url(#exp-portrait-depth)}.toolbar [data-test]{padding:8px 12px}.test-note{display:none}@media(max-width:800px){#status{flex-basis:100%}}</style>`);
const toolbarStart=html.indexOf('<div class="toolbar"'),toolbarEnd=html.indexOf('</div></div></main>',toolbarStart);
html=html.slice(0,toolbarStart)+`<div class="toolbar" aria-label="隔离实验控制"><span id="status">A2 · 暗藏轨道（可拖动盒体）</span><button data-test="base" aria-pressed="false">R20 基线</button><button data-test="a" aria-pressed="true">A2 暗轨</button><button data-test="b" aria-pressed="false">B 光照</button><button data-test="c" aria-pressed="false">C2 玻璃</button><span class="rail-controls"><button data-slide="-150">左移</button><button data-slide="0">居中</button><button data-slide="150">右移</button></span><button id="pause" aria-pressed="true">继续播放</button>`+html.slice(toolbarEnd);
html=html.replace('let mode=0,paused=false','let mode=0,paused=true');
html=html.replace("status.textContent='R20 · 比例与排版精修'","status.textContent='A2 · 暗藏轨道（可拖动盒体）'");
html=html.replace('<div id="scene">','<div id="scene" class="test-a">');
const controls=fs.readFileSync('scripts/design/depth-controls-v2.js','utf8');
html=html.replace('</style>',`.test-a .base-wall-seams{visibility:hidden}.test-a #rail-carriage{cursor:grab;touch-action:none}.test-a #rail-carriage.dragging{cursor:grabbing}.rail-controls{display:inline-flex;gap:4px}.rail-controls[hidden]{display:none}.toolbar .rail-controls button{padding:8px}.toolbar #status{flex-basis:100%}</style>`);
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
const manifest={revision:2,baselineSHA256:baselineHash,baselineMatches:sha(fs.readFileSync(folder+'baseline/residence-refinement-r20-live.html'))===baselineHash,variants:{a:'Concealed continuous horizontal rails, full cassette carriage draggable within ±150px; no static recess left behind',b:'Unchanged approved B lighting from depth-01',c:'Continuous full inner-window glass, edge thickness, reflection and portrait/backplane separation; outer metal and nameplate exposed'},invariants:'Same typography, portrait crop and filter; A carriage moves as one unit; all other modes recenter; no bitmap edits or new references; not merged to R20',method:'Code-native geometric surface and optical layers on the frozen scene',motion:'Breathing paused by default; rail buttons and pointer drag supported; reduced-motion disables glide'};
fs.writeFileSync(out+'experiment.json',JSON.stringify(manifest,null,2));
console.log('Depth experiment: baseline + A/B/C, 12 PNGs, live switcher, verified frozen source.');
