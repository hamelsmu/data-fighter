import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {randomUUID, randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {test} from 'node:test';
import WebSocket from 'ws';
import {attachLive} from './live.mjs';
import {createRoomService} from './rooms.mjs';
import {createMemoryStore} from './store.mjs';

async function until(predicate, label, time = 3000) {
  const end = Date.now() + time;
  do {
    const value = predicate();
    if (value) return value;
    await delay(8);
  } while (Date.now() < end);
  assert.fail('Timed out waiting for ' + label);
}

async function setup(t, timing = {}) {
  const roster = new Map();
  const peers = new Set();
  const httpServer = http.createServer((_, res) => res.writeHead(404).end());
  const stop = attachLive(httpServer, {
    inspectMember: async ({code, token}) => {
      const seat = roster.get(token);
      if (!seat || seat.code !== code) throw Object.assign(new Error('Membership expired'), {status:403, code:'KICKED'});
      return {matchId:seat.matchId, side:seat.side, peerId:seat.peerId};
    },
    sessionReader: cookies => cookies?.includes('df=test-session') ? {role:'player'} : null,
    verifyEveryMs: 80, maxAgeMs: 6000, joinTimeoutMs: 1200, ...timing
  });
  await new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    for (const client of peers) client.terminate();
    await stop();
    await new Promise(resolve => httpServer.close(resolve));
  });
  const host = '127.0.0.1:' + httpServer.address().port;

  function newRoom(code) {
    const matchId=randomUUID();
    const memberIds=[randomUUID(),randomUUID()];
    return [0,1].map(side=>{
      const token=randomBytes(32).toString('base64url');
      const seat={op:'join',code,token,matchId};
      roster.set(token,{...seat,side,peerId:memberIds[1-side]});
      return seat;
    });
  }

  function connect({cookie = 'df=test-session', origin = 'http://' + host} = {}) {
    const ws = new WebSocket('ws://' + host + '/api/live', {headers:{Cookie:cookie, Origin:origin}});
    peers.add(ws);
    const messages=[];
    const errors=[];
    ws.on('message', bytes=>messages.push(JSON.parse(bytes.toString())));
    ws.on('error', error=>errors.push(error));
    const closed = once(ws, 'close').catch(() => {});
    return {
      ws, messages, errors, closed,
      ready: () => until(()=>ws.readyState===WebSocket.OPEN,'WebSocket handshake'),
      send: data => ws.send(JSON.stringify(data)),
      wait: op => until(()=>messages.find(m=>m.op===op),op),
      frames: () => messages.filter(m=>m.op==='frame'),
      end: () => until(()=>ws.readyState===WebSocket.CLOSED,'closed connection')
    };
  }

  async function join(seat) {
    const c=connect();
    await c.ready(); c.send(seat); await c.wait('joined'); return c;
  }
  async function pair(seats) {
    const left=await join(seats[0]),right=await join(seats[1]);
    await Promise.all([left.wait('paired'),right.wait('paired')]);
    return [left,right];
  }
  return {newRoom,connect,join,pair,roster};
}

test('paired seats exchange ordered frames only with their own opponent', async t=>{
  const f=await setup(t);
  const a=f.newRoom('ABCDEFGH'), b=f.newRoom('JKLMNPQR');
  const [a1,a2]=await f.pair(a),[b1,b2]=await f.pair(b);
  const packet=(seat,seq,data)=>({op:'frame',matchId:seat.matchId,seq,data});
  const snapshot=packet(a[0],20,{tick:151,pose:'guard'});
  const input=packet(a[1],4,{left:true});
  const other=packet(b[0],1,{tick:9});
  a1.send(snapshot);a2.send(input);b1.send(other);
  assert.deepEqual(await a2.wait('frame'),snapshot);
  assert.deepEqual(await a1.wait('frame'),input);
  assert.deepEqual(await b2.wait('frame'),other);
  a1.send(packet(a[0],19,{tick:140}));a1.send(snapshot);
  a1.send(packet(a[0],21,{tick:152}));
  await until(()=>a2.frames().some(m=>m.seq===21),'the newer host snapshot');
  assert.deepEqual(a2.frames().map(m=>m.seq),[20,21]);
  assert.deepEqual(b2.frames(),[other]);
  assert.deepEqual(b1.frames(),[]);
});

test('the relay rejects missing browser credentials, foreign origins and invalid room membership',async t=>{
  const f=await setup(t);
  const [seat]=f.newRoom('ABCDEFGH');
  for(const opts of [{cookie:''},{origin:'https://unrelated.invalid'}]){
    const c=f.connect(opts);
    await c.end();
    assert.equal(c.messages.some(m=>m.op==='joined'),false);
  }
  const invalid=f.connect();await invalid.ready();
  invalid.send({...seat,token:randomBytes(32).toString('base64url')});
  await invalid.end();
  assert.equal(invalid.messages.some(m=>m.op==='joined'),false);
  const oldMatch=f.connect();await oldMatch.ready();
  oldMatch.send({...seat,matchId:randomUUID()});await oldMatch.end();
  assert.equal(oldMatch.messages.some(m=>m.op==='joined'),false);
});

test('a kicked opponent loses the relay and the remaining player hears unpaired',async t=>{
  const f=await setup(t);
  const seats=f.newRoom('ABCDEFGH');
  const [a,b]=await f.pair(seats);
  f.roster.delete(seats[1].token);
  await Promise.all([b.end(),a.wait('unpaired')]);
  const again=f.connect();await again.ready();again.send(seats[1]);await again.end();
  assert.equal(again.messages.some(m=>m.op==='joined'),false);
});

test('replacing an authorized socket keeps its opponent paired',async t=>{
  const f=await setup(t), seats=f.newRoom('ABCDEFGH');
  const [host,oldGuest]=await f.pair(seats);
  const guest=await f.join(seats[1]);
  await Promise.all([guest.wait('paired'),oldGuest.end()]);
  assert.equal(oldGuest.messages.find(m=>m.op==='error')?.code,'REPLACED');
  assert.equal(host.messages.some(m=>m.op==='unpaired'),false);
  const input={op:'frame',matchId:seats[1].matchId,seq:1,data:{mask:4}};
  guest.send(input);assert.deepEqual(await host.wait('frame'),input);
});

test('live verification allows a silent browser seat to expire while its opponent remains',async t=>{
  let clock=0;
  const password='test-password';
  const service=createRoomService({clock:()=>clock,store:createMemoryStore(),env:{
    DF_PLAYER_PASSWORD:password,DF_ADMIN_PASSWORD:'test-admin'
  }});
  const checked=new Set();
  const f=await setup(t,{inspectMember:async auth=>{
    const state=await service.inspectMember(auth);
    if(clock===55000)checked.add(auth.token);
    return state;
  }});
  const host=await service({op:'create',name:'Host',clientId:randomUUID(),password});
  const {code}=host, guest=await service({op:'join',code,name:'Guest',clientId:randomUUID(),password});
  await service({op:'ready',code,token:host.token,ready:true,fighter:'hamel'});
  const {matchId}=await service({op:'ready',code,token:guest.token,ready:true,fighter:'shreya'});
  const sockets=await f.pair([host,guest].map(({token})=>({op:'join',code,token,matchId})));
  clock=55000;
  await service({op:'sync',code,token:host.token});
  await until(()=>checked.size===2,'relay verifying both sockets');
  clock=61000;
  await Promise.all(sockets.map(s=>s.end()));
  const lobby=await service({op:'sync',code,token:host.token});
  assert.equal(lobby.matchId,null);assert.equal(lobby.seats[1],null);
});

test('connection closes when the match changes or when a client never joins',async t=>{
  const f=await setup(t,{joinTimeoutMs:110});
  const seats=f.newRoom('ABCDEFGH');
  const client=await f.join(seats[0]);
  f.roster.get(seats[0].token).matchId=randomUUID();
  await client.end();
  const idle=f.connect();await idle.ready();await idle.end();
});

test('oversized packets close the sender without reaching the opponent',async t=>{
  const f=await setup(t);
  const seats=f.newRoom('ABCDEFGH');
  const [a,b]=await f.pair(seats);
  a.send({op:'frame',matchId:seats[0].matchId,seq:1,data:'x'.repeat(2*1024*1024)});
  await Promise.all([a.end(),b.wait('unpaired')]);
  assert.deepEqual(b.frames(),[]);
});
