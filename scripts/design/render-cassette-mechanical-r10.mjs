import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(),out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const png=p=>'data:image/png;base64,'+fs.readFileSync(path.join(root,p)).toString('base64');
const material=png('docs/product/visuals/cassette-window-a-r10-material.png');
const portrait=png('.cache/design-assets/amiya-e0.png');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const render=(s,f)=>fs.writeFileSync(path.join(out,f),new Resvg(s,{font:{fontFiles,loadSystemFonts:true}}).render().asPng());
// Nine-slice the manufactured surround: corners scale uniformly so circular
// screw heads remain round; only straight spans and the blank backplate stretch.
const sx=[51,200,922,1069],sy=[51,210,1170,1349];
const dx=[505,549.7,730.9,775],dy=[114,161.7,530.3,584];
let surround='';
for(let j=0;j<3;j++)for(let i=0;i<3;i++)surround+=`<svg x="${dx[i]}" y="${dy[j]}" width="${dx[i+1]-dx[i]+(i<2?.3:0)}" height="${dy[j+1]-dy[j]+(j<2?.3:0)}" viewBox="${sx[i]} ${sy[j]} ${sx[i+1]-sx[i]} ${sy[j+1]-sy[j]}" preserveAspectRatio="none" overflow="hidden"><image width="1122" height="1402" href="${material}"/></svg>`;
const box=`${surround}<defs><clipPath id="mechanicalPortrait"><rect x="533" y="178" width="214" height="364"/></clipPath></defs><g clip-path="url(#mechanicalPortrait)"><image x="306" y="168" width="630" height="630" href="${portrait}" filter="url(#portrait)" opacity=".82"/></g><text x="530" y="572" font-size="10" fill="#50564c" letter-spacing=".6">AMIYA</text><text x="750" y="572" text-anchor="end" font-size="10" fill="#50564c">001</text>`;
for(const W of [1280,1152,960]){
 let svg=fs.readFileSync(path.join(root,`.cache/design-review/homepage-r08-${W}.svg`),'utf8');
 const start=svg.lastIndexOf('<rect',svg.indexOf('fill="url(#slot)"'));
 const end=svg.lastIndexOf('<text',svg.indexOf('>001 / ACTIVE</text>'));
 if(start<0||end<=start)throw Error('R08 source anchors changed');
 svg=svg.slice(0,start)+`<g transform="scale(${W/1280})">${box}</g>`+svg.slice(end);
 svg=svg.replace('Presence 首页 R08','Precision Window — mechanical R10');
 fs.writeFileSync(path.join(root,`.cache/design-review/cassette-a-r10-${W}.svg`),svg);
 render(svg,`residence-cassette-a-r10-${W}.png`);
}
render(`<svg xmlns="http://www.w3.org/2000/svg" width="540" height="940" viewBox="505 114 270 470"><defs><filter id="portrait"><feColorMatrix type="saturate" values="0"/></filter></defs><g font-family="Manrope">${box}</g></svg>`,'residence-cassette-a-r10-close.png');
console.log('R10: three homepage sizes and 2x closeup rendered.');
