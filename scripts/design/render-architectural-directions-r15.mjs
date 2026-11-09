import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(),out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const fonts=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const image=f=>'data:image/png;base64,'+fs.readFileSync(path.join(out,f)).toString('base64');
const source=fs.readFileSync(path.join(root,'.cache/design-review/operator-saria-r14.svg'),'utf8');
const start=source.indexOf('<g transform="scale(1)">'),end=source.indexOf('<text',source.indexOf('>001 / ACTIVE</text>')-200);
const tail=source.lastIndexOf('<text',source.indexOf('>001 / ACTIVE</text>'));
if(start<0||tail<=start)throw Error('R14 composition anchors changed');
const cassette=source.slice(start,tail);
const filter=source.match(/<filter id="portrait"[^>]*>[\s\S]*?<\/filter>/)[0];
const txt=(str,x,y,size=14,weight=400,tracking=0,color='#343a35',anchor='start')=>`<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" letter-spacing="${tracking}" fill="${color}" text-anchor="${anchor}">${str}</text>`;
const line=(x,y,x2,y2,color='#92968c')=>`<path d="M${x} ${y}L${x2} ${y2}" stroke="${color}" stroke-width=".8"/>`;
const arrow=(x,y)=>`<path d="M${x} ${y}h24m-7-6 7 6-7 6" stroke="#343a35" fill="none" stroke-width="1.2"/>`;
function layout(id,w){
 const k=w/1280,small=w===960,body=small?17:14,meta=small?15:12,nav=small?19:16;
 let ui='';
 if(id==='a'){
  ui+=txt('OPERATOR',60,59,31,300,1.1)+txt('RESIDENCE',60,96,31,300,1.1);
  ui+=txt('RHODES ISLAND',1218,51,14,400,.8,undefined,'end')+txt('R&amp;D DEPT. PRODUCT / VER. 0.6',1218,78,meta,400,.3,undefined,'end');
  ui+=txt('SARIA',64,337,46,300,.8)+txt('001 / ACTIVE',65,369,meta,400,.6);
  ui+=txt('CURRENT DESKTOP OPERATOR',65,410,body,400,0)+txt('ELITE 0 PORTRAIT',65,437,body,400,0);
  ui+=txt('VIEW DETAILS',65,505,body,400,.4)+arrow(244,500)+line(65,518,270,518);
  const labels=['PRESENCE','OPERATORS','ADD OPERATOR','SYSTEM'];
  ui+=line(963,273,963,468);
  labels.forEach((label,i)=>{const y=290+i*54;ui+=txt(`0${i+1}`,985,y,meta,400,.5)+txt(label,1024,y,i===0?nav+3:nav,i===0?400:300,.2);});
  ui+='<circle cx="963" cy="284" r="3" fill="#b77c35"/>';
  ui+=txt('LOCAL / ACTIVE',1218,671,meta,400,.4,undefined,'end')+'<circle cx="1090" cy="667" r="2.7" fill="#b77c35"/>';
 }else{
  ui+=txt('RHODES ISLAND',72,49,20,400,.9)+txt('OPERATOR / RESIDENCE',72,78,meta,400,.7);
  ui+=txt('RHODES ISLAND TERMINAL',1210,49,meta,400,.7,undefined,'end')+txt('R&amp;D DEPT. PRODUCT / VER. 0.6',1210,77,meta,400,.2,undefined,'end');
  ui+=line(73,259,355,259,'#626b60');
  ui+=txt('SARIA',72,325,48,400,0)+txt('001 / ACTIVE',74,355,meta,400,.8);
  ui+=txt('CURRENT DESKTOP',74,400,body,400,.1)+txt('OPERATOR',74,425,body,400,.1);
  ui+=txt('ELITE 0 PORTRAIT',74,461,meta,400,.5);
  ui+=txt('VIEW DETAILS',74,520,body,400,.4)+arrow(320,515)+line(74,534,345,534,'#626b60');
  const labels=['PRESENCE','OPERATORS','ADD OPERATOR','SYSTEM'];
  labels.forEach((label,i)=>{const y=286+i*60;ui+=txt(`0${i+1}`,928,y,meta,400,.6)+txt(label,970,y,nav,i===0?400:300,.1)+line(928,y+17,1205,y+17,'#899185');});
  ui+='<rect x="916" y="274" width="3" height="14" fill="#b77c35"/>';
  ui+=txt('LOCAL / ACTIVE',1208,671,meta,400,.4,undefined,'end')+'<circle cx="1080" cy="667" r="2.7" fill="#b77c35"/>';
 }
 ui+=`<text x="${id==='a'?64:74}" y="672" font-family="Noto Sans SC" font-size="${meta}" fill="#343a35" letter-spacing="0">罗德岛干员驻留终端</text>`;
 return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${w*9/16}" viewBox="0 0 ${w} ${w*9/16}"><title>R15 ${id.toUpperCase()} architectural design study</title><defs>${filter}</defs><g transform="scale(${k})" font-family="Manrope" font-weight="400"><image width="1280" height="720" href="${image(`residence-architecture-${id}-r15-material.png`)}" preserveAspectRatio="none"/>${cassette}${ui}</g></svg>`;
}
for(const id of ['a','b'])for(const width of [1280,1152,960]){
 const svg=layout(id,width);
 fs.writeFileSync(path.join(root,`.cache/design-review/architecture-${id}-r15-${width}.svg`),svg);
 fs.writeFileSync(path.join(out,`residence-architecture-${id}-r15-${width}.png`),new Resvg(svg,{font:{fontFiles:fonts,loadSystemFonts:true}}).render().asPng());
}
console.log('R15 A/B architecture and typography studies rendered at three sizes.');
