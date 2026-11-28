import {WebSocket,WebSocketServer} from 'ws';
import {sameRequestHost} from './access-http.mjs';
import {readSession} from './access-session.mjs';
import {getRoomService} from './room-runtime.mjs';

const MAX_MESSAGE = 200 * 1024;
const MAX_QUEUED = 768 * 1024;
const MAX_CONNECTIONS = 128;
const validJoin = p => typeof p?.code==='string' && /^[A-Z2-9]{8}$/.test(p.code) &&
  typeof p.token==='string' && /^[a-zA-Z0-9_-]{40,80}$/.test(p.token) &&
  typeof p.matchId==='string' && /^[a-f0-9-]{36}$/i.test(p.matchId);
const deferClose = (socket,code) => { if(socket.readyState===WebSocket.OPEN) socket.close(code); };
function send(socket, value) {
  if(socket?.readyState!==WebSocket.OPEN)return;
  if(socket.bufferedAmount>MAX_QUEUED){deferClose(socket,1013);return;}
  socket.send(JSON.stringify(value));
}
function denied(raw,status) {
  raw.end('HTTP/1.1 '+status+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
}
// Rooms remain authoritative in shared storage. This instance only forwards a
// short-lived live stream after both sockets have authenticated the same match.
export function attachLive(server, {
  inspectMember=auth=>getRoomService().inspectMember(auth),
  sessionReader=readSession,
  verifyEveryMs=4500, maxAgeMs=270000, joinTimeoutMs=6000,
  dedicated=false
}={}) {
  const wss=new WebSocketServer({noServer:true,maxPayload:MAX_MESSAGE,perMessageDeflate:false});
  const rooms=new Map();
  const sessions=new Map();
  let upgrading=0, closed=false;

  function unlink(ws) {
    const s=sessions.get(ws);
    if(!s?.group)return;
    const group=rooms.get(s.group);
    if(group?.[s.side]===ws){
      group[s.side]=null;
      if(group[1-s.side])send(group[1-s.side],{op:'unpaired',matchId:s.matchId});
      else rooms.delete(s.group);
    }
    s.group=null;
  }
  function reject(ws,code='UNAUTHORIZED',message='This live session ended.') {
    unlink(ws);send(ws,{op:'error',code,error:message});deferClose(ws,1008);
  }
  async function verify(ws, first=false) {
    const s=sessions.get(ws);
    if(!s || s.checking || !s.auth || ws.readyState!==WebSocket.OPEN)return;
    s.checking=true;
    try{
      // The shared site login and the private seat token are separate checks.
      if(!await sessionReader(s.cookie)){reject(ws);return;}
      // Verifying a quiet socket must not extend the player's room lease.
      const state=await inspectMember(s.auth);
      if(ws.readyState!==WebSocket.OPEN || sessions.get(ws)!==s)return;
      if(state.matchId!==s.matchId || !state.peerId || ![0,1].includes(state.side) ||
        (!first && (s.side!==state.side || s.peerId!==state.peerId))) {
        reject(ws,'STALE_MATCH','The match has ended.');return;
      }
      s.verified=Date.now();
      if(!first)return;
      s.side=state.side; s.peerId=state.peerId; s.group=s.auth.code+':'+s.matchId;
      const group=rooms.get(s.group) || [null,null];
      // A reconnect from the same authorized seat replaces the old socket.
      const previous=group[s.side];
      rooms.set(s.group,group); group[s.side]=ws;
      if(previous)reject(previous,'REPLACED','This seat reconnected.');
      clearTimeout(s.joinTimer);
      send(ws,{op:'joined',matchId:s.matchId});
      if(group[1-s.side])for(const member of group)send(member,{op:'paired',matchId:s.matchId});
    }catch(error){
      if(ws.readyState!==WebSocket.OPEN)return;
      const known=error?.status>=400 && error.status<500;
      if(first || known || Date.now()-s.verified>verifyEveryMs*2.6) {
        reject(ws,known?error.code:'UNAVAILABLE',known?error.message:'The live relay is unavailable.');
      }
    }finally{s.checking=false;}
  }
  function message(ws,raw,binary) {
    const s=sessions.get(ws);if(!s || ws.readyState!==WebSocket.OPEN)return;
    if(binary){reject(ws,'BAD_FRAME','Use text frames.');return;}
    const now=Date.now();
    if(now-s.bucket>=1000){s.bucket=now;s.bytes=0;s.count=0;}
    s.bytes+=raw.length; s.count++;
    if(s.count>110 || s.bytes>2*1024*1024 || (!s.group && raw.length>4096)){
      reject(ws,'LIMIT','Live relay input limit reached.');return;
    }
    let p;
    try{p=JSON.parse(raw.toString());}catch{reject(ws,'BAD_FRAME');return;}
    if(!s.auth) {
      if(p?.op!=='join' || !validJoin(p)){reject(ws);return;}
      s.auth={code:p.code,token:p.token};s.matchId=p.matchId;void verify(ws,true);return;
    }
    if(p?.op==='ping'){send(ws,{op:'pong'});return;}
    if(!s.group)return;
    if(now-s.verified>verifyEveryMs*2.6) {reject(ws,'UNAVAILABLE','Room verification timed out.');return;}
    if(p?.op!=='frame' || p.matchId!==s.matchId || !Number.isSafeInteger(p.seq) || p.seq<0 || !p.data || typeof p.data!=='object' || (s.side===1 && raw.length>12*1024)) {
      reject(ws,'BAD_FRAME','Invalid live gameplay update.');return;
    }
    if(p.seq<=s.seq)return;
    s.seq=p.seq;
    const target=rooms.get(s.group)?.[1-s.side], other=sessions.get(target);
    if(!other || now-other.verified>verifyEveryMs*2.6)return;
    send(target,{op:'frame',matchId:s.matchId,seq:p.seq,data:p.data});
  }
  wss.on('connection',(ws,req)=>{
    const now=Date.now();
    const s={cookie:req.headers.cookie,started:now,bucket:now,bytes:0,count:0,verified:0,
      auth:null,matchId:null,group:null,peerId:null,side:null,seq:-1,checking:false};
    sessions.set(ws,s);
    s.joinTimer=setTimeout(()=>reject(ws,'TIMEOUT','Live relay handshake timed out.'),joinTimeoutMs);
    s.joinTimer.unref?.();
    ws.on('message',(raw,binary)=>message(ws,raw,binary));
    ws.on('error',()=>ws.terminate());
    ws.on('close',()=>{clearTimeout(s.joinTimer);unlink(ws);sessions.delete(ws);});
  });
  // A single timer serves all sockets on this function instance.
  const timer=setInterval(()=>{
    const now=Date.now();
    for(const [ws,s] of sessions) {
      if(ws.readyState!==WebSocket.OPEN)continue;
      if(now-s.started>=maxAgeMs){unlink(ws);deferClose(ws,1001);continue;}
      if(s.group && now-s.verified>=verifyEveryMs)void verify(ws);
    }
  },Math.min(1000,verifyEveryMs));
  timer.unref?.();
  async function upgrade(req,raw,head) {
    let url;
    try{url=new URL(req.url,'http://localhost');}catch{denied(raw,'400 Bad Request');return;}
    if(!dedicated && url.pathname!=='/api/live'){denied(raw,'404 Not Found');return;}
    if(closed || sessions.size+upgrading>=MAX_CONNECTIONS){denied(raw,'503 Service Unavailable');return;}
    if(req.method!=='GET' || url.search || !sameRequestHost(req)){denied(raw,'403 Forbidden');return;}
    upgrading++;
    const onError=()=>raw.destroy();
    raw.on('error',onError);
    try{
      if(!await sessionReader(req.headers.cookie || '')){denied(raw,'401 Unauthorized');return;}
      if(closed || raw.destroyed){raw.destroy();return;}
      wss.handleUpgrade(req,raw,head,ws=>{raw.removeListener('error',onError);wss.emit('connection',ws,req);});
    }catch{if(!raw.destroyed)denied(raw,'503 Service Unavailable');}
    finally{upgrading--;}
  }
  server.on('upgrade',upgrade);
  const dispose=()=>{
    if(closed)return;closed=true;clearInterval(timer);
    server.off('upgrade',upgrade);
    for(const ws of sessions.keys())ws.terminate();
    wss.close();
  };
  server.once('close',dispose);
  return dispose;
}
