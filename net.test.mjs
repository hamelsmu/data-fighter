import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOnlineClient} from './net.mjs';
import {createRoomService} from './server/rooms.mjs';
import {createMemoryStore} from './server/store.mjs';

const waitFor = async (check, timeout=4000) => {
  const end=Date.now()+timeout;
  while(!check()){if(Date.now()>end)assert.fail('Timed out waiting for room change');await new Promise(r=>setTimeout(r,12));}
};
const credentials={DF_PLAYER_PASSWORD:'test-shared',DF_ADMIN_PASSWORD:'test-admin'};
function harness(afterResponse){
  const store=createMemoryStore();
  const bodies=[];
  const service=createRoomService({store,env:credentials});
  function client(callbacks,{loadFighters=true}={}){
    const net=createOnlineClient({
      PeerConnection:null, ...callbacks,
      onStart:state=>{
        if(loadFighters)net.fightersReady(state.matchId);
        callbacks?.onStart?.(state);
      },
      fetcher:async(_,request)=>{
        const body=JSON.parse(request.body);
        bodies.push(body);
        try{
          const result=await service(body);
          await afterResponse?.(body,result);
          return Response.json(result);
        }
        catch(e){return Response.json({error:e.message,code:e.code},{status:e.status||500});}
      }
    });
    return net;
  }
  return {client,bodies};
}
const frame=tick=>({tick,phase:'fight',fighters:[{id:'hamel',x:350,y:605},{id:'shreya',x:820,y:605}]});
test('pressing taunt alongside movement preserves the walk when the host uses the older input format',async()=>{
  const h=harness((_body,result)=>{if(result.snapshot)delete result.snapshot.data.inputMask;});
  const host=h.client({}),frames=[],guest=h.client({onSnapshot:f=>frames.push(f.tick)});
  try {
    const login={name:'Player',password:credentials.DF_PLAYER_PASSWORD};
    const {code}=await host.create(login);
    await guest.join({...login,code});
    await Promise.all([host.ready('hamel'),guest.ready('shreya')]);
    await waitFor(()=>host.room.matchId && guest.room.matchId);
    host.sendSnapshot(frame(1));
    await waitFor(()=>frames.includes(1));
    guest.sendInput({right:true,taunt:true});
    await waitFor(()=>host.getRemoteInput().right);
    assert.equal(host.getRemoteInput().taunt,false);
  } finally {await Promise.allSettled([host.leave(),guest.leave()]);}
});
test('a super tap survives relay polling and old hosts still accept other buttons',async()=>{
  for(const supportsSuper of [true,false]){
    const h=harness((_body,result)=>{
      if(!supportsSuper && result.snapshot)result.snapshot.data.inputMask=2047;
    });
    const host=h.client({}),seen=[],guest=h.client({onSnapshot:f=>seen.push(f.tick)});
    try{
      const login={name:'Player',password:credentials.DF_PLAYER_PASSWORD};
      const {code}=await host.create(login);
      await guest.join({...login,code});
      await Promise.all([host.ready('hamel'),guest.ready('shreya')]);
      await waitFor(()=>host.room.matchId && guest.room.matchId);
      host.sendSnapshot(frame(1));
      await waitFor(()=>seen.includes(1));
      guest.sendInput({taunt:true,super:true});guest.sendInput({});
      let first;
      await waitFor(()=>{first=host.getRemoteInput();return first.taunt;});
      assert.equal(first.super,supportsSuper);
      assert.equal(host.getRemoteInput().super,false);
    }finally{await Promise.allSettled([host.leave(),guest.leave()]);}
  }
});
test('a guest loading art can still receive a final result from a host that started early',async()=>{
  const h=harness(),seen=[];
  const host=h.client({}), guest=h.client({onSnapshot:f=>seen.push(f.tick)},{loadFighters:false});
  try{
    const login={password:credentials.DF_PLAYER_PASSWORD};
    const {code}=await host.create({...login,name:'Host'});
    await guest.join({...login,code,name:'Guest'});
    await Promise.all([host.ready('hamel'),guest.ready('shreya')]);
    await waitFor(()=>host.room.matchId && guest.room.matchId);
    host.sendSnapshot(frame(1));
    await waitFor(()=>h.bodies.some(p=>p.data?.frame?.tick===1));
    host.sendSnapshot({...frame(42),phase:'matchOver'},[{type:'matchEnd',side:1}]);
    await waitFor(()=>h.bodies.filter(p=>p.data?.frame?.tick===42).length>=2);
    assert.deepEqual(seen,[]);
    const initial=await guest.fightersReady(guest.room.matchId);
    assert.equal(initial.frame.tick,42);
    assert.equal(initial.events[0].type,'matchEnd');
  }finally{await Promise.allSettled([host.leave(),guest.leave()]);}
});
test('two real room sessions exchange input edges and final result over the fallback relay',async()=>{
  const h=harness(),recv=[],starts=[],events=[];
  const host=h.client({onStart:s=>starts.push(s)});
  const guest=h.client({onStart:s=>starts.push(s),onSnapshot:(f,e)=>{recv.push(f);events.push(...e);}});
  try{
    const room=await host.create({name:'One',password:credentials.DF_PLAYER_PASSWORD});
    await guest.join({code:room.code,name:'Two',password:credentials.DF_PLAYER_PASSWORD});
    await host.ready('hamel');await guest.ready('shreya');
    await waitFor(()=>starts.length===2);
    assert.equal(host.side,0);assert.equal(guest.side,1);assert.equal(host.transport,'relay');
    assert.deepEqual(starts[0].fighters,starts[1].fighters);
    guest.sendInput({s1:true});guest.sendInput({});guest.sendInput({s1:true,jump:true});guest.sendInput({});
    host.sendSnapshot(frame(1),[{type:'attack',side:0}]);
    await waitFor(()=>recv.some(s=>s.tick===1));
    await waitFor(()=>host.getRemoteInput().s1);
    assert.equal(host.getRemoteInput().s1,false);
    let next=host.getRemoteInput();assert.equal(next.s1,true);assert.equal(next.jump,true);
    assert.equal(host.getRemoteInput().s1,false);
    host.sendSnapshot({...frame(42),phase:'matchOver'},[{type:'matchEnd',side:1}]);
    await waitFor(()=>recv.some(s=>s.phase==='matchOver'));
    const result=h.bodies.find(p=>p.op==='relay' && p.data.frame?.phase==='matchOver');
    await waitFor(()=>h.bodies.slice(h.bodies.indexOf(result)+1).some(p=>p.op==='sync' && p.token===result.token));
    assert.deepEqual(events.map(e=>e.type),['attack','matchEnd']);
    assert.equal(recv.filter(f=>f.tick===42).length,1);
    await host.leave();
    await waitFor(()=>guest.side===0 && guest.room.phase==='lobby');
    assert.equal(guest.room.peerId,null);
    assert.equal(h.bodies.some(x=>x.op==='sync' && x.matchId),false);
  }finally{await Promise.allSettled([host.leave(),guest.leave()]);}
});
test('admin kick revokes guest while both are polling; ordinary guest cannot kick',async()=>{
  const h=harness(),closed=[];
  const host=h.client({}), guest=h.client({onClose:reason=>closed.push(reason)});
  try{
    const room=await host.create({name:'Admin',password:credentials.DF_ADMIN_PASSWORD});
    await guest.join({code:room.code,name:'Player',password:credentials.DF_PLAYER_PASSWORD});
    await waitFor(()=>host.room?.peerId);
    await assert.rejects(()=>guest.kick(),/admin/i);
    await assert.rejects(()=>host.kick('replaced-player'),/changed/i);
    await host.kick(host.room.peerId);
    await waitFor(()=>closed.length);
    assert.match(closed[0],/removed/);
    assert.equal(guest.transport,'offline');
    assert.equal(host.room.players[1],null);
  }finally{await Promise.allSettled([host.leave(),guest.leave()]);}
});

test('both seats must vote for a fresh match; delayed votes and callbacks stay with the old result',async()=>{
  let release;
  const delayed=new Promise(resolve=>{release=resolve;});
  const h=harness(async(body,state)=>{
    if(body.op==='rematch' && state.rematchVotes[0])await delayed;
  });
  const starts=[[],[]],views=[[],[]],frames=[],events=[];
  const [host,guest]=[0,1].map(side=>h.client({
    onStart:s=>starts[side].push(s),onRoom:r=>views[side].push(r),
    onSnapshot:(f,e)=>{frames.push(f.tick);events.push(...e.map(event=>event.type));}
  }));
  try{
    const room=await host.create({name:'Host',password:credentials.DF_PLAYER_PASSWORD});
    await guest.join({code:room.code,name:'Guest',password:credentials.DF_PLAYER_PASSWORD});
    await Promise.all([host.ready('hamel'),guest.ready('shreya')]);
    await waitFor(()=>starts.every(list=>list.length===1));
    const first=starts[0][0], firstId=first.matchId, peerId=host.room.peerId;
    guest.sendInput({guard:true});await waitFor(()=>host.getRemoteInput().guard);
    host.sendSnapshot({...frame(1000),phase:'matchOver'},[{type:'matchEnd'}]);
    await waitFor(()=>frames.includes(1000));

    const voting=Promise.all([host.requestRematch(firstId),host.requestRematch(firstId)]);
    await waitFor(()=>[host,guest].every(c=>c.room.rematchVotes[0]));
    await host.requestRematch(firstId);
    assert.equal(h.bodies.filter(body=>body.op==='rematch').length,1);
    assert.deepEqual(guest.room.rematchVotes,[true,false]);
    assert.equal(guest.room.matchId,firstId);
    assert.deepEqual(starts.map(list=>list.length),[1,1]);

    await guest.requestRematch(firstId);
    await waitFor(()=>starts.every(list=>list.length===2));
    release();await voting; // The first vote's stale HTTP response finally arrives.
    const second=starts[0][1];
    assert.notEqual(second.matchId,firstId);
    assert.deepEqual(starts[1][1],{...second,side:1});
    assert.equal(second.venue,first.venue);
    assert.deepEqual(second.fighters,first.fighters);
    assert.equal(host.room.peerId,peerId);
    assert.deepEqual(host.room.rematchVotes,[false,false]);
    assert.equal(host.getRemoteInput().guard,false);
    for(const updates of views)assert.equal(updates.filter(r=>r.matchId===firstId && r.rematchVotes[0]).length,1);
    await Promise.all([guest.requestRematch(firstId),host.returnToRoom(firstId)]);
    assert.equal(h.bodies.filter(body=>body.op==='rematch').length,2);
    assert.equal(host.room.matchId,second.matchId);

    host.sendSnapshot(frame(1),[{type:'roundStart'}]);
    guest.sendInput({light:true});
    await waitFor(()=>frames.includes(1) && host.getRemoteInput().light);
    assert.deepEqual(frames,[1000,1]);
    assert.deepEqual(events,['matchEnd','roundStart']);

    await guest.requestRematch(second.matchId);
    await waitFor(()=>host.room.rematchVotes[1]);
    await host.returnToRoom(second.matchId);
    await waitFor(()=>guest.room.phase==='lobby');
    assert.deepEqual(guest.room.rematchVotes,[false,false]);
    assert.deepEqual(starts.map(list=>list.length),[2,2]);
  }finally{release();await Promise.allSettled([host.leave(),guest.leave()]);}
});

test('paired WebSockets carry gameplay; an open but unpaired socket stays on the HTTP relay',async()=>{
  const h=harness(),frames=[],sockets=[];
  let terminalPackets=0,terminalAcked=false,hostHeartbeats=0,hostSocket;
  class TestSocket{
    constructor(url){
      this.url=url;this.readyState=0;this.bufferedAmount=0;sockets.push(this);
      queueMicrotask(()=>{this.readyState=1;this.onopen?.();});
    }
    send(raw){
      const p=JSON.parse(raw);
      if(p.op==='join'){this.join=p;this.emit({op:'joined',matchId:p.matchId});}
      if(p.op==='frame'){
        if(p.data.frame?.phase==='matchOver'){
          hostSocket=this;
          if(++terminalPackets===1)return; // Drop the host's only simulation-produced result.
        }
        if(p.data.mask!==undefined && p.data.ack>0)terminalAcked=true;
        sockets.find(x=>x!==this && x.readyState===1)?.emit(p);
      }
      if(p.op==='ping' && this===hostSocket)hostHeartbeats++;
      if(p.op==='ping')this.emit({op:'pong'});
    }
    emit(body){queueMicrotask(()=>this.onmessage?.({data:JSON.stringify(body)}));}
    close(){this.readyState=3;queueMicrotask(()=>this.onclose?.());}
  }
  const opts={Socket:TestSocket,socketUrl:'wss://fixture.invalid/api/live'};
  const host=h.client(opts), guest=h.client({...opts,onSnapshot:f=>frames.push(f.tick)});
  try{
    const r=await host.create({name:'Host',password:credentials.DF_ADMIN_PASSWORD});
    await guest.join({code:r.code,name:'Guest',password:credentials.DF_PLAYER_PASSWORD});
    await Promise.all([host.ready('hamel'),guest.ready('shreya')]);
    await waitFor(()=>sockets.length===2 && sockets.every(s=>s.join));
    assert.equal(host.transport,'relay');assert.equal(guest.transport,'relay');
    assert.ok(sockets.every(s=>s.url===opts.socketUrl && s.join.token));
    host.sendSnapshot(frame(4),[]);await waitFor(()=>frames.includes(4));
    const id=host.room.matchId;
    for(const s of sockets)s.emit({op:'paired',matchId:id});
    await waitFor(()=>host.transport==='socket' && guest.transport==='socket');
    guest.sendInput({s2:true});await waitFor(()=>host.getRemoteInput().s2);
    host.sendSnapshot({...frame(5),phase:'matchOver'},[{type:'matchEnd',side:0}]);
    await waitFor(()=>frames.includes(5) && terminalAcked);
    assert.ok(terminalPackets>=2);
    const sent=terminalPackets, heartbeats=hostHeartbeats;
    await waitFor(()=>hostHeartbeats>heartbeats);
    assert.equal(terminalPackets,sent,'a healthy heartbeat does not resend an acknowledged result');
    for(const s of sockets)s.emit({op:'unpaired',matchId:id});
    await waitFor(()=>host.transport==='relay' && guest.transport==='relay');
    host.sendSnapshot(frame(6),[]);await waitFor(()=>frames.includes(6));
    sockets[0].close();sockets[1].close();
    host.sendSnapshot(frame(7),[]);await waitFor(()=>frames.includes(7));
    assert.deepEqual(frames,[4,5,6,7]);
  }finally{await Promise.allSettled([host.leave(),guest.leave()]);}
});

test('HTTP relay preserves a walk held and released between polls for its original simulation duration',async()=>{
  const h=harness(),host=h.client({});let guestClock=5000;
  const guest=h.client({now:()=>guestClock});
  try{
    const r=await host.create({name:'Host',password:credentials.DF_PLAYER_PASSWORD});
    await guest.join({code:r.code,name:'Guest',password:credentials.DF_PLAYER_PASSWORD});
    await Promise.all([host.ready('hamel'),guest.ready('chris')]);
    await waitFor(()=>host.room.phase==='playing' && guest.room.phase==='playing');
    guest.sendInput({left:true});guestClock+=375;guest.sendInput({});
    await waitFor(()=>host.getRemoteInput().left);
    assert.ok(h.bodies.some(p=>p.op==='relay' && p.data.edges?.length===2 &&
      p.data.edges[1][2]-p.data.edges[0][2]===375),'the press and release traveled in a single relay packet');
    let walkFrames=1;
    while(host.getRemoteInput().left && walkFrames<100)walkFrames++;
    assert.equal(walkFrames,23);
    assert.equal(host.getRemoteInput().left,false);
  }finally{await Promise.allSettled([host.leave(),guest.leave()]);}
});

test('both player clients start on the venue selected in the host lobby',async()=>{
  const h=harness(), starts=[];
  const host=h.client({onStart:s=>starts.push(s)}), guest=h.client({onStart:s=>starts.push(s)});
  try{
    const room=await host.create({name:'Host',password:credentials.DF_PLAYER_PASSWORD});
    await guest.join({name:'Guest',code:room.code,password:credentials.DF_PLAYER_PASSWORD});
    await assert.rejects(()=>guest.setVenue('jupyter'),/host/i);
    await host.setVenue('council');
    await waitFor(()=>guest.room?.venue==='council');
    await host.ready('hamel');await guest.ready('shreya');
    await waitFor(()=>starts.length===2);
    assert.deepEqual(starts.map(s=>s.venue),['council','council']);
  }finally{await Promise.allSettled([guest.leave(),host.leave()]);}
});

test('leaving while a join is in flight releases the late seat and preserves the next room',async()=>{
  let resume,allocated;
  const pending=new Promise(resolve=>{resume=resolve;});
  const h=harness(async(body,result)=>{
    if(body.op==='join' && body.name==='Late guest'){allocated=result;await pending;}
  });
  const host=h.client({}),guest=h.client({}),replacement=h.client({});
  const login={password:credentials.DF_PLAYER_PASSWORD};
  try{
    const first=await host.create({...login,name:'Host'});
    const joining=guest.join({...login,name:'Late guest',code:first.code});
    await waitFor(()=>allocated);
    await guest.leave();
    const next=await guest.create({...login,name:'Next host'});
    resume();await joining;
    assert.equal(guest.room.code,next.code);
    const joined=await replacement.join({...login,name:'Replacement',code:first.code});
    assert.equal(joined.side,1);
    assert.ok(h.bodies.some(p=>p.op==='leave' && p.code===first.code && p.token===allocated.token));
  }finally{resume();await Promise.allSettled([host.leave(),guest.leave(),replacement.leave()]);}
});

test('an old room poll cannot block polling or update the new room after rejoining',async()=>{
  let first, resume, waiting=false;
  const pending=new Promise(resolve=>{resume=resolve;});
  const h=harness(async body=>{
    if(body.op==='sync' && body.code===first?.code){waiting=true;await pending;}
  });
  const player=h.client({}),login={name:'Player',password:credentials.DF_PLAYER_PASSWORD};
  try{
    first=await player.create(login);
    await waitFor(()=>waiting);
    await player.leave();
    const next=await player.create(login);
    await waitFor(()=>h.bodies.some(p=>p.op==='sync' && p.code===next.code));
    resume();await new Promise(resolve=>setTimeout(resolve,0));
    assert.equal(player.room.code,next.code);
  }finally{resume();await player.leave();}
});

test('a one-way direct channel falls back for both players and can recover',async()=>{
  let hostChannel,guestChannel,dropGuest=false,offset=0;
  function channel(guest){
    return {
      readyState:'connecting',bufferedAmount:0,
      send(raw){
        if(guest && dropGuest)return;
        const other=guest?hostChannel:guestChannel;
        if(other?.readyState==='open')queueMicrotask(()=>other.onmessage?.({data:raw}));
      },
      close(){this.readyState='closed';}
    };
  }
  class Peer{
    iceGatheringState='complete';
    createDataChannel(){return hostChannel=channel(false);}
    async createOffer(){return {type:'offer',sdp:'offer'};}
    async createAnswer(){return {type:'answer',sdp:'answer'};}
    async setLocalDescription(desc){this.localDescription=desc;}
    async setRemoteDescription(desc){
      if(desc.type==='offer'){
        guestChannel=channel(true);
        this.ondatachannel({channel:guestChannel});
      }else{
        for(const dc of [hostChannel,guestChannel])dc.readyState='open';
        for(const dc of [hostChannel,guestChannel])dc.onopen();
      }
    }
    close(){}
  }
  const h=harness(),frames=[];
  const opts={PeerConnection:Peer,Socket:null,now:()=>performance.now()+offset};
  const host=h.client(opts),guest=h.client({...opts,onSnapshot:f=>frames.push(f.tick)});
  try{
    const {code}=await host.create({name:'Host',password:credentials.DF_PLAYER_PASSWORD});
    await guest.join({code,name:'Guest',password:credentials.DF_PLAYER_PASSWORD});
    await Promise.all([host.ready('hamel'),guest.ready('shreya')]);
    await waitFor(()=>host.transport==='webrtc' && guest.transport==='webrtc');
    host.sendSnapshot(frame(3));await waitFor(()=>frames.includes(3));
    dropGuest=true;offset+=3000;
    await waitFor(()=>host.transport==='relay' && guest.transport==='relay');
    guest.sendInput({guard:true});await waitFor(()=>host.getRemoteInput().guard);
    host.sendSnapshot(frame(4));await waitFor(()=>frames.includes(4));
    dropGuest=false;
    await waitFor(()=>host.transport==='webrtc' && guest.transport==='webrtc');
    assert.deepEqual(frames,[3,4]);
  }finally{await Promise.allSettled([host.leave(),guest.leave()]);}
});

test('an available WebSocket is retried after five failed upgrades in one match',async()=>{
  let attempts=0,clock=0;
  class Socket{
    readyState=1;
    bufferedAmount=0;
    constructor(){
      attempts++;
      if(attempts<=5)throw new Error('Route temporarily unavailable');
      queueMicrotask(()=>this.onopen?.());
    }
    send(raw){
      const p=JSON.parse(raw);
      if(p.op==='join')queueMicrotask(()=>this.onmessage?.({data:JSON.stringify({op:'paired',matchId:p.matchId})}));
    }
    close(){this.readyState=3;}
  }
  const h=harness(),host=h.client({Socket,socketUrl:'wss://fixture.invalid/api/live',now:()=>clock}),guest=h.client({});
  try{
    const {code}=await host.create({name:'Host',password:credentials.DF_PLAYER_PASSWORD});
    await guest.join({code,name:'Guest',password:credentials.DF_PLAYER_PASSWORD});
    await Promise.all([host.ready('hamel'),guest.ready('shreya')]);
    for(let n=1;n<=5;n++){
      await waitFor(()=>attempts===n);clock+=31000;
    }
    await waitFor(()=>host.transport==='socket');
    assert.equal(attempts,6);
  }finally{await Promise.allSettled([host.leave(),guest.leave()]);}
});

test('send flight history until the guest acknowledges it and resend it after its view resets',async()=>{
  let reportedView=-1;
  const h=harness((_body,result)=>{if(result.input)result.input.data.view=reportedView;});
  const host=h.client({}),frames=[];
  const guest=h.client({onSnapshot:f=>frames.push(f)});
  const send=tick=>host.sendSnapshot({...frame(tick),motion:[5,10,15,20].filter(t=>t<=tick).map(t=>({tick:t}))});
  try{
    const login={name:'Player',password:credentials.DF_PLAYER_PASSWORD};
    const {code}=await host.create(login);
    await guest.join({...login,code});
    await Promise.all([host.ready('hamel'),guest.ready('shreya')]);
    await waitFor(()=>host.room.matchId && guest.room.matchId);
    for(const [tick,ack,guard,expected] of [[10,-1,true,[5,10]],[15,-1,false,[5,10,15]],[20,15,true,[20]],[21,-1,false,[5,10,15,20]]]){
      reportedView=ack;guest.sendInput({guard});
      await waitFor(()=>Boolean(host.getRemoteInput().guard)===guard);
      send(tick);
      await waitFor(()=>frames.some(f=>f.tick===tick));
      assert.deepEqual(frames.find(f=>f.tick===tick).motion.map(p=>p.tick),expected);
    }
  }finally{await Promise.allSettled([host.leave(),guest.leave()]);}
});
