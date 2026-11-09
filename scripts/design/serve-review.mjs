import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const root=new URL('../../docs/product/visuals/',import.meta.url);
const port=Number(process.argv[2]||48717);
const page='residence-adjustments-r18-live.html';
const allowed=/^(residence-refinement-r20-live\.html|residence-breath-r19-live\.html|residence-adjustments-r18-live\.html|residence-refinement-r17-(review\.html|verification\.json)|residence-(saria|silence|muelsyse)-r(14|17|18|20)-(1280|1152|960)\.png)$/;
const server=http.createServer(async(req,res)=>{
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{Allow:'GET, HEAD'});res.end();return;}
 let name;
 try{name=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname).slice(1)||page;}
 catch{res.writeHead(400);res.end();return;}
 if(!allowed.test(name)){res.writeHead(404);res.end('Not found');return;}
 try{
  const content=await readFile(fileURLToPath(new URL(name,root)));
  const type=name.endsWith('.png')?'image/png':name.endsWith('.json')?'application/json; charset=utf-8':'text/html; charset=utf-8';
  res.writeHead(200,{'Content-Type':type,'Content-Length':content.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(req.method==='HEAD'?undefined:content);
 }catch{res.writeHead(404);res.end('Not found');}
});
server.on('error',error=>{console.error(error.message);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>console.log(`R14 / R17 review: http://127.0.0.1:${port}/${page}`));
