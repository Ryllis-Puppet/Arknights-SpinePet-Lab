import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
const root=process.cwd(),out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
execFileSync(process.execPath,['scripts/design/render-homepage-r07.mjs','--typeset']);
const png=file=>'data:image/png;base64,'+fs.readFileSync(path.join(root,file)).toString('base64');
const asset=fs.readFileSync(path.join(out,'cassette-window-a-r11-material.png'));
const iw=asset.readUInt32BE(16),ih=asset.readUInt32BE(20);
const material=png('docs/product/visuals/cassette-window-a-r11-material.png');
const portrait=png('.cache/design-assets/amiya-e0.png');
const fonts=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const render=(svg,file)=>fs.writeFileSync(path.join(out,file),new Resvg(svg,{font:{fontFiles:fonts,loadSystemFonts:true}}).render().asPng());
// Crop to the actual chassis perimeter, then scale uniformly so fasteners stay circular.
const view='114 55 722 1523',bw=722*470/1523,bx=640-bw/2;
const box=`<g><svg x="${bx}" y="114" width="${bw}" height="470" viewBox="${view}" preserveAspectRatio="xMidYMid meet"><image width="${iw}" height="${ih}" href="${material}"/></svg>
 <defs><clipPath id="assemblyPortrait"><rect x="551" y="178" width="178" height="376"/></clipPath></defs>
 <g clip-path="url(#assemblyPortrait)"><image x="306" y="168" width="630" height="630" href="${portrait}" filter="url(#portrait)" opacity=".82"/></g>
 <text x="550" y="580" font-size="8" fill="#50564c" letter-spacing=".5">AMIYA</text><text x="730" y="580" text-anchor="end" font-size="8" fill="#50564c">001</text></g>`;
for(const W of [1280,1152,960]){
 let svg=fs.readFileSync(path.join(root,`.cache/design-review/homepage-r08-${W}.svg`),'utf8');
 const start=svg.lastIndexOf('<rect',svg.indexOf('fill="url(#slot)"'));
 const end=svg.lastIndexOf('<text',svg.indexOf('>001 / ACTIVE</text>'));
 if(start<0||end<=start)throw Error('R08 insertion anchors changed');
 svg=svg.slice(0,start)+`<g transform="scale(${W/1280})">${box}</g>`+svg.slice(end);
 svg=svg.replace('Presence 首页 R08','Precision Window Assembly R11');
 fs.writeFileSync(path.join(root,`.cache/design-review/cassette-a-r11-${W}.svg`),svg);
 render(svg,`residence-cassette-a-r11-${W}.png`);
}
render(`<svg xmlns="http://www.w3.org/2000/svg" width="540" height="940" viewBox="505 114 270 470"><defs><filter id="portrait"><feColorMatrix type="saturate" values="0"/></filter></defs><g font-family="Manrope">${box}</g></svg>`,'residence-cassette-a-r11-close.png');
console.log(JSON.stringify({image:{iw,ih},chassis:{width:bw,height:470},outputs:'R11: 3 viewports and closeup',mode:'static industrial design concept'},null,2));
