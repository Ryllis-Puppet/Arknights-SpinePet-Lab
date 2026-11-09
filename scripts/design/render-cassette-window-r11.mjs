import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
const root=process.cwd(),out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
execFileSync(process.execPath,['scripts/design/render-homepage-r07.mjs','--typeset']);
const data=p=>'data:image/png;base64,'+fs.readFileSync(path.join(root,p)).toString('base64');
const material=data('docs/product/visuals/cassette-window-a-r11-material.png');
const portrait=data('.cache/design-assets/amiya-e0.png');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
function render(svg,file){fs.writeFileSync(path.join(out,file),new Resvg(svg,{font:{fontFiles,loadSystemFonts:true}}).render().asPng());}
// Nine-slice the material: retain uniform corner scale so circular fasteners
// stay circular while the straight housing sections take the taller UI ratio.
const edge=100*270/1042;
const sx=[40,140,982],sy=[42,142,1262],sw=[100,842,100],sh=[100,1120,100];
const dx=[505,505+edge,775-edge],dy=[114,114+edge,584-edge],dw=[edge,270-2*edge,edge],dh=[edge,470-2*edge,edge];
const slices=sy.flatMap((y,j)=>sx.map((x,i)=>`<svg x="${dx[i]}" y="${dy[j]}" width="${dw[i]}" height="${dh[j]}" viewBox="${x} ${y} ${sw[i]} ${sh[j]}" preserveAspectRatio="none" overflow="hidden"><use href="#materialImage"/></svg>`)).join('');
const box=`<g><defs><image id="materialImage" width="1122" height="1402" href="${material}"/></defs>${slices}
 <defs><clipPath id="industrialPortrait"><rect x="534" y="178" width="212" height="360"/></clipPath></defs>
 <g clip-path="url(#industrialPortrait)"><image x="306" y="168" width="630" height="630" href="${portrait}" filter="url(#portrait)" opacity=".82"/></g>
 <text x="534" y="566" font-size="10" fill="#50564c" letter-spacing=".6">AMIYA</text><text x="746" y="566" text-anchor="end" font-size="10" fill="#50564c">001</text></g>`;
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
console.log('Rendered R11: three homepage sizes and 2x closeup.');
