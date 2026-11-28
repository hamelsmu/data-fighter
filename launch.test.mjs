import test from 'node:test';
import assert from 'node:assert/strict';
import {createMatch,stepMatch,WORLD} from './engine.mjs';

function bout(side,corner=false) {
  const match=createMatch(...(side?['bryan','hamel']:['hamel','bryan']),{seed:1786,introFrames:0,roundOverFrames:140});
  const attacker=match.fighters[side],defender=match.fighters[1-side];
  const toward=side?'left':'right',dir=side?-1:1;
  if(corner){attacker.x=side?260:1020;defender.x=attacker.x+88*dir;}
  const step=(a={},d={})=>stepMatch(match,...(side?[d,a]:[a,d]));
  if(!corner)for(let i=0;i<38;i++)step({[toward]:true},{[side?'right':'left']:true});
  return {match,attacker,defender,toward,step};
}

test('a tapped Up queues pursuit and an early Heavy spikes the victim downstairs from either seat',()=>{
  const mirrored=[];
  for(const side of [0,1]){
    const {match,attacker,defender,toward,step}=bout(side);
    const events=[];let height=0,chase=0;
    for(let t=0;t<220;t++){
      step({[toward]:t===0||t>=14&&t<=85,crouch:t===0,heavy:t===0||t===39,jump:t===12},{heavy:t===6});
      height=Math.max(height,WORLD.floor-defender.y);chase=Math.max(chase,WORLD.floor-attacker.y);
      for(const e of match.events)if(['launch','hit','spike','bounce','land'].includes(e.type))events.push([e.type,e.combo??0]);
    }
    assert.ok(height>500 && height<540);
    assert.ok(chase>550 && chase<600);
    assert.equal(match.stageLevel,0);
    assert.deepEqual(events,[['launch',0],['hit',1],['spike',0],['hit',2],['bounce',0],['land',0]]);
    assert.equal(defender.y,WORLD.floor);
    mirrored.push([height,defender.hp]);
  }
  assert.deepEqual(mirrored[0],mirrored[1]);
});

test('a cornered opponent rebounds back into the arena after the second launch',()=>{
  for(const side of [0,1]){
    const {match,attacker,defender,toward,step}=bout(side);
    const wall=side?WORLD.left:WORLD.right;
    for(let t=0;t<360 && defender.x!==wall;t++)step({[toward]:true});
    assert.equal(defender.x,wall);
    let launch=null,departure=0;
    const events=[];
    for(let t=0;t<260;t++){
      const elapsed=launch===null?-1:t-launch;
      const inward=attacker.x<defender.x?'right':'left';
      step({[inward]:t===0 || elapsed>0 && elapsed<=110,crouch:t===0,jump:elapsed>0 && elapsed<=110,
        light:elapsed===32,heavy:t===0 || elapsed===105},{heavy:t===6});
      for(const e of match.events){
        if(e.type==='launch')launch=t;
        if(['launch','wall','boost','roofBreak','spike','bounce','land'].includes(e.type))events.push(e.type);
      }
      if(match.stageLevel && !events.includes('spike'))departure=Math.max(departure,Math.abs(wall-defender.x));
    }
    assert.deepEqual(events,['launch','wall','boost','wall','roofBreak','spike','bounce','land']);
    assert.ok(departure>150);
    assert.equal(defender.y,WORLD.floor);
  }
});

test('a wall rebound and floor bounce end in a wake-up jump on the first free tick',()=>{
  for(const side of [0,1]){
    const {match,defender,toward,step}=bout(side,true);
    const contacts=[];let holding=false,ready=false,jumped=false;
    for(let t=0;t<100;t++){
      const canWake=defender.pose==='knockdown' && defender.stun===1 && !match.freeze;
      step({[toward]:t===0,crouch:t===0,heavy:t===0},{jump:holding});
      for(const e of match.events)if(['wall','bounce','land'].includes(e.type)){
        contacts.push(e.type);if(e.type==='bounce')holding=true;
      }
      assert.ok(defender.x>=WORLD.left&&defender.x<=WORLD.right);
      if(canWake){ready=true;jumped=defender.y<WORLD.floor;break;}
    }
    assert.deepEqual(contacts,['wall','bounce','land']);assert.ok(ready&&jumped);
  }
});

test('guard, ordinary contact and a committed finisher produce different reactions',()=>{
  for(const side of [0,1])for(const mode of ['guard','jab','heavy','rising','jabKO','heavyKO']){
    const {match,defender,toward,step}=bout(side);
    if(mode.endsWith('KO'))defender.hp=1;
    let rise=0,land=0,bounce=0;
    for(let t=0;t<110;t++){
      const launcher=mode==='rising'||mode==='guard';
      step({heavy:t===0&&(launcher||mode.startsWith('heavy')),light:t===0&&mode.startsWith('jab'),
        [toward]:t===0&&launcher,crouch:t===0&&launcher},{guard:mode==='guard'});
      rise=Math.max(rise,WORLD.floor-defender.y);
      land+=match.events.filter(e=>e.type==='land').length;
      bounce+=match.events.filter(e=>e.type==='bounce').length;
    }
    assert.equal(match.stageLevel,0);assert.equal(match.roofTick,null);
    if(['guard','jab','heavy'].includes(mode)){assert.equal(rise,0);assert.equal(land,0);}
    if(mode==='rising'){assert.ok(rise>225&&rise<275);assert.equal(bounce,1);}
    if(mode.endsWith('KO')){
      assert.equal(land,1);assert.equal(defender.pose,'ko');assert.equal(defender.y,WORLD.floor);
      if(mode==='jabKO'){assert.ok(rise>8&&rise<35);assert.equal(bounce,0);}
      else {assert.ok(rise>60&&rise<120);assert.equal(bounce,1);}
    }
  }
});
