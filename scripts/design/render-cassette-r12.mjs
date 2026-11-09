import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(),out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const png=p=>'data:image/png;base64,'+fs.readFileSync(path.join(root,p)).toString('base64');
const material=png('docs/product/visuals/cassette-window-a-r12-material.png');
const portrait=png('.cache/design-assets/amiya-e0.png');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const render=(s,f)=>fs.writeFileSync(path.join(out,f),new Resvg(s,{font:{fontFiles,loadSystemFonts:true}}).render().asPng());
// Crop away the catalog render's surrounding wall and external cast shadow.
// The retained front face is inserted into the same tightly fitting wall slot.
const box=`<rect x="504" y="113" width="272" height="472" rx="2" fill="#a3a398"/><svg x="505" y="114" width="270" height="470" viewBox="52 60 983 1324" preserveAspectRatio="none" overflow="hidden"><image width="1086" height="1448" href="${material}"/></svg><defs><clipPath id="r12Portrait"><rect x="530" y="178" width="220" height="358"/></clipPath></defs><g clip-path="url(#r12Portrait)"><image x="306" y="168" width="630" height="630" href="${portrait}" filter="url(#portrait)" opacity=".82"/></g><text x="530" y="563" font-size="10" fill="#50564c" letter-spacing=".6">AMIYA</text><text x="750" y="563" text-anchor="end" font-size="10" fill="#50564c">001</text>`;
for(const W of [1280,1152,960]){
 let svg=fs.readFileSync(path.join(root,`.cache/design-review/homepage-r08-${W}.svg`),'utf8');
 const start=svg.lastIndexOf('<rect',svg.indexOf('fill="url(#slot)"'));
 const end=svg.lastIndexOf('<text',svg.indexOf('>001 / ACTIVE</text>'));
 if(start<0||end<=start)throw Error('Homepage source anchors missing');
 svg=svg.slice(0,start)+`<g transform="scale(${W/1280})">${box}</g>`+svg.slice(end);
 svg=svg.replace('Presence 首页 R08','A R12 — cast chassis and top closure concept');
 fs.writeFileSync(path.join(root,`.cache/design-review/cassette-r12-${W}.svg`),svg);
 render(svg,`residence-cassette-a-r12-${W}.png`);
}
render(`<svg xmlns="http://www.w3.org/2000/svg" width="540" height="940" viewBox="505 114 270 470"><defs><filter id="portrait"><feColorMatrix type="saturate" values="0"/></filter></defs><g font-family="Manrope">${box}</g></svg>`,'residence-cassette-a-r12-close.png');
console.log('R12: 3 homepage sizes and closeup rendered.');
