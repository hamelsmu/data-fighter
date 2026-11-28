import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {mediaTypes, publicFiles} from './site-files.mjs';
import room from './api/room.mjs';
import access from './api/access.mjs';
import {gate} from './server/access-page.mjs';
import {readSession} from './server/access-session.mjs';
import {downloadHeaders} from './server/downloads.mjs';
const root=new URL('.',import.meta.url);
const port=Number(process.env.PORT || process.argv[2] || 8764);
const allowed=new Set(publicFiles.concat(['Play Data Fighter.html','demo/gameplay.mp4']));
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.mjs':'text/javascript',...mediaTypes,'.mp4':'video/mp4','.txt':'text/plain; charset=utf-8'};
const gated=process.env.DF_LOCAL_GATE==='1';
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://127.0.0.1:'+port);
    if(gated){
      const result=await gate(new Request(url,{method:req.method,headers:{cookie:req.headers.cookie||''}}),process.env,readSession);
      if(result){res.writeHead(result.status,Object.fromEntries(result.headers));res.end(await result.text());return;}
    }
    if(url.pathname==='/api/room')return await room(req,res);
    if(url.pathname==='/api/access')return await access(req,res);
    const file=decodeURIComponent(url.pathname.slice(1))||'index.html';
    if(!allowed.has(file)){res.writeHead(404).end();return;}
    const asset=file==='demo/gameplay.mp4'?'full-demo.mp4':file;
    const data=await readFile(new URL(asset,root));
    res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':gated?'private, no-store':'no-cache',...downloadHeaders(url.pathname)}).end(data);
  }catch{if(!res.headersSent)res.writeHead(500);res.end('Request failed');}
});
if(gated){
  const {attachLive}=await import('./server/live.mjs');
  attachLive(server);
}
server.listen(port,'127.0.0.1',()=>console.log('Data Fighter at http://127.0.0.1:'+port+'/'));
