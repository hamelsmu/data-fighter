import test from 'node:test';
import assert from 'node:assert/strict';
import {createMatch,stepMatch,WORLD} from './engine.mjs';

function scene(gap=110,seed=1){
  const m=createMatch('verrsane','hamel',{introFrames:0,seed});
  m.fighters[0].x=320;
  m.fighters[1].x=320+gap;
  return m;
}
function cast(m,key,ticks,defend=()=>({})){
  const events=[];
  for(let t=0;t<ticks;t++){
    stepMatch(m,t===0?{[key]:true}:{},defend(t));
    events.push(...m.events);
  }
  return events;
}
test('Auto Mode uses the seeded lane and honors the corresponding guard',()=>{
  for(const [seed,low] of [[1,true],[1024,false]]){
    const m=scene(430,seed);
    cast(m,'s1',13);
    const [shot]=m.projectiles;
    assert.equal(shot.y,WORLD.floor-(low?40:147));
    assert.equal(shot.spec.level,low?'low':'overhead');
    const events=cast(m,'',40,()=>({guard:true,crouch:low}));
    assert.ok(events.some(e=>e.kind==='autoMode' && e.type==='block'));
  }
});
test('Shadow Exchange crosses a directional guard, and misses from outside dash range',()=>{
  const m=scene(140);
  const events=cast(m,'s2',20,()=>({right:true}));
  assert.ok(m.fighters[0].x>m.fighters[1].x);
  assert.ok(events.some(e=>e.kind==='shadowExchange' && e.type==='hit'));
  const far=scene(500);
  cast(far,'s2',23);
  assert.equal(far.fighters[0].action.hit,false);
  assert.equal(far.fighters[0].action.kind,'shadowExchange');
});
test('Aura Farm charges once per pulse even at range and a jump-in cuts it short',()=>{
  const m=scene(500);
  cast(m,'s3',46);
  assert.equal(m.fighters[0].x,320);
  assert.equal(m.fighters[0].superMeter,60);
  const close=scene(90);
  cast(close,'s3',45,t=>({jump:t===0,heavy:t===0}));
  assert.ok(close.fighters[0].hp<100);
  assert.ok(close.fighters[0].superMeter<60);
});
test('ARISE guards each wave independently and launches with a full-health knockout on the sixth clean hit',()=>{
  for(const guard of [true,false]){
    const m=scene(290);
    m.fighters[0].superMeter=100;
    const events=cast(m,'super',110,()=>({guard}));
    assert.deepEqual(events.filter(e=>e.type===(guard?'block':'hit')).map(e=>e.index),[0,1,2,3,4,5]);
    assert.equal(m.fighters[1].hp,guard?82:0);
    if(!guard)assert.ok(events.some(e=>e.knockout && e.index===5));
  }
});
