import {WORLD} from './engine.mjs';

const historyTicks=90;
export const maxFlightSpeedY=90;
export const contactTypes=new Set(['launch','boost','spike','roofBreak','wall','bounce','land']);
const airborne=f=>f.y<WORLD.floor || f.pose==='launch' || f.pose==='rebound';
const motionFields=({x,y,vx,vy,pose,facing,softLaunch})=>({x,y,vx,vy,pose,facing,softLaunch});
const sameRound=(a,b)=>a && a.round===b.round && a.overtime===b.overtime;

// The relay keeps only the latest packet. Carry a short strip of authoritative
// flight positions with it, including contact, takeoff and both sides of the apex.
export function recordFlight(history,frame,events){
  const {fighters,tick,round,overtime}=frame;
  const prev=history.at(-1);
  if(!sameRound(prev,frame) || tick<=prev.tick)history.length=0;
  while(history.length && history[0].tick<tick-historyTicks)history.shift();
  const active=fighters.some(airborne);
  const contact=events.some(e=>contactTypes.has(e.type));
  const changed=prev && fighters.some((f,i)=>{
    const last=prev.fighters[i];
    return f.pose!==last.pose || Math.sign(f.vy)!==Math.sign(last.vy);
  });
  const victim=frame.roofSide,slabY=WORLD.floor-WORLD.roofHeight;
  // Preserve both ends of the stop even when neither falls on the sampling interval.
  const atSlab=victim!=null && (fighters[victim].y===slabY || prev?.fighters[victim].y===slabY);
  if(contact || atSlab || frame.roofLandTick===tick || active && (tick%3===0 || changed) || !active && prev?.fighters.some(airborne)){
    history.push({tick,round,overtime,fighters:fighters.map(motionFields)});
  }
}

function validAnchor(point,frame){
  return sameRound(point,frame) && Number.isSafeInteger(point.tick) && point.tick<=frame.tick && point.tick>=frame.tick-historyTicks
    && Array.isArray(point.fighters) && point.fighters.length===2 && point.fighters.every(f=>
      f && Number.isFinite(f.x) && f.x>=0 && f.x<=WORLD.width && Number.isFinite(f.y) && f.y>=WORLD.ceiling && f.y<=WORLD.floor
      && Number.isFinite(f.vx) && Math.abs(f.vx)<=80 && Number.isFinite(f.vy) && Math.abs(f.vy)<=maxFlightSpeedY && typeof f.pose==='string' && f.pose.length<=32);
}

function bracket(points,tick){
  const index=points.findIndex(p=>p.tick>=tick);
  if(index<0)return [points.at(-1),points.at(-1)];
  const right=points[index];
  return [right.tick===tick?right:points[Math.max(0,index-1)],right];
}
const fraction=(left,right,tick)=>left.tick===right.tick?1:(tick-left.tick)/(right.tick-left.tick);
const mix=(a,b,t)=>a+(b-a)*t;

export function createGuestView(){
  let frames=[],anchors=[],contacts=new Map(),pending=[],visual=0,from=0,at=0,duration=1;
  const eventKey=e=>e.type+':'+e.side+':'+e.tick;
  const playhead=now=>mix(from,frames.at(-1)?.tick??visual,Math.min(1,Math.max(0,(now-at)/duration)));
  function receive(frame,events,now){
    const last=frames.at(-1);
    const resume=sameRound(last,frame) && frame.tick>last.tick && frame.tick-visual<=historyTicks && now-at<1500
      && !events.some(e=>e.type==='roundStart') && !['intro','matchOver'].includes(frame.phase);
    if(!resume){
      frames=[];anchors=[];contacts.clear();pending=[];
      visual=frame.tick;
    }
    // Advance the old clock before replacing its target. Packets can arrive
    // immediately before each animation frame, including on a fast direct link.
    from=resume?Math.max(visual,playhead(now)):visual;
    // Keep a small jitter allowance rather than draining the buffer after one fast relay response.
    duration=resume?Math.min(320,Math.max(16,(now-at)*1.12,duration*.9)):16;
    at=now;
    frames=frames.filter(p=>p.tick>=frame.tick-historyTicks);
    frames.push(frame);
    const positions=new Map(anchors.filter(p=>p.tick>=frame.tick-historyTicks).map(p=>[p.tick,p]));
    for(const p of (Array.isArray(frame.motion)?frame.motion:[]).slice(-historyTicks)){
      if(validAnchor(p,frame))positions.set(p.tick,p);
    }
    positions.set(frame.tick,frame);
    anchors=[...positions.values()].sort((a,b)=>a.tick-b.tick);
    for(const [id,e] of contacts)if(e.tick+e.life<visual)contacts.delete(id);

    // A recovered packet may contain an effect whose birth packet was lost.
    // Event ids and effect ids are the same on the host.
    for(const fx of frame.effects){
      if(contactTypes.has(fx.type) && !contacts.has(fx.id))contacts.set(fx.id,{...fx,tick:frame.tick-(fx.life-fx.ttl)});
    }
    const cues=events.filter(e=>contactTypes.has(e.type) && Number.isSafeInteger(e.tick) && e.tick<=frame.tick &&
      (e.side===0 || e.side===1) && Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.life) && e.life>0 && e.life<=90);
    if(resume && frame.stageLevel===1 && frame.roofTick>visual && (frame.roofSide===0 || frame.roofSide===1) &&
      !cues.some(e=>e.type==='roofBreak') && !pending.some(e=>e.type==='roofBreak')){
      cues.push({type:'roofBreak',side:frame.roofSide,tick:frame.roofTick,x:frame.roofX,y:WORLD.floor-WORLD.roofHeight,life:42});
    }
    for(const e of cues){
      if(resume && e.tick>visual && !pending.some(old=>eventKey(old)===eventKey(e)))pending.push(e);
      if(resume && e.id!=null && e.tick+e.life>=visual)contacts.set(e.id,{...e,id:e.id,owner:e.side,kind:e.type});
    }
    pending.sort((a,b)=>a.tick-b.tick);
  }

  function sample(now){
    const latest=frames.at(-1);
    if(!latest)return {frame:null,events:[]};
    const target=playhead(now);
    // Paint each contact on its real authority frame, even if catch-up or a
    // dropped browser frame would otherwise step over the floor.
    const landing=latest.roofLandTick;
    const nextLanding=landing>visual?landing:Infinity;
    visual=Math.max(visual,Math.min(target,nextLanding,pending[0]?.tick??Infinity));
    const events=[];
    while(pending.length && pending[0].tick<=visual)events.push(pending.shift());
    const [before,after]=bracket(frames,visual),[left,right]=bracket(anchors,visual);
    const t=fraction(left,right,visual),u=fraction(before,after,visual);
    const fighters=after.fighters.map((f,i)=>{
      const a=left.fighters[i],b=right.fighters[i];
      return {...f,x:mix(a.x,b.x,t),y:mix(a.y,b.y,t),vx:mix(a.vx,b.vx,t),vy:mix(a.vy,b.vy,t),
        pose:a.pose,facing:a.facing===-1?-1:1,softLaunch:a.softLaunch===true};
    });
    const oldShots=new Map(before.projectiles.map(p=>[p.id,p]));
    const projectiles=after.projectiles.map(p=>{
      const old=oldShots.get(p.id);
      return old?{...p,x:mix(old.x,p.x,u),y:mix(old.y,p.y,u)}:p;
    });
    const effects=after.effects.filter(e=>!contactTypes.has(e.type));
    for(const fx of contacts.values()){
      const age=visual-fx.tick;
      if(age>=0 && age<fx.life)effects.push({...fx,ttl:fx.life-age});
    }
    const stageLevel=latest.stageLevel===1 && (latest.roofTick==null || visual>=latest.roofTick)?1:0;
    return {frame:{...after,tick:Math.floor(visual),visualTick:visual,stageLevel,roofTick:latest.roofTick,
      roofLandTick:stageLevel && Number.isSafeInteger(landing) && visual>=landing?landing:null,roofSide:latest.roofSide,roofX:latest.roofX,
      fighters,projectiles,effects},events};
  }
  return {receive,sample};
}
