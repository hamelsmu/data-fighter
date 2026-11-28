import {contact, hurtHeight, shotRadius} from './contact.mjs';
import {fighterById, moveByKind} from './roster.mjs';
export {ROSTER} from './roster.mjs';

// Fixed-step simulation. All durations are in sixtieths of a second.
export const WORLD = Object.freeze({width:1280, height:720, floor:605, left:52, right:1228, roofHeight:900, ceiling:-2085});
const {floor, left, right} = WORLD;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const buttons = ['s3', 's2', 's1', 'heavy', 'light'];
const throwChordFrames=3;
const ascentJabHeight=260;
const roofHitstop=3;
const light = {key:'light',name:'Jab',kind:'jab',start:4,duration:17,damage:5,reach:119,height:105,active:3,stun:14,level:'mid',push:2, cost:0};
const quickKick = {...light,name:'Quickstep Kick',kind:'quickKick',reach:125};
const heavy = {key:'heavy',name:'Heavy Strike',kind:'heavy',start:11,duration:33,damage:12,reach:145,height:100,active:4,stun:20,level:'mid',push:6, cost:0};
const grab = {...heavy,key:'throw',name:'Throw',kind:'throw',start:6,duration:36,reach:99,height:100,damage:10,level:'throw',stun:22,push:11};
const low = {...heavy,name:'Low Sweep',kind:'sweep',height:42,reach:151,level:'low',damage:10};
const rising = {...heavy,name:'Rising Strike',kind:'rising',start:12,duration:32,damage:10,launch:'rising'};
const airHeavy = {...heavy,name:'Jump Strike',kind:'air',start:6,height:37,level:'overhead',reach:141,damage:12};
const airLight = {...light,name:'Air Jab',start:3,height:45,level:'overhead'};
const taunt = {key:'taunt',kind:'taunt',name:'Taunt',start:0,commitment:32,duration:172,cost:0,cooldown:180};
const returnedCore = {...moveByKind.get('prompt'), damage:10, stun:11, speed:15, reach:960};
const counterPalm = {...moveByKind.get('prompt'), push:12};
export const tourTurn = moveByKind.get('route').tour / 2;
const pullSpeed = 10;

function fighter(id,side) {
  return {id,side,name:fighterById.get(id).name,x:side?890:390,y:floor,vx:0,vy:0,facing:side?-1:1,
    hp:100,maxHp:100,meter:60,superMeter:0,reel:0,pose:'idle',action:null,stun:0,blockStun:0,combo:0,lastHit:-1000,
    tour:0,tourDir:0,slow:0,booked:0,sandboxed:0,guard:false,low:false,prev:{},buffer:null,jumpBuffer:0,cooldowns:{s1:0,s2:0,s3:0,taunt:0}};
}
function setSuperMeter(f,value) {
  f.superMeter=fighterById.get(f.id).super?Math.min(100,value):0;
}
function brain(seed) {return {seed:seed>>>0,next:-1,seenTick:-1,control:{},out:{},history:[]};}
function random(brain) {
  brain.seed = (Math.imul(brain.seed,1664525)+1013904223)>>>0;
  return brain.seed/4294967296;
}
export function createMatch(p1Id,p2Id,options={}) {
  if (!fighterById.has(p1Id) || !fighterById.has(p2Id)) throw new RangeError('Unknown fighter');
  const seed = options.seed ?? (Math.random()*4294967296)>>>0;
  const roundSeconds=clamp(Math.round(options.roundSeconds??60),1,180);
  const training=options.training===true;
  const introFrames=training?0:Math.max(0,Math.round(options.introFrames??90));
  const fighters=[fighter(p1Id,0),fighter(p2Id,1)];
  if(training){
    for(const f of fighters){f.x=f.side?695:585; f.meter=100; setSuperMeter(f,100);}
  }
  return {fighters,phase:introFrames?'intro':'fight',round:1,wins:[0,0],roundResults:[],stageLevel:0,roofTick:null,roofSide:null,roofX:null,roofLandTick:null,
    winner:null,roundWinner:null,tick:0,phaseTimer:introFrames,timer:roundSeconds,clock:roundSeconds*60,
    seed,overtime:false,projectiles:[],effects:[],events:[],freeze:0,serial:0,brains:[brain(seed^0x55beef),brain(seed^0x123abc)],
    options:{training,roundSeconds,introFrames,roundOverFrames:Math.max(1,Math.round(options.roundOverFrames??105))}};
}
function effect(m,type,owner,kind,x,y,life,extra) {
  const id=++m.serial;
  m.effects.push({id,type,owner,kind,x,y,ttl:life,life,...extra});
  return id;
}
function airborne(f) {return f.y<floor || f.vy<0;}
function getMove(f,key,crouch,forward) {
  if(key==='taunt') return taunt;
  if(key==='throw') return grab;
  if(key==='super') return fighterById.get(f.id).super;
  if(key==='light') {
    if(airborne(f))return airLight;
    return f.id==='shreya'?quickKick:light;
  }
  if(key==='heavy') return airborne(f)?airHeavy:crouch?(forward?rising:low):heavy;
  if(f.id==='bryan' && key==='s1' && crouch)return moveByKind.get('routeLow');
  return fighterById.get(f.id).moves.find(s=>s.key===key);
}
function startAction(m,f,{key,crouch,forward,rolledThrow}) {
  const spec=getMove(f,key,crouch,forward);
  const gauge=key==='super'?'superMeter':'meter';
  if (!spec || (f.cooldowns[key]||0)>0 || f[gauge]<spec.cost) return false;
  const special=key[0]==='s';
  if(spec===taunt && (f.action || airborne(f) || f.tour || f.guard || f.low))return false;
  if ((special || key==='throw') && airborne(f)) return false;
  const prev=f.action;
  if (prev) {
    const signature=key==='s1' || key==='s2' || key==='s3';
    const jabLink=prev.key==='light' && (key==='heavy' || key==='throw' || signature);
    const heavyLink=prev.kind==='heavy' && signature;
    // Two physical buttons rarely land on the same tick. Convert only the
    // startup of a standing normal, giving the throw its full startup below.
    const rollingThrow=rolledThrow && prev.throwStarter && prev.frame<=throwChordFrames;
    const hitConfirm=prev.connected && (jabLink || heavyLink) && prev.frame>=prev.spec.start;
    if(!rollingThrow && !hitConfirm)return false;
  }
  const throwStarter=!prev && (spec===light || spec===quickKick || spec===heavy);
  // Each hit in a super shares its cast, including delayed cards and the reel finisher.
  const actionSpec=key==='super'?{...spec,cast:{counter:false}}:spec;
  f.action={key,kind:spec.kind,name:spec.name,frame:0,duration:spec.duration,spec:actionSpec,dir:f.facing,connected:false,hit:false,throwStarter};
  if(spec.kind==='route' || spec.kind==='routeLow') {
    f.low=spec.kind==='routeLow';
    if(f.low)f.vx=0;
  }
  f.guard=false; f[gauge]-=spec.cost;
  if(special) {
    if(spec.cooldown)f.cooldowns[key]=spec.cooldown;
    if(spec.echoDelays)m.effects=m.effects.filter(e=>e.type!=='broadcast'||e.owner!==f.side);
    effect(m,'cast',f.side,spec.kind,f.x+f.facing*38,f.y-(spec.kind==='routeLow'?spec.height:104),spec.start+5,{key});
  }
  if(spec===taunt) {
    f.vx=0;f.cooldowns.taunt=spec.cooldown;
    m.events.push({type:'taunt',side:f.side});
  } else m.events.push({type:'attack',side:f.side,key,name:spec.name,kind:spec.kind});
  return true;
}
// A quarter-circle starts at down, rolls through a diagonal, then finishes
// horizontal. Remember the facing at the start so crossing sides can't mirror it.
function motionSpecial(f,input,key,tick) {
  if(!f.motion && !input.crouch)return;
  const dir=Number(!!input.right)-Number(!!input.left);
  if(input.guard || input.jump || (input.left && input.right)) {f.motion=null; return;}
  if(f.motion && (f.motion.facing!==f.facing || tick-f.motion.start>18)) f.motion=null;
  if(input.crouch && !dir) {
    if(!f.motion || f.motion.turn)f.motion={facing:f.facing,start:tick,turn:0,finish:0};
    else f.motion.start=tick;
    return;
  }
  const roll=f.motion;
  if(!roll)return;
  if(input.crouch && dir && !roll.finish && (!roll.turn || roll.turn===dir))roll.turn=dir;
  else if(!input.crouch && dir && roll.turn===dir)roll.finish ||= tick;
  else if(dir) {f.motion=null;return;}
  if(input.crouch || !roll.finish || tick-roll.finish>5)return;
  const forward=roll.turn===roll.facing;
  const special=key==='light'?(forward?'s1':'s2'):key==='heavy'&&forward?'s3':null;
  if(special){
    f.motion=null;
    if(getMove(f,special))return special;
  }
}
function recordInput(f,input,tick,paused) {
  if(paused && f.buffer)f.buffer.expires++;
  if(input.jump && !f.prev.jump)f.jumpBuffer=4;
  const lightDown=input.light&&!f.prev.light,heavyDown=input.heavy&&!f.prev.heavy;
  if(lightDown)f.lightAt=tick;
  if(heavyDown)f.heavyAt=tick;
  const grab=input.light && input.heavy && (lightDown || heavyDown)
    && Math.abs(f.lightAt-f.heavyAt)<=throwChordFrames;
  const superPressed=input.super&&!f.prev.super&&getMove(f,'super');
  const pressed=superPressed?'super':grab?'throw':buttons.find(k=>input[k]&&!f.prev[k]&&getMove(f,k));
  const key=motionSpecial(f,input,pressed,tick) || pressed;
  if(key) f.buffer={key,crouch:!!input.crouch,forward:!!input[f.facing===1?'right':'left'],
    rolledThrow:key==='throw' && !(lightDown && heavyDown),expires:tick+9};
  if(f.buffer && f.buffer.expires<tick) f.buffer=null;
}
function inDash(a) {return a.frame>a.spec.start-6 && a.frame<=a.spec.start+3;}
function canIntercept(f,dir) {
  const a=f.action;
  return a?.kind==='prompt' && !a.hit && inDash(a) && dir===-a.dir;
}
function intercept(m,f,kind,x,y) {
  f.action.hit=true;
  m.freeze=Math.max(m.freeze,5);
  effect(m,'reveal',f.side,kind,x,y,54);
  m.events.push({type:'intercept',side:f.side,kind});
}
// Air travel is authoritative. The guest draws the same feet, velocity and pose.
const launchProfiles={
  heavy:[7.8,11.5], throw:[9,13.5], special:[9.5,16], rising:[4.6,23.5], sky:[4.6,31.2], super:[7.5,31.2], breakthrough:[12,64],
  smallKO:[4.5,6], heavyKO:[8.5,14], ko:[13,19]
};
function impact(m,f,type,dir,x,y,life) {
  const id=effect(m,type,f.side,type,x,y,life,{dir});
  m.events.push({id,type,side:f.side,dir,tick:m.tick,x,y,life});
}
function startLaunch(m,f,dir,profile) {
  const [speed,lift]=launchProfiles[profile];
  const deep=profile==='breakthrough', sky=deep||profile==='sky'||profile==='super';
  const ordinary=profile==='heavy'||profile==='throw'||profile==='special';
  f.flight={age:0,wall:false,deep,sky,ordinary,bounce:sky||profile==='rising'||profile==='heavyKO'||profile==='ko',caught:false};
  f.facing=-dir;f.vx=dir*speed;f.vy=ordinary?-Math.min(lift,f.stun*.54):-lift;f.pose='launch';f.low=f.guard=false;
  impact(m,f,'launch',dir,f.x,f.y-93,13);
}
function advanceLaunch(m,f) {
  const air=f.flight,dir=Math.sign(f.vx);
  air.age++;
  if(air.ordinary)f.vx*=.93;
  const x=f.x+f.vx;
  const previousY=f.y;
  f.x=clamp(x,left,right);f.y=Math.min(floor,f.y+f.vy+(air.roofTravel||0));
  air.roofTravel=0;
  if(f.y<WORLD.ceiling){f.y=WORLD.ceiling;f.vy=0;}
  // Fighting continues on the upper venue until the next round.
  const roofY=floor-WORLD.roofHeight;
  if(!m.stageLevel && air.sky && previousY>roofY && f.y<=roofY){
    // Hold at the slab on contact. Keep the fraction of this step past its face
    // so the launch follows its original arc when hitstop ends.
    air.roofTravel=f.y-roofY;f.y=roofY;
    m.freeze=Math.max(m.freeze,roofHitstop);
    m.stageLevel=1;m.roofTick=m.tick;m.roofSide=f.side;m.roofX=f.x;
    impact(m,f,'roofBreak',dir,f.x,roofY,42);
  }
  if(x!==f.x && !air.wall){
    air.wall=true;
    impact(m,f,'wall',dir,f.x,f.y-85,16);
    f.vx*=-0.38;
  }
  if(f.y<floor){f.vy+=air.sky?.91:1.18;return;}
  if(air.bounce){
    air.bounce=false;f.pose='rebound';
    impact(m,f,'bounce',dir,f.x,floor,14);
    f.vy=-Math.min(8,f.vy*.36);f.vx*=.48;
    return;
  }
  impact(m,f,'land',dir,f.x,floor,12);
  f.flight=null;f.vx=f.vy=0;
  const knockedOut=f.hp===0 && !m.options.training;
  f.pose=knockedOut?'ko':'knockdown';f.stun=knockedOut?0:Math.max(f.stun,air.ordinary?1:8);
}
function advanceFreeFall(f) {
  f.y=clamp(f.y+f.vy,WORLD.ceiling,floor);
  if(f.y===WORLD.ceiling && f.vy<0)f.vy=0;
  f.vy=f.y<floor?Math.min(f.spikeFall||Infinity,f.vy+0.77):0;
  if(f.y===floor && f.spikeFall)delete f.spikeFall;
}
function moveFighter(m,f,input) {
  if(f.sandboxed){
    if(f.jumpBuffer)--f.jumpBuffer;
    return;
  }
  if(f.flight || f.pose==='knockdown' && f.stun){
    if(input.jump && (f.pose==='rebound'||f.pose==='knockdown'))f.jumpBuffer=4;
    else if(f.jumpBuffer)--f.jumpBuffer;
    if(f.flight)advanceLaunch(m,f);
    return;
  }
  const grounded=f.y>=floor;
  const free=!f.stun&&!f.blockStun&&!f.reel;
  const stick=Number(!!input.right)-Number(!!input.left);
  f.low=grounded && !f.stun && (f.action?.kind==='routeLow' || (!!input.crouch && (!f.action || f.action.spec.level==='low')));
  f.guard=!!(input.guard||stick===-f.facing) && grounded && !f.stun && !f.reel && !f.action;
  const foe=m.fighters[1-f.side],targetFlight=foe.flight;
  const canChase=targetFlight?.sky && targetFlight.bounce && foe.vy<0 && !targetFlight.chased && !targetFlight.caught &&
    (!f.action || f.action.connected && (f.action.kind==='rising' || f.action.key==='super'));
  if(canChase && grounded && (f.jumpBuffer || input.jump))targetFlight.chaseQueued=true;
  const chase=canChase && targetFlight.age>=12;
  if (free && grounded && !f.tour && (canChase ? chase && targetFlight.chaseQueued : f.jumpBuffer && !f.action)) {
    if(chase){f.action=null;targetFlight.chased=true;}
    f.vy=chase?(targetFlight.deep?-78:-45):-16.7; f.vx=stick*fighterById.get(f.id).speed; f.guard=false; f.low=false;
    f.jumpBuffer=0;
  } else if (f.jumpBuffer) --f.jumpBuffer;
  if(targetFlight?.pursuitAt && !targetFlight.caught && foe.vy<0 && targetFlight.age>=targetFlight.pursuitAt && free && !grounded && input.jump){
    targetFlight.pursuitAt=0;f.vy=-77;
  }
  // After closing the first gap, spend the chase impulse. A missed jab should
  // leave both fighters on the original arc instead of sending the pursuer upstairs.
  if(targetFlight?.chased && !targetFlight.caught && foe.vy<0 && f.y<floor && f.y<=foe.y+55){
    if(!targetFlight.deep)f.vy=Math.max(f.vy,foe.vy-3);
    else if(targetFlight.pursuitAt===0)f.vy=Math.max(f.vy,foe.vy-10);
    if(targetFlight.deep && f.y<foe.y-82)f.vy=Math.max(f.vy,foe.vy);
  }
  const command=f.buffer || (input.taunt && !f.prev.taunt ? taunt : null);
  if(free && command && startAction(m,f,command)) f.buffer=null;
  if(grounded && f.vy===0) {
    if (free && !f.action) {
      const pace=fighterById.get(f.id).speed*(f.slow?0.54:1);
      f.vx = f.low?0:stick*pace*(input.guard?0.32:stick===-f.facing?0.78:1);
    } else f.vx*=0.80;
  } else if (!f.stun && !f.action) {
    // Holding toward closes the gap after a long-range super. Releasing the
    // direction keeps the regular aerial drift and leaves a mistimed jab open.
    const catchingUp=targetFlight?.chased && (foe.x-f.x)*stick>90;
    const pace=catchingUp?19:7.2;
    f.vx=clamp(f.vx+stick*(catchingUp?1.2:.18),-pace,pace);
  }
  if (f.action) {
    const a=f.action;
    ++a.frame;
    if (a.kind==='auraFarm') f.vx=0;
    if (a.kind==='shadowExchange' && a.frame===a.spec.start-1 && Math.abs(foe.x-f.x)<=a.spec.reach && (foe.x-f.x)*a.dir>=0) {
      // Leave room for both bodies even when exchanging against the wall.
      f.x=clamp(foe.x+a.dir*86,left,right);
      foe.x=f.x-a.dir*86;
      f.facing=a.dir=-a.dir;
      f.vx=0;
    } else if (a.spec.dash && inDash(a) && (a.kind!=='shadowExchange' || a.frame<a.spec.start)) f.vx=a.dir*a.spec.dash;
  }
  // The lead keeps pulling through attacks and guard. Pause one tick at the turn.
  if(f.tour===tourTurn)f.tourDir=-f.tourDir;
  const dx=f.tour?(f.tour===tourTurn?0:f.tourDir*pullSpeed):f.vx;
  f.x=clamp(f.x+dx,left,right);
  advanceFreeFall(f);
  f.pose=f.stun || f.reel?'hit':f.action?(f.action.key[0]==='s'?'special':f.action.key==='throw'?'heavy':f.action.key):
    f.y<floor?'jump':f.guard&&input.guard?'guard':f.low?'crouch':(f.tour || Math.abs(f.vx)>1)?'walk':'idle';
  if(f.blockStun && !f.stun) f.pose='guard';
}
function separate([a,b]) {
  if(Math.abs(a.y-b.y)>119) return;
  const d=b.x-a.x;
  const overlap=86-Math.abs(d);
  if (overlap<=0) return;
  const dir=d===0?a.facing:Math.sign(d);
  if(a.sandboxed || b.sandboxed){
    if(!a.sandboxed)a.x=clamp(b.x-dir*86,left,right);
    if(!b.sandboxed)b.x=clamp(a.x+dir*86,left,right);
    return;
  }
  a.x=clamp(a.x-dir*overlap/2,left,right);
  b.x=clamp(a.x+dir*86,left,right);
  a.x=clamp(b.x-dir*86,left,right);
}
function flight(m,owner,spec,x,y,dir,index=0) {
  return {id:++m.serial,owner,key:spec.key,kind:spec.kind,x,y,baseY:y,dir,speed:spec.speed,
    range:spec.reach,traveled:0,age:0,index,spec};
}
function projectile(m,f,a,index) {
  let s=hitStep(a.spec,index);
  if(s.kind==='autoMode'){
    const low=random(m)<.5;
    s={...s,height:low?40:147,level:low?'low':'overhead'};
  }
  const height=s.shotHeights?.[index] ?? s.height+(s.spread||0)*index;
  const y=f.y-height;
  const x=f.x+a.dir*(s.launchOffset||49);
  releaseProjectile(m,f.side,s,x,y,a.dir,index);
  if(s.echoDelays)effect(m,'broadcast',f.side,s.kind,x,y,s.echoDelays.at(-1),{dir:a.dir});
}
function releaseProjectile(m,side,s,x,y,dir,index) {
  if(s.kind==='quail' || s.kind==='python' || s.echoDelays)m.events.push({type:'release',side,key:s.key,kind:s.kind,index});
  m.projectiles.push(flight(m,side,s,x,y,dir,index));
}
function advanceBroadcasts(m) {
  for(const source of m.effects) {
    if(source.type!=='broadcast')continue;
    const s=moveByKind.get(source.kind);
    source.ttl--;
    const elapsed=source.life-source.ttl;
    const echo=s.echoDelays.indexOf(elapsed);
    if(echo>=0)releaseProjectile(m,source.owner,{...s,...s.echo},source.x,source.y,source.dir,echo+1);
    if(!source.ttl)m.effects=m.effects.filter(e=>e!==source);
  }
}
function hitStep(spec,index) {
  if(!spec.damageSteps)return spec;
  return {...spec,damage:spec.damageSteps[index],
    reach:spec.reachSteps?.[index]??spec.reach,height:spec.heightSteps?.[index]??spec.height};
}
// Shared by hit detection and the Training overlay. Return a still-active strike only once.
export function activeMelee(a,includeSpent=false) {
  if(!a || a.spec.speed || a.key==='taunt')return null;
  const s=a.spec;
  const index=s.strikes?s.strikes.findIndex(start=>a.frame>=start && a.frame<start+s.active):0;
  if(index<0 || a.frame<s.start || (!s.strikes && a.frame>=s.start+s.active))return null;
  if(s.confirmFirst && index>0 && !a.connected)return null;
  if(!includeSpent && (s.strikes?a.lastStrike===index:a.hit))return null;
  return {spec:hitStep(s,index),index};
}
export function meleeRange(f,spec) {
  const {dir,markX}=f.action;
  if(spec.charge)return [f.x-spec.reach,f.x+spec.reach];
  if(spec.markRadius)return [markX-spec.markRadius,markX+spec.markRadius];
  const back=f.x-dir*contact.meleeBehind,front=f.x+dir*spec.reach;
  return [Math.min(back,front),Math.max(back,front)];
}
function attackHits(m,f,target,hits) {
  const a=f.action;
  if (!a || a.key==='taunt') return;
  const s=a.spec;
  if(s.markRadius && a.frame===1){
    const gap=(target.x-f.x)*a.dir;
    a.markX=f.x+a.dir*clamp(gap,0,s.reach-s.markRadius);
  }
  if(s.charge && s.strikes.includes(a.frame))setSuperMeter(f,f.superMeter+s.charge);
  if (s.speed) {
    const offset=a.frame-s.start;
    const shots=s.echoDelays?1:s.hits;
    if(offset>=0 && offset%s.gap===0 && offset/s.gap<shots)projectile(m,f,a,offset/s.gap);
  } else {
    const strike=activeMelee(a);
    if(!strike)return;
    const [minX,maxX]=meleeRange(f,strike.spec);
    const attackY=f.y-strike.spec.height;
    if((s.level!=='throw' || target.y===floor) && target.x>=minX && target.x<=maxX && attackY>=target.y-hurtHeight(target)-contact.aboveHead && attackY<=target.y+contact.belowFeet) {
      const dir=s.charge ? Math.sign(target.x-f.x)||a.dir : a.dir;
      hits.push({...strike,owner:f.side,dir,x:target.x-a.dir*19,y:clamp(attackY,target.y-hurtHeight(target),target.y)});
    }
  }
}
function collectAttacks(m) {
  const hits=[];
  m.fighters.forEach((f,i)=>attackHits(m,f,m.fighters[1-i],hits));
  // Both hitboxes are known before a simultaneous palm can spend its counter window.
  for(const h of hits) {
    const attacker=m.fighters[h.owner], defender=m.fighters[1-h.owner];
    if(h.spec.key[0]!=='s' || h.spec.kind==='prompt' || !canIntercept(defender,h.dir))continue;
    intercept(m,defender,h.spec.kind,h.x,h.y);
    return [{owner:defender.side,spec:counterPalm,countered:h.spec.kind,dir:-h.dir,x:attacker.x+h.dir*19,y:h.y}];
  }
  for(const h of hits) {
    const a=m.fighters[h.owner].action;
    a.hit=true;
    if(a.spec.strikes)a.lastStrike=h.index;
  }
  return hits;
}
function advanceProjectiles(m,hits) {
  for (const p of m.projectiles) {
    p.age++;p.x+=p.dir*p.speed;p.traveled+=p.speed;
    if(p.spec.rise)p.y=p.baseY-p.spec.rise*Math.min(1,p.age/6);
    if(p.spec.osc) {
      const wave=p.spec.shotHeights
        ? Math.sin((p.age-1)*0.14)*(p.index===1?-1:1)
        : Math.sin(p.age*0.14+p.index*1.9);
      p.y=p.baseY+wave*p.spec.osc;
    }
    if(p.traveled>p.range||p.x<left-75||p.x>right+75) p.dead=true;
  }
  // Opposing shots can cancel in flight. Multiple shots keep their own hit records.
  for (let i=0;i<m.projectiles.length;i++) {
    const a=m.projectiles[i];
    if(a.dead) continue;
    for(let j=i+1;j<m.projectiles.length;j++) {
      const b=m.projectiles[j];
      const clashHeight=a.spec.pierce || b.spec.pierce?62:40;
      if(!b.dead && b.owner!==a.owner && Math.abs(a.x-b.x)<34 && Math.abs(a.y-b.y)<clashHeight) {
        const survivor=a.spec.pierce && !a.pierced && b.key!=='super'?a:
          b.spec.pierce && !b.pierced && a.key!=='super'?b:null;
        a.dead=a!==survivor;b.dead=b!==survivor;
        if(survivor)survivor.pierced=true;
        effect(m,'burst',a.owner,'clash',(a.x+b.x)/2,(a.y+b.y)/2,15);
        if(a.dead)break;
      }
    }
  }
  for(const [i,p] of m.projectiles.entries()) {
    if(p.dead) continue;
    const target=m.fighters[1-p.owner];
    const radius=shotRadius(p.spec);
    if((p.spec.rise && target.low) || p.y<target.y-hurtHeight(target)-radius || p.y>target.y+radius)continue;
    const a=target.action, dx=p.x-target.x;
    if(!p.returned && canIntercept(target,p.dir) && dx*a.dir>=-radius && dx*a.dir<=68+radius) {
      intercept(m,target,p.kind,p.x,p.y);
      const {level,slow,tour,status,push}=p.spec;
      const spec={...returnedCore,level,slow,tour,status,push,stun:status||tour?p.spec.stun:returnedCore.stun};
      m.projectiles[i]={...flight(m,target.side,spec,p.x,p.y,a.dir,p.index),kind:p.kind,returned:true};
      continue;
    }
    const slip=a?.spec.slip && a.frame>=4 && a.frame<a.spec.start+4;
    if(!slip && Math.abs(dx)<=contact.halfWidth+radius) {
      p.dead=true;hits.push({owner:p.owner,spec:p.spec,dir:p.dir,x:p.x,y:p.y,index:p.index,countered:p.returned?p.kind:null});
    }
  }
  m.projectiles=m.projectiles.filter(p=>!p.dead);
}
function launchFor(s,index) {
  if(s.launch===false || s.status || s.tour || s.echoDelays)return null;
  if(s.launch)return index==null||index===(s.hits||1)-1?s.launch:null;
  if(s.kind==='heavy'||s.kind==='throw')return s.kind;
  if(['book','coffee','gradient'].includes(s.kind)||s===counterPalm)return 'special';
  if(s.key==='s3' && index===(s.hits||1)-1)return 'special';
  return null;
}
function advanceReels(m,hits) {
  for(const dst of m.fighters) {
    if(!dst.reel)continue;
    const src=m.fighters[1-dst.side], a=src.action;
    if(!a?.spec.reel) { dst.reel=0;continue; }
    const mark=clamp(src.x+a.dir*91,left,right);
    dst.x+=(mark-dst.x)/dst.reel;
    dst.y+=(floor-dst.y)/dst.reel;
    dst.vx=dst.vy=0;
    if(--dst.reel===0) {
      hits.push({owner:src.side,spec:{...a.spec,...a.spec.finisher,reel:0},dir:a.dir,index:1,x:dst.x,y:dst.y-100});
    }
  }
}
function resolveHit(m,h,defense) {
  const src=m.fighters[h.owner], dst=m.fighters[1-h.owner], s=h.spec;
  if(dst.flight?.caught || dst.pose==='knockdown' && dst.stun)return;
  const blocked=s.level!=='throw' && defense.guard && (s.level!=='low'||defense.low) && (s.level!=='overhead'||!defense.low);
  const chained=!!dst.flight || m.tick-src.lastHit<43 && (dst.stun>0 || (s.finisher && h.index===1));
  let damage;
  if(blocked) {
    damage=!m.overtime && s.cost?Math.min(s.chip??1,Math.max(0,dst.hp-1)):0;
    dst.blockStun=8;dst.vx=h.dir*3.2;dst.pose='guard';
  } else {
    if(dst.sandboxed)dst.stun=dst.sandboxed=0;
    if(dst.spikeFall)delete dst.spikeFall;
    src.combo=chained?src.combo+1:1;
    src.lastHit=m.tick;
    const power=['light','heavy','throw'].includes(s.key) ? fighterById.get(src.id).normalDamageScale??1 : 1;
    damage=Math.max(2,Math.round(s.damage*power*0.88*Math.max(0.65,1-(src.combo-1)*0.075)));
    dst.stun=Math.max(dst.stun,s.stun);dst.blockStun=0;dst.pose='hit';dst.action=null;dst.guard=false;
    dst.vx=h.dir*(s.push||4.5);
    if(s.tour){
      dst.tour=s.tour;
      const space=h.dir>0?right-dst.x:dst.x-left;
      dst.tourDir=space>=(tourTurn-1)*pullSpeed?h.dir:-h.dir;
    }
    const currentCast=s.cast && src.action?.spec.cast===s.cast;
    const ownsReel=s.reel && currentCast;
    if(ownsReel) {
      dst.reel=s.reel;dst.vx=0;
      src.action.duration=Math.max(src.action.duration,src.action.frame+s.reel+8);
    }
    if(s.slow)dst.slow=s.slow;
    if(s.status) {
      dst[s.status]=s.stun;
      if(s.status==='sandboxed'){
        dst.vx=dst.vy=0;dst.tour=dst.reel=0;dst.low=false;
      }else effect(m,'stun',src.side,s.kind,dst.x,dst.y-180,s.stun);
    }
    if(dst.flight && (s.tour || s.status || ownsReel))dst.flight=null;
    if(s.cast && defense.lateStartup && dst.y===floor)s.cast.counter=true;
    if(dst.flight){
      const air=dst.flight;
      const lift=air.sky && !air.deep && air.chased && s===airLight &&
        src.vy<0 && dst.vy<0 && floor-dst.y>=ascentJabHeight;
      air.caught=!lift;dst.pose='launch';
      if(lift){
        air.deep=true;air.wall=false;air.pursuitAt=air.age+16;
        dst.vy=-60;dst.vx=h.dir*13;src.vy=-4;src.vx*=.32;
        impact(m,dst,'boost',h.dir,h.x,h.y,20);
      }else if(s.kind==='air'){
        dst.vx=h.dir*8;dst.vy=18;dst.flight.bounce=true;
        if(air.deep && m.stageLevel && floor-dst.y>=WORLD.roofHeight){
          // A connected rooftop spike carries its striker after the victim, with a slower descent.
          src.vy=14;
          src.spikeFall=clamp(14+(floor-src.y)/100,24,39);
        }
        impact(m,dst,'spike',h.dir,dst.x,dst.y-82,14);
      }else{dst.vy=Math.min(dst.vy,-4);}
    }else{
      let profile=launchFor(s,h.index);
      if(profile==='rising' && defense.starting && dst.y===floor)profile='sky';
      if(profile==='super' && s.cast?.counter)profile='breakthrough';
      // A plain standing heavy leaves room for the defender to be hit by a confirmed special.
      const lethal=!m.options.training && damage>=dst.hp;
      if(profile==='heavy' && !airborne(dst) && !defense.starting && !lethal)profile=null;
      const signature=profile==='super'||profile==='breakthrough'||profile==='sky'||profile==='rising';
      if(lethal && !s.tour && !s.status && !signature){
        profile=s.key==='s3' && !s.rise || profile==='special'?'ko':
          s.key==='heavy'||s.key==='throw'||s.key==='s2'?'heavyKO':'smallKO';
      }
      if(profile && !dst.tour && !dst.booked && !dst.sandboxed){
        startLaunch(m,dst,h.dir,profile);
        if(s===counterPalm)dst.vx=h.dir*s.push;
      }
    }
    if(src.action?.key===s.key && (!s.cast || currentCast))src.action.connected=true;
  }
  const knockout=!m.options.training && dst.hp>0 && damage>=dst.hp;
  const dealt=Math.min(dst.hp,damage);
  dst.hp=clamp(dst.hp-damage,0,100);
  if(s.key!=='super')setSuperMeter(src,src.superMeter+(blocked?5:5+dealt));
  setSuperMeter(dst,dst.superMeter+(blocked?9:3+dealt));
  src.meter=clamp(src.meter+(blocked?1:3),0,100);
  dst.meter=clamp(dst.meter+(blocked?2:4),0,100);
  m.freeze=Math.max(m.freeze,blocked?3:s.key==='heavy'?7:5);
  const indexedStrike=s.key==='super'||s.strikes;
  effect(m,blocked?'guard':'hit',src.side,s.kind,h.x,h.y,blocked?12:17,s.echoDelays || indexedStrike?{index:h.index,dir:h.dir}:undefined);
  const event={type:blocked?'block':'hit',side:src.side,target:dst.side,key:s.key,name:s.name,kind:s.kind,damage,combo:src.combo};
  if(h.countered)event.countered=h.countered;
  if(defense.guard && !blocked && (s.level==='low'||s.level==='overhead'))event.guardMiss=s.level;
  if(indexedStrike)event.index=h.index;
  if(knockout)event.knockout=true;
  m.events.push(event);
}
function finishRound(m,side) {
  const hp = m.fighters.map(f => f.hp);
  const move = m.events.find(e => e.knockout && e.side === side)?.name;
  m.roundResults.push({winner:side, finish:hp[1-side]===0?'ko':'time', hp, move, sudden:m.overtime});
  m.roundWinner=side; m.wins[side]++; m.phase='roundOver';m.phaseTimer=m.options.roundOverFrames;
  m.fighters.forEach(f=>{
    f.action=null;f.reel=f.sandboxed=0;
    if(f.side===side){f.flight=null;f.pose='win';}
    else if(!f.flight)f.pose='ko';
  });
  m.projectiles=[];m.freeze=m.roofTick===m.tick?roofHitstop:0;
  m.effects=m.effects.filter(e=>e.type!=='broadcast');
  m.events.push({type:'roundEnd',side});
}
function startRound(m, round) {
  const tied = round === m.round;
  m.round = round;
  m.stageLevel=0;m.roofTick=m.roofSide=m.roofX=m.roofLandTick=null;
  m.overtime = tied || round === 3;
  m.fighters = m.fighters.map(f => {
    const next = fighter(f.id, f.side);
    next.prev.taunt=f.prev.taunt;next.prev.super=f.prev.super;
    next.superMeter=f.superMeter;
    if (m.overtime) next.hp = 1;
    if (tied) { next.meter = f.meter; next.cooldowns = f.cooldowns; }
    return next;
  });
  m.phase=m.options.introFrames?'intro':'fight';m.phaseTimer=m.options.introFrames;m.roundWinner=null;
  m.timer=m.overtime?0:m.options.roundSeconds;m.clock=m.timer*60;
  m.projectiles=[];m.effects=[];m.freeze=0;
  for(const b of m.brains) {b.control={};b.out={};b.next=-1;b.history=[];}
  if(!m.phaseTimer)m.events.push({type:'roundStart',side:null});
  else if(m.overtime)m.events.push({type:'suddenDeath',side:null});
}
function checkRound(m) {
  const [a,b]=m.fighters;
  if (a.hp===b.hp && (a.hp===0 || (m.clock<=0 && !m.overtime))) {
    // A regulation attack already in flight must never decide a fresh one-hit bout.
    startRound(m,m.round);
    return;
  }
  if(a.hp===0||b.hp===0){finishRound(m,a.hp>0?0:1);return;}
  if(m.clock<=0 && a.hp!==b.hp)finishRound(m,a.hp>b.hp?0:1);
}
function recordRoofLanding(m) {
  if(m.roofSide!=null && m.roofLandTick===null && m.fighters[m.roofSide].y===floor)m.roofLandTick=m.tick;
}
function observe(m) {
  for(const [side,b] of m.brains.entries()) {
    const foe=m.fighters[1-side],self=m.fighters[side],a=foe.action;
    const threat=m.projectiles.find(p=>p.owner!==side && (self.x-p.x)*p.dir>=-20 && Math.abs(self.x-p.x)<305);
    b.history.push({x:foe.x,y:foe.y,vx:foe.vx,vy:foe.vy,sky:!!foe.flight?.sky && !foe.flight.caught,deep:!!foe.flight?.deep,attacking:!!a && a.key!=='taunt',activeIn:a?a.spec.start-a.frame:100,
      recovery:a? a.duration-a.frame:0,level:threat?.spec.level==='low'?'low':a?.spec.level||'mid',guard:foe.guard,crouch:foe.low,
      volley:threat?.spec.hits>1 && !threat.spec.echoDelays,projectile:!!threat});
    if(b.history.length>28)b.history.shift();
  }
}
export function stepMatch(m,p1Input={},p2Input={}) {
  m.tick++;m.events=[];
  const inputs=[p1Input||{},p2Input||{}];
  for(const e of m.effects)if(e.type!=='broadcast')e.ttl--;
  m.effects=m.effects.filter(e=>e.ttl>0);
  if(m.phase==='matchOver')return m;
  if(m.phase!=='fight')m.fighters.forEach((f,i)=>{f.prev.taunt=!!inputs[i].taunt;f.prev.super=!!inputs[i].super;});
  if(m.phase==='roundOver') {
    if(m.freeze>0){m.freeze--;return m;}
    for(const f of m.fighters) {
      if(f.flight){advanceLaunch(m,f);continue;}
      advanceFreeFall(f);
      f.x=clamp(f.x+f.vx,left,right);f.vx*=0.87;
    }
    recordRoofLanding(m);
    m.phaseTimer=Math.max(0,m.phaseTimer-1);
    // A breakthrough KO can outlast the normal results delay, including its bounce.
    if(!m.phaseTimer && !m.fighters.some(f=>f.flight?.deep || m.stageLevel && (f.flight || f.y<floor))) {
      if(m.wins.includes(2)) {m.winner=m.wins.indexOf(2);m.phase='matchOver';m.events.push({type:'matchEnd',side:m.winner});}
      else startRound(m,m.round+1);
    }
    return m;
  }
  if(m.phase==='intro') {
    if(--m.phaseTimer<=0){
      // A special held through the tiebreak warning needs a fresh press to attack.
      if(m.overtime){m.fighters[0].prev={...p1Input};m.fighters[1].prev={...p2Input};}
      m.phase='fight';m.events.push({type:'roundStart',side:null});
    }
    return m;
  }
  m.fighters.forEach((f,i)=>recordInput(f,inputs[i],m.tick,m.freeze>0));
  if(m.freeze>0) {
    --m.freeze;m.fighters.forEach((f,i)=>{f.prev={...inputs[i]};});observe(m);return m;
  }
  for(const f of m.fighters) {
    for(const key of ['stun','blockStun','tour','slow','booked','sandboxed'])if(f[key]>0)--f[key];
    for(const key of ['s1','s2','s3','taunt'])if(f.cooldowns[key]>0)--f.cooldowns[key];
    f.meter=Math.min(100,f.meter+0.13);
    if(m.tick-f.lastHit>43 && !m.fighters[1-f.side].flight)f.combo=0;
    if(f.action?.key==='taunt' && f.action.frame>=taunt.commitment){
      const input=inputs[f.side];
      if(f.buffer || f.jumpBuffer || input.left || input.right || input.guard || input.crouch)f.action=null;
    }
    // Both players choose attack and guard directions from the same frame.
    const offset=m.fighters[1-f.side].x-f.x;
    if(!f.action && !f.stun && !f.flight && offset!==0)f.facing=Math.sign(offset);
  }
  m.fighters.forEach((f,i)=>moveFighter(m,f,inputs[i]));
  recordRoofLanding(m);
  separate(m.fighters);
  advanceBroadcasts(m);
  const hits=collectAttacks(m);
  advanceReels(m,hits);
  advanceProjectiles(m,hits);
  const defenses=m.fighters.map(f=>{
    const a=f.action, windup=a?a.spec.start-a.frame:0;
    return {guard:f.guard,low:f.low,starting:windup>0,
      lateStartup:windup>0 && windup<=3 && (a.key==='heavy' || a.key[0]==='s')};
  });
  for(const h of hits)resolveHit(m,h,defenses[1-h.owner]);
  m.fighters.forEach((f,i)=>{if(f.action&&f.action.frame>=f.action.duration)f.action=null;f.prev={...inputs[i]};});
  if(m.options.training){
    for(const e of m.events)if(e.type==='hit' || e.type==='block')m.fighters[e.target].practiceContact=m.tick;
    for(const f of m.fighters){
      f.meter=100;setSuperMeter(f,100);
      const lastContact=f.practiceContact??m.fighters[1-f.side].lastHit;
      if(!f.flight && !f.reel && !f.stun && !f.blockStun && m.tick-lastContact>90)f.hp=f.maxHp;
    }
  } else {
    m.clock=Math.max(0,m.clock-1);m.timer=Math.ceil(m.clock/60);checkRound(m);
  }
  observe(m);return m;
}

// Chance to attack from neutral at range. Up close, all fighters look for an opening.
const rangedPressure={hamel:0.54,shreya:0.385,chris:0.32,hugo:0.66,bryan:0.53,charles:0.52,verrsane:0.54};
const rookiePressure={hamel:0.465,shreya:0.44,chris:0.275,hugo:0.85,bryan:0.48,charles:0.44,verrsane:0.465};
const difficultySettings={
  easy:{lag:10,interval:11,defense:0.68,error:0.19},
  normal:{lag:10,interval:11,defense:0.68,error:0.12},
  hard:{lag:10,interval:10,defense:0.70,error:0.12}
};
function chooseAttack(self,foe,distance,b) {
  const candidates=[];
  function add(key,weight) {candidates.push({key,weight});}
  const grounded=self.y>=floor;
  const antiAir=foe.y<floor-24;
  if(distance<=98 && grounded && foe.y===floor)add('throw',foe.guard?12:0.8);
  if(distance<=getMove(self,'light').reach)add('light',foe.guard?1.4:4.0);
  if(distance<=146)add('heavy',antiAir?5:foe.guard?3.2:2.1);
  const fighter=fighterById.get(self.id);
  if(grounded)for(const spec of fighter.moves) {
    if(self.cooldowns[spec.key]||self.meter<spec.cost)continue;
    const reach=spec.reach+(spec.dash||0)*6;
    if(distance>reach-12)continue;
    let weight=spec.speed?(distance>165?2.1:1.0):2.4;
    if(spec.key==='s3' && self.meter>66) weight*=1.4;
    if(spec.kind==='mic' && distance<330)weight*=1.5;
    if(spec.slow && distance>240)weight*=1.25;
    if(spec.height>130 && spec.kind!=='route' && foe.crouch)weight*=0.18;
    if(spec.level==='overhead' && foe.crouch)weight*=2.5;
    if(spec.dash && foe.attacking && foe.activeIn<0)weight*=1.6;
    if(spec.speed && foe.y<floor-60)weight*=0.24;
    add(spec.key,weight);
  }
  if(grounded && fighter.super && self.superMeter>=100) {
    const superMove=fighter.super;
    if(distance<superMove.reach+(superMove.dash||0)*6 && !foe.guard && foe.y>floor-115)add('super',8);
  }
  let heading=random(b)*candidates.reduce((sum,c)=>sum+c.weight,0);
  for(const c of candidates)if((heading-=c.weight)<=0)return c.key;
  return null;
}
export function cpuInput(m,side=1,difficulty='normal') {
  if(m.phase!=='fight')return {};
  const b=m.brains[side];
  if(b.seenTick===m.tick)return {...b.out};
  b.seenTick=m.tick;
  if(b.next<0 || m.events.some(e=>e.type==='hit'||e.type==='block')) b.lastContact=m.tick;
  const cfg=difficultySettings[difficulty]||difficultySettings.normal;
  const self=m.fighters[side];
  // Rookie gives the player a response window after a hit, through a long stun
  // or through the first 12 ticks of Ravioli’s return trip.
  const target=m.fighters[1-side];
  if(difficulty==='easy' && (m.tick-self.lastHit<32 || target.stun>5 || target.tour>tourTurn-12)) {
    b.out={};
    return {};
  }
  // Decisions read historical poses and projectiles, never the opponent's controls.
  const history=b.history,foe=history[Math.max(0,history.length-1-cfg.lag)];
  if (!foe) {b.out={};return {};}
  // Confirm a clean normal before spending meter. The same button press and
  // cancel window are available to the player, including during hit stop.
  if(difficulty!=='easy' && self.action?.connected && m.tick-self.lastHit===7 && !self.buffer) {
    const a=self.action;
    let follow;
    if(a.key==='light' && self.y===floor)follow='heavy';
    if(a.kind==='heavy')follow=fighterById.get(self.id).moves.find(s=>!self.cooldowns[s.key] && self.meter>=s.cost)?.key;
    if(follow && !self.prev[follow] && random(b)<(difficulty==='hard'?.86:.69)) {
      b.out={[follow]:true};
      return {...b.out};
    }
  }
  if (m.tick<b.next) {
    b.out={...b.control};return {...b.out};
  }
  b.next=m.tick+cfg.interval+Math.floor(random(b)*6);
  const distance=Math.abs(foe.x-self.x);
  const dir=foe.x>=self.x?'right':'left',away=dir==='right'?'left':'right';
  const corner= self.x<185 || self.x>1095;
  const threat=foe.projectile || (foe.attacking && foe.activeIn>=-4 && distance<175);
  const press=m.tick-b.lastContact>=70;
  const control={};
  let attack=null, jump=false;
  // At one health, jumping over the first shot of a volley risks landing on the next.
  const guardVolley=m.overtime && foe.volley;
  // Chase a visible high launch. Project the victim from the last observed pose
  // to the heavy's active frame; the same jump and strike are available by hand.
  if(foe.sky && distance<245 && self.y===floor && !self.stun &&
     (!self.action || self.action.connected && (self.action.kind==='rising' || self.action.key==='super')) &&
     random(b)<(difficulty==='easy'?.18:difficulty==='hard'?.9:.7)) {
    jump=true;control[dir]=true;
  } else if(foe.sky && self.y<floor && !self.flight && !self.action) {
    const goUp=!m.stageLevel && !foe.deep && self.vy<0 && foe.vy<0;
    const strike=goUp?airLight:airHeavy;
    const lead=cfg.lag+strike.start;
    const targetY=Math.min(floor,foe.y+lead*foe.vy+.91*lead*(lead-1)/2);
    const strikeY=self.y+strike.start*self.vy-strike.height;
    const gap=(clamp(foe.x+lead*foe.vx,left,right)-self.x-self.vx*strike.start)*self.facing;
    const ready=goUp?floor-targetY>=ascentJabHeight:!foe.deep || m.stageLevel || foe.vy>=0;
    jump=foe.deep;
    control[dir]=true;
    if(ready && gap>=-12 && gap<=strike.reach && strikeY>=targetY-172 && strikeY<=targetY+10)attack=strike.key;
  } else if(threat && random(b)<cfg.defense+(guardVolley ? .15 : 0) && !self.action) {
    if(foe.projectile && distance>235 && random(b)<(guardVolley ? .08 : .42)) {jump=true;control[dir]=true;}
    else {control.guard=true;control.crouch=foe.level==='low'||(foe.level!=='overhead'&&random(b)<0.23);}
  } else if (!press && random(b)<cfg.error) {
    if(!corner)control[away]=true;
  } else {
    const strike=chooseAttack(self,foe,distance,b);
    const recover=foe.attacking && foe.activeIn<0 && foe.recovery>6;
    const opening=distance<155||recover||corner||press;
    const zoning=self.id==='chris'||self.id==='shreya';
    // Rookie leaves a long opening after every hit, so its neutral spacing needs its own timing.
    const shootChance=(difficulty==='easy'?rookiePressure:rangedPressure)[self.id];
    if(strike && (opening||random(b)<shootChance)) {
      attack=strike;
      if(attack==='heavy' && self.y===floor){
        if(!foe.guard && foe.y===floor && random(b)<(difficulty==='easy'?.12:.34)){
          control.crouch=true;control[dir]=true;
        }else if(foe.guard&&!foe.crouch || random(b)<.23)control.crouch=true;
      }
      if(self.id==='bryan' && attack==='s1' && foe.y===floor) {
        control.crouch=foe.crouch || (foe.guard && random(b)<0.66) || random(b)<0.35;
      }
      if(!control.crouch || attack==='heavy' && recover && random(b)<.25)control[dir]=true;
    } else if(!opening && distance<260 && zoning && random(b)<0.22)control[away]=true;
    else {
      control[dir]=true;
      if(distance>160 && distance<480 && self.y===floor && random(b)<0.17)jump=true;
    }
  }
  b.control=control;
  b.out={...control};
  if(attack==='throw'){b.out.light=true;b.out.heavy=true;}
  else if(attack)b.out[attack]=true;
  if(jump)b.out.jump=true;
  return {...b.out};
}
