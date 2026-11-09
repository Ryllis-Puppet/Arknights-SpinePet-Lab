import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
const root=process.cwd(),out=path.join(root,'docs/product/visuals');
const require=createRequire(path.join(root,'.cache/design-runtime/package.json'));
const {Resvg}=require('@resvg/resvg-js');
const fonts=['Manrope-Light.ttf','Manrope-Regular.ttf','NotoSansSC-Title-Regular.ttf'].map(f=>path.join(root,'.cache/design-assets',f));
const uri=f=>'data:image/png;base64,'+fs.readFileSync(path.join(out,f)).toString('base64');
const oldMaterial=uri('cassette-window-a-r09-material.png'),newMaterial=uri('cassette-window-a-r10-material.png');
if(!fs.existsSync(path.join(root,'.cache/design-review/cassette-a-r09-1280.svg')))execFileSync(process.execPath,['scripts/design/render-cassette-directions-r09.mjs']);
function render(svg,file){fs.writeFileSync(path.join(out,file),new Resvg(svg,{font:{fontFiles:fonts,loadSystemFonts:true}}).render().asPng());}
for(const width of [1280,1152,960]){
 let svg=fs.readFileSync(path.join(root,`.cache/design-review/cassette-a-r09-${width}.svg`),'utf8');
 if(!svg.includes(oldMaterial))throw Error('R09 material insertion point changed');
 svg=svg.replace(oldMaterial,newMaterial).replace('Precision Window · R09 concept','Precision Window · R10 industrial concept');
 // Keep identity labels inside the crossmember, clear of its two fasteners.
 svg=svg.replace('<text x="530" y="561"','<text x="548" y="561"').replace('<text x="750" y="561"','<text x="732" y="561"');
 fs.writeFileSync(path.join(root,`.cache/design-review/cassette-a-r10-${width}.svg`),svg);
 render(svg,`residence-cassette-a-r10-${width}.png`);
 if(width===1280)render(svg.replace('width="1280" height="720" viewBox="0 0 1280 720"','width="540" height="940" viewBox="505 114 270 470"'),'residence-cassette-a-r10-close.png');
}
console.log('R10 rendered: 1280, 1152, 960 and 2x cassette detail.');
