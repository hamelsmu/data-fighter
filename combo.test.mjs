import test from 'node:test';
import assert from 'node:assert/strict';
import {createMatch, ROSTER, stepMatch} from './engine.mjs';

function bout(id='chris', side=0, distance=90) {
  const ids=side?['hamel',id]:[id,'hamel'];
  const m=createMatch(...ids,{introFrames:0,seed:83});
  m.fighters[1].x=m.fighters[0].x+distance;
  return m;
}

function use(m,side,input={},defender={}) {
  return stepMatch(m,...(side?[defender,input]:[input,defender])).events;
}

test('quarter-circle buttons fire each equipped signature and leave unassigned motions as normal attacks',()=>{
  for(const {id,moves} of ROSTER)for(const side of [0,1])for(const [key,button,reverse] of [['s1','light',false],['s2','light',true],['s3','heavy',false]]) {
    const m=bout(id,side),direct=bout(id,side);
    const dir=Boolean(side)!==reverse?'left':'right';
    for(const tick of [{crouch:true},{crouch:true,[dir]:true}]) {
      use(m,side,tick);use(direct,side,tick);
    }
    const motionEvents=use(m,side,{[dir]:true,[button]:true});
    const move=moves.find(move=>move.key===key);
    if(!move){
      assert.equal(motionEvents[0]?.key,button);
      continue;
    }
    const directEvents=use(direct,side,{[dir]:true,[key]:true});
    assert.deepEqual(motionEvents,directEvents);
    assert.equal(motionEvents[0]?.kind,move.kind);
    assert.deepEqual(m.fighters[side].cooldowns,direct.fighters[side].cooldowns);
    assert.equal(m.fighters[side].meter,direct.fighters[side].meter);
  }
});

test('incomplete, stale and reversed rolls leave ordinary attack buttons available',()=>{
  const down={crouch:true}, diagonal={crouch:true,right:true},forward={right:true};
  const cases=[[down,forward], [down,diagonal,...Array(19).fill(forward)], [down,diagonal,{left:true}],
    [down,diagonal,{guard:true,right:true}], [down,{crouch:true,left:true},diagonal]];
  for(const directions of cases) {
    const m=bout();
    for(const input of directions)use(m,0,input);
    assert.equal(use(m,0,{right:true,light:true})[0]?.kind,'jab');
  }
  const held=bout();
  for(let tick=0;tick<42;tick++)use(held,0,down);
  use(held,0,diagonal);
  assert.equal(use(held,0,{right:true,light:true})[0]?.kind,'card');
  const m=bout();
  for(const input of [down,diagonal])use(m,0,input);
  assert.equal(use(m,0,{right:true,light:true,heavy:true})[0]?.kind,'throw');
});

test('every fighter can confirm jab into heavy into signature against a defender holding guard after the first hit',()=>{
  for(const {id} of ROSTER)for(const side of [0,1]) {
    const m=bout(id,side),clean=[];
    let input={light:true};
    for(let tick=0;tick<65;tick++) {
      const events=use(m,side,input,{guard:clean.length>0});input={};
      for(const hit of events.filter(e=>e.type==='hit')) {
        clean.push([hit.key,hit.combo]);
        if(hit.key==='light')input={heavy:true};
        if(hit.key==='heavy')input={s1:true};
      }
    }
    assert.deepEqual(clean.slice(0,3),[['light',1],['heavy',2],['s1',3]],id+' seat '+side);
  }
});

test('a guarded or missed heavy must recover before another attack',()=>{
  for(const distance of [90,390]) {
    const m=bout('chris',0,distance),attacks=[];
    for(let tick=0;tick<63;tick++) {
      for(const ev of use(m,0,tick===0?{heavy:true}:tick===12?{s1:true}:{},{guard:true}))
        if(ev.type==='attack')attacks.push(ev.key);
    }
    assert.deepEqual(attacks,['heavy']);
  }
});

test('hit stop preserves the remaining lifetime of an unspent input buffer',()=>{
  const m=bout('chris',0,400);
  use(m,0,{light:true});
  for(let i=0;i<9;i++)use(m,0);
  use(m,0,{heavy:true});
  m.freeze=10;
  for(let i=0;i<10;i++)use(m,0);
  const attacks=[];
  for(let i=0;i<17;i++)attacks.push(...use(m,0).filter(e=>e.type==='attack').map(e=>e.key));
  assert.deepEqual(attacks,['heavy']);
});

test('rolling the throw chord over three ticks catches guard from either seat',()=>{
  for(const {id} of ROSTER)for(const side of [0,1])for(const first of ['light','heavy'])for(const gap of [0,1,2,3])for(const guard of [false,true]){
    const m=bout(id,side), contacts=[];
    const second=first==='light'?'heavy':'light';
    for(let t=0;t<20;t++){
      const events=use(m,side,{[first]:t<=gap,[second]:t===gap},{guard});
      for(const e of events)if(e.type==='hit'||e.type==='block')contacts.push([m.tick,e.kind,e.damage]);
    }
    assert.deepEqual(contacts,[[6+gap,'throw',id==='verrsane'?16:9]]);
  }
});

test('an active jab, a sweep and an air jab landing on its feet keep their recovery',()=>{
  for(const setup of ['active jab','sweep','air jab']){
    const m=bout('hamel');
    if(setup==='air jab'){
      for(let t=0;t<43;t++)use(m,0,{jump:t===0},{guard:true});
    }
    const first=setup==='sweep'?'heavy':'light', gap=setup==='active jab'?4:2;
    const events=[];
    for(let t=0;t<35;t++)events.push(...use(m,0,{
      [first]:t<=gap,[first==='light'?'heavy':'light']:t===gap,crouch:setup==='sweep',
    },{guard:true,crouch:setup==='sweep'}));
    assert.ok(events.some(e=>e.type==='block'));
    assert.ok(!events.some(e=>e.kind==='throw'));
  }
});

test('after a clean jab, adding Heavy and pressing a fresh throw chord remain distinct',()=>{
  for(const freshChord of [false,true]) {
    const m=bout('hamel'), hits=[];
    for(let t=0;t<30;t++){
      const input={light:t<4 || !freshChord || t===5,heavy:t===5};
      for(const e of use(m,0,input))if(e.type==='hit')hits.push(e.kind);
    }
    assert.deepEqual(hits,['jab',freshChord?'throw':'heavy']);
  }
});

test('an accepted heavy in a combo stays committed when the other button overlaps',()=>{
  const m=bout('hamel'),hits=[];
  let overlap=false;
  for(let t=0;t<40;t++){
    const a=m.fighters[0].action;
    const addJab=a?.kind==='heavy' && a.frame===1;
    overlap ||= addJab;
    const input={light:t===0 || addJab,heavy:a?.kind==='jab' && a.connected || addJab};
    for(const e of use(m,0,input))if(e.type==='hit')hits.push(e.kind);
  }
  assert.ok(overlap);
  assert.deepEqual(hits,['jab','heavy']);
});
