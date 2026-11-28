import test from 'node:test';
import assert from 'node:assert/strict';
import {ROSTER, WORLD, activeMelee, createMatch, stepMatch} from './engine.mjs';

function duel(fighter,side=0,distance=fighter.super.speed?300:125) {
  const ids=['hamel','hamel'];ids[side]=fighter.id;
  const m=createMatch(...ids,{introFrames:0,roundOverFrames:2,seed:28});
  m.fighters.forEach((f,i)=>{f.x=WORLD.width/2+(i?1:-1)*distance/2;});
  return m;
}
function play(m,ticks,side,inputs=()=>[{},{}]) {
  const events=[];
  for(let i=0;i<ticks;i++) {
    const [caster,foe]=inputs(i);
    stepMatch(m,...(side?[foe,caster]:[caster,foe]));
    events.push(...m.events);
  }
  return events;
}
const contacts=events=>events.filter(e=>e.type==='hit'||e.type==='block');

const superFighters=ROSTER.filter(fighter=>fighter.super);
for(const fighter of superFighters) {
  test(fighter.name+' earns and spends the same super from either seat',()=>{
    for(const side of [0,1])for(const guard of [false,true]) {
      const m=duel(fighter,side), src=m.fighters[side];
      assert.equal(src.superMeter,0);
      // Time alone never fills the super gauge, even when ordinary energy is full.
      src.meter=100;
      assert.ok(!play(m,90,side,()=>[{super:true},{}]).some(e=>e.type==='attack'));
      assert.equal(src.superMeter,0);
      stepMatch(m);
      src.superMeter=100;src.meter=0;
      const events=play(m,185,side,()=>[{super:true},{guard,crouch:guard&&fighter.super.level==='low'}]);
      assert.equal(events.filter(e=>e.type==='attack'&&e.key==='super').length,1);
      const hits=contacts(events);
      const total=fighter.super.reel ? (guard?1:2) : fighter.super.hits;
      assert.equal(hits.length,total);
      assert.equal(m.stageLevel,0,'an unchallenged super alone stays on the first floor');
      assert.equal(events.filter(e=>e.type==='roofBreak').length,0);
      assert.equal(events.filter(e=>e.type==='launch').length,guard?0:1);
      const knockout=hits.some(e=>e.knockout);
      assert.equal(events.filter(e=>e.type==='land').length,guard||knockout?0:1);
      assert.ok(hits.every(e=>e.side===side && e.kind===fighter.super.kind && e.type===(guard?'block':'hit')));
      assert.equal(src.superMeter,0,'a super never refills its caster');
      const damage=hits.reduce((n,e)=>n+e.damage,0);
      if(fighter.id==='verrsane')assert.ok(guard ? damage===18 : knockout && damage>=100);
      else assert.ok(guard ? damage<=4 : damage>=19 && damage<=26);
    }
  });
}

test('Bryan plays all three signatures and his taunt even when Super is pressed',()=>{
  assert.deepEqual(ROSTER.filter(f=>!f.super).map(f=>f.id),['bryan']);
  const bryan=ROSTER.find(f=>f.id==='bryan');
  for(const side of [0,1]){
    const m=duel(bryan,side,78);
    assert.equal(contacts(play(m,30,side,i=>[{light:i===0},{}]))[0]?.side,side);
    assert.equal(contacts(play(m,30,side,i=>[{},{light:i===0}]))[0]?.side,1-side);
    assert.equal(m.fighters[side].superMeter,0);
    assert.ok(m.fighters[1-side].superMeter>0);
    m.fighters[side].superMeter=100;
    assert.ok(!play(m,1,side,()=>[{super:true},{}]).some(e=>e.type==='attack'));
    for(const key of ['s1','s2','s3','taunt']){
      const fresh=createMatch(...(side?['hamel','bryan']:['bryan','hamel']),{training:true});
      const src=fresh.fighters[side];
      assert.equal(src.superMeter,0);
      play(fresh,1,side,()=>[{super:true,[key]:true},{}]);
      assert.equal(src.action?.key,key);
    }
  }
});

test('each super can earn one breakthrough by interrupting the last three startup ticks',()=>{
  for(const fighter of superFighters)for(const side of [0,1]){
    const fresh=()=>{
      const m=duel(fighter,side);
      // Keep the flight simulation running through a lethal finisher.
      m.options.training=true;m.fighters[side].superMeter=100;
      return m;
    };
    const idle=fresh();
    let firstHit=0;
    while(firstHit<90){
      const events=play(idle,1,side,()=>[{super:firstHit===0},{}]);
      if(contacts(events).length)break;
      firstHit++;
    }
    assert.ok(firstHit<90,fighter.name);
    // Heavy's 11-frame startup leaves three eligible frames. The next
    // frame tested is too early in the defender's swing to earn the break.
    for(const lead of [7,8,9,6]){
      const m=fresh(),victim=m.fighters[1-side],events=[];
      let peak=0;
      for(let t=0;t<260+fighter.super.duration;t++){
        events.push(...play(m,1,side,()=>[{super:t===0},{heavy:t===firstHit-lead}]));
        peak=Math.max(peak,WORLD.floor-victim.y);
      }
      const qualifies=lead>=7, context=fighter.name+' seat '+side+' lead '+lead;
      assert.equal(events.filter(e=>e.type==='roofBreak').length,Number(qualifies),context);
      assert.ok(qualifies?peak>2200 && peak<2350:peak>500 && peak<600,context);
      assert.equal(events.filter(e=>e.type==='boost').length,0,context);
      assert.equal(victim.y,WORLD.floor,context);
      assert.equal(victim.flight,null,context);
    }
  }
});

test('a match-winning breakthrough finishes its rebound before results freeze the fighters',()=>{
  for(const side of [0,1]){
    const m=createMatch(...(side?['chris','hamel']:['hamel','chris']),{introFrames:0});
    const caster=m.fighters[side], victim=m.fighters[1-side];
    m.fighters[0].x=560;m.fighters[1].x=690;
    caster.superMeter=100;victim.hp=1;m.wins[side]=1;
    const milestones=[];
    for(let t=0;t<200 && m.phase!=='matchOver';t++){
      const events=play(m,1,side,()=>[{super:t===0},{heavy:t===12}]);
      if(m.roofTick!==null){
        const sinceBreak=m.tick-m.roofTick;
        if(sinceBreak<=3)assert.equal(victim.y,WORLD.floor-WORLD.roofHeight);
        if(sinceBreak===4)assert.ok(victim.y<WORLD.floor-WORLD.roofHeight);
      }
      for(const e of events)if(['roundEnd','roofBreak','bounce','land','matchEnd'].includes(e.type)){
        milestones.push(e.type);
        if(e.type==='roofBreak')assert.equal(m.roofLandTick,null);
        if(e.type==='bounce')assert.equal(m.roofLandTick,m.tick);
        if(e.type==='land')assert.ok(m.roofLandTick>m.roofTick && m.roofLandTick<m.tick);
        if(['roofBreak','bounce','land'].includes(e.type)){
          assert.equal(e.tick,m.tick);
          assert.equal(e.x,victim.x);
          const particle=m.effects.find(fx=>fx.id===e.id);
          assert.deepEqual([particle.kind,particle.owner,particle.x,particle.y,particle.life],[e.type,e.side,e.x,e.y,e.life]);
        }
      }
    }
    assert.deepEqual(milestones,['roundEnd','roofBreak','bounce','land','matchEnd']);
    assert.equal(m.winner,side);
    assert.equal(victim.pose,'ko');
    assert.equal(victim.flight,null);
    assert.equal(victim.y,WORLD.floor);
    assert.equal(m.phaseTimer,0);
  }
});

test('normal contact and good defense earn charge, which carries into the next round',()=>{
  const m=duel(ROSTER[0],0,90), [a,b]=m.fighters;
  const hit=contacts(play(m,24,0,i=>[{light:i===0},{}]))[0];
  assert.deepEqual([a.superMeter,b.superMeter],[5+hit.damage,3+hit.damage]);
  play(m,24,0,i=>[{light:i===0},{guard:true}]);
  assert.deepEqual([a.superMeter,b.superMeter],[10+hit.damage,12+hit.damage]);
  a.superMeter=100;b.hp=1;
  play(m,40,0,i=>[{light:i===0,super:i>2},{}]);
  assert.equal(m.round,2);
  assert.equal(m.fighters[0].superMeter,100,'holding through KO requires a new press to spend');
  stepMatch(m);
  stepMatch(m,{super:true});
  assert.equal(m.fighters[0].superMeter,0);
});

test('a grounded guard stops Hot Mic before the reel, and an interrupted host releases the guest',()=>{
  const hugo=ROSTER.find(f=>f.id==='hugo'), m=duel(hugo);
  m.fighters[0].superMeter=100;
  play(m,1,0,()=>[{super:true},{}]);
  for(let i=0;i<80&&!m.fighters[1].reel;i++)stepMatch(m);
  const [caster,guest]=m.fighters;
  assert.equal(guest.reel,hugo.super.reel);
  const start=guest.x;
  play(m,18,0);
  assert.ok(start-guest.x>60);
  caster.action=null; // A projectile an opponent released earlier can interrupt the host.
  const events=play(m,80,0);
  assert.equal(guest.reel,0);
  assert.ok(!contacts(events).some(e=>e.index===1));
});

test('the Holdout Set pierces exactly one ordinary projectile',()=>{
  const m=duel(ROSTER[0],0,545);m.fighters[0].superMeter=100;
  const paper=ROSTER.find(f=>f.id==='shreya').moves[0];
  // Two of the same normal projectile approach the broad core from adjacent lanes.
  const makeShot=x=>({id:++m.serial,owner:1,key:paper.key,kind:paper.kind,x,y:WORLD.floor-145,baseY:WORLD.floor-145,
    dir:-1,speed:7,range:790,traveled:0,age:0,index:0,spec:paper});
  m.projectiles=[makeShot(794),makeShot(913)];
  let clashes=0,survived=false;
  for(let i=0;i<100;i++){
    stepMatch(m,{super:i===0});
    if(m.effects.some(e=>e.kind==='clash'&&e.ttl===e.life)){
      clashes++;survived ||= m.projectiles.some(p=>p.kind==='holdout'&&p.pierced);
    }
  }
  assert.equal(clashes,2);assert.equal(survived,true);
  assert.equal(m.fighters[1].hp,100);
});

test('Training can render the spent Reviewer Two hitbox during hitstop',()=>{
  const spec=ROSTER.find(f=>f.id==='shreya').super;
  const action={key:'super',frame:spec.strikes[1],spec,lastStrike:1,hit:true};
  assert.equal(activeMelee(action),null);assert.equal(activeMelee(action,true).index,1);
  action.frame+=spec.active;
  assert.equal(activeMelee(action,true),null);
});

test('Hot Mic takes over an airborne opponent before its finishing launch',()=>{
  for(const side of [0,1]){
    const m=createMatch(...(side?['hamel','hugo']:['hugo','hamel']),{training:true});
    const guest=m.fighters[1-side], contacts=[];
    let caughtInAir=false;
    for(let tick=0;tick<220;tick++){
      const hooks={heavy:tick===0,crouch:tick===0,[side?'left':'right']:tick===0,super:tick===30};
      const wasFlying=Boolean(guest.flight);
      stepMatch(m,...(side?[{},hooks]:[hooks,{}]));
      if(guest.reel){
        caughtInAir ||= wasFlying;
        assert.ok(!guest.flight,'the tether and air trajectory cannot pull at once');
      }
      for(const e of m.events)if(e.type==='hit' && e.kind==='hotMic')contacts.push(e.index);
    }
    assert.ok(caughtInAir);
    assert.deepEqual(contacts,[0,1]);
    assert.equal(m.stageLevel,0,'reeling an airborne opponent does not qualify as a grounded counter');
    assert.equal(guest.y,WORLD.floor);
  }
});

test('an interrupted Hot Mic cannot reel a guest with the next cast',()=>{
  for(const side of [0,1]){
    const m=createMatch(...(side?['hamel','hugo']:['hugo','hamel']),{training:true});
    const [host,guest]=[m.fighters[side],m.fighters[1-side]];
    const step=(hugo,hamel)=>stepMatch(m,...(side?[hamel,hugo]:[hugo,hamel]));
    while(Math.abs(host.x-guest.x)<480)step({[side?'right':'left']:true},{[side?'left':'right']:true});
    let hookHits=0,finishes=0;
    for(let t=0;t<140;t++){
      step({super:t===22 || t===62},{s1:t===0});
      for(const hit of m.events.filter(e=>e.type==='hit' && e.kind==='hotMic')){
        if(hit.index===0){
          hookHits++;
          if(hookHits===1){
            assert.equal(host.action.frame,1,'old hook lands as the new cast starts');
            assert.equal(guest.reel,0,'an orphaned hook can hit without reeling');
            assert.equal(host.action.connected,false,'the new cast has not hit yet');
          }else assert.ok(guest.reel>0,'the new cast can reel its own hook');
        }else finishes++;
      }
    }
    assert.equal(hookHits,2);
    assert.equal(finishes,1);
  }
});
