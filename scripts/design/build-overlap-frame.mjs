import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const root=process.cwd(),folder='docs/product/experiments/r20-baseline/',out=folder+'depth-07/';fs.mkdirSync(out,{recursive:true});
const baseline=fs.readFileSync(folder+'baseline/residence-refinement-r20-live.html','utf8');
const previous=fs.readFileSync(folder+'depth-03/index.html','utf8');
const oldScript=fs.readFileSync('scripts/design/build-depth-experiments-v3.mjs','utf8');
const literal=name=>{const match=oldScript.match(new RegExp('const '+name+'=`([\\s\\S]*?)`;'));if(!match)throw Error('Layer missing: '+name);return match[1];};
const start=baseline.indexOf('<svg xmlns='),end=baseline.indexOf('</svg></div><div class="toolbar"')+6;
let baseSVG=baseline.slice(start,end);
const sceneDefs=previous.slice(previous.indexOf('<defs>'),previous.indexOf('</defs>')+7);
const material=baseSVG.match(/<svg x="505" y="114" width="270" height="470"[\s\S]*?<\/svg>/)[0].replace('y="114" width="270" height="470"','y="126.5" width="270" height="467"');
const portrait=baseSVG.match(/<g class="static-portrait" clip-path="url\(#r12Portrait\)">[\s\S]*?<\/g>/)[0];
const canvas=baseSVG.match(/<foreignObject x="530" y="178"[\s\S]*?<\/foreignObject>/)[0];
const labelName=baseSVG.match(/<text x="530" y="583.5"[^>]*>MUELSYSE<\/text>/)[0].replace('y="583.5"','y="584.5"');
const labelID=baseSVG.match(/<text x="750" y="583.5"[^>]*>001<\/text>/)[0].replace('y="583.5"','y="584.5"');
// Remove the old wall-mounted cassette, while retaining every fixed UI label.
const oldStart=baseSVG.indexOf('<g transform="translate(0 11.5)">');
let depth=0,oldEnd=-1;const groups=/<g\b[^>]*>|<\/g>/g;groups.lastIndex=oldStart;
for(let m;(m=groups.exec(baseSVG));){depth+=m[0].startsWith('</')?-1:1;if(depth===0){oldEnd=groups.lastIndex;break;}}
if(oldStart<0||oldEnd<0)throw Error('Cassette boundary missing');
baseSVG=baseSVG.slice(0,oldStart)+baseSVG.slice(oldEnd);
baseSVG=baseSVG.replace(/<text x="530" y="583.5"[^>]*>MUELSYSE<\/text>/,'').replace(/<text x="750" y="583.5"[^>]*>001<\/text>/,'');
baseSVG=baseSVG.replace(/<g stroke="#a4a69b" stroke-width="1">[\s\S]*?<\/g>/,'');
// Two compact destinations, vertically centred in the 129.5–590.5 presentation band.
const menuText=(s,x,y,size=15,min=14)=>`<text x="${x}" y="${y}" font-size="${size}" data-base-font="${size}" data-min-font="${min}" font-weight="400" fill="#50564c">${s}</text>`;
const primaryMenu=`<g id="primary-menu"><path d="M1005 327.5V401.5" stroke="#a4a69b" stroke-width=".8"/>${['OPERATORS','SYSTEM'].map((label,i)=>{const y=345.5+i*44;return `<g class="nav-row"><rect x="995" y="${y-27}" width="225" height="42" fill="#fff" fill-opacity="0" pointer-events="all"/><path class="nav-indicator" opacity="0" d="M1005 ${y-11}V${y+7}" stroke="#d59756" stroke-width="1.5" stroke-linecap="round" filter="url(#a7-orange-glow)"/>${menuText(label,1030,y)}</g>`;}).join('')}</g>`;
const oldMenu=/<path d="M1005 299L1005 463"[\s\S]*?<g class="nav-row"[^>]*><text[^>]*>SYSTEM<\/text><\/g>/;
if(!oldMenu.test(baseSVG))throw Error('Primary navigation boundary missing');
baseSVG=baseSVG.replace(oldMenu,primaryMenu).replace('<circle cx="1150" cy="660" r="2.8" fill="#bf873e"/>','<circle class="orange-indicator" cx="1150" cy="660" r="2.3" fill="#d59756" opacity=".85" filter="url(#a7-orange-glow)"/>');
const frameDefs=`<clipPath id="a5-window"><rect x="527" y="159.5" width="226" height="387.2" rx="3"/></clipPath><clipPath id="a5-front-wall"><path d="M0 0H1280V129.5H0Z M0 590.5H1280V720H0Z"/></clipPath><linearGradient id="a5-upper-slot" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#62695e"/><stop offset="1" stop-color="#b5b7aa"/></linearGradient><linearGradient id="a5-lower-slot" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#b5b7aa"/><stop offset="1" stop-color="#62695e"/></linearGradient>`;
const metalShadowDefs=`<linearGradient id="a6-metal-upper" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#626965"/><stop offset=".3" stop-color="#939d97"/><stop offset=".43" stop-color="#d8e0d9"/><stop offset=".5" stop-color="#828d85"/><stop offset=".6" stop-color="#aab5ad"/><stop offset="1" stop-color="#5d685f"/></linearGradient><linearGradient id="a6-metal-lower" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#626c65"/><stop offset=".35" stop-color="#89958c"/><stop offset=".4" stop-color="#d8dfd9"/><stop offset=".5" stop-color="#87938a"/><stop offset="1" stop-color="#5a655d"/></linearGradient><linearGradient id="a6-metal-reflection" x1="0" y1="0" x2="1" y2=".2"><stop stop-color="#fffdf4" stop-opacity=".26"/><stop offset=".37" stop-color="#fffdf4" stop-opacity=".04"/><stop offset=".65" stop-color="#334038" stop-opacity=".12"/><stop offset="1" stop-color="#334038" stop-opacity=".2"/></linearGradient><clipPath id="a6-shadow-receiver"><rect x="0" y="129.5" width="1280" height="461"/></clipPath><filter id="a6-cast-shadow" x="-20%" y="-10%" width="140%" height="125%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="3.2"/><feOffset dx="5" dy="7"/></filter><filter id="a6-contact-shadow" x="-10%" y="-5%" width="120%" height="110%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation=".65"/><feOffset dx="1" dy="1"/></filter>`;
const overlapDefs=`<filter id="a7-flange-contact" x="-10%" y="-5%" width="120%" height="110%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation=".7"/><feOffset dx=".7" dy="1.1"/></filter>`;
const outerFrameClip='<clipPath id="a7-outer-frame"><rect x="505" y="126.5" width="270" height="467" rx="5"/></clipPath>';
const indicatorDefs='<filter id="a7-orange-glow" filterUnits="userSpaceOnUse" x="985" y="310" width="185" height="370" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="1.6"/><feComponentTransfer><feFuncA type="linear" slope=".38"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter><style>.nav-indicator{opacity:0;transition:opacity 180ms ease-out;pointer-events:none}.nav-row:hover .nav-indicator{opacity:.85}@media(prefers-reduced-motion:reduce){.nav-indicator{transition:none}}</style>';
const defs=sceneDefs.replace('</defs>',frameDefs+metalShadowDefs+overlapDefs+outerFrameClip+indicatorDefs+'</defs>');
const overlappingFrame=`<g class="overlapping-frame" clip-path="url(#a7-outer-frame)">${material}</g>`;
const wallLight=literal('wallB').replace('class="experiment-layer variant-b"','class="wall-light"').replace('M0 127H1280','M0 132H1280').replace('M0 123.5H1280','M0 128.5H1280');
const daylight='<rect width="1280" height="720" fill="url(#exp-daylight)"/>';
const glass=literal('overlayC').replace('class="experiment-layer variant-c"','class="glass-plane"').replace('clip-path="url(#exp-full-glass)"','clip-path="url(#a5-window)"');
const bezelLight=`<path d="M505 126.5H775V593.5H505Z M527 159.5V546.7H753V159.5Z" clip-path="url(#a7-outer-frame)" fill-rule="evenodd" fill="url(#exp-bezel-light)"/>`;
function carriage(live,x){return `<g id="rail-carriage" transform="translate(${x} 0)"><g class="external-shadow" clip-path="url(#a6-shadow-receiver)"><rect x="505" y="133.5" width="270" height="453" rx="2" fill="#293329" opacity=".18" filter="url(#a6-cast-shadow)"/><rect x="505" y="133.5" width="270" height="453" rx="2" fill="#222e23" opacity=".14" filter="url(#a6-contact-shadow)"/></g><g class="flange-shadow external-shadow" clip-path="url(#a5-front-wall)"><rect x="505" y="126.5" width="270" height="467" rx="5" fill="#283327" opacity=".18" filter="url(#a7-flange-contact)"/></g><g class="rear-body" clip-path="url(#a6-shadow-receiver)"><rect x="511" y="134.5" width="258" height="451" fill="#8b9184"/><g class="hidden-tongues"><rect x="519" y="116" width="242" height="29" fill="url(#a6-metal-upper)"/><rect x="519" y="575" width="242" height="31" fill="url(#a6-metal-lower)"/></g></g>${overlappingFrame}<g clip-path="url(#a5-window)"><g transform="translate(0 11.5)">${live?portrait:portrait.replace('filter="url(#portrait)"','filter="url(#exp-portrait-depth)"')}${live?canvas:''}</g></g>${bezelLight}${glass}${labelName}${labelID}</g>`;}
function compose(width,live=false,x=0){
 let svg=baseSVG.replace(/<defs>[\s\S]*?<\/defs>/,defs);
 const background=`<rect width="1280" height="720" fill="url(#wall)"/>${wallLight}<rect x="0" y="114" width="1280" height="19.5" fill="url(#a5-upper-slot)"/><rect x="0" y="586.5" width="1280" height="19.5" fill="url(#a5-lower-slot)"/><g clip-path="url(#a5-front-wall)"><rect width="1280" height="720" fill="url(#wall)"/>${daylight}</g><path d="M0 129.5H1280 M0 590.5H1280" stroke="#8d9385" stroke-width=".8"/>${carriage(live,x)}`;
 svg=svg.replace('<rect width="1280" height="720" fill="url(#wall)"/>',background);
 svg=svg.replace('width="1280" height="720" viewBox="0 0 1280 720"',`width="${width}" height="${width*9/16}" viewBox="0 0 1280 720"`);
 svg=svg.replace(/font-size="[^"]+" data-base-font="([^"]+)" data-min-font="([^"]+)"/g,(_,base,min)=>`font-size="${Math.max(+base,+min/(width/1280))}" data-base-font="${base}" data-min-font="${min}"`);
 if(width<1100)svg=svg.replace('data-compact-shift="26" transform="translate(0 0)"','data-compact-shift="26" transform="translate(26 0)"');
 return svg.replace('· R20 · 比例与排版精修','· A7.5 · 外框压轨 / 隐藏滑舌');
}
const require=createRequire(path.join(root,'.cache/design-runtime/package.json')),{Resvg}=require('@resvg/resvg-js');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const render=(svg,file)=>fs.writeFileSync(out+file,new Resvg(svg,{font:{fontFiles,loadSystemFonts:false}}).render().asPng());
for(const w of [1280,1152,960])render(compose(w),'integrated-'+w+'.png');
for(const [id,x] of [['left',-150],['right',150]])render(compose(1280,false,x),'integrated-'+id+'.png');
// Crop a complete 3x render: direct viewBox crops can incorrectly cull the nested clipped material in resvg.
const detailSource=new Resvg(compose(1280).replace('width="1280" height="720" viewBox="0 0 1280 720"','width="3840" height="2160" viewBox="0 0 1280 720"'),{font:{fontFiles,loadSystemFonts:false}}).render().asPng().toString('base64');
for(const [name,y,h] of [['upper',118,80],['lower',548,70]])render(`<svg xmlns="http://www.w3.org/2000/svg" width="990" height="${h*3}" viewBox="475 ${y} 330 ${h}"><image width="1280" height="720" href="data:image/png;base64,${detailSource}"/></svg>`,`joint-${name}.png`);
let html=baseline.slice(0,start)+compose(1280,true)+baseline.slice(end);
html=html.replace('<title>R20 · 比例与排版精修</title>','<title>A7.5 · 外框压轨与隐藏滑舌</title>');
html=html.replace('</style>',`#rail-carriage{cursor:grab;touch-action:none}#rail-carriage.dragging{cursor:grabbing}#portrait-canvas{filter:drop-shadow(1px 2px 2px rgba(43,50,37,.2))}.static-portrait image{filter:url(#exp-portrait-depth)}.toolbar #status{flex-basis:100%}.rail-controls{display:inline-flex;gap:5px}</style>`);
const toolsStart=html.indexOf('<div class="toolbar"'),toolsEnd=html.indexOf('</div></div></main>',toolsStart);
html=html.slice(0,toolsStart)+`<div class="toolbar" aria-label="外框压轨实验控制"><span id="status">正在加载…</span><span class="rail-controls"><button data-slide="-150">左移</button><button data-slide="0">居中</button><button data-slide="150">右移</button></span><button id="pause" aria-pressed="false">暂停播放</button><button id="shadow-toggle" aria-pressed="true">投影：开启</button><a href="joint-upper.png">上接合部放大</a><a href="joint-lower.png">下接合部放大</a><a href="http://127.0.0.1:48726/">A6 对照</a>`+html.slice(toolsEnd);
html=html.replace("status.textContent='R20 · 比例与排版精修'","status.textContent='A7.5 · 连续外框 / R5 圆角 / 上下各压轨 3px / 滑舌藏于背后'");
html=html.replace('<div id="scene">','<div id="scene" class="test-a">');
const controls=fs.readFileSync('scripts/design/depth-controls-v2.js','utf8');
const comparison=`document.querySelector('#shadow-toggle').addEventListener('click',event=>{const off=document.querySelector('#scene').classList.toggle('no-external-shadow');event.currentTarget.setAttribute('aria-pressed',String(!off));event.currentTarget.textContent=off?'投影：关闭':'投影：开启'});`;
html=html.replace('</style>',`.no-external-shadow .external-shadow{display:none}</style>`);
html=html.replace('</html>',`<script>${controls}\n${comparison}</script></html>`);
fs.writeFileSync(out+'index.html',html);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
fs.writeFileSync(out+'experiment.json',JSON.stringify({revision:7,direction:'Front flange slightly overlaps the rails, rear tongues fully concealed',geometry:{outerFrame:[505,126.5,270,467],rails:[129.5,590.5],overlapEach:3,rearMask:[0,129.5,1280,461],rearTongues:[[519,116,242,29],[519,575,242,31]],window:[527,159.5,226,387.2],nameplateBaseline:584.5,outerCornerRadius:5},material:'Single continuous frame surface; inner glazing realigned to material aperture; portrait remains unscaled; nameplate raised 5px from A7.2; outer corners radius 5px',shadows:{rearReceiver:[0,129.5,1280,461],flangeReceiver:'Fixed upper/lower wall panels',flangeContact:{dx:.7,dy:1.1,sigma:.7,opacity:.18},method:'Screen-space layered approximation; not ray-traced'},invariants:'Alternate front/rear assembly direction; fixed UI, portrait filter and breathing retained; no image regeneration; main R20 and A6 unchanged',baselineSHA256:hash(baseline)},null,2));
console.log('A7: front frame overlaps rails by 3px; rear tongues concealed.');
