import {fighterById} from './roster.mjs';
import {resolveVenue} from './venues.mjs';

// The host advances the match. All transports send the same numbered inputs,
// snapshots and events, so switching between WebRTC, WebSocket and HTTP
// never restarts a round.
const ACTIONS = ['left','right','jump','crouch','light','heavy','guard','s1','s2','s3','taunt','super'];
const maxInputMask=(1<<ACTIONS.length)-1;
const legacyInputMask=(1<<ACTIONS.indexOf('taunt'))-1;
const LOST = new Set(['KICKED','EXPIRED','NOT_FOUND','ROOM_GONE','BAD_TOKEN','INVALID_TOKEN','UNAUTHORIZED']);
const noop = () => {};
const validSeq = n => Number.isSafeInteger(n) && n >= 0;
const maskOf = input => ACTIONS.reduce((v,k,i)=>v|(input?.[k] ? 1<<i : 0),0);
const actionsOf = mask => Object.fromEntries(ACTIONS.map((k,i)=>[k,Boolean(mask & (1<<i))]));
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));

export function createOnlineClient({
  onRoom=noop, onStart=noop, onSnapshot=noop, onClose=noop, onStatus=noop, onInputReset=noop,
  endpoint='/api/room', fetcher=globalThis.fetch?.bind(globalThis),
  PeerConnection=globalThis.RTCPeerConnection, Socket=globalThis.WebSocket,
  socketUrl, now=()=>performance.now(),
  iceServers=[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun.cloudflare.com:3478'}]
}={}) {
  let room=null, token='', status='', generation=0, sessionAttempt='';
  let requestNumber=0, latestResponse=0, revision=-1, lastRoomKey='';
  let timer=null, peer=null, channel=null, match=null, direct=false;
  let applyingOffer=false, applyingAnswer=false, peerHeartbeat=null, lastNetwork=0;
  let retryDelay=0, entering=false, needsSync=false;
  let signalVersion=0;
  const statusText = value => {if(status!==value){status=value;onStatus(value);}};
  const ownsMatch = active => Boolean(active && active===match);
  let socket=null, paired=false, socketBackoff=2500, nextSocketAt=0, socketStarted=0, socketActivity=0;
  const fast = () => direct || paired;
  const connectionLabel = () => direct?'Direct connection':paired?'Connected through live relay':'Connected through room relay';

  function stopSocket() {
    const old=socket;socket=null;paired=false;
    if(old){
      old.onopen=old.onclose=old.onmessage=old.onerror=null;
      try{old.close();}catch{}
    }
  }
  function retrySocketLater() {
    nextSocketAt=now()+socketBackoff;
    socketBackoff=Math.min(30000,socketBackoff*2);
  }
  function loseSocket() {
    if(!socket)return;
    stopSocket();retrySocketLater();
    if(match){statusText(connectionLabel());schedule(0);}
  }
  function startSocket() {
    const m=match;
    if(!m||!Socket||direct||socket||now()<nextSocketAt)return;
    const base=globalThis.location;
    if(!socketUrl && (!base || !/^https?:$/.test(base.protocol)))return;
    // Pass room credentials only in the authenticated first frame, never the URL.
    let ws;
    try{
      const url=socketUrl || new URL('/api/live',base.href).href.replace(/^http/,'ws');
      ws=new Socket(url);
    }catch{retrySocketLater();return;}
    socket=ws;socketActivity=socketStarted=now();
    const current=()=>socket===ws && ownsMatch(m);
    ws.onopen=()=>{
      if(!current())return;
      try{ws.send(JSON.stringify({op:'join',matchId:m.id,code:room.code,token}));}catch{loseSocket();}
    };
    ws.onmessage=e=>{
      if(!current() || typeof e.data!=='string'||e.data.length>210*1024)return;
      let packet;try{packet=JSON.parse(e.data);}catch{return;}
      if(packet.op==='pong'){socketActivity=now();return;}
      if(packet.op==='error'){loseSocket();return;}
      if(packet.matchId!==m.id)return;
      socketActivity=now();
      if(packet.op==='paired'){
        paired=true;socketBackoff=2500;statusText(connectionLabel());flushFast(true);schedule(0);
      }else if(packet.op==='unpaired'){
        paired=false;socketStarted=now();statusText(connectionLabel());schedule(0);
      }else if(paired && packet.op==='frame'){receive(packet);}
    };
    ws.onerror=ws.onclose=()=>{if(current())loseSocket();};
  }

  function stopPeer() {
    match?.confirmPeer();
    signalVersion++;stopSocket();
    clearInterval(peerHeartbeat);peerHeartbeat=null;
    if(channel){channel.onopen=channel.onclose=channel.onerror=channel.onmessage=null;try{channel.close();}catch{}}
    if(peer){peer.ondatachannel=peer.onconnectionstatechange=null;try{peer.close();}catch{}}
    channel=null;peer=null;direct=false;applyingOffer=false;applyingAnswer=false;
  }
  function destroy() {
    generation++;clearTimeout(timer);timer=null;stopPeer();
    room=null;token='';lastRoomKey='';match=null;revision=-1;latestResponse=0;
    status='';retryDelay=0;needsSync=false;sessionAttempt='';entering=false;
    globalThis.removeEventListener?.('pagehide',pageHide);
    globalThis.removeEventListener?.('blur',clearInput);
    globalThis.document?.removeEventListener('visibilitychange',visibility);
  }
  function close(reason) {destroy();onClose(reason);}
  function releaseSeat(code,seatToken) {
    return fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',
      body:JSON.stringify({op:'leave',code,token:seatToken}),keepalive:true}).catch(noop);
  }
  function pageHide() {
    if(room)void releaseSeat(room.code,token);
    // A page restored from the back/forward cache comes back to the room entry.
    close('You left the room.');
  }
  function clearInput() {if(room?.side===1)sendInput({});}
  function visibility(){if(globalThis.document?.hidden)clearInput();}
  async function post(body,deadline=8000) {
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),deadline);
    try{
      const r=await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(body),signal:controller.signal,cache:'no-store',credentials:'same-origin'});
      let data;try{data=await r.json();}catch{}
      if(!r.ok||!data){
        const err=new Error(data?.error || (r.status===429?'Too many requests. Try again shortly.':'The room server is unavailable.'));
        err.code=data?.code;err.status=r.status;throw err;
      }
      return data;
    }finally{clearTimeout(timeout);}
  }

  function newMatch(id) {
    socketBackoff=2500;nextSocketAt=now()+(PeerConnection?1800:0);
    let confirmPeer;
    const peerReady=new Promise(resolve=>{confirmPeer=resolve;});
    return {id,peerReady,confirmPeer,fightersLoaded:false,rematchRequest:null,seq:0,seen:0,inputMask:0,inputVersion:0,inputEdges:[],inputReset:0,remoteVersion:0,
      peerInputMask:legacyInputMask,remoteMask:0,remoteQueue:[],remoteTime:0,remoteTick:0,lastStepAt:null,resumeAfter:-1,
      lastEdgeStamp:null,lastEdgeMask:0,lastEdgeTick:0,lastInputSend:-Infinity,
      data:null,lastFrameSend:-Infinity,eventVersion:0,events:[],seenEvent:0,peerView:-1,receivedTick:-1,resultDelivered:false};
  }
  function normalized(s) {
    return {code:s.code,phase:s.matchId?'playing':'lobby',players:(s.seats??[]).map((p,side)=>p?{
      name:p.name,fighter:p.fighter,ready:!!p.ready,admin:!!p.admin,side}:null),
      matchId:s.matchId||null,seed:s.seed??null,side:s.side,admin:!!s.admin,peerId:s.peerId||null,
      rematchVotes:[s.rematchVotes?.[0]===true,s.rematchVotes?.[1]===true],
      venue:s.venue??'auto',matchVenue:s.matchVenue??null};
  }
  function consume(s,request) {
    if(!s || !s.code || !Array.isArray(s.seats))return;
    lastNetwork=now();retryDelay=0;
    if(validSeq(s.revision)){
      if(s.revision<revision || (s.revision===revision && request<latestResponse))return;
      revision=s.revision;
    }else if(request<latestResponse)return;
    latestResponse=Math.max(latestResponse,request);
    const before=room;
    room=normalized(s);
    if(match && (match.id!==room.matchId || before?.peerId!==room.peerId || before?.side!==room.side)){
      stopPeer();match=null;
    }
    let start=false;
    if(room.matchId && !match){match=newMatch(room.matchId);start=true;}
    const key=JSON.stringify(room);
    if(key!==lastRoomKey){lastRoomKey=key;onRoom(room);}
    if(start){
      const fighters=room.players.map(p=>p?.fighter);
      if(fighters.length!==2 || fighters.some(id=>!fighterById.has(id))){close('The room supplied an invalid fighter.');return;}
      statusText('Connected through room relay');
      onStart({matchId:match.id,seed:room.seed,fighters,side:room.side,venue:room.matchVenue??resolveVenue(room.venue,room.seed)});
    }else if(!match){statusText(room.peerId?'Opponent connected':'Waiting for an opponent');}
    else {statusText(connectionLabel());}
    if(!match)return;
    const packet=room.side===0?s.input:s.snapshot;
    if(packet)receive(packet);
    signal(s);startSocket();
  }
  async function operation(op,fields={},deadline=8000) {
    if(!room)throw new Error('Join a room first.');
    const current=generation, n=++requestNumber;
    const result=await post({op,...fields,code:room.code,token},deadline).catch(err=>{
      if(current===generation && (LOST.has(err.code) || err.status===401||err.status===404)){
        close(err.code==='KICKED'?'The admin removed you from the room.':err.message);
      }
      throw err;
    });
    if(current===generation)consume(result,n);
    return result;
  }
  async function enter(op,{password='',adminPassword='',name='',fighter='hamel',code=''}={}) {
    if(entering||room)throw new Error('You are already joining or playing in a room.');
    entering=true;
    const g=generation;
    // A retried create/join reuses the membership key. An ambiguous response
    // (lost after the server allocated a seat) must not allocate a second seat.
    const key=op+':'+code.trim().toUpperCase();
    const id=sessionAttempt?.key===key?sessionAttempt.id:crypto.randomUUID();
    sessionAttempt={key,id};
    globalThis.addEventListener?.('pagehide',pageHide);
    try{
      const s=await post({op,clientId:id,password,adminPassword,name,fighter,
        ...(op==='join'?{code:code.trim().toUpperCase()}:{})});
      if(g!==generation){
        if(s.token && s.code)await releaseSeat(s.code,s.token);
        return;
      }
      if(!s.token)throw new Error('The room server did not issue a session.');
      token=s.token;
      globalThis.addEventListener?.('blur',clearInput);
      globalThis.document?.addEventListener('visibilitychange',visibility);
      consume(s,++requestNumber);schedule(0);
      return room;
    }finally{
      if(g===generation){
        entering=false;
        if(!room)globalThis.removeEventListener?.('pagehide',pageHide);
      }
    }
  }

  function sendInput(input) {
    const m=match;if(!m||room.side!==1)return;
    const mask=maskOf(input)&m.peerInputMask;
    if(mask!==m.inputMask){
      m.inputMask=mask;m.inputEdges.push([++m.inputVersion,mask,Math.round(now())]);
      if(m.inputEdges.length>24)m.inputEdges.shift();
      flushFast(true);
    }else if(!m.resultDelivered && now()-m.lastInputSend>140)flushFast();
  }
  function discardInput() {
    const m=match;if(!m || room.side!==1)return;
    // A release alone would still replay taps queued against the frozen picture.
    m.inputEdges.length=0;m.inputMask=0;m.inputReset=++m.inputVersion;
    flushFast(true);
  }
  function getRemoteInput() {
    const m=match;if(!m||room.side!==0)return {};
    const time=now(), suspended=m.lastStepAt!==null && time-m.lastStepAt>1000;
    m.lastStepAt=time;
    m.remoteTick++;
    if(suspended)m.resumeAfter=m.data?.tick??-1;
    if(suspended || time-m.remoteTime>(fast()?550:1500)){
      m.remoteQueue.length=0;m.remoteMask=0;m.lastEdgeStamp=null;
    }
    const next=m.remoteQueue[0];
    if(next && next.tick<=m.remoteTick)m.remoteMask=m.remoteQueue.shift().mask;
    return actionsOf(m.remoteMask);
  }
  function sendSnapshot(snapshot,events=[]) {
    const m=match;if(!m||room.side!==0 || !snapshot)return;
    m.data=snapshot;
    for(const event of events)m.events.push([++m.eventVersion,event]);
    if(m.events.length>32)m.events.splice(0,m.events.length-32);
    flushFast(events.some(e=>e.type==='matchEnd'||e.type==='roundEnd'||e.type==='suddenDeath'));
  }
  function outbound() {
    const m=match;if(!m)return null;
    if(room.side===0){
      // The transport heartbeat retries the cached scorecard until the guest
      // acknowledges its matchEnd event, even after the simulation has stopped.
      if(!m.data || (m.data.phase==='matchOver' && m.resultDelivered))return null;
      m.lastFrameSend=now();
      // A missing acknowledgement keeps the airborne path available on every transport.
      const frame=m.data.motion?{...m.data,motion:m.data.motion.filter(p=>p.tick>m.peerView)}:m.data;
      return {seq:++m.seq,data:{frame,events:m.events,ack:m.remoteVersion,inputMask:maxInputMask,...(m.resumeAfter>=0?{resumeAfter:m.resumeAfter}:{})}};
    }
    m.lastInputSend=now();
    return {seq:++m.seq,data:{mask:m.inputMask,edges:m.inputEdges,ack:m.seenEvent,fightersLoaded:m.fightersLoaded,view:m.receivedTick,...(m.inputReset?{reset:m.inputReset}:{})}};
  }
  function receive(packet) {
    const m=match;
    if(!m || !packet || !validSeq(packet.seq) || packet.seq<=m.seen || !packet.data)return;
    const d=packet.data;
    if(room.side===0){
      if(!Number.isInteger(d.mask)||d.mask<0||d.mask>maxInputMask||!Array.isArray(d.edges))return;
      // Older guests loaded the entire roster before they could join a room.
      if(d.fightersLoaded!==false)m.confirmPeer();
      // Ignore inputs from the frozen picture until the guest has seen a fresh frame.
      if(m.resumeAfter>=0 && Number.isInteger(d.view) && d.view<=m.resumeAfter)return;
      m.resumeAfter=-1;
      if(Number.isSafeInteger(d.view) && d.view>=-1 && d.view<=m.data?.tick)m.peerView=d.view;
      if(validSeq(d.reset) && d.reset>m.remoteVersion){
        m.remoteVersion=d.reset;m.remoteQueue.length=0;m.remoteMask=0;
        m.lastEdgeStamp=null;m.lastEdgeTick=m.remoteTick;
      }
      // Replaying edges (including releases) preserves short taps during relay
      // polling. A later packet can supply edges missed on an unordered channel.
      for(const entry of d.edges.slice(-24)){
        if(!Array.isArray(entry))continue;
        const [v,mask,time]=entry;
        if(validSeq(v)&&v>m.remoteVersion&&Number.isInteger(mask)&&mask>=0&&mask<=maxInputMask){
          const stamp=validSeq(time)?time:null;
          // Movement/guard held between two HTTP polls must occupy its original
          // number of simulation frames even when press and release arrive together.
          // A live connection plays each new edge on the next available tick.
          const contiguous=v===m.remoteVersion+1;
          const held=!fast() && contiguous && m.lastEdgeMask && m.lastEdgeStamp!==null && stamp!==null;
          const duration=held?Math.max(1,Math.round((stamp-m.lastEdgeStamp)*60/1000)):1;
          // Bound catch-up to 0.8s and skip silence between taps. Time waiting
          // for the next packet already counts toward a hold played by the host.
          const tick=Math.min(m.remoteTick+48,Math.max(m.remoteTick+1,m.lastEdgeTick+duration));
          m.remoteQueue.push({mask,tick});
          m.lastEdgeTick=tick;m.lastEdgeStamp=stamp;m.lastEdgeMask=mask;m.remoteVersion=v;
        }
      }
      if(m.remoteQueue.length>24)m.remoteQueue.splice(0,m.remoteQueue.length-24);
      if(!m.remoteQueue.length)m.remoteMask=d.mask;
      if(validSeq(d.ack)){
        if(!m.resultDelivered && m.data?.phase==='matchOver'){
          m.resultDelivered=m.events.some(([v,event])=>v<=d.ack && event.type==='matchEnd');
        }
        m.events=m.events.filter(([v])=>v>d.ack);
      }
      m.remoteTime=now();
    }else{
      // A host running an older release may start early. Leave its latest frame
      // and any final result unacknowledged until our selected fighters are ready.
      if(!m.fightersLoaded)return;
      const f=d.frame;
      if(!f||!validSeq(f.tick)||!Array.isArray(f.fighters)||f.fighters.length!==2||
         f.fighters.some((player,i)=>player?.id!==room.players[i]?.fighter || !Number.isFinite(player.x)||!Number.isFinite(player.y)))return;
      // Older hosts reject an entire input packet if it contains an unknown button.
      if(validSeq(d.inputMask))m.peerInputMask=d.inputMask&maxInputMask;
      if(validSeq(d.resumeAfter) && m.receivedTick<=d.resumeAfter && f.tick>d.resumeAfter){
        discardInput();
        onInputReset();
      }
      if(validSeq(d.ack)){
        m.inputEdges=m.inputEdges.filter(([v])=>v>d.ack);
        if(d.ack>=m.inputReset)m.inputReset=0;
      }
      const events=[];
      for(const entry of Array.isArray(d.events)?d.events.slice(-32):[]){
        if(!Array.isArray(entry))continue;
        const [v,event]=entry;
        if(validSeq(v)&&v>m.seenEvent&&event&&typeof event.type==='string'){m.seenEvent=v;events.push(event);}
      }
      if(f.tick!==m.receivedTick || events.length){
        m.resultDelivered=f.phase==='matchOver';
        m.confirmPeer({frame:f,events});
        m.receivedTick=f.tick;onSnapshot(f,events);
      }
    }
    m.seen=packet.seq;
  }
  function flushFast(urgent=false) {
    const link=direct?channel:paired?socket:null;
    if(!link || !match || link.bufferedAmount>96000 || (direct?link.readyState!=='open':link.readyState!==1))return;
    const delta=now()-(room.side===0?match.lastFrameSend:match.lastInputSend);
    if(!urgent && delta<(room.side===0?1000/25:1000/40))return;
    const p=outbound();
    if(!p)return;
    try{
      const body=direct?{id:match.id,...p}:{op:'frame',matchId:match.id,...p};
      link.send(JSON.stringify(body));
    }catch{if(direct)loseDirect();else loseSocket();}
  }
  function loseDirect(){
    if(!direct)return;
    direct=false;nextSocketAt=now();statusText(connectionLabel());schedule(0);
  }
  function installChannel(dc,active){
    if(!ownsMatch(active)){dc.close();return;}
    channel=dc;
    let probedAt=-Infinity, confirmedAt=-Infinity, supportsEcho=false;
    const current=()=>channel===dc && ownsMatch(active);
    function control(fields) {
      try{dc.send(JSON.stringify({id:active.id,hello:true,...fields}));}catch{loseDirect();}
    }
    function confirm(sentAt){
      if(sentAt<=confirmedAt || now()-sentAt>2400)return;
      confirmedAt=sentAt;
      if(!direct){
        direct=true;stopSocket();statusText(connectionLabel());flushFast(true);schedule(0);
      }
    }
    function heartbeat(){
      if(!current() || dc.readyState!=='open')return;
      if(direct && now()-confirmedAt>2400)loseDirect();
      probedAt=now();
      control({probe:probedAt});
      if(direct)flushFast(true);
    }
    dc.onopen=()=>{
      if(!current())return;
      clearInterval(peerHeartbeat);
      // Probe independently of room requests, which can take several seconds.
      peerHeartbeat=setInterval(heartbeat,600);
      heartbeat();
    };
    dc.onmessage=e=>{
      if(!current()||typeof e.data!=='string'||e.data.length>192*1024)return;
      let p;try{p=JSON.parse(e.data);}catch{return;}
      if(p?.id!==active.id)return;
      if(p.hello){
        if(Number.isFinite(p.probe)){
          supportsEcho=true;control({echo:p.probe});
        }else if(Number.isFinite(p.echo)){
          supportsEcho=true;
          if(p.echo>=0 && p.echo<=probedAt)confirm(p.echo);
        }else if(!supportsEcho){
          // A game opened before round-trip probes used a plain hello.
          confirm(now());
        }
      }else receive(p);
    };
    dc.onerror=()=>{if(current())loseDirect();};
    dc.onclose=()=>{if(current()){clearInterval(peerHeartbeat);peerHeartbeat=null;loseDirect();}};
    if(dc.readyState==='open')dc.onopen();
  }
  async function gather(pc,version) {
    if(pc.iceGatheringState!=='complete'){
      await new Promise(resolve=>{
        const done=()=>{clearTimeout(timeout);pc.removeEventListener('icegatheringstatechange',change);resolve();};
        const change=()=>{if(pc.iceGatheringState==='complete'||version!==signalVersion)done();};
        const timeout=setTimeout(done,2600);pc.addEventListener('icegatheringstatechange',change);
      });
    }
    return pc.localDescription?.sdp;
  }
  function signal(s) {
    if(!PeerConnection||!match)return;
    if(!peer){
      try{
        peer=new PeerConnection({iceServers});
      }catch{return;}
      const m=match;
      peer.ondatachannel=e=>installChannel(e.channel,m);
      peer.onconnectionstatechange=()=>{if(ownsMatch(m)&&['closed','failed','disconnected'].includes(peer?.connectionState))loseDirect();};
    }
    const pc=peer, m=match, version=signalVersion;
    async function exchange(kind,remoteSdp){
      if(remoteSdp)await pc.setRemoteDescription({type:kind==='answer'?'offer':'answer',sdp:remoteSdp});
      if(!ownsMatch(m)||kind==='accept')return;
      const desc=kind==='offer'?await pc.createOffer():await pc.createAnswer();
      await pc.setLocalDescription(desc);
      const sdp=await gather(pc,version);
      if(!ownsMatch(m)||!sdp)return;
      for(let attempt=0;attempt<3&&ownsMatch(m);attempt++){
        try{await operation('signal',{matchId:m.id,kind,sdp});return;}catch{if(ownsMatch(m))await sleep(350*(attempt+1));}
      }
    }
    // SDP exchange is an optimization. The authenticated relay continues
    // serving the game even if ICE fails, UDP is filtered or STUN is offline.
    if(room.side===0 && !applyingOffer){
      applyingOffer=true;
      try{installChannel(pc.createDataChannel('game',{ordered:false,maxRetransmits:0}),m);
        exchange('offer').catch(noop);}catch{}
    }
    if(room.side===1&&s.offer&&!applyingAnswer){applyingAnswer=true;exchange('answer',s.offer).catch(noop);}
    if(room.side===0&&s.answer&&!applyingAnswer){applyingAnswer=true;exchange('accept',s.answer).catch(noop);}
  }
  let pollingGeneration=null;
  function schedule(ms) {
    clearTimeout(timer);
    if(room)timer=setTimeout(pump,ms);
  }
  async function pump() {
    if(!room || pollingGeneration===generation)return;
    const g=generation, started=now();
    pollingGeneration=g;
    try{
      if(match && !direct) {
        startSocket();
        if(socket){
          // Split-instance sockets cannot carry a match. Keep the host on its
          // instance longer and let the guest try another instance while the
          // HTTP relay keeps both players synchronized.
          const pairingWindow=room.side===0?16000:6500;
          if(!paired && now()-socketStarted>pairingWindow){loseSocket();}
          else if(paired && now()-socketActivity>4300){loseSocket();}
          else if(paired && socket.readyState===1){
            try{socket.send(JSON.stringify({op:'ping'}));}catch{loseSocket();}
            flushFast(true);
          }
        }
      }
      if(fast() || needsSync){
        // A stale-match rejection requires a sync without an old match ID.
        // Even a working direct match is conditional on server membership.
        await operation('sync',{},4500);
        if(g===generation)needsSync=false;
      }else if(match){
        const p=outbound();
        if(p)await operation('relay',{matchId:match.id,...p},4500);
        else await operation('sync',{},4500);
      }else await operation('sync',{},4500);
    }catch(e){
      if(g===generation&&room){
        if(now()-lastNetwork>15000){close('Lost contact with the room server. Rejoin the room to continue.');}
        else if(e.code==='STALE_MATCH'){needsSync=true;retryDelay=20;}
        else {retryDelay=Math.max(220,Math.min(1800,retryDelay*2));statusText('Reconnecting to the room…');}
      }
    }finally{
      if(g===generation&&room){
        pollingGeneration=null;
        const scorecard=room.side===0?match?.data?.phase==='matchOver':match?.resultDelivered;
        const interval=retryDelay||(fast()?1150:match && !scorecard?80:850);
        schedule(Math.max(12,interval-(now()-started)));
      }
    }
  }
  async function leave() {
    if(!room){destroy();return;}
    const g=generation,body={op:'leave',code:room.code,token};
    // Notify the server before releasing the session; a transient network
    // failure gives the player a retry instead of silently abandoning a seat.
    try{await post(body,4500);}catch(e){if(!LOST.has(e.code)&&e.status!==404&&e.status!==401)throw e;}
    if(g===generation)close('You left the room.');
  }
  async function ready(fighter) {
    if(!fighterById.has(fighter))throw new Error('Choose a fighter from the roster.');
    await operation('ready',{fighter,ready:true});return room;
  }
  async function unready() {
    const fighter=room?.players[room.side]?.fighter||'hamel';
    await operation('ready',{fighter,ready:false,...(room?.matchId?{matchId:room.matchId}:{})});return room;
  }
  async function requestRematch(completedId) {
    const completed=match;
    if(!completed || completed.id!==completedId || room.rematchVotes[room.side])return room;
    // Keep retries tied to the displayed result, even if both players vote together.
    completed.rematchRequest ??= operation('rematch',{matchId:completedId})
      .finally(()=>{completed.rematchRequest=null;});
    await completed.rematchRequest;
    return room;
  }
  async function returnToRoom(expectedId=room?.matchId) {
    if(!match || match.id!==expectedId)return room;
    return unready();
  }
  function fightersReady(id) {
    if(match?.id!==id)return;
    match.fightersLoaded=true;
    if(room.side===1)flushFast(true);
    return match.peerReady;
  }
  return {
    create:params=>enter('create',params),join:params=>enter('join',params),
    ready,unready,requestRematch,returnToRoom,rematch:unready,
    async setVenue(venue){await operation('venue',{venue});return room;},
    async kick(expectedPeerId=room?.peerId){if(!expectedPeerId)throw new Error('There is no opponent in the room.');await operation('kick',{peerId:expectedPeerId});return room;},
    leave,fightersReady,sendInput,discardInput,getRemoteInput,sendSnapshot,
    get room(){return room;},get side(){return room?.side??null;},
    get transport(){return room?(match?(direct?'webrtc':paired?'socket':'relay'):'lobby'):'offline';}
  };
}
