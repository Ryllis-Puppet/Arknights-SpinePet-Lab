import http from 'node:http';
import { readFile } from 'node:fs/promises';
const root = new URL('../../docs/product/prototypes/t2/', import.meta.url);
const types = {'index.html':'text/html','scene.html':'text/html','prototype.css':'text/css','fonts.css':'text/css','prototype.js':'text/javascript'};
const extra = new Map();
for (const [id, character, skin] of [['muel-default','缪尔赛思','默认'],['muel-branch','缪尔赛思','新枝'],['amiya-default','阿米娅(医疗)','默认'],['amiya-solo','阿米娅(医疗)','寰宇独奏'],['cello-default','塑心','默认'],['angelina-default','予愿安洁莉娜','默认']]) {
  const dir = new URL(`../../assets/characters/${character}/${skin}/基建/`,import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('manifest.json',dir),'utf8'));
  for(const file of ['manifest.json',manifest.skeleton,manifest.atlas,...manifest.textures]) extra.set(`models/${id}/${file}`,new URL(file,dir));
}
extra.set('pixi.js',new URL('../../node_modules/pixi.js/dist/pixi.min.js',import.meta.url));
extra.set('spine.js',new URL('../../node_modules/@pixi-spine/all-3.8/dist/pixi-spine-3.8.js',import.meta.url));
types['preview.html']='text/html'; types['preview.js']='text/javascript';
types['dropdowns.js']='text/javascript';
types['review-core.mjs']='text/javascript';
http.createServer(async (req,res) => {
  const name = new URL(req.url,'http://127.0.0.1').pathname.slice(1) || 'index.html';
  if(!['GET','HEAD'].includes(req.method)||(!Object.hasOwn(types,name)&&!extra.has(name))){res.writeHead(404).end();return;}
  try {const data=await readFile(extra.get(name)||new URL(name,root));const mime=types[name]||(name.endsWith('.js')?'text/javascript':name.endsWith('.png')?'image/png':name.endsWith('.json')?'application/json':'application/octet-stream');res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store'});res.end(req.method==='HEAD'?undefined:data);}catch{res.writeHead(404).end();}
}).listen(48733,'127.0.0.1',()=>console.log('T2 review: http://127.0.0.1:48733/'));
