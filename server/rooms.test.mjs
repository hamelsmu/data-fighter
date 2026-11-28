import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRoomService} from './rooms.mjs';
import {createMemoryStore} from './store.mjs';

const env={DF_PLAYER_PASSWORD:'test player password', DF_ADMIN_PASSWORD:'test admin password'};
function setup() {
  let now=100_000;
  const clock=()=>now;
  const store=createMemoryStore(clock);
  const instances=[0,1].map(()=>createRoomService({env,store,clock}));
  let count=0;
  return {
    send:(body,options)=>instances[(count++)%2](body,options),
    tick:ms=>{now+=ms;},instances,store
  };
}
const create=(admin=false)=>({op:'create',clientId:randomUUID(),password:admin?env.DF_ADMIN_PASSWORD:env.DF_PLAYER_PASSWORD,name:'Hamel'});
const join=(code,admin=false)=>({...create(admin),op:'join',name:'Guest',code});
const act=(member,op,extra={})=>({op,code:member.code,token:member.token,...extra});
const rejected=(request,code)=>assert.rejects(request,e=>e.code===code);

async function openMatch(send) {
  const a=await send(create(true)), b=await send(join(a.code));
  await Promise.all([send(act(a,'ready',{ready:true,fighter:'hamel'})),send(act(b,'ready',{ready:true,fighter:'shreya'}))]);
  return {a,b,match:(await send(act(a,'sync'))).matchId};
}
test('credentials establish separate server-issued roles and keep private material out of public membership', async()=>{
  const {send}=setup();
  await rejected(send({...create(),password:'incorrect'}),'BAD_PASSWORD');
  await rejected(send({...create(),password:'incorrect',session:{role:'admin'}}),'BAD_PASSWORD');
  const a=await send({...create(),admin:true,role:'admin'});
  assert.equal(a.admin,false);
  assert.equal(a.seats[0].admin,false);
  const b=await send({...join(a.code),password:''},{session:{role:'admin'}});
  assert.equal(b.admin,true); assert.equal(b.side,1);
  const state=await send(act(a,'sync'));
  assert.deepEqual(Object.keys(state.seats[1]).sort(),['admin','fighter','name','ready']);
  assert.ok(!JSON.stringify(state).includes(b.token));
  await rejected(send(act(a,'kick',{peerId:state.peerId})),'FORBIDDEN');
  await rejected(send(act(a,'sync',{token:randomUUID()+randomUUID()})),'EXPIRED');
});
test('duplicate create and join retries are idempotent, including races across workers',async()=>{
  const {send}=setup(), start=create();
  const [a,dup]=await Promise.all([send(start),send(start)]);
  assert.equal(a.token,dup.token);assert.equal(a.code,dup.code);
  const next=join(a.code);
  const [b,c]=await Promise.all([send(next),send(next)]);
  assert.equal(b.token,c.token); assert.equal(c.side,1);
});
test('independent simultaneous joins cannot claim the same last seat',async()=>{
  const {send}=setup(),a=await send(create());
  const results=await Promise.allSettled(Array.from({length:8},()=>send(join(a.code))));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.ok(results.filter(r=>r.status==='rejected').every(r=>r.reason.code==='FULL'));
});
test('two ready seats start one match; role-scoped signaling and monotonically numbered relay state',async()=>{
  const {send}=setup(),{a,b,match}=await openMatch(send);
  assert.ok(match);
  const first=await send(act(a,'sync')),other=await send(act(b,'sync'));
  assert.equal(other.seed,first.seed); assert.equal(first.matchId,match);
  assert.deepEqual(first.seats.map(p=>p.fighter),['hamel','shreya']);
  await send(act(a,'signal',{matchId:match,kind:'offer',sdp:'session-description-offer'}));
  await rejected(send(act(b,'signal',{matchId:match,kind:'offer',sdp:'not-an-answer'})),'BAD_SIGNAL');
  await send(act(b,'signal',{matchId:match,kind:'answer',sdp:'session-description-answer'}));
  assert.equal((await send(act(a,'sync'))).answer,'session-description-answer');
  await Promise.all([5,4,8,1,6].map(seq=>send(act(b,'relay',{matchId:match,seq,data:{inputs:[seq]}}))));
  const host=await send(act(a,'relay',{matchId:match,seq:10,data:{tick:123}}));
  assert.deepEqual(host.input,{seq:8,data:{inputs:[8]}});
  assert.equal(host.snapshot,null);
  const guest=await send(act(b,'sync'));assert.equal(guest.snapshot.data.tick,123);
  await send(act(b,'ready',{ready:false,matchId:match}));
  await rejected(send(act(b,'relay',{matchId:match,seq:99,data:[]})),'STALE_MATCH');
  await Promise.all([a,b].map(m=>send(act(m,'ready',{ready:true}))));
  const rematch=await send(act(a,'sync'));
  assert.notEqual(rematch.matchId,match);assert.ok(rematch.revision>first.revision);
  assert.equal(rematch.input,null); assert.equal(rematch.answer,null);
});
test('admin kick binds to the current opponent and releases that seat; old login and stale relay are revoked',async()=>{
  const {send}=setup(), a=await send(create(true)),params=join(a.code),session={role:'player',browserId:'signed browser A'};
  const b=await send(params,{session}), before=await send(act(a,'sync'));
  await rejected(send(act(a,'kick',{peerId:'someone else'})),'STALE_PEER');
  const after=await send(act(a,'kick',{peerId:before.peerId}));
  assert.equal(after.seats[1],null);assert.equal(after.matchId,null);
  await rejected(send(act(b,'sync')),'KICKED');
  await rejected(send({...params,clientId:randomUUID()},{session}),'KICKED');
  const c=await send(join(a.code));
  assert.equal(c.side,1);
  await rejected(send(act(a,'kick',{peerId:before.peerId})),'STALE_PEER');
});
test('leaving a match resets the room, promotes the guest, and invalidates departed tokens on re-entry',async()=>{
  const {send}=setup(),start=create(),a=await send(start),b=await send(join(a.code));
  await Promise.all([a,b].map(m=>send(act(m,'ready',{ready:true}))));
  assert.deepEqual(await send(act(a,'leave')),{left:true});
  const stay=await send(act(b,'sync'));
  assert.equal(stay.side,0);assert.equal(stay.matchId,null);assert.deepEqual(stay.seats.map(p=>p?.ready),[false,undefined]);
  const returning=await send({...start,op:'join',code:a.code});assert.notEqual(returning.token,a.token);
  assert.deepEqual(await send(act(a,'leave')),{left:true});
  assert.equal((await send(act(returning,'sync'))).side,1);
});
test('expired seats are released after the lease even if the browser disappears',async()=>{
  const {send,tick}=setup(),a=await send(create()),b=await send(join(a.code));
  tick(35_000); await send(act(b,'sync'));tick(28_000);
  const state=await send(act(b,'sync'));assert.equal(state.side,0);assert.equal(state.peerId,null);
  await rejected(send(act(a,'sync')),'EXPIRED');
  tick(65_000);await rejected(send(join(b.code)),'NOT_FOUND');
});
test('relay verification observes match membership without renewing an idle seat',async()=>{
  const {send,instances,store,tick}=setup();
  const {a,b,match}=await openMatch(send);
  const verify = instances[1].inspectMember;
  const key = 'room:'+a.code;
  const started = await store.get(key);
  const peerId = (await send(act(a,'sync'))).peerId;
  tick(20_000);
  assert.deepEqual(await verify(a),{side:0,peerId,matchId:match});
  assert.equal((await store.get(key)).version,started.version);

  // The guest's browser keeps polling. The host's open WebSocket is idle.
  await send(act(b,'sync'));
  tick(20_000);
  await verify(a);
  await send(act(b,'sync'));
  const beforeExpiry = await store.get(key);
  tick(20_000);
  await rejected(verify(a),'EXPIRED');
  assert.deepEqual(await verify(b),{side:0,peerId:null,matchId:null});
  assert.equal((await store.get(key)).version,beforeExpiry.version);
  assert.equal((await send(act(b,'sync'))).side,0);
});
test('duplicate kick from a promoted admin cannot remove the replacement guest',async()=>{
  const {send}=setup(),a=await send(create()),b=await send(join(a.code,true));
  const before=await send(act(b,'sync')),after=await send(act(b,'kick',{peerId:before.peerId}));
  assert.equal(after.side,0);assert.equal(after.admin,true);
  await send(join(a.code));
  await rejected(send(act(b,'kick',{peerId:before.peerId})),'STALE_PEER');
});
test('room credentials must be configured and data payload limits enforced',async()=>{
  const {send,store}=setup();
  await rejected(createRoomService({store,env:{}})(create()),'NOT_CONFIGURED');
  await rejected(createRoomService({store,env:{...env,DF_ADMIN_PASSWORD:env.DF_PLAYER_PASSWORD}})(create()),'NOT_CONFIGURED');
  const {a,match}=await openMatch(send);
  await rejected(send(act(a,'relay',{matchId:match,seq:8,data:{text:'x'.repeat(200_000)}})),'TOO_LARGE');
  await rejected(send(act(a,'ready',{ready:true,fighter:'ghost'})),'BAD_FIGHTER');
  await rejected(send(act(a,'signal',{kind:'offer',sdp:'x'.repeat(33_000),matchId:match})),'BAD_SIGNAL');
});

test('a signed player must supply the separate admin password to claim an admin seat, with throttling',async()=>{
  const {send}=setup(), options={session:{role:'player'},ip:'local:upgrade'};
  const a=await send({...create(),password:'',adminPassword:env.DF_ADMIN_PASSWORD},options);
  assert.equal(a.admin,true);
  await send(act(a,'leave'));
  await rejected(send({...create(),adminPassword:'incorrect'},options),'BAD_PASSWORD');
  for(let i=0;i<43;i++)await rejected(send({...create(),adminPassword:'incorrect'},options),'BAD_PASSWORD');
  await rejected(send({...create(),adminPassword:env.DF_ADMIN_PASSWORD},options),'RATE_LIMITED');
});

test('host sets a persistent room venue and an immutable match venue; the guest inherits host controls after a leave',async()=>{
  const {send}=setup(), host=await send(create()), guest=await send(join(host.code,true));
  assert.equal(host.venue,'auto');
  await rejected(send(act(guest,'venue',{venue:'aie'})),'FORBIDDEN');
  await rejected(send(act(host,'venue',{venue:'elsewhere'})),'BAD_VENUE');
  await send(act(host,'venue',{venue:'pydata'}));
  assert.equal((await send(act(guest,'sync'))).venue,'pydata');
  await send(act(host,'ready',{ready:true}));
  await rejected(send(act(host,'venue',{venue:'council'})),'VENUE_LOCKED');
  const started=await send(act(guest,'ready',{ready:true}));
  assert.equal(started.matchVenue,'pydata');
  assert.equal((await send(act(host,'sync'))).matchVenue,'pydata');
  await send(act(guest,'ready',{ready:false,matchId:started.matchId}));
  assert.equal((await send(act(host,'sync'))).matchVenue,null);
  await send(act(host,'leave'));
  assert.equal((await send(act(guest,'venue',{venue:'council'}))).venue,'council');
});

test('records created before venue selection resolve an automatic venue for both players',async()=>{
  const {send,store}=setup(),{a,b}=await openMatch(send);
  const key='room:'+a.code, record=await store.get(key), legacy=JSON.parse(record.value);
  delete legacy.venue;delete legacy.matchVenue;
  assert.equal(await store.cas(key,record.version,JSON.stringify(legacy),14400),true);
  const [first,second]=await Promise.all([a,b].map(m=>send(act(m,'sync'))));
  assert.equal(first.venue,'auto');
  assert.ok(['jupyter','pydata','aie','council'].includes(first.matchVenue));
  assert.equal(first.matchVenue,second.matchVenue);
});

test('rematch votes preserve the result until both seats agree, then reset the match exactly once', async()=>{
  const {send}=setup(), {a,b,match}=await openMatch(send);
  const vote=(seat,matchId)=>send(act(seat,'rematch',{matchId}));
  const result={phase:'matchOver',wins:[2,1],winner:0};
  const hostRelay=act(a,'relay',{matchId:match,seq:10,data:result});
  const offer=act(a,'signal',{matchId:match,kind:'offer',sdp:'first offer'});
  await send(offer);
  await send(act(b,'signal',{matchId:match,kind:'answer',sdp:'first answer'}));
  await send(act(b,'relay',{matchId:match,seq:5,data:{light:true}}));
  const original=await send(hostRelay);
  await rejected(vote(a,undefined),'STALE_MATCH');
  const [voted,repeat]=await Promise.all([vote(b,match),vote(b,match)]);
  assert.deepEqual(voted.rematchVotes,[false,true]);
  assert.deepEqual(repeat,voted);
  assert.equal(voted.matchId,match);
  assert.deepEqual(voted.snapshot.data,result);
  assert.equal(voted.answer,'first answer');
  const waiting=await send(act(a,'sync'));
  assert.deepEqual(waiting.rematchVotes,voted.rematchVotes);
  assert.deepEqual(waiting.input.data,{light:true});

  const [next,retry]=await Promise.all([vote(a,match),vote(a,match)]);
  assert.deepEqual(retry,next);
  assert.notEqual(next.matchId,original.matchId);
  assert.notEqual(next.seed,original.seed);
  assert.equal(original.venue,'auto');
  assert.equal(next.matchVenue,original.matchVenue);
  assert.deepEqual(next.seats,original.seats);
  assert.deepEqual(next.rematchVotes,[false,false]);
  const guest=await send(act(b,'sync'));
  assert.equal(guest.matchId,next.matchId);
  assert.equal(guest.seed,next.seed);
  for(const field of ['offer','answer','input','snapshot']){
    assert.equal(next[field],null);
    assert.equal(guest[field],null);
  }
  await rejected(send(offer),'STALE_MATCH');
  await rejected(send(hostRelay),'STALE_MATCH');
  assert.deepEqual(await vote(b,match),guest);

  // Both seats (and their retries) arrive together on different service instances.
  const simultaneous=await Promise.all([a,b,b,a].map(seat=>vote(seat,next.matchId)));
  const current=await send(act(a,'sync'));
  assert.notEqual(current.matchId,next.matchId);
  assert.deepEqual(new Set(simultaneous.map(state=>state.matchId)),new Set([next.matchId,current.matchId]));
  assert.deepEqual(current.rematchVotes,[false,false]);
  await rejected(vote(a,match),'STALE_MATCH');
});

for(const exit of ['return to lobby','kick','leave','expiry']){
  test('rematch votes clear on '+exit,async()=>{
    const {send,tick}=setup(), {a,b,match}=await openMatch(send);
    const voted=await send(act(b,'rematch',{matchId:match}));
    assert.deepEqual(voted.rematchVotes,[false,true]);
    if(exit==='return to lobby') await send(act(b,'ready',{ready:false,matchId:match}));
    if(exit==='kick') await send(act(a,'kick',{peerId:(await send(act(a,'sync'))).peerId}));
    if(exit==='leave') await send(act(b,'leave'));
    if(exit==='expiry'){tick(30_000);await send(act(a,'sync'));tick(30_000);}
    const lobby=await send(act(a,'sync'));
    assert.equal(lobby.matchId,null);
    assert.deepEqual(lobby.rematchVotes,[false,false]);
    await rejected(send(act(a,'rematch',{matchId:match})),'STALE_MATCH');
  });
}

test('rooms persisted before rematch voting accept votes from both seats',async()=>{
  const {send,store}=setup(), {a,b,match}=await openMatch(send);
  const key='room:'+a.code, previous=await store.get(key), room=JSON.parse(previous.value);
  delete room.rematchVoter;
  delete room.rematchOf;
  assert.equal(await store.cas(key,previous.version,JSON.stringify(room),14400),true);
  assert.deepEqual((await send(act(a,'sync'))).rematchVotes,[false,false]);
  assert.deepEqual((await send(act(a,'rematch',{matchId:match}))).rematchVotes,[true,false]);
  assert.notEqual((await send(act(b,'rematch',{matchId:match}))).matchId,match);
});

test('a lobby change-fighter request racing the opponent’s Ready cannot reset the new fight',async()=>{
  const {send,store}=setup(), a=await send(create()), b=await send(join(a.code));
  await send(act(a,'ready',{ready:true}));
  const selecting=Promise.withResolvers(), release=Promise.withResolvers();
  const cas=store.cas;
  store.cas=async (...args)=>{
    store.cas=cas;
    selecting.resolve();
    await release.promise;
    return cas(...args);
  };
  const unready=send(act(a,'ready',{ready:false}));
  await selecting.promise;
  const started=await send(act(b,'ready',{ready:true}));
  release.resolve();
  await rejected(unready,'STALE_MATCH');
  assert.equal((await send(act(a,'sync'))).matchId,started.matchId);
});

test('a result’s return-to-room request cannot end a runback or undo a subsequent lobby Ready',async()=>{
  const {send}=setup(), {a,b,match}=await openMatch(send);
  const oldReturn=act(a,'ready',{matchId:match,ready:false});
  await send(act(a,'rematch',{matchId:match}));
  const runback=await send(act(b,'rematch',{matchId:match}));
  await rejected(send(oldReturn),'STALE_MATCH');
  assert.equal((await send(act(a,'sync'))).matchId,runback.matchId);
  const currentReturn=act(a,'ready',{matchId:runback.matchId,ready:false});
  await send(currentReturn);
  const readyAgain=await send(act(a,'ready',{ready:true}));
  const retry=await send(currentReturn);
  assert.deepEqual(retry,readyAgain);
  assert.equal(retry.seats[0].ready,true);
});
