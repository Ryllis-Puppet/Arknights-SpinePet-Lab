import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(),out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const fontFiles=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const render=(svg,file)=>fs.writeFileSync(path.join(out,file),new Resvg(svg,{font:{fontFiles,loadSystemFonts:true}}).render().asPng());
const tones=[
 {id:'a',name:'Soft Natural Color',saturation:.85,r:[.99,.01],g:[.98,.012],b:[.96,.016]},
 {id:'b',name:'Cool Editorial Color',saturation:.48,r:[.91,.055],g:[.90,.066],b:[.86,.09]},
];
const images=[];
for(const t of tones){
 const filter=`<filter id="portrait" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="${t.saturation}"/><feComponentTransfer>${['r','g','b'].map(c=>`<feFunc${c.toUpperCase()} type="linear" slope="${t[c][0]}" intercept="${t[c][1]}"/>`).join('')}</feComponentTransfer></filter>`;
 for(const w of [1280,1152,960]){
  let svg=fs.readFileSync(path.join(root,`.cache/design-review/cassette-r12-${w}.svg`),'utf8');
  if(!svg.includes('filter="url(#portrait)" opacity=".82"'))throw Error('Portrait insertion anchor changed');
  svg=svg.replace(/<filter id="portrait"[^>]*>[\s\S]*?<\/filter>/,filter).replace('filter="url(#portrait)" opacity=".82"','filter="url(#portrait)" opacity=".99"');
  svg=svg.replace('A R12 — cast chassis and top closure concept',`R13 — ${t.name}`);
  fs.writeFileSync(path.join(root,`.cache/design-review/portrait-tone-${t.id}-r13-${w}.svg`),svg);
  render(svg,`residence-portrait-${t.id}-r13-${w}.png`);
  if(w===1280){
   const close=svg.replace('width="1280" height="720" viewBox="0 0 1280 720"','width="540" height="940" viewBox="505 114 270 470"');
   const file=`residence-portrait-${t.id}-r13-close.png`;render(close,file);images.push(file);
  }
 }
}
const data=f=>'data:image/png;base64,'+fs.readFileSync(path.join(out,f)).toString('base64');
render(`<svg xmlns="http://www.w3.org/2000/svg" width="1160" height="1030"><rect width="1160" height="1030" fill="#eeeae3"/><g font-family="Manrope" font-size="21" fill="#383b35"><text x="30" y="40">A / SOFT NATURAL COLOR</text><text x="610" y="40">B / COOL EDITORIAL COLOR</text></g><image x="20" y="65" width="540" height="940" href="${data(images[0])}"/><image x="600" y="65" width="540" height="940" href="${data(images[1])}"/></svg>`,'residence-portrait-tones-r13-compare.png');
fs.writeFileSync(path.join(out,'residence-portrait-tones-r13-parameters.json'),JSON.stringify({source:'Official PRTS Amiya E0; original PNG unchanged',method:'SVG sRGB filter; no image generation or additional references',opacity:.99,tones},null,2));
console.log('Rendered two portrait color directions at 3 viewport sizes plus closeups and comparison.');
