import test from 'node:test';
import assert from 'node:assert/strict';
import {ROSTER, createMatch, stepMatch, cpuInput, WORLD} from './engine.mjs';
import {fighterStatus} from './stage.mjs';

function setup(id='hamel', foe='hugo', distance=112) {
  const m=createMatch(id,foe,{introFrames:0,roundOverFrames:2,seed:1234});
  m.fighters[0].x=485;
  m.fighters[1].x=485+distance;
  return m;
}
function ticks(m,n,controls=()=>[{},{}]) {
  const events=[];
  for(let i=0;i<n;i++) {
    stepMatch(m,...controls(i));
    events.push(...m.events);
  }
  return events;
}

for(const entry of ROSTER) for(const move of entry.moves) {
  test(entry.name+' • '+move.name,()=>{
    const m=setup(entry.id,'chris',move.speed?260:115);
    const events=ticks(m,140,i=>[i===0?{[move.key]:true}:{},{}]);
    assert.equal(events.filter(e=>e.type==='attack').length,1,'holding or idling must never recast');
    assert.ok(events.some(e=>e.type==='attack'&&e.kind===move.kind&&e.name===move.name));
    const contacts=events.filter(e=>e.type==='hit'&&e.kind===move.kind);
    assert.equal(contacts.length,move.hits??1,'every distinct shot should land once');
    assert.ok(m.fighters[1].hp<100);
    assert.equal(events.some(e=>e.side===1&&e.type==='attack'),false);
  });
}
test('callbacks carry the selected identity in either corner, including mirror matches',()=>{
  for(const f of ROSTER) {
    const m=setup(f.id,f.id,145);
    assert.deepEqual(m.fighters.map(x=>x.name),[f.name,f.name]);
    const e=ticks(m,80,i=>[{},i===0?{s1:true}:{}]);
    assert.ok(e.some(x=>x.type==='hit'&&x.side===1&&x.target===0&&x.kind===f.moves[0].kind));
  }
});
test('both fighters can taunt once on a fresh press, without striking, moving or spending meter',()=>{
  for(const {id} of ROSTER){
    const m=setup(id,id,90);
    const start=m.fighters.map(f=>f.x);
    stepMatch(m,{taunt:true,right:true},{taunt:true,left:true});
    assert.deepEqual(m.events,[{type:'taunt',side:0},{type:'taunt',side:1}]);
    assert.ok(m.fighters.every(f=>f.pose==='taunt' && f.meter===60.13));
    const held={taunt:true};
    assert.deepEqual(ticks(m,31,()=>[{...held,right:true},{...held,left:true}]),[]);
    assert.deepEqual(m.fighters.map(f=>f.x),start);
    assert.ok(m.fighters.every(f=>f.hp===100 && f.action.frame===32));
    stepMatch(m);
    assert.deepEqual(ticks(m,180,()=>[held,held]),[]);
    stepMatch(m);
    stepMatch(m,held,held);
    assert.deepEqual(m.events,[{type:'taunt',side:0},{type:'taunt',side:1}]);
  }
});
test('an uninterrupted taunt plays all 172 frames before returning to neutral',()=>{
  const m=setup(), f=m.fighters[0];
  stepMatch(m,{taunt:true});
  for(let frame=1;frame<172;frame++){
    assert.equal(f.pose,'taunt');
    assert.deepEqual([f.action.frame,f.action.duration],[frame,172]);
    stepMatch(m,{taunt:true});
  }
  assert.equal(f.action,null);
  stepMatch(m,{taunt:true});
  assert.equal(f.pose,'idle');
  assert.deepEqual(m.events,[]);
});
test('after the first 32 frames, movement, defense, jumping and attack inputs cancel a taunt immediately',()=>{
  for(const [input,pose] of [[{right:true},'walk'],[{guard:true},'guard'],[{crouch:true},'crouch'],
    [{jump:true},'jump'],[{light:true},'light'],[{s2:true},'special']]){
    const m=setup(), f=m.fighters[0];
    stepMatch(m,{taunt:true});
    ticks(m,30);
    stepMatch(m,input);
    assert.equal(f.pose,'taunt');
    assert.equal(f.action.frame,32);
    assert.deepEqual(m.events,[]);
    stepMatch(m,input);
    assert.equal(f.pose,pose);
    assert.ok(f.cooldowns.taunt>0);
  }
});
test('a hit can interrupt the lingering taunt',()=>{
  const m=setup();
  stepMatch(m,{taunt:true});
  ticks(m,90);
  const events=ticks(m,8,i=>[{},i===0?{light:true}:{}]);
  assert.ok(events.some(e=>e.type==='hit'&&e.target===0));
  assert.equal(m.fighters[0].action,null);
  assert.equal(m.fighters[0].pose,'hit');
});
test('combat takes priority over taunts, and a taunting fighter can be punished',()=>{
  for(const [input,key] of [[{light:true},'light'],[{s1:true},'s1'],[{jump:true},null],[{guard:true},null],[{crouch:true},null]]){
    const m=setup();
    stepMatch(m,{...input,taunt:true});
    assert.equal(m.events.some(e=>e.type==='taunt'),false);
    assert.equal(m.fighters[0].action?.key??null,key);
  }
  const m=setup();
  stepMatch(m,{taunt:true},{light:true});
  const events=ticks(m,12,()=>[{guard:true},{}]);
  assert.ok(events.some(e=>e.type==='hit' && e.target===0));
  assert.equal(m.fighters[0].action,null);
  assert.ok(m.fighters[0].cooldowns.taunt>0);
});
test('holding taunt through the opening countdown or hit stop needs a fresh press',()=>{
  const m=createMatch('hamel','shreya',{introFrames:2});
  const held=()=>[{taunt:true},{}];
  assert.deepEqual(ticks(m,6,held).map(e=>e.type),['roundStart']);
  stepMatch(m);
  m.freeze=2;
  assert.deepEqual(ticks(m,6,held),[]);
  stepMatch(m);
  stepMatch(m,...held());
  assert.deepEqual(m.events,[{type:'taunt',side:0}]);
});
test('grounded guard has chip protection; overhead, sweep, and throw have explicit counters',()=>{
  for(const [attack,block,expected,guardMiss] of [
    [{light:true},{guard:true},'block'],
    [{crouch:true,heavy:true},{guard:true},'hit','low'],
    [{crouch:true,heavy:true},{guard:true,crouch:true},'block'],
    [{light:true,heavy:true},{guard:true,crouch:true},'hit']
  ]) {
    const m=setup('hamel','hugo',90);
    const events=ticks(m,45,i=>[i===0?attack:{},block]);
    const contact=events.find(e=>e.type===expected);
    assert.ok(contact);
    assert.equal(contact.guardMiss,guardMiss);
  }
  const m=setup('chris','hamel',130);
  assert.equal(ticks(m,80,i=>[i===0?{s2:true}:{},{guard:true,crouch:true}]).find(e=>e.type==='hit')?.guardMiss,'overhead');
  const low=setup('bryan','hugo',160);low.fighters[1].hp=1;
  ticks(low,80,i=>[i===0?{s1:true}:{},{guard:true}]);assert.equal(low.fighters[1].hp,1);
});
test('ducking high projectiles, jumping throws, crossing over and turning around',()=>{
  const m=setup('chris','hugo',260);
  ticks(m,80,i=>[i===0?{s1:true}:{},{crouch:true}]);
  assert.equal(m.fighters[1].hp,100);
  const jump=setup('hamel','chris',87);
  ticks(jump,18,i=>[i===0?{light:true,heavy:true}:{},i===0?{jump:true}:{}]);
  assert.equal(jump.fighters[1].hp,100);
  const crossing=setup('hugo','bryan',100);
  ticks(crossing,48,i=>[{jump:i===0,right:true},{}]);
  assert.ok(crossing.fighters[0].x>crossing.fighters[1].x);
  assert.equal(crossing.fighters[0].facing,-1);
  assert.equal(crossing.fighters[0].y,WORLD.floor);
});
test('signature status effects alter what the defender can do',()=>{
  const radio=setup('hugo','chris',210);
  while(!radio.fighters[1].booked) {stepMatch(radio,radio.tick===0?{s1:true}:{});assert.ok(radio.tick<80);}
  assert.ok(radio.fighters[1].stun>=40);
  const sonic=ticks(radio,26,i=>[{},i===10?{heavy:true}:{}]);
  assert.ok(!sonic.some(e=>e.type==='attack'&&e.side===1));
  const drift=setup('shreya','hamel',210);
  while(!drift.fighters[1].slow){stepMatch(drift,drift.tick===0?{s2:true}:{});assert.ok(drift.tick<80);}
  ticks(drift,30);
  const before=drift.fighters[1].x; ticks(drift,8,()=>[{}, {right:true}]);
  assert.ok(drift.fighters[1].x-before>8 && drift.fighters[1].x-before<26);
  const map=setup('bryan','hamel',210);
  while(!map.fighters[1].tour){stepMatch(map,map.tick===0?{s1:true}:{});assert.ok(map.tick<80);}
  const positions=[];
  for(let i=0;i<76;i++){positions.push(map.fighters[1].x);stepMatch(map);}
  assert.ok(Math.max(...positions)-Math.min(...positions)>70);
  assert.ok(positions[70]<Math.max(...positions)-45,'the route turns the opponent back');
});
test('projectiles clash; the Vanishing Gradient dash can slip through a projectile',()=>{
  const m=setup('chris','chris',370);
  let clashed=false;
  ticks(m,90,i=>{clashed ||= m.effects.some(e=>e.kind==='clash');return i===0?[{s1:true},{s1:true}]:[{},{}];});
  assert.ok(clashed);assert.deepEqual(m.fighters.map(f=>f.hp),[100,100]);
  const dodge=setup('chris','hugo',300);
  ticks(dodge,80,i=>[i===0?{s1:true}:{},i===16?{s2:true}:{}]);
  assert.equal(dodge.fighters[1].hp,100);
});
test('Show Me the Prompt holds the captured core, reverses it and scores once from either seat',()=>{
  for(const side of [0,1]) {
    const m=side?setup('chris','hamel',205):setup('hamel','chris',205);
    let incoming,core,hold=0;
    const events=ticks(m,30,i=>{
      const p=m.projectiles[0];
      if(p && !p.returned)incoming=p;
      if(p?.returned && !p.age) {
        if(!core) {
          core={...p};
          assert.equal(m.freeze,5);
          assert.notEqual(core.id,incoming.id);
          assert.deepEqual([core.owner,core.dir,core.kind,core.key],[side,-incoming.dir,'card','s2']);
        } else {
          hold++;
          assert.equal(p.x,core.x);
        }
      }
      const hamel={s2:i===5},chris={s1:i===0};
      return side?[chris,hamel]:[hamel,chris];
    });
    assert.equal(hold,5);
    assert.deepEqual(events.filter(e=>e.type==='intercept'),[{type:'intercept',side,kind:'card'}]);
    assert.deepEqual(m.effects.filter(e=>e.type==='reveal').map(e=>[e.owner,e.kind]),[[side,'card']]);
    assert.equal(m.fighters[side].hp,100);
    assert.deepEqual(events.filter(e=>e.type==='hit').map(e=>[e.side,e.name,e.damage]),[[side,'Show Me the Prompt',9]]);
  }
});
test('the palm catches one projectile per dash, and mistiming it leaves Hamel open',()=>{
  for(const [when,expectedHits] of [[0,2],[32,1],[65,2]]) {
    const m=setup('hamel','chris',500);
    const events=ticks(m,110,i=>[{s2:i===when},{s3:i===0}]);
    assert.equal(events.filter(e=>e.type==='intercept').length,2-expectedHits);
    assert.equal(events.filter(e=>e.type==='hit'&&e.kind==='python').length,expectedHits);
  }
});
test('Python sends the command low, then the result high; either seat can return the result',()=>{
  for(const side of [0,1]){
    const m=side?setup('chris','hamel',134):setup('hamel','chris',134);
    const launches=[],seen=new Set();
    const events=ticks(m,65,i=>{
      for(const shot of m.projectiles)if(!seen.has(shot.id)){
        seen.add(shot.id);
        assert.equal(shot.kind,'python');
        launches.push([shot.owner,shot.index,WORLD.floor-shot.y,shot.dir,
          shot.returned?'reflected':m.fighters[1-side].action.frame]);
      }
      // Block the first shot, step back, and catch the second one with the palm.
      const hamel={guard:i<=16,[side?'right':'left']:i>16,s2:i===28};
      const chris={s3:i===0};
      return side?[chris,hamel]:[hamel,chris];
    });
    const incoming=side?1:-1;
    assert.deepEqual(launches,[
      [1-side,0,82,incoming,15],[1-side,1,123,incoming,25],[side,1,123,-incoming,'reflected']
    ]);
    assert.deepEqual(events.filter(e=>e.type==='block'||e.type==='intercept'||e.type==='hit')
      .map(e=>[e.type,e.side]),[['block',1-side],['intercept',side],['hit',side]]);
  }
});
test('One Last Question leaves its microphone at the release point while Hugo is free to fight',()=>{
  for(const side of [0,1]) {
    const m=side?setup('hamel','hugo'):setup('hugo','hamel');
    m.fighters[0].x=100;m.fighters[1].x=1180;
    const hugo=m.fighters[side],dir=side?-1:1,origin=hugo.x+dir*49,releases=[];
    for(let frame=1;frame<=100;frame++) {
      const input={s3:frame===1,light:frame===43,[side?'left':'right']:frame>=60};
      stepMatch(m,...(side?[{},input]:[input,{}]));
      if(frame===1)assert.equal(m.effects.find(e=>e.type==='cast')?.key,'s3');
      if(frame===42)assert.equal(hugo.action,null);
      if(frame===43)assert.equal(hugo.action?.key,'light');
      const source=m.effects.find(e=>e.type==='broadcast');
      if(frame>=14 && frame<94)assert.deepEqual([source.owner,source.x,source.y,source.dir,source.life-source.ttl],
        [side,origin,WORLD.floor-100,dir,frame-14]);
      else assert.equal(source,undefined);
      for(const e of m.events.filter(e=>e.type==='release')) {
        const p=m.projectiles.find(p=>p.owner===side && p.index===e.index);
        releases.push([frame,e.kind,e.index,p.x-p.speed*p.dir,p.dir,p.spec.radius]);
      }
    }
    assert.deepEqual(releases,[[14,'question',0,origin,dir,48],[70,'question',1,origin,dir,19],[94,'question',2,origin,dir,19]]);
    assert.ok((hugo.x-origin)*dir>100);
  }
});
test('a fighter can guard between questions, or catch the last echo and reverse it',()=>{
  for(const mode of ['hit','guard-after-opener','guard','return'])for(const side of [0,1]) {
    const distance=mode==='return'?260:150;
    const m=side?setup('hamel','hugo',distance):setup('hugo','hamel',distance);
    const contacts=[];
    let openingHit=false,returned;
    for(let frame=1;frame<=145;frame++) {
      const hugo={s3:frame===1,jump:mode!=='return' && frame===53,
        [side?'left':'right']:mode!=='return' && frame>=44 && frame<=86};
      const hamel={guard:mode==='guard'||(mode==='guard-after-opener' && openingHit)||(mode==='return' && frame<104),
        s2:mode==='return' && frame===104};
      const pausedSource=m.freeze>0 && m.effects.find(e=>e.type==='broadcast');
      const ttl=pausedSource?.ttl;
      stepMatch(m,...(side?[hamel,hugo]:[hugo,hamel]));
      if(pausedSource)assert.equal(pausedSource.ttl,ttl);
      for(const e of m.events) {
        if(e.type==='intercept')returned=m.projectiles.find(p=>p.returned);
        if(e.type!=='block' && e.type!=='hit')continue;
        const mark=m.effects.findLast(fx=>fx.type===(e.type==='block'?'guard':'hit') && fx.kind===e.kind);
        if(e.kind==='question') {
          assert.equal(mark.dir,side?-1:1);
          if(mode!=='return' && mark.index>0)assert.equal(m.fighters[side].facing,-mark.dir,'Hugo has crossed over');
        }
        contacts.push([e.type,e.side,e.damage,mark.index]);
        if(e.type==='hit')openingHit=true;
      }
    }
    if(mode==='return') {
      assert.deepEqual([returned.owner,returned.dir,returned.kind,returned.index],[1-side,side?1:-1,'question',2]);
      assert.deepEqual(contacts,[['block',side,1,0],['block',side,0,1],['hit',1-side,9,undefined]]);
    }else{
      const openingGuard=mode==='guard',guardEcho=mode!=='hit';
      assert.deepEqual(contacts,[[openingGuard?'block':'hit',side,openingGuard?1:10,0],
        ...[1,2].map(i=>[guardEcho?'block':'hit',side,guardEcho?0:3,i])]);
    }
  }
});
test('interrupting the windup cancels the broadcast; an aired question survives a later hit',()=>{
  const stopped=setup('hugo','chris',95);
  const noCast=ticks(stopped,140,i=>[{s3:i===0},{light:i===0}]);
  assert.ok(noCast.some(e=>e.type==='hit' && e.target===0));
  assert.deepEqual(noCast.filter(e=>e.type==='release'),[]);
  const aired=setup('hugo','chris',260);
  const actions=ticks(aired,150,i=>[{s3:i===0},{s1:i===45}])
    .filter(e=>e.type==='release' || e.type==='hit' && e.target===0);
  assert.deepEqual(actions.map(e=>e.type==='release'?e.index:e.kind),[0,'card',1,2]);
});
test('the broad opening question reaches across the stage; the short echoes pass above a crouch',()=>{
  for(const [distance,defense,damage] of [[90,{crouch:true},[10]],[200,{crouch:true},[10]],
    [200,{guard:true},[1,0,0]],[260,{},[10,3,3]],[500,{},[10]]]){
    const m=setup('hugo','hamel',distance);
    const events=ticks(m,150,i=>[{s3:i===0},defense]);
    assert.deepEqual(events.filter(e=>e.type==='release').map(e=>e.index),[0,1,2]);
    assert.deepEqual(events.filter(e=>e.type===(defense.guard?'block':'hit')).map(e=>e.damage),damage);
  }
});
test('each echo climbs 46 pixels over six ticks and expires on its first step past 260 pixels',()=>{
  const m=setup('hugo','hamel',700),samples=[[],[]];
  ticks(m,165,i=>{
    for(const p of m.projectiles)if(p.index>0){
      assert.equal(p.range,260);
      samples[p.index-1].push([p.age,p.baseY-p.y,p.traveled]);
    }
    return [{s3:i===0},{}];
  });
  for(const echo of samples) {
    const ages=new Map(echo.map(([age,rise,travel])=>[age,{rise,travel}]));
    assert.deepEqual([...ages.keys()],Array.from({length:18},(_,i)=>i+1));
    for(const [age,{rise,travel}] of ages) {
      assert.ok(Math.abs(rise-46*Math.min(1,age/6))<1e-9);
      assert.equal(travel,age*14);
    }
  }
});
test('a new round or a fresh broadcast clears pending echoes',()=>{
  for(const finish of ['ko','tie','recast']){
    const m=setup('hugo','hamel',260);
    ticks(m,14,i=>[{s3:i===0},{}]);
    assert.ok(m.effects.some(e=>e.type==='broadcast'));
    let events;
    if(finish==='recast') {
      ticks(m,40);
      const f=m.fighters[0];
      f.cooldowns.s3=0;f.meter=100;
      stepMatch(m,{s3:true});
      assert.equal(f.action?.kind,'question');
      assert.equal(m.effects.some(e=>e.type==='broadcast'),false);
      events=ticks(m,145);
    } else {
      if(finish==='ko')m.fighters[1].hp=1;
      else m.clock=1;
      events=ticks(m,145);
    }
    assert.deepEqual(events.filter(e=>e.type==='release').map(e=>e.index),finish==='recast'?[0,1,2]:[]);
    assert.equal(m.effects.some(e=>e.type==='broadcast'),false);
  }
});
test('two microphones complete their broadcasts independently in a mirror match',()=>{
  const m=setup('hugo','hugo',500);
  const events=ticks(m,100,i=>[{s3:i===0},{s3:i===0}]);
  assert.deepEqual(events.filter(e=>e.type==='release').map(e=>[e.side,e.index]),
    [[0,0],[1,0],[0,1],[1,1],[0,2],[1,2]]);
  assert.equal(m.effects.some(e=>e.type==='broadcast'),false);
});
test('the shooter can guard, jump over or cancel the returned core with the next shot',()=>{
  for(const [target,when,reply,hp] of [
    ['chris',21,i=>({guard:i>=30}),99],['chris',21,i=>({jump:i===38}),100],
    ['shreya',33,()=>({}),100]
  ]) {
    const m=setup('hamel',target,500);let clashed=false;
    const events=ticks(m,110,i=>{
      clashed ||= m.effects.some(e=>e.kind==='clash');
      return [{s2:i===when},{s1:i===0,...reply(i)}];
    });
    assert.equal(events.filter(e=>e.type==='intercept').length,1);
    assert.equal(m.fighters[1].hp,hp);
    assert.equal(clashed,target==='shreya');
  }
});
test('returning a signature inflicts its own effect on the caster only on a clean hit',()=>{
  const cases=[
    ['shreya','s2','drift',44,'slow',105],
    ['bryan','s1','route',31,'tour',68],['bryan','s1','routeLow',31,'tour',68],
    ['hugo','s1','mic',32,'booked',43],['hugo','s3','question',26,'vx',13]
  ];
  for(const [foe,key,kind,when,field,power] of cases)for(const side of [0,1])for(const guard of [false,true]) {
    const m=side?setup(foe,'hamel',500):setup('hamel',foe,500);
    let caught,contact;
    for(let i=0;i<115 && !contact;i++){
      const hamel={s2:i===when},cast={[key]:i===0,guard:guard&&i>0,crouch:kind==='routeLow'&&(i===0||guard)};
      stepMatch(m,...(side?[cast,hamel]:[hamel,cast]));
      caught ||= m.effects.find(e=>e.type==='reveal')?.kind;
      contact=m.events.find(e=>e.type==='hit'||e.type==='block');
    }
    assert.equal(caught,kind);
    assert.deepEqual([contact?.type,contact?.side,contact?.damage],[guard?'block':'hit',side,guard?1:9]);
    const target=m.fighters[1-side];
    const actual=field==='vx'?target.vx*(side?-1:1):target[field];
    assert.equal(actual,guard?(field==='vx'?3.2:0):power);
    if(field==='booked'&&!guard)assert.equal(target.stun,43);
  }
  const low=setup('hamel','bryan',500);
  const events=ticks(low,100,i=>[{s2:i===31},{s1:i===0,crouch:i===0,guard:i>0}]);
  assert.ok(events.some(e=>e.type==='hit'&&e.guardMiss==='low'));
});
test('a returned core cannot be parried again',()=>{
  const m=setup('hamel','hamel',500);
  const events=ticks(m,100,i=>[{s2:i===27},{s1:i===0,s2:i===54}]);
  assert.equal(events.filter(e=>e.type==='intercept').length,1);
  assert.ok(events.some(e=>e.type==='attack'&&e.side===1&&e.key==='s2'));
  assert.deepEqual(events.filter(e=>e.type==='hit').map(e=>[e.side,e.kind,e.damage]),[[0,'prompt',9]]);
});
test('a timed palm repulses all three incoming signature strikes from either seat',()=>{
  for(const [foe,kind,when] of [['hugo','gradient',0],['chris','book',8],['bryan','coffee',2]])for(const side of [0,1]){
    const m=side?setup(foe,'hamel',230):setup('hamel',foe,230);
    let contact;
    for(let i=0;i<40&&!contact;i++){
      const hamel={s2:i===when},caster={s2:i===0};
      stepMatch(m,...(side?[caster,hamel]:[hamel,caster]));
      contact=m.events.find(e=>e.type==='hit');
    }
    assert.deepEqual([contact?.side,contact?.kind,contact?.damage],[side,'prompt',12]);
    assert.deepEqual(m.effects.filter(e=>e.type==='reveal').map(e=>e.kind),[kind]);
    assert.equal(m.fighters[side].hp,100);
    assert.equal(m.fighters[1-side].vx,side?-12:12);
    assert.equal(ticks(m,50).filter(e=>e.type==='hit').length,0);
  }
});
test('late signature parries, ordinary jabs and throws can all punish the palm',()=>{
  for(const [when,opener,attackAt,kind] of [
    [6,{s2:true},0,'coffee'],[0,{light:true},3,'jab'],[0,{light:true,heavy:true},0,'throw']
  ]){
    const m=setup('hamel','bryan',92);
    const events=ticks(m,45,i=>[{s2:i===when},i===attackAt?opener:{}]);
    assert.equal(events.some(e=>e.type==='intercept'),false);
    assert.ok(events.some(e=>e.type==='hit'&&e.side===1&&e.kind===kind));
  }
});
test('confirmed light attacks cancel; hit stop and later recovery accept buffered commands',()=>{
  const m=setup('hamel','hugo',92);
  const e=ticks(m,70,i=>[i===0?{light:true}:i===6?{heavy:true}:{},{}]);
  assert.deepEqual(e.filter(x=>x.type==='hit').map(x=>[x.key,x.combo]),[['light',1],['heavy',2]]);
  const miss=setup('hamel','hugo',400);
  const v=ticks(miss,75,i=>[i===0?{light:true}:i===6?{heavy:true}:{},{}]);
  assert.equal(v.filter(x=>x.type==='attack').length,1);
});
test('cooldowns, limited meter, frame data, and resource recovery are enforced',()=>{
  const m=setup('hamel','hugo',600);
  m.fighters[0].meter=0;
  assert.ok(!ticks(m,2,i=>[i===0?{s3:true}:{},{}]).some(e=>e.type==='attack'));
  ticks(m,248);assert.ok(m.fighters[0].meter>=32);
  const e=ticks(m,90,i=>[i===0||i===65?{s3:true}:{},{}]);
  assert.equal(e.filter(x=>x.type==='attack').length,1);
  assert.ok(m.fighters[0].cooldowns.s3>0);
});
test('two regulation rounds, then one clean-hit tiebreak if split; timer and tied expiry',()=>{
  const m=setup();
  function win(side) {
    m.fighters[1-side].hp=0;
    stepMatch(m);assert.equal(m.phase,'roundOver');assert.equal(m.roundWinner,side);
    ticks(m,2);
  }
  win(1);assert.equal(m.round,2);win(0);assert.equal(m.round,3);assert.ok(m.overtime);
  assert.deepEqual(m.fighters.map(f=>f.hp),[1,1]);win(1);assert.equal(m.phase,'matchOver');assert.equal(m.winner,1);
  const clean=setup();clean.fighters[1].hp=45;clean.clock=1;stepMatch(clean);assert.equal(clean.roundWinner,0);
  const tie=setup();tie.clock=1;stepMatch(tie);assert.equal(tie.phase,'fight');assert.equal(tie.overtime,true);
  const sim=setup();sim.fighters[0].hp=sim.fighters[1].hp=0;stepMatch(sim);assert.equal(sim.phase,'fight');assert.ok(sim.overtime);
});
test('a double knockout reopens the same round at neutral with time to react',()=>{
  const m=createMatch('hamel','hamel',{introFrames:5});
  ticks(m,5);
  m.fighters[0].x=500;m.fighters[1].x=590;
  m.fighters.forEach(f=>{f.hp=1; f.meter=30; f.cooldowns.s3=60;});
  stepMatch(m,{heavy:true},{heavy:true});
  while(m.phase==='fight'&&m.tick<40)stepMatch(m);
  assert.equal(m.phase,'intro');
  assert.equal(m.events.filter(e=>e.type==='suddenDeath').length,1);
  assert.equal(m.overtime,true);
  assert.equal(m.round,1);
  assert.deepEqual(m.wins,[0,0]);
  assert.deepEqual(m.fighters.map(f=>[f.x,f.hp,f.pose]),[[390,1,'idle'],[890,1,'idle']]);
  const resources=m.fighters.map(f=>[f.meter,f.cooldowns.s3]);
  assert.ok(resources.every(([meter,cooldown])=>meter<60 && cooldown>0));
  const events=ticks(m,5,()=>[{s1:true,right:true},{s1:true,left:true}]);
  assert.deepEqual(events.map(e=>e.type),['roundStart']);
  assert.deepEqual(m.fighters.map(f=>[f.meter,f.cooldowns.s3]),resources);
  stepMatch(m,{s1:true,right:true},{s1:true,left:true});
  assert.ok(!m.events.some(e=>e.type==='attack'));
  assert.ok(m.fighters[0].x>390 && m.fighters[1].x<890);
  stepMatch(m);stepMatch(m,{s1:true});
  assert.deepEqual(m.events.filter(e=>e.type==='attack').map(e=>e.key),['s1']);
});
test('the deciding round announces its warning once before players can fight',()=>{
  const m=createMatch('hamel','shreya',{introFrames:3,roundOverFrames:1});
  const events=ticks(m,3);
  for(const side of [0,1]){
    m.fighters[side].hp=0;events.push(...ticks(m,5));
  }
  assert.equal(m.round,3);assert.deepEqual(m.wins,[1,1]);
  assert.deepEqual(events.filter(e=>e.type==='suddenDeath'||e.type==='roundStart').map(e=>e.type),
    ['roundStart','roundStart','suddenDeath','roundStart']);
});
test('the round card credits a knockout on the last tick and preserves a points decision',()=>{
  const m=setup('hamel','hugo',90);
  m.fighters[1].hp=1;
  stepMatch(m,{light:true});
  const {spec,frame}=m.fighters[0].action;
  m.clock=spec.start-frame;
  ticks(m,spec.start-frame);
  assert.deepEqual(m.roundResults,[{winner:0,finish:'ko',hp:[100,0],move:spec.name,sudden:false}]);
  ticks(m,2);
  m.fighters[0].hp=47;
  m.clock=1;
  stepMatch(m);
  assert.deepEqual(m.roundResults[1],{winner:1,finish:'time',hp:[47,100],move:undefined,sudden:false});
  assert.equal(m.roundResults[0].move,spec.name);
});
test('a simultaneous knockout records only the eventual sudden-death winner',()=>{
  const m=setup('hamel','hamel',90);
  m.fighters.forEach(f=>{f.hp=1;});
  const trade=ticks(m,15,i=>i===0?[{light:true},{light:true}]:[{},{}]);
  assert.equal(trade.filter(e=>e.knockout).length,2);
  assert.equal(m.overtime,true);
  assert.deepEqual(m.roundResults,[]);
  m.fighters[1].x=m.fighters[0].x+90;
  const finish=ticks(m,15,i=>[{},i===0?{light:true}:{}]).find(e=>e.knockout);
  assert.deepEqual(m.roundResults,[{winner:1,finish:'ko',hp:[0,1],move:finish.name,sudden:true}]);
});
test('simultaneous active strikes trade regardless of side',()=>{
  const m=setup('hamel','hamel',90);
  const ev=ticks(m,50,i=>i===0?[{heavy:true},{heavy:true}]:[{},{}]);
  assert.deepEqual(ev.filter(e=>e.type==='hit').map(e=>e.side),[0,1]);
  assert.equal(m.fighters[0].hp,m.fighters[1].hp);
});
test('seeded replays match and repeated CPU queries do not advance the brain',()=>{
  const a=createMatch('shreya','chris',{seed:897}), b=createMatch('shreya','chris',{seed:897});
  for(let i=0;i<2600&&a.phase!=='matchOver';i++){
    const l=cpuInput(a,0);assert.deepEqual(cpuInput(a,0),l);
    stepMatch(a,l,cpuInput(a,1));stepMatch(b,cpuInput(b,0),cpuInput(b,1));
  }assert.deepEqual(a,b);
});

test('Every Street has two flight lanes, matching costs and distinct defenses',()=>{
  function cast(low,defend) {
    const m=setup('bryan','hugo',260);
    const events=[],lanes=new Set();
    let tour=0;
    for(let i=0;i<90;i++) {
      stepMatch(m,i===0?{s1:true,crouch:low}:{},defend(i));
      if(i===0) assert.equal(m.fighters[0].cooldowns.s1,82);
      tour=Math.max(tour,m.fighters[1].tour);
      for(const p of m.projectiles)lanes.add(p.kind+':'+(WORLD.floor-p.y));
      events.push(...m.events);
    }
    assert.deepEqual([...lanes],[low?'routeLow:40':'route:145']);
    return {m,tour,contact:events.find(e=>e.type==='block'||e.type==='hit')};
  }
  const high=cast(false,()=>({})), ankle=cast(true,()=>({}));
  assert.equal(high.tour,68);assert.equal(ankle.tour,68);
  assert.equal(high.contact.damage,ankle.contact.damage);
  assert.equal(high.contact.kind,'route');assert.equal(ankle.contact.kind,'routeLow');
  assert.equal(high.m.fighters[0].meter,ankle.m.fighters[0].meter);
  assert.equal(cast(false,()=>({crouch:true})).contact,undefined);
  assert.equal(cast(false,()=>({guard:true})).contact.type,'block');
  assert.equal(cast(true,()=>({guard:true})).contact.type,'hit');
  const guarded=cast(true,()=>({guard:true,crouch:true}));
  assert.equal(guarded.contact.type,'block');assert.equal(guarded.tour,0);
  assert.equal(cast(true,i=>({jump:i===14})).contact,undefined);
});
test('Every Street latches the pressed direction through startup, recovery and input buffering',()=>{
  for(const requestLow of [false,true]) {
    const m=setup('bryan','hugo',640);
    stepMatch(m,{light:true});
    ticks(m,10);
    stepMatch(m,{s1:true,crouch:requestLow});
    assert.equal(m.fighters[0].action.key,'light','the special was buffered');
    let castFrames=0;
    for(let i=0;i<46;i++) {
      stepMatch(m,{crouch:!requestLow});
      const f=m.fighters[0];
      if(f.action?.key==='s1') {
        castFrames++;
        assert.equal(f.action.kind,requestLow?'routeLow':'route');
        assert.equal(f.low,requestLow,'switching direction must not switch the cast or hurtbox');
      }
    }
    assert.ok(castFrames>=35);
  }
  const m=setup('bryan','chris',460);
  ticks(m,9,()=>[{right:true},{}]);
  const x=m.fighters[0].x;
  stepMatch(m,{s1:true,crouch:true});
  ticks(m,32,()=>[{right:true},{}]);
  assert.equal(m.fighters[0].x,x,'the low cast stays planted');
});
test('CPU Bryan uses both routes through the player input interface',()=>{
  const seen=new Set();
  for(let seed=1;seed<15 && seen.size<2;seed++) {
    const m=createMatch('bryan','chris',{seed:seed*113,introFrames:0});
    for(let i=0;i<3000 && m.phase!=='matchOver';i++) {
      stepMatch(m,cpuInput(m,0),cpuInput(m,1));
      for(const e of m.events)if(e.type==='attack'&&e.side===0&&e.key==='s1')seen.add(e.kind);
    }
  }
  assert.deepEqual([...seen].sort(),['route','routeLow']);
});
test('Quail Storm emits one bird from each kick and cannot cancel out of its recovery',()=>{
  const m=setup('shreya','hugo',610);
  const releases=[],seen=new Set();
  let followup;
  for(let i=0;i<58;i++) {
    stepMatch(m,{s3:i===0,light:i===36||i===46});
    const f=m.fighters[0];
    for(const p of m.projectiles)if(!seen.has(p.id)) {
      seen.add(p.id);
      releases.push([f.action?.frame,p.index,WORLD.floor-p.y]);
      assert.equal(p.age,1);
      assert.equal(p.x-f.x,81+p.speed,'shot starts at extended foot');
    }
    if(m.events.some(e=>e.type==='attack'&&e.key==='light'))followup=i+1;
  }
  assert.deepEqual(releases,[[14,0,103],[23,1,126],[32,2,92]]);
  assert.equal(followup,51,'a late buffer activates only after the last kick recovers');
});
test('the three-kick volley can be interrupted and a blocked volley can be punished',()=>{
  const stuff=setup('shreya','hugo',95);
  const ev=ticks(stuff,65,i=>[i===0?{s3:true}:{},i===1?{light:true}:{}]);
  assert.ok(ev.some(e=>e.type==='hit'&&e.side===1));
  assert.ok(!ev.some(e=>e.type==='hit'&&e.key==='s3'));
  const punish=setup('shreya','hugo',110);
  let blocks=0,responded=false,counter=false;
  for(let i=0;i<120;i++) {
    const f=punish.fighters[0],frame=f.action?.frame;
    const canRespond=!responded && frame>=32 && !punish.fighters[1].blockStun;
    if(canRespond)responded=true;
    stepMatch(punish,i===0?{s3:true}:{},canRespond?{s2:true}:{guard:!responded});
    for(const e of punish.events) {
      if(e.type==='block'&&e.side===0)blocks++;
      if(e.type==='hit'&&e.side===1&&frame>=32&&frame<50)counter=true;
    }
  }
  assert.equal(blocks,3);assert.ok(counter,'a dash strike fits in the recovery window');
});
test('Shreya has a faster ground step and her longer grounded kick reaches outside jab range',()=>{
  for(const [id,connects] of [['shreya',true],['hamel',false]]) {
    const m=setup(id,'chris',123);
    const e=ticks(m,18,i=>[i===0?{light:true}:{},{}]);
    assert.equal(e.some(x=>x.type==='hit'&&x.kind==='quickKick'),connects);
    assert.equal(m.fighters[1].hp<100,connects);
  }
  const a=setup('shreya','bryan',440),b=setup('hamel','bryan',440);
  ticks(a,8,()=>[{right:true},{}]);ticks(b,8,()=>[{right:true},{}]);
  assert.ok(a.fighters[0].x>b.fighters[0].x+3);
});

test('a jump and attack pressed on the same tick use airborne frame data',()=>{
  for(const [key,name] of [['light','Air Jab'],['heavy','Jump Strike']]) {
    const m=setup('hamel','chris',95);
    stepMatch(m,{jump:true,[key]:true});
    const f=m.fighters[0];
    assert.ok(f.y<WORLD.floor);
    assert.equal(f.action.name,name);
    assert.equal(f.action.spec.level,'overhead');
  }
});
test('a buffered heavy remembers whether down was pressed',()=>{
  for(const crouch of [true,false]) {
    const m=setup('hamel','chris',350);
    stepMatch(m,{light:true});
    ticks(m,10);
    stepMatch(m,{heavy:true,crouch});
    ticks(m,6,()=>[{crouch:!crouch},{}]);
    assert.equal(m.fighters[0].action.kind,crouch?'sweep':'heavy');
  }
});
test('a late jump tap fires on the first free frame after landing or attack recovery',()=>{
  for(const side of [0,1])for(const [opener,firstFree] of [[{jump:true},46],[{s2:true},37]]) {
    for(const early of [3,4]) {
      const m=setup('hamel','hamel',500),f=m.fighters[side];
      for(let tick=1;tick<=firstFree;tick++) {
        const input=tick===1?opener:{jump:tick===firstFree-early};
        stepMatch(m,...(side?[{},input]:[input,{}]));
        if(tick===firstFree-1)assert.equal(f.y,WORLD.floor);
      }
      assert.equal(f.y<WORLD.floor,early===3);
    }
  }
});
test('a fresh jump during projectile hit stop fires on the first live tick',()=>{
  for(const held of [false,true]) {
    const m=setup('chris','hamel',600);
    stepMatch(m,{s1:true});
    while(m.tick<100 && !m.freeze)stepMatch(m);
    assert.ok(m.freeze>1);
    assert.equal(m.fighters[0].action,null,'the ranged attacker is free to jump');
    stepMatch(m,{jump:true});
    while(m.freeze)stepMatch(m,{jump:held});
    assert.equal(m.fighters[0].y,WORLD.floor);
    stepMatch(m,{jump:held});
    assert.ok(m.fighters[0].y<WORLD.floor);
    ticks(m,55,()=>[{jump:held},{}]);
    assert.equal(m.fighters[0].y,WORLD.floor,'one press starts one jump');
  }
});

test('Rookie gives the player a short opening after a clean hit, then resumes the fight',()=>{
  const m=createMatch('hamel','chris',{seed:37493,introFrames:0});
  let hitAt=-1000, pausedTicks=0, attackedAgain=false;
  while(m.tick<700 && !attackedAgain) {
    const reply=cpuInput(m,1,'easy');
    assert.deepEqual(cpuInput(m,1,'easy'),reply,'polling twice should not change the input');
    if(m.tick-hitAt<32) {
      assert.deepEqual(reply,{},'no new attack, movement, or guard during the opening');
      pausedTicks++;
    }
    stepMatch(m,{},reply);
    for(const event of m.events) {
      if(event.side!==1)continue;
      if(event.type==='attack' && hitAt>=0)attackedAgain=true;
      if(event.type==='hit')hitAt=m.tick;
    }
  }
  assert.ok(pausedTicks>=32);
  assert.ok(attackedAgain,'the CPU should keep playing');
});

test('switching seats preserves the direction of a flashcard thrown during a cross-up',()=>{
  const [left,right]=replayCrossUp(86, (tick)=>[
    {right:tick<42,jump:tick===0},
    {s1:tick===19}
  ]);
  assert.equal(left.attackerHp,right.attackerHp);
  assert.deepEqual(left.projectileDirections,[-1]);
  assert.deepEqual(right.projectileDirections,[1]);
});

test('back guard blocks the same jumping strike from either player seat',()=>{
  const runs=replayCrossUp(187, (tick)=>[
    {right:tick<42,jump:tick===0,heavy:tick===23},
    {right:tick>=23}
  ]);
  for(const run of runs) {
    assert.deepEqual(run.contacts,['block']);
    assert.equal(run.defenderHp,100);
  }
});

// Reproduce the same jump from both corners with inputs reflected horizontally.
function replayCrossUp(distance,controls) {
  const mirror=({left=false,right=false,...rest})=>({...rest,left:right,right:left});
  return [0,1].map(jumper=>{
    const m=createMatch(jumper?'chris':'shreya',jumper?'shreya':'chris',{seed:55,introFrames:0});
    const guard=1-jumper,origin=420,stageWidth=WORLD.width;
    m.fighters[jumper].x=jumper?stageWidth-origin:origin;
    m.fighters[guard].x=jumper?stageWidth-origin-distance:origin+distance;
    const contacts=[],projectileDirections=[];
    for(let t=0;t<85;t++) {
      const [jumpInput,guardInput]=controls(t);
      stepMatch(m,...(jumper?[mirror(guardInput),mirror(jumpInput)]:[jumpInput,guardInput]));
      for(const p of m.projectiles) if(p.owner===guard && p.age===1)projectileDirections.push(p.dir);
      for(const e of m.events) if(e.type==='hit'||e.type==='block')contacts.push(e.type);
    }
    return {attackerHp:m.fighters[jumper].hp,defenderHp:m.fighters[guard].hp,contacts,projectileDirections};
  });
}
test('Ravioli pulls through counterattacks and brings both seats back, even at a wall or after a reflection',()=>{
  for(const side of [0,1])for(const corner of [false,true])for(const reflected of [false,true]){
    const m=side?setup('hamel','bryan'):setup('bryan','hamel');
    const victimSide=reflected?side:1-side, direction=victimSide?1:-1;
    const victim=m.fighters[victimSide], other=m.fighters[1-victimSide];
    victim.x=corner?(direction>0?WORLD.right-12:WORLD.left+12):WORLD.width/2;
    other.x=victim.x-500*direction;
    for(let tick=0;!victim.tour;tick++){
      assert.ok(tick<140,'the original or returned route must connect');
      const inputs=[{},{}];
      if(tick===0)inputs[side].s1=true;
      if(reflected && tick===31)inputs[1-side].s2=true;
      stepMatch(m,...inputs);
    }
    assert.ok(victim.stun>=12 && victim.stun<=24,'hitstun lasts only a fraction of the walk');
    const home=victim.x, outbound=corner?-direction:direction;
    assert.equal(fighterStatus(victim),'BERKELEY · 99% MAPPED');
    let peak=0, travel=0, previous=home, attacked=false, guarded=false;
    for(let tick=0;victim.tour;tick++){
      assert.ok(tick<105,'the pull must release');
      const stunned=victim.stun>1, inputs=[{},{}];
      inputs[victimSide]={light:tick%4===0 && !attacked,guard:attacked};
      stepMatch(m,...inputs);
      if(victim.tour)assert.equal(fighterStatus(victim),victim.tourDir===outbound?'BERKELEY · 99% MAPPED':'LAP 2 OF BERKELEY');
      if(m.events.some(e=>e.type==='attack'&&e.side===victimSide)){
        assert.ok(!stunned,'a counterattack cannot beat the initial stun');
        if(victim.tour)attacked=true;
      }
      if(victim.tour && victim.guard)guarded=true;
      const step=Math.abs(victim.x-previous);
      assert.ok(step<24 && victim.x>=WORLD.left && victim.x<=WORLD.right);
      peak=Math.max(peak,(victim.x-home)*outbound);
      travel+=step;
      previous=victim.x;
    }
    assert.ok(attacked && guarded,'the victim can attack and guard during the pull');
    assert.ok(peak>=250 && travel>=500,'attacking must not cancel the out-and-back pull');
    assert.ok(Math.abs(victim.x-home)<45,'Ravioli returns the defender near the start');
    const inputs=[{},{}];inputs[victimSide]={jump:true};
    stepMatch(m,...inputs);
    assert.ok(victim.y<WORLD.floor,'normal movement resumes on release');
  }
});
