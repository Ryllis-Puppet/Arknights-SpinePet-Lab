import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const root=process.cwd(),folder='docs/product/experiments/r20-baseline/',out=folder+'depth-05/';fs.mkdirSync(out,{recursive:true});
const baseline=fs.readFileSync(folder+'baseline/residence-refinement-r20-live.html','utf8');
const previous=fs.readFileSync(folder+'depth-03/index.html','utf8');
const oldScript=fs.readFileSync('scripts/design/build-depth-experiments-v3.mjs','utf8');
const literal=name=>{const match=oldScript.match(new RegExp('const '+name+'=`([\\s\\S]*?)`;'));if(!match)throw Error('Layer missing: '+name);return match[1];};
const start=baseline.indexOf('<svg xmlns='),end=baseline.indexOf('</svg></div><div class="toolbar"')+6;
let baseSVG=baseline.slice(start,end);
const sceneDefs=previous.slice(previous.indexOf('<defs>'),previous.indexOf('</defs>')+7);
const material=baseSVG.match(/<svg x="505" y="114" width="270" height="470"[\s\S]*?<\/svg>/)[0].replace('y="114" width="270" height="470"','y="133.5" width="270" height="453"');
const portrait=baseSVG.match(/<g class="static-portrait" clip-path="url\(#r12Portrait\)">[\s\S]*?<\/g>/)[0];
const canvas=baseSVG.match(/<foreignObject x="530" y="178"[\s\S]*?<\/foreignObject>/)[0];
const labelName=baseSVG.match(/<text x="530" y="583.5"[^>]*>MUELSYSE<\/text>/)[0].replace('y="583.5"','y="575.5"');
const labelID=baseSVG.match(/<text x="750" y="583.5"[^>]*>001<\/text>/)[0].replace('y="583.5"','y="575.5"');
// Remove the old wall-mounted cassette, while retaining every fixed UI label.
const oldStart=baseSVG.indexOf('<g transform="translate(0 11.5)">');
let depth=0,oldEnd=-1;const groups=/<g\b[^>]*>|<\/g>/g;groups.lastIndex=oldStart;
for(let m;(m=groups.exec(baseSVG));){depth+=m[0].startsWith('</')?-1:1;if(depth===0){oldEnd=groups.lastIndex;break;}}
if(oldStart<0||oldEnd<0)throw Error('Cassette boundary missing');
baseSVG=baseSVG.slice(0,oldStart)+baseSVG.slice(oldEnd);
baseSVG=baseSVG.replace(/<text x="530" y="583.5"[^>]*>MUELSYSE<\/text>/,'').replace(/<text x="750" y="583.5"[^>]*>001<\/text>/,'');
baseSVG=baseSVG.replace(/<g stroke="#a4a69b" stroke-width="1">[\s\S]*?<\/g>/,'');
const frameDefs=`<clipPath id="a5-window"><rect x="527" y="165.5" width="226" height="375.7" rx="3"/></clipPath><clipPath id="a5-front-wall"><path d="M0 0H1280V129.5H0Z M0 590.5H1280V720H0Z"/></clipPath><linearGradient id="a5-upper-slot" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#62695e"/><stop offset="1" stop-color="#b5b7aa"/></linearGradient><linearGradient id="a5-lower-slot" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#b5b7aa"/><stop offset="1" stop-color="#62695e"/></linearGradient>`;
const defs=sceneDefs.replace('</defs>',frameDefs+'</defs>');
const wallLight=literal('wallB').replace('class="experiment-layer variant-b"','class="wall-light"').replace('M0 127H1280','M0 132H1280').replace('M0 123.5H1280','M0 128.5H1280');
const daylight='<rect width="1280" height="720" fill="url(#exp-daylight)"/>';
const glass=literal('overlayC').replace('class="experiment-layer variant-c"','class="glass-plane"').replace('clip-path="url(#exp-full-glass)"','clip-path="url(#a5-window)"');
const bezelLight=`<path d="M505 133.5H775V586.5H505Z M527 165.5V541.2H753V165.5Z" fill-rule="evenodd" fill="url(#exp-bezel-light)"/>`;
function carriage(live,x){return `<g id="rail-carriage" transform="translate(${x} 0)"><g class="rear-body"><rect x="511" y="134.5" width="258" height="451" fill="#8b9184"/><rect x="519" y="116" width="242" height="29" fill="#747c6c"/><rect x="519" y="575" width="242" height="31" fill="#747c6c"/></g>${material}<g clip-path="url(#a5-window)"><g transform="translate(0 11.5)">${live?portrait:portrait.replace('filter="url(#portrait)"','filter="url(#exp-portrait-depth)"')}${live?canvas:''}</g></g>${bezelLight}${glass}${labelName}${labelID}</g>`;}
function compose(width,live=false,x=0){
 let svg=baseSVG.replace(/<defs>[\s\S]*?<\/defs>/,defs);
 const background=`<rect width="1280" height="720" fill="url(#wall)"/>${wallLight}<rect x="0" y="114" width="1280" height="19.5" fill="url(#a5-upper-slot)"/><rect x="0" y="586.5" width="1280" height="19.5" fill="url(#a5-lower-slot)"/>${carriage(live,x)}<g clip-path="url(#a5-front-wall)"><rect width="1280" height="720" fill="url(#wall)"/>${daylight}</g><path d="M0 129.5H1280 M0 590.5H1280" stroke="#8d9385" stroke-width=".8"/>`;
 svg=svg.replace('<rect width="1280" height="720" fill="url(#wall)"/>',background);
 svg=svg.replace('width="1280" height="720" viewBox="0 0 1280 720"',`width="${width}" height="${width*9/16}" viewBox="0 0 1280 720"`);
 svg=svg.replace(/font-size="[^"]+" data-base-font="([^"]+)" data-min-font="([^"]+)"/g,(_,base,min)=>`font-size="${Math.max(+base,+min/(width/1280))}" data-base-font="${base}" data-min-font="${min}"`);
 if(width<1100)svg=svg.replace('data-compact-shift="26" transform="translate(0 0)"','data-compact-shift="26" transform="translate(26 0)"');
 return svg.replace('· R20 · 比例与排版精修','· A5 · 轨道与材质整合');
}
const require=createRequire(path.join(root,'.cache/design-runtime/package.json')),{Resvg}=require('@resvg/resvg-js');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const render=(svg,file)=>fs.writeFileSync(out+file,new Resvg(svg,{font:{fontFiles,loadSystemFonts:false}}).render().asPng());
for(const w of [1280,1152,960])render(compose(w),'integrated-'+w+'.png');
for(const [id,x] of [['left',-150],['right',150]])render(compose(1280,false,x),'integrated-'+id+'.png');
let html=baseline.slice(0,start)+compose(1280,true)+baseline.slice(end);
html=html.replace('<title>R20 · 比例与排版精修</title>','<title>A5 · 轨道与材质整合</title>');
html=html.replace('</style>',`#rail-carriage{cursor:grab;touch-action:none}#rail-carriage.dragging{cursor:grabbing}#portrait-canvas{filter:drop-shadow(1px 2px 2px rgba(43,50,37,.2))}.static-portrait image{filter:url(#exp-portrait-depth)}.toolbar #status{flex-basis:100%}.rail-controls{display:inline-flex;gap:5px}</style>`);
const toolsStart=html.indexOf('<div class="toolbar"'),toolsEnd=html.indexOf('</div></div></main>',toolsStart);
html=html.slice(0,toolsStart)+`<div class="toolbar" aria-label="整合实验控制"><span id="status">正在加载…</span><span class="rail-controls"><button data-slide="-150">左移</button><button data-slide="0">居中</button><button data-slide="150">右移</button></span><button id="pause" aria-pressed="false">暂停播放</button><a href="http://127.0.0.1:48724/">A4 结构对照</a><a href="http://127.0.0.1:48720/">R20 原稿</a>`+html.slice(toolsEnd);
html=html.replace("status.textContent='R20 · 比例与排版精修'","status.textContent='A5 · 轨道结构 + B 光照 + C 玻璃'");
html=html.replace('<div id="scene">','<div id="scene" class="test-a">');
const controls=fs.readFileSync('scripts/design/depth-controls-v2.js','utf8');
html=html.replace('</html>',`<script>${controls}</script></html>`);
fs.writeFileSync(out+'index.html',html);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
fs.writeFileSync(out+'experiment.json',JSON.stringify({revision:5,source:'Frozen R20 + accepted A4 section + B lighting + C3 flush glass',geometry:{fascia:[505,133.5,270,453],rails:[129.5,590.5],rearTongues:[[519,116,242,29],[519,575,242,31]],window:[527,165.5,226,375.7],nameplateBaseline:575.5},material:'Original metal-frame texture mapped to the complete A4 fascia; portrait remains unscaled and is clipped independently',invariants:'Original E0 pixels and color filter preserved; same fixed UI; no AI regeneration or external image reference; main R20 unchanged',baselineSHA256:hash(baseline)},null,2));
console.log('A5: restored frame material, portrait, accepted lighting/glass, and A4 rail carriage.');
