import test from 'node:test';
import assert from 'node:assert/strict';
import {createMatch, cpuInput, stepMatch, WORLD} from './engine.mjs';

function bout(side=0, distance=400) {
  const match=createMatch(...(side?['hamel','charles']:['charles','hamel']),{introFrames:0});
  match.fighters[0].x=(WORLD.width-distance)/2;
  match.fighters[1].x=(WORLD.width+distance)/2;
  const caster=match.fighters[side], foe=match.fighters[1-side];
  function step(charles={},hamel={}) {
    return stepMatch(match,...(side?[hamel,charles]:[charles,hamel])).events;
  }
  return {match,caster,foe,step};
}

test('unassigned S3 leaves Charles free to taunt, jab or use either equipped signature',()=>{
  for(const side of [0,1]){
    const {caster,step}=bout(side);
    const meter=caster.meter;
    assert.deepEqual(step({s3:true}),[]);
    assert.equal(caster.action,null);
    assert.equal(caster.buffer,null);
    assert.ok(caster.meter>=meter);
    step();
    assert.equal(step({s3:true,taunt:true})[0]?.type,'taunt');
    for(const [key,kind] of [['light','jab'],['s1','sandbox'],['s2','speculativeStrike']]){
      const fresh=bout(side);
      assert.equal(fresh.step({s3:true,[key]:true})[0]?.kind,kind);
    }
  }
});

test('Charles CPU only considers equipped signatures when choosing a ranged attack',()=>{
  for(const side of [0,1])for(const available of [true,false]){
    const {match,caster,step}=bout(side);
    step();
    const brain=match.brains[side];
    brain.next=0;brain.lastContact=-100;
    caster.cooldowns.s1=available?0:60;
    const input=cpuInput(match,side);
    assert.equal(!!input.s1,available);
    assert.equal(input.s2,undefined);
    assert.equal(input.s3,undefined);
  }
});

test('the sandbox holds a jumping fighter in place until the lock expires, then gravity resumes',()=>{
  for(const side of [0,1]){
    const {foe,step}=bout(side);
    for(let t=0;t<60 && !foe.sandboxed;t++)step({s1:t===0},{jump:t===39});
    assert.equal(foe.sandboxed,40);
    assert.ok(foe.y<WORLD.floor);
    const position=[foe.x,foe.y];
    for(let i=0;i<60 && foe.sandboxed;i++){
      step({},{right:true,light:true});
      if(foe.sandboxed){
        assert.deepEqual([foe.x,foe.y],position);
        assert.equal(foe.action,null);
      }
    }
    assert.equal(foe.sandboxed,0);
    for(let i=0;i<12;i++)step();
    assert.ok(foe.y>position[1]);
  }
});

test('guard and jump prevent capture, and a returned sandbox locks only its original caster',()=>{
  for(const side of [0,1])for(const defense of ['guard','jump','palm']){
    const {caster,foe,step}=bout(side);
    let returned=false,locked=false;
    for(let t=0;t<115;t++){
      const events=step({s1:t===0},{guard:defense==='guard',jump:defense==='jump'&&t===28,s2:defense==='palm'&&t===27});
      returned ||= events.some(e=>e.type==='hit'&&e.countered==='sandbox'&&e.target===side);
      locked ||= caster.sandboxed===40;
      assert.equal(foe.sandboxed,0);
    }
    assert.equal(returned,defense==='palm');
    assert.equal(locked,defense==='palm');
    assert.equal(foe.hp,defense==='guard'?99:100);
  }
});

test('a follow-up releases the fighter from the sandbox, and a knockout releases both seats immediately',()=>{
  for(const knockout of [false,true]){
    const {match,foe,step}=bout(0,100);
    if(knockout)foe.hp=1;
    for(let t=0;t<50 && !foe.sandboxed && match.phase==='fight';t++)step({s1:t===0});
    if(knockout){
      assert.equal(match.phase,'roundOver');
      assert.equal(foe.sandboxed,0);
    }else{
      assert.equal(foe.sandboxed,40);
      let followup=false;
      for(let i=0;i<60 && !followup;i++)followup=step({light:i%2===0}).some(e=>e.type==='hit'&&e.kind==='jab');
      assert.ok(followup);
      assert.equal(foe.sandboxed,0);
    }
  }
});

test('the clone formation stays at the original mark and disappears when Charles is interrupted',()=>{
  for(const side of [0,1])for(const interrupt of [false,true]){
    const {match,caster,foe,step}=bout(side,interrupt?91:400);
    caster.superMeter=100;
    const events=[];
    let mark;
    for(let t=0;t<100;t++){
      const defender=interrupt?{light:t===0}:{[side?'right':'left']:true};
      events.push(...step({super:t===0},defender));
      if(t===0)mark=foe.x;
      if(caster.action?.kind==='infiniteScale')assert.equal(caster.action.markX,mark);
    }
    assert.equal(foe.hp,100);
    assert.ok(!match.projectiles.length);
    assert.ok(!events.some(e=>e.side===side && (e.type==='hit' || e.type==='block')));
    if(interrupt)assert.ok(caster.hp<100);
  }
});

test('a clean speculative opener confirms three distinct contacts even at the tip of the jab',()=>{
  for(const side of [0,1])for(const range of [92,126]){
    const {match,caster,foe,step}=bout(side,range);
    const contacts=[],launches=[];
    for(let i=0;i<75;i++){
      const events=step({s2:i===0},{guard:contacts.length>0});
      for(const e of events){
        if(e.type==='launch')launches.push(e.side);
        if(e.kind!=='speculativeStrike' || e.type!=='hit')continue;
        const fx=match.effects.find(fx=>fx.kind===e.kind && fx.type==='hit' && fx.index===e.index);
        contacts.push([e.index,e.combo,caster.action.frame,fx?.y]);
        assert.equal(caster.action.connected,true);
      }
    }
    const floor=WORLD.floor;
    assert.deepEqual(contacts,[[0,1,8,floor-116],[1,2,14,floor-80],[2,3,21,floor-112]]);
    assert.deepEqual(launches,[foe.side]);
    assert.equal(match.stageLevel,0);
  }
});

test('rejecting the jab drops its whole draft and leaves a punish on guard or whiff from either seat',()=>{
  for(const side of [0,1])for(const guard of [false,true]){
    const {caster,foe,step}=bout(side,guard?95:158);
    const contacts=[];
    for(let i=0;i<65;i++){
      const frame=caster.action?.frame;
      const reply=guard?{guard:i<=8,heavy:frame===17}:{[side?'right':'left']:frame>10,light:frame===18};
      for(const e of step({s2:i===0},reply)){
        if(e.type==='hit' || e.type==='block')contacts.push([e.side,e.type,e.kind,e.index]);
      }
      if(frame===8){
        assert.equal(caster.action.hit,guard);
        assert.equal(caster.action.connected,false);
      }
    }
    assert.deepEqual(contacts,guard?
      [[side,'block','speculativeStrike',0],[foe.side,'hit','heavy',undefined]]:
      [[foe.side,'hit','jab',undefined]]);
    assert.equal(foe.hp,guard?99:100);
  }
});

test('Show Me the Prompt can reject Speculative Strike before any contact confirms',()=>{
  for(const side of [0,1]){
    const {foe,step}=bout(side,115);
    const events=[];
    for(let i=0;i<65;i++)events.push(...step({s2:i===0},{s2:i===0}));
    assert.ok(events.some(e=>e.type==='intercept'&&e.kind==='speculativeStrike'&&e.side===foe.side));
    assert.ok(events.some(e=>e.type==='hit'&&e.countered==='speculativeStrike'&&e.target===side));
    assert.equal(foe.hp,100);
  }
});
