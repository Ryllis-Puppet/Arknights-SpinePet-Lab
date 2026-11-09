import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
const root=process.cwd(), out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const industrial=process.argv.includes('--industrial');
const revision=industrial?'r10':'r09';
execFileSync(process.execPath,['scripts/design/render-homepage-r07.mjs','--typeset']);
const data=p=>'data:image/png;base64,'+fs.readFileSync(path.join(out,p)).toString('base64');
const portrait='data:image/png;base64,'+fs.readFileSync(path.join(root,'.cache/design-assets/amiya-e0.png')).toString('base64');
const fonts=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
function render(svg,file){fs.writeFileSync(path.join(out,file),new Resvg(svg,{font:{fontFiles:fonts,loadSystemFonts:true}}).render().asPng());}
const variants=industrial?[
 {key:'a',name:'Precision Window Assembly',asset:'cassette-window-a-r10-material-fit.png',view:'192 50 688 1362',iw:1072,ih:1467,bottom:528,bx:521.3,bw:237.4,clipX:549,clipW:182},
]:[
 {key:'a',name:'Precision Window',asset:'cassette-window-a-r09-material.png',view:'51 51 1018 1298',iw:1122,ih:1402,bottom:534},
 {key:'b',name:'Layered Archive',asset:'cassette-archive-b-r09-material.png',view:'31 37 1080 1303',iw:1143,ih:1376,bottom:544},
];
for(const v of variants){
 let close='';
 for(const W of [1280,1152,960]){
  const k=W/1280;
  let svg=fs.readFileSync(path.join(root,`.cache/design-review/homepage-r08-${W}.svg`),'utf8');
  const start=svg.lastIndexOf('<rect',svg.indexOf('fill="url(#slot)"'));
  const end=svg.lastIndexOf('<text',svg.indexOf('>001 / ACTIVE</text>'));
  if(start<0||end<=start)throw Error('R08 insertion anchors changed');
  const box=`<g transform="scale(${k})">
    <svg x="${v.bx??505}" y="114" width="${v.bw??270}" height="470" viewBox="${v.view}" preserveAspectRatio="none" overflow="hidden"><image width="${v.iw}" height="${v.ih}" href="${data(v.asset)}"/></svg>
    <defs><clipPath id="newPortrait"><rect x="${v.clipX??530}" y="178" width="${v.clipW??220}" height="${v.bottom-178}"/></clipPath></defs>
    <g clip-path="url(#newPortrait)"><image x="306" y="168" width="630" height="630" href="${portrait}" filter="url(#portrait)" opacity=".82"/></g>
    ${v.key==='a'?`<text x="${v.clipX??530}" y="561" font-size="10" fill="#50564c" letter-spacing=".6">AMIYA</text><text x="${(v.clipX??530)+(v.clipW??220)}" y="561" text-anchor="end" font-size="10" fill="#50564c">001</text>`:'<text x="543" y="568" font-size="10" fill="#f2eee7" letter-spacing=".6">AMIYA / 001</text>'}
   </g>`;
  svg=svg.slice(0,start)+box+svg.slice(end);
  svg=svg.replace('Presence 首页 R08',`${v.name} · ${revision.toUpperCase()} concept`);
  fs.writeFileSync(path.join(root,`.cache/design-review/cassette-${v.key}-${revision}-${W}.svg`),svg);
  render(svg,`residence-cassette-${v.key}-${revision}-${W}.png`);
  if(W===1280)close=box;
 }
 const detail=`<svg xmlns="http://www.w3.org/2000/svg" width="540" height="940" viewBox="505 114 270 470"><defs><filter id="portrait"><feColorMatrix type="saturate" values="0"/></filter></defs><g font-family="Manrope">${close}</g></svg>`;
 render(detail,`residence-cassette-${v.key}-${revision}-close.png`);
}
console.log(`Rendered ${revision} homepage concepts at 1280, 1152 and 960, plus 2x closeups.`);
