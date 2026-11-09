import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(), out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','BarlowSemiCondensed-Light.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const data=p=>'data:image/png;base64,'+fs.readFileSync(path.join(root,p)).toString('base64');
const ink='#263530',muted='#526157';
const txt=(s,x,y,size=14,{weight=400,color=ink,spacing=0,anchor='start',family='Manrope'}={})=>`<text x="${x}" y="${y}" font-size="${size}" font-family="${family}" font-weight="${weight}" fill="${color}" letter-spacing="${spacing}" text-anchor="${anchor}">${s}</text>`;
const line=(x,y,x2,y2,color='#89978e')=>`<path d="M${x} ${y}L${x2} ${y2}" stroke="${color}" stroke-width=".8"/>`;
const arrow=(x,y,color=ink)=>`<path d="M${x} ${y}h26m-6-6 6 6-6 6" fill="none" stroke="${color}" stroke-width="1.2"/>`;
const filter='<filter id="portrait" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values=".85"/><feComponentTransfer><feFuncR type="linear" slope=".99" intercept=".01"/><feFuncG type="linear" slope=".98" intercept=".012"/><feFuncB type="linear" slope=".96" intercept=".016"/></feComponentTransfer></filter>';
function layout(id,w){
 const sm=w===960, meta=sm?16:14, body=sm?18:15;
 let ui='', clip;
 if(id==='rhine'){
  clip={x:479,y:173,w:322,h:411};
  ui+='<rect x="52" y="48" width="336" height="59" fill="#263530"/>';
  ui+=`<image x="66" y="56" width="51" height="43" href="${data('.cache/design-assets/official-rhodes-island.png')}"/>`;
  ui+=txt('RHODES ISLAND',133,85,23,{weight:300,color:'#f5f7ef',spacing:.3});
  ui+=txt('Operator',53,158,28,{weight:300})+txt('Residence',53,192,28,{weight:300});
  ui+=txt('SARIA',54,365,44,{weight:300,spacing:.4});
  ui+='<circle cx="58" cy="392" r="3" fill="#557240"/>';
  ui+=txt('ACTIVE',73,397,meta,{spacing:.7})+txt('Desktop operator',54,431,body,{color:muted});
  ui+=line(54,487,282,487)+txt('VIEW DETAILS',54,516,body,{spacing:.3})+arrow(252,511);
  ['PRESENCE','OPERATORS','ADD OPERATOR','SYSTEM'].forEach((s,i)=>{
   ui+=txt(s,1122,281+i*55,sm?16:13,{color:'#263b2e',spacing:.15});
   if(i===0)ui+=line(1122,294,1227,294,'#263b2e');
  });
  ui+=txt('罗德岛干员驻留终端',54,672,meta,{family:'Noto Sans SC',color:muted});
  ui+=txt('PRTS / ELITE 0',1031,672,meta,{anchor:'end',color:muted});
  ui+=line(512,666,768,666,'#82998b');
  ui+=txt('CHANGE OPERATOR',640,691,meta,{anchor:'middle',spacing:.4});
 }else{
  clip={x:509,y:191,w:262,h:348};
  ui+=`<image x="56" y="23" width="78" height="66" href="${data('.cache/design-assets/official-rhodes-island.png')}"/>`;
  ui+=txt('RHODES ISLAND',158,63,27,{family:'Barlow Semi Condensed',weight:300,color:'#f2f5f2',spacing:1.4});
  const menu=[['PRESENCE',651],['OPERATORS',790],['ADD OPERATOR',940],['SYSTEM',1130]];
  menu.forEach(([s,x],i)=>{ui+=txt(s,x,57,sm?16:13,{color:i===0?'#f7fbfb':'#cbd3d5',spacing:.4});if(i===0)ui+=line(x,74,x+82,74,'#a9d1df');});
  ui+=txt('OPERATOR',60,207,40,{family:'Barlow Semi Condensed',weight:300,spacing:1});
  ui+=txt('RESIDENCE',60,253,40,{family:'Barlow Semi Condensed',weight:300,spacing:1});
  ui+=line(60,279,337,279,'#8c9698');
  ui+=txt('SARIA',60,478,40,{weight:300});
  ui+='<rect x="60" y="503" width="6" height="6" fill="#387185"/>';
  ui+=txt('ACTIVE',78,512,meta,{spacing:.7});
  ui+=txt('Desktop operator',60,547,body,{color:'#506068'});
  ui+=txt('Service',927,334,29,{weight:300})+txt('Extraction',927,370,29,{weight:300});
  ui+=txt('VIEW DETAILS',927,420,body,{spacing:.3})+arrow(1160,415);
  ui+=line(927,437,1188,437,'#7c8b91');
  ui+=txt('CHANGE OPERATOR',927,496,meta,{spacing:.4})+arrow(1160,491);
  ui+=txt('PRTS / ELITE 0',640,571,meta,{anchor:'middle',spacing:.4});
  ui+=txt('罗德岛干员驻留终端',56,687,meta,{family:'Noto Sans SC',color:'#e1e7e9'});
  ui+=txt('PRESENCE',1218,687,meta,{anchor:'end',color:'#d3dce0',spacing:.6});
 }
 // Official E0 source is composited as a separate layer; no AI recreation of the operator.
 const portrait=`<clipPath id="aperture"><rect x="${clip.x}" y="${clip.y}" width="${clip.w}" height="${clip.h}"/></clipPath><g clip-path="url(#aperture)"><image x="228" y="${id==='rhine'?187:179}" width="850" height="850" href="${data('.cache/design-assets/saria-e0.png')}" filter="url(#portrait)" opacity=".99"/></g>`;
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${w*9/16}" viewBox="0 0 1280 720"><title>R16 ${id} — design proposal, illustrative active state</title><defs>${filter}</defs><image width="1280" height="720" preserveAspectRatio="none" href="${data(`docs/product/visuals/residence-${id}-r16-material-final.png`)}"/>${portrait}${ui}</svg>`;
}
for(const id of ['rhine','rhodes'])for(const w of [1280,1152,960]){
 const svg=layout(id,w);
 fs.writeFileSync(path.join(root,`.cache/design-review/reset-${id}-r16-${w}.svg`),svg);
 fs.writeFileSync(path.join(out,`residence-${id}-r16-${w}.png`),new Resvg(svg,{font:{fontFiles,loadSystemFonts:true}}).render().asPng());
}
console.log('R16: 2 proposals at 1280, 1152 and 960; official Saria E0 composed separately.');
