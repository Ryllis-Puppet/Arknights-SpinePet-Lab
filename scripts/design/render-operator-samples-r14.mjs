import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(),out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const render=(svg,file)=>fs.writeFileSync(path.join(out,file),new Resvg(svg,{font:{fontFiles,loadSystemFonts:true}}).render().asPng());
const samples=[
 {id:'saria',name:'SARIA',cn:'塞雷娅',x:296,y:220,size:717,page:'https://prts.wiki/w/文件:立绘_塞雷娅_1.png'},
 {id:'silence',name:'SILENCE',cn:'赫默',x:269,y:180,size:730,page:'https://prts.wiki/w/文件:立绘_赫默_1.png'},
 {id:'muelsyse',name:'MUELSYSE',cn:'缪尔赛思',x:255,y:208,size:750,page:'https://prts.wiki/w/文件:立绘_缪尔赛思_1.png'},
];
for(const s of samples){
 const data='data:image/png;base64,'+fs.readFileSync(path.join(root,`.cache/design-assets/${s.id}-e0.png`)).toString('base64');
 for(const w of [1280,1152,960]){
  let svg=fs.readFileSync(path.join(root,`.cache/design-review/portrait-tone-a-r13-${w}.svg`),'utf8');
  const old=/<image x="306" y="168" width="630" height="630" href="data:image\/png;base64,[^"]+" filter="url\(#portrait\)" opacity=".99"\/>/;
  if(!old.test(svg))throw Error('A portrait anchor changed');
  svg=svg.replace(old,`<image x="${s.x}" y="${s.y}" width="${s.size}" height="${s.size}" href="${data}" filter="url(#portrait)" opacity=".99"/>`).replaceAll('AMIYA',s.name);
  svg=svg.replace('R13 — Soft Natural Color',`R14 — ${s.name} E0 / Soft Natural Color`);
  render(svg,`residence-${s.id}-r14-${w}.png`);
  if(w===1280){
   fs.writeFileSync(path.join(root,`.cache/design-review/operator-${s.id}-r14.svg`),svg);
   render(svg.replace('width="1280" height="720" viewBox="0 0 1280 720"','width="540" height="940" viewBox="505 114 270 470"'),`residence-${s.id}-r14-close.png`);
  }
 }
}
const png=f=>'data:image/png;base64,'+fs.readFileSync(path.join(out,f)).toString('base64');
render(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="740"><rect width="1200" height="740" fill="#eeeae3"/><g font-family="Manrope" fill="#383b35">${samples.map((s,i)=>`<text x="${25+i*400}" y="42" font-size="21">${s.name}</text><image x="${20+i*400}" y="65" width="360" height="627" href="${png(`residence-${s.id}-r14-close.png`)}"/>`).join('')}</g></svg>`,'residence-operators-r14-compare.png');
fs.writeFileSync(path.join(out,'residence-operators-r14-sources.json'),JSON.stringify({template:'R13 A / Soft Natural Color',filter:'Identical sRGB filter and .99 opacity for all portraits',scope:'Static selection previews; not actual running sessions; slot 001 is illustrative, not operator canonical ID',samples},null,2));
console.log('Rendered three E0 operators at three sizes, closeups and comparison.');
