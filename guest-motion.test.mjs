import assert from 'node:assert/strict';
import test from 'node:test';
import {createGuestView, recordFlight} from './guest-motion.mjs';

const floor = 605;
const start = 100;
const takeoff = 106;
const roof = 115;
const landing = 152;
const end = 160;
const msPerTick = 1000 / 60;
const at = tick => 1000 + (tick - start) * msPerTick;

function eventsAt(tick) {
  const common = {side:1, dir:1, tick, x:725};
  if (tick === takeoff) return [{...common,id:5,type:'launch',y:floor-93,life:13}];
  if (tick === roof) return [{...common,id:6,type:'roofBreak',y:200,life:24}];
  if (tick === landing) return [{...common,id:7,type:'land',y:floor,life:16}];
  return [];
}

// Both endpoints of a delayed packet are grounded. Only the intervening
// authoritative samples contain the defender's flight.
function snapshot(tick) {
  const inFlight = tick >= takeoff && tick < landing;
  const progress = (tick - takeoff) / (landing - takeoff);
  const height = inFlight ? 480 * Math.sin(Math.PI * progress) : 0;
  const vy = inFlight ? -480 * Math.PI / (landing - takeoff) * Math.cos(Math.PI * progress) : 0;
  const fighter = {id:'shreya', side:0, x:520, y:floor, vx:0, vy:0, facing:1, hp:100, pose:'idle', action:null,softLaunch:false};
  const defender = {...fighter, id:'bryan', side:1, x:725, y:floor-height, vy, facing:-1,
    pose:inFlight?'launch':tick>=landing?'knockdown':'idle'};
  const surface = tick >= landing && tick < landing+16
    ? [{id:7,type:'land',kind:'land',owner:1,dir:1,x:725,y:floor,life:16,ttl:landing+16-tick}] : [];
  return {tick,round:1,phase:'fight',overtime:false,stageLevel:tick>=roof?1:0,
    roofTick:tick>=roof?roof:null,roofLandTick:tick>=landing?landing:null,roofX:tick>=roof?725:null,roofSide:tick>=roof?1:null,
    fighters:[fighter,defender],effects:surface,projectiles:[]};
}

function authority() {
  const history = [], frames = new Map();
  for (let tick=start; tick<=end; tick++) {
    const frame = snapshot(tick);
    recordFlight(history,frame,eventsAt(tick));
    frames.set(tick,{...frame,motion:structuredClone(history)});
  }
  return frames;
}

function play(packets, dropRoofCue) {
  const frames = authority(), view = createGuestView(), samples = [];
  let next = 0, last = start - 1;
  // Poll each half tick through receipt and subsequent playout.
  for (let t=start; t<=end+90; t+=.5) {
    if (t === packets[next]) {
      const tick = packets[next++];
      const events = [];
      for (let q=last+1;q<=tick;q++) events.push(...eventsAt(q));
      view.receive(frames.get(tick),dropRoofCue?events.filter(e=>e.type!=='roofBreak'):events,at(t));
      last=tick;
    }
    samples.push(view.sample(at(t)));
  }
  return samples;
}

for (const [name,packetTicks,dropRoofCue] of [
  ['short updates arriving four ticks apart',Array.from({length:16},(_,i)=>start+i*4),false],
  ['a one-second gap with a lost roof-break event',[start,end],true],
]) {
  test('guest shows ascent, roof cue and floor contact in order across '+name,()=>{
    const samples = play(packetTicks,dropRoofCue);
    let previous = -Infinity;
    const cues = [];
    let showedAscent = false, showedDescent = false, showedLanding = false;
    for (const {frame,events} of samples) {
      const visual = frame.visualTick;
      assert.ok(Number.isFinite(visual) && visual >= previous,'render tick moved backwards');
      previous = visual;
      if(visual<roof) assert.equal(frame.stageLevel,0,'roof exposed before the launch crossed it');
      for(const e of events) if(e.type==='roofBreak') {
        assert.equal(frame.stageLevel,1,'roof cue played indoors');
        assert.ok(visual>=roof && visual<landing,'roof cue arrived outside the flight');
        cues.push(visual);
      }
      const p=frame.fighters[1];
      if(p.y<floor-175 && p.pose==='launch'){
        if(p.vy<0)showedAscent=true;
        if(p.vy>0)showedDescent=true;
      }
      const contact=frame.effects.find(e=>e.type==='land');
      if(contact){
        assert.ok(visual>=landing,'floor effect appeared before contact');
        assert.ok(p.y>=floor-2,'floor effect appeared with airborne feet');
        assert.equal(p.pose,'knockdown','old launch pose shown over a floor contact');
        showedLanding=true;
      }
    }
    assert.equal(cues.length,1,'expected one roof-break cue on the guest');
    assert.ok(showedAscent && showedDescent && showedLanding,'missing an observable phase of the throw');
    assert.equal(samples.at(-1).frame.stageLevel,1);
  });
}

test('a stale snapshot after three seconds discards the old flight and its cue',()=>{
  const frames=authority(), view=createGuestView();
  view.receive(frames.get(start),[],at(start));
  view.sample(at(start));
  // The tick distance is still replayable. The real-time loss alone makes the
  // old flight stale (a peer paused in a backgrounded browser, for example).
  const fresh = frames.get(end), resumedAt = at(start)+3001;
  view.receive(fresh,eventsAt(roof),resumedAt);
  for(const dt of [0,80,400]){
    const result=view.sample(resumedAt+dt);
    assert.equal(result.frame.fighters[1].y,floor);
    assert.equal(result.frame.stageLevel,1);
    assert.equal(result.events.some(e=>e.type==='roofBreak'),false,'old roof sound replayed on reconnect');
  }
});

test('changing rounds drops a queued roof break before its playback starts',()=>{
  const frames=authority(),view=createGuestView();
  view.receive(frames.get(start),[],at(start));
  view.receive(frames.get(end),eventsAt(roof),at(end));
  const pending=view.sample(at(end));
  assert.ok(pending.frame.visualTick<roof);
  const round2={...snapshot(start),tick:end+1,round:2,phase:'intro',motion:[]};
  view.receive(round2,[{type:'roundStart',side:null,tick:round2.tick}],at(end+1));
  for(const dt of [0,100,1000]){
    const next=view.sample(at(end+1)+dt);
    assert.equal(next.frame.round,2);
    assert.equal(next.frame.stageLevel,0);
    assert.equal(next.frame.fighters[1].pose,'idle');
    assert.equal(next.frame.effects.length,0);
    assert.equal(next.events.some(e=>e.type==='roofBreak'),false);
  }
});

test('a snapshot arriving just before every paint still advances the guest clock',()=>{
  const view=createGuestView();
  for(let tick=start;tick<=end;tick++){
    view.receive(snapshot(tick),eventsAt(tick),at(tick));
    const result=view.sample(at(tick)+0.1);
    assert.ok(tick-result.frame.visualTick<3,'guest drifted away from a stable direct link');
  }
});

test('a previous-round impact cannot reintroduce particles in a new round',()=>{
  const view=createGuestView(), previous=snapshot(roof), reset=snapshot(start);
  view.receive(previous,[],at(roof));
  Object.assign(reset,{tick:roof+1,round:2,phase:'intro',motion:[]});
  view.receive(reset,eventsAt(roof),at(roof+1));
  const result=view.sample(at(roof+1));
  assert.deepEqual(result.events,[]);
  assert.deepEqual(result.frame.effects,[]);
});

test('the rooftop settles on the exact first floor contact even when both contact packets are lost',()=>{
  const frames=authority(),view=createGuestView();
  view.receive(frames.get(landing-8),[],at(landing-8));
  view.receive(frames.get(end),[],at(end));
  assert.equal(view.sample(at(end)).frame.roofLandTick,null);
  // A slow display would otherwise jump across the first floor frame.
  const impact=view.sample(at(end)+300);
  assert.equal(impact.frame.visualTick,landing);
  assert.equal(impact.frame.fighters[1].y,floor);
  assert.equal(impact.frame.roofLandTick,landing);
  assert.equal(view.sample(at(end)+340).frame.visualTick,end);
  view.receive({...snapshot(start),tick:end+1,round:2,phase:'intro'},[],at(end)+360);
  assert.equal(view.sample(at(end)+360).frame.roofLandTick,null);
});

test('a delayed guest holds both bodies against the ceiling while time continues',()=>{
  const view=createGuestView(),history=[];
  for(let tick=roof-2;tick<=roof+8;tick++){
    const frame=snapshot(tick),age=tick-roof;
    const travel=age<0?age:Math.max(0,age-3);
    frame.fighters[1].y=-295-28*travel;
    frame.fighters[0].y=115-21*travel;
    recordFlight(history,frame,eventsAt(tick));
    if(tick===roof-2 || tick===roof+8)view.receive({...frame,motion:structuredClone(history)},tick===roof+8?eventsAt(roof):[],at(tick));
  }
  let stopped=0,departed=false;
  for(let t=at(roof+8);t<at(roof+8)+400;t+=4){
    const frame=view.sample(t).frame,age=frame.visualTick-roof;
    if(age>=0 && age<=3){
      stopped++;
      assert.deepEqual(frame.fighters.map(f=>f.y),[115,-295]);
    }
    if(age>=4 && frame.fighters[1].y<-320)departed=true;
  }
  assert.ok(stopped>=5 && departed);
});
