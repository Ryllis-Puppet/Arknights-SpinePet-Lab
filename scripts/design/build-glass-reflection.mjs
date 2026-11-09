import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const root=process.cwd(),base='docs/product/experiments/r20-baseline/depth-07/',out='docs/product/experiments/r20-baseline/depth-08/';
fs.mkdirSync(out,{recursive:true});
const source=fs.readFileSync(base+'index.html','utf8');
if(!source.includes('<title>A7.5 '))throw Error('This isolated test requires the approved A7.5 source');
let html=source.replaceAll('A7.5','A8 · 玻璃微反射');
const surface='<rect x="522" y="153" width="236" height="401" fill="url(#exp-glass-surface)"/>';
const side='<path d="M522 153H577L541 554H522Z" fill="url(#exp-glass)" opacity=".45"/>';
if(!html.includes(surface)||!html.includes(side))throw Error('Approved glass surface missing');
html=html.replace(surface,'').replace(side,`<g id="glass-reflection-motion" transform="translate(0 0)" pointer-events="none">${surface}${side}<rect id="glass-reflection-ambient" x="522" y="153" width="236" height="401" fill="url(#a8-ambient)" opacity="0"/></g>`);
html=html.replace('</defs>','<linearGradient id="a8-ambient" x1="0" y1="0" x2="1" y2=".7"><stop stop-color="#fffdf5"/><stop offset=".45" stop-color="#fffdf5" stop-opacity=".35"/><stop offset="1" stop-color="#fffdf5" stop-opacity="0"/></linearGradient></defs>');
html=html.replace('<button id="shadow-toggle"','<button id="reflection-toggle" aria-pressed="true">玻璃反射：开启</button><button id="shadow-toggle"');
html=html.replace('href="joint-upper.png"', 'href="http://127.0.0.1:48727/joint-upper.png"').replace('href="joint-lower.png"','href="http://127.0.0.1:48727/joint-lower.png"').replace('<a href="http://127.0.0.1:48726/">A6 对照</a>','<a href="http://127.0.0.1:48727/?v=a7-5">A7.5 原稿</a>');
html=html.replace('</html>',`<script>${fs.readFileSync('scripts/design/glass-reflection.js','utf8')}</script></html>`);
fs.writeFileSync(out+'index.html',html);
fs.writeFileSync(out+'experiment.json',JSON.stringify({revision:8,sourceSHA256:createHash('sha256').update(source).digest('hex'),motion:{x:5,y:3,maxAmbientOpacity:.045,response:8,trigger:'Pointer inside inner glass only',rest:'Original approved glass surface',reducedMotion:'Static original glass'},scope:'Independent glass reflection test; A7.5 unchanged'},null,2));
const require=createRequire(path.join(root,'.cache/design-runtime/package.json')),{Resvg}=require('@resvg/resvg-js');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const a=html.indexOf('<svg xmlns='),b=html.indexOf('</svg></div><div class="toolbar"',a)+6;
for(const width of [1280,1152,960]){
 let svg=html.slice(a,b).replace('width="1280" height="720" viewBox="0 0 1280 720"',`width="${width}" height="${width*9/16}" viewBox="0 0 1280 720"`);
 svg=svg.replace(/font-size="[^"]+" data-base-font="([^"]+)" data-min-font="([^"]+)"/g,(_,base,min)=>`font-size="${Math.max(+base,+min/(width/1280))}" data-base-font="${base}" data-min-font="${min}"`);
 if(width<1100)svg=svg.replace('data-compact-shift="26" transform="translate(0 0)"','data-compact-shift="26" transform="translate(26 0)"');
 fs.writeFileSync(out+`integrated-${width}.png`,new Resvg(svg,{font:{fontFiles,loadSystemFonts:false}}).render().asPng());
}
console.log('A8 glass reflection: http://127.0.0.1:48728/');
