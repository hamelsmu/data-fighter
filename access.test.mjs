import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {issueSession, readRoomSession, readSession, roleForPassword, safeReturn, sessionLifetime} from './server/access-session.mjs';
import {gate} from './server/access-page.mjs';
import {makeAccessHandler} from './api/access.mjs';
import room from './api/room.mjs';
import {clientIP, sameRequestHost} from './server/access-http.mjs';

const env = {DF_PLAYER_PASSWORD:'unit-test-player',DF_ADMIN_PASSWORD:'unit-test-admin',DF_ROOM_STORE:'memory'};
const first = s => s.split(';')[0];

test('session role matches its credential and rejects changed, expired and rotated signatures', async()=>{
  assert.equal(await roleForPassword(env.DF_PLAYER_PASSWORD,env),'player');
  assert.equal(await roleForPassword(env.DF_ADMIN_PASSWORD,env),'admin');
  assert.equal(await roleForPassword('wrong',env),null);
  assert.equal(await roleForPassword('',{}),null);
  assert.equal(await roleForPassword('same',{DF_PLAYER_PASSWORD:'same',DF_ADMIN_PASSWORD:'same'}),null);
  const now=1730000000000, issued=await issueSession('player',env,now), cookie=first(issued);
  assert.match(issued,/Path=\/; HttpOnly; Secure; SameSite=Lax;/);
  assert.deepEqual(await readSession('other=1; '+cookie,env,now),{role:'player'});
  assert.deepEqual(await readRoomSession('other=1; '+cookie+'; analytics=2',env,now),{
    role:'player', browserId:cookie
  });
  assert.equal(await readSession(cookie.replace('.player.','.admin.'),env,now),null);
  assert.equal(await readSession(cookie,env,now+sessionLifetime*1000),null);
  assert.equal(await readSession(cookie,{...env,DF_PLAYER_PASSWORD:'rotated'},now),null);
  assert.equal(await readSession(cookie+'; '+cookie,env,now),null);
});

test('the invitation path survives a login and only known same-origin game destinations are accepted',()=>{
  for(const unsafe of ['//other.invalid','/\\other.invalid','https://other.invalid','/api/access','/<script>','/%2f%2fother.invalid','/?room=%22%3e','/?password=leak'])assert.equal(safeReturn(unsafe),'/');
  assert.equal(safeReturn('/?room=ABCD2'), '/?room=ABCD2');
  assert.equal(safeReturn('/?online=1'), '/?online=1');
  assert.equal(safeReturn('/source-break.mp4?ref=chat'), '/source-break.mp4');
  assert.equal(safeReturn('/show-me-the-prompt.mp4'), '/show-me-the-prompt.mp4');
  assert.equal(safeReturn('/taunts.mp4'), '/taunts.mp4');
  assert.equal(safeReturn('/full-demo.mp4'), '/full-demo.mp4');
  assert.equal(safeReturn('/other.mp4'), '/');
  assert.equal(safeReturn('/?room=ABCD2&other=1'), '/?room=ABCD2');
});

test('unauthenticated game pages, assets and room APIs return uncached login responses',async()=>{
  for(const path of ['/index.html','/app.mjs','/poster.webp','/Play%20Data%20Fighter.html','/api/room']){
    const response=await gate(new Request('https://example.com'+path),env,readSession);
    assert.equal(response.status,401);
    assert.match(response.headers.get('cache-control'),/no-store/);
    assert.equal(response.headers.get('cdn-cache-control'),'no-store');
  }
  const invite=await gate(new Request('https://example.com/?room=ABC123'),env,readSession);
  assert.match(await invite.text(),/name="returnTo" value="\/\?room=ABC123"/);
  assert.equal(await gate(new Request('https://example.com/api/access'),env,readSession),null);
  const cookie=first(await issueSession('player',env));
  assert.equal(await gate(new Request('https://example.com/app.mjs',{headers:{cookie}}),env,readSession),null);
});

function request(method,body,url='/api/access',extra={}) {
  return {method,body,url,headers:{host:'example.com','content-type':'application/json',...extra},socket:{remoteAddress:'127.0.0.1'}};
}
function mockRes(){
  const obj={statusCode:0,headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v;},writeHead(n,headers){this.statusCode=n;Object.entries(headers).forEach(([k,v])=>this.setHeader(k,v));return this;},end(v){this.body=v;return this;}};
  return obj;
}

function streamedRequest(text, type, split) {
  const bytes = Buffer.from(text);
  return Object.assign(Readable.from([bytes.subarray(0,split),bytes.subarray(split)]),
    request('POST',undefined,'/api/access',{'content-type':type}));
}

test('the access endpoint accepts streamed JSON and form submissions from the local server', async()=>{
  const local = {...env,DF_PLAYER_PASSWORD:'café'};
  const handler = makeAccessHandler({env:local});
  const json = JSON.stringify({password:local.DF_PLAYER_PASSWORD});
  const form = new URLSearchParams({password:local.DF_PLAYER_PASSWORD, returnTo:'/?room=ABCDE222'}).toString();
  const res = mockRes();
  // Transport chunks can split a UTF-8 character or a URL-encoded field.
  await handler(streamedRequest(json,'application/json',Buffer.from(json).indexOf(0xc3)+1),res);
  assert.equal(res.statusCode,200);
  assert.deepEqual(JSON.parse(res.body),{authenticated:true,admin:false});
  const redirected = mockRes();
  await handler(streamedRequest(form,'application/x-www-form-urlencoded',form.indexOf('%')+2),redirected);
  assert.equal(redirected.statusCode,303);
  assert.equal(redirected.headers.location,'/?room=ABCDE222');
});

test('each endpoint keeps its own body limit and error codes', async()=>{
  const access = makeAccessHandler({env});
  const login = mockRes();
  await access(streamedRequest(' '.repeat(4096)+'{}','application/json',4096),login);
  assert.equal(login.statusCode,400);
  const tooLarge = mockRes();
  await room(streamedRequest(' '.repeat(210*1024)+'{}','application/json',210*1024),tooLarge);
  assert.equal(tooLarge.statusCode,413);
  assert.equal(JSON.parse(tooLarge.body).code,'TOO_LARGE');
  const malformed = mockRes();
  await room(request('POST',Buffer.from('{')),malformed);
  assert.equal(malformed.statusCode,400);
  assert.equal(JSON.parse(malformed.body).code,'BAD_REQUEST');
});

test('host checks and quota addresses use the local peer or Vercel edge',()=>{
  const req = request('POST',{},'/api/access',{
    origin:'https://example.com','x-vercel-forwarded-for':'192.0.2.10, 192.0.2.11','x-real-ip':'192.0.2.20'
  });
  assert.equal(sameRequestHost(req),true);
  delete req.headers.origin;
  assert.equal(sameRequestHost(req),false);
  assert.equal(clientIP(req,{}),'127.0.0.1');
  assert.equal(clientIP(req,{VERCEL:'1'}),'192.0.2.10');
  delete req.headers['x-vercel-forwarded-for'];
  assert.equal(clientIP(req,{VERCEL:'1'}),'192.0.2.20');
});

test('password POST permits players or admins, protects against cross-origin requests and returns to invite',async()=>{
  const handler=makeAccessHandler({env});
  let res=mockRes();
  await handler(request('POST',{password:'nope'}),res);
  assert.equal(res.statusCode,401);assert.equal(res.headers['set-cookie'],undefined);
  res=mockRes();await handler(request('POST',{password:env.DF_ADMIN_PASSWORD},'/api/access',{origin:'https://other.invalid'}),res);assert.equal(res.statusCode,403);
  res=mockRes();await handler(request('POST',{password:env.DF_ADMIN_PASSWORD,returnTo:'/?room=ZZZZZ'},'/api/access',{'content-type':'application/x-www-form-urlencoded'}),res);
  assert.equal(res.statusCode,303);assert.equal(res.headers.location,'/?room=ZZZZZ');
  const cookie=first(res.headers['set-cookie']);
  res=mockRes();await handler(request('GET',null,'/api/access',{cookie}),res);assert.deepEqual(JSON.parse(res.body),{authenticated:true,admin:true});
  res=mockRes();await handler(request('POST',{action:'logout'}),res);assert.match(res.headers['set-cookie'],/Max-Age=0/);
  res=mockRes();await handler(request('GET',null),res);assert.deepEqual(JSON.parse(res.body),{authenticated:false,admin:false});
});

test('players sharing one network can all sign in, and failures still lock that network across handlers',async()=>{
  const {createMemoryStore}=await import('./server/store.mjs');
  let now=0;
  const shared=createMemoryStore(()=>now);
  const handlers=[makeAccessHandler({env,getStore:()=>shared}),makeAccessHandler({env,getStore:()=>shared})];
  async function login(i,password) {
    const res=mockRes();
    await handlers[i%2](request('POST',{password}),res);
    return res;
  }
  const group=await Promise.all(Array.from({length:40},(_,i)=>login(i,env.DF_PLAYER_PASSWORD)));
  assert.ok(group.every(res=>res.statusCode===200));
  assert.equal(new Set(group.map(res=>res.headers['set-cookie'])).size,group.length);
  for(let i=0;i<25;i++) assert.equal((await login(i,'wrong')).statusCode,401);
  for(const password of ['wrong',env.DF_PLAYER_PASSWORD]) {
    const res=await login(0,password);
    assert.equal(res.statusCode,429);
    assert.equal(res.headers['set-cookie'],undefined);
  }
  now+=300_000;
  assert.equal((await login(1,env.DF_PLAYER_PASSWORD)).statusCode,200);
});

test('a service error never grants a session',async()=>{
  const res=mockRes();
  await makeAccessHandler({env,getStore:()=>{throw Error('down');}})(request('POST',{password:env.DF_ADMIN_PASSWORD}),res);
  assert.equal(res.statusCode,503);assert.equal(res.headers['set-cookie'],undefined);
});
