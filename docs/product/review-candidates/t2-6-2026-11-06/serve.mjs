// Local-only review snapshot. Serve only files declared in candidate.json.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
const root=new URL('./',import.meta.url);
const manifest=JSON.parse(await readFile(new URL('candidate.json',root),'utf8'));
const files=new Set(manifest.files.map(file=>file.path));
const mime={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',json:'application/json',png:'image/png',jpg:'image/jpeg',webp:'image/webp'};
http.createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname.slice(1)||manifest.entry;
  if(!['GET','HEAD'].includes(req.method)||!files.has(path)){res.writeHead(404).end();return;}
  try{const data=await readFile(new URL(path,root));res.writeHead(200,{'Content-Type':mime[path.split('.').pop()]||'application/octet-stream','Cache-Control':'no-store'});res.end(req.method==='HEAD'?undefined:data);}
  catch{res.writeHead(404).end();}
}).listen(48734,'127.0.0.1',()=>console.log('T2.6 RC1: http://127.0.0.1:48734/'));
