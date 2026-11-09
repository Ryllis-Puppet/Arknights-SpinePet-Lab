import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(), out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const image=p=>'data:image/png;base64,'+fs.readFileSync(path.join(root,p)).toString('base64');
const material=image('docs/product/visuals/cassette-window-a-r11-material.png');
const portrait=image('.cache/design-assets/amiya-e0.png');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const render=(svg,file)=>fs.writeFileSync(path.join(out,file),new Resvg(svg,{font:{fontFiles,loadSystemFonts:true}}).render().asPng());
// Uniform scales around end joints and fasteners; extend only straight spans.
const sx=[51,200,922,1069],sy=[51,210,620,720,1170,1349];
const dx=[505,549.7,730.9,775],dy=[114,161.7,303,333,530.3,584];
let surround='';
for(let y=0;y<5;y++)for(let x=0;x<3;x++)surround+=`<svg x="${dx[x]}" y="${dy[y]}" width="${dx[x+1]-dx[x]+(x<2?.2:0)}" height="${dy[y+1]-dy[y]+(y<4?.2:0)}" viewBox="${sx[x]} ${sy[y]} ${sx[x+1]-sx[x]} ${sy[y+1]-sy[y]}" preserveAspectRatio="none" overflow="hidden"><image width="1122" height="1402" href="${material}"/></svg>`;
const box=`${surround}<defs><clipPath id="r11Portrait"><rect x="535" y="178" width="210" height="364"/></clipPath></defs><g clip-path="url(#r11Portrait)"><image x="306" y="168" width="630" height="630" href="${portrait}" opacity=".82" filter="url(#portrait)"/></g><text x="530" y="561" font-size="10" fill="#50564c" letter-spacing=".6">AMIYA</text><text x="750" y="561" text-anchor="end" font-size="10" fill="#50564c">001</text>`;
for(const w of [1280,1152,960]){
 let svg=fs.readFileSync(path.join(root,`.cache/design-review/homepage-r08-${w}.svg`),'utf8');
 const start=svg.lastIndexOf('<rect',svg.indexOf('fill="url(#slot)"'));
 const end=svg.lastIndexOf('<text',svg.indexOf('>001 / ACTIVE</text>'));
 if(start<0||end<=start)throw Error('Homepage anchors missing');
 svg=svg.slice(0,start)+`<g transform="scale(${w/1280})">${box}</g>`+svg.slice(end);
 svg=svg.replace('Presence 首页 R08','A / R11 — side retainer assembly concept');
 fs.writeFileSync(path.join(root,`.cache/design-review/cassette-r11-${w}.svg`),svg);
 render(svg,`residence-cassette-a-r11-${w}.png`);
}
render(`<svg xmlns="http://www.w3.org/2000/svg" width="540" height="940" viewBox="505 114 270 470"><defs><filter id="portrait"><feColorMatrix type="saturate" values="0"/></filter></defs><g font-family="Manrope">${box}</g></svg>`,'residence-cassette-a-r11-close.png');
console.log('R11: 3 homepage sizes + closeup, A/R09 material reference only.');
