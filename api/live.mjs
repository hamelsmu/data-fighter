import {createServer} from 'node:http';
import {attachLive} from '../server/live.mjs';

const server=createServer((_req,res)=>{
  res.writeHead(426,{'Content-Type':'text/plain','Cache-Control':'no-store','Upgrade':'websocket'});
  res.end('A WebSocket connection is required.');
});
attachLive(server,{dedicated:true});
export default server;
