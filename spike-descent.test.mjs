import test from 'node:test';
import assert from 'node:assert/strict';
import {createMatch, ROSTER, stepMatch, WORLD} from './engine.mjs';

function playSpike(id, side, {superMove=false, jab=32, heavy=82}={}) {
  const foe=id==='hamel'?'shreya':'hamel';
  const match=createMatch(...(side?[foe,id]:[id,foe]),{seed:41,introFrames:0});
  const source=match.fighters[side], target=match.fighters[1-side];
  const toward=side?'left':'right', back=side?'right':'left';
  const step=(a={},b={})=>stepMatch(match,...(side?[b,a]:[a,b]));
  for(let t=0;t<150 && Math.abs(source.x-target.x)>96;t++)step({[toward]:true},{[back]:true});
  if(superMove){
    // The target walks back into range between blocked jabs.
    for(let t=0;t<1000 && source.superMeter<100;t++){
      const jabReady=!target.action && !target.prev.light && Math.abs(source.x-target.x)<99;
      step({guard:true},{[back]:true,light:jabReady});
    }
    assert.equal(source.superMeter,100);
    for(let t=0;t<40;t++)step();
  }
  // Measure the full aerial pursuit even when the opening super would end a round.
  match.options.training=true;
  const result={stage:0,spike:null,bounce:null,land:null,sourceLand:null,maxGap:0,sourcePeak:0};
  let launch=null,airborne=false;
  for(let t=0;t<290;t++){
    const elapsed=launch===null?-1:t-launch;
    const rising=!superMove && t===0;
    step({super:superMove && t===0,crouch:rising,heavy:rising || elapsed===heavy,
      jump:elapsed>0,[toward]:rising || elapsed>0,light:elapsed===jab}, {heavy:!superMove && t===6});
    const targetHeight=WORLD.floor-target.y, sourceHeight=WORLD.floor-source.y;
    for(const event of match.events){
      if(event.type==='launch')launch=t;
      if(event.type==='attack' && event.kind==='air' && event.side===side)result.airHeavy=t;
      if(event.type==='spike')result.spike={t,targetHeight,sourceVelocity:source.vy,targetVelocity:target.vy};
      if(event.type==='bounce')result.bounce=t;
      if(event.type==='land')result.land=t;
    }
    result.sourcePeak=Math.max(result.sourcePeak,sourceHeight);
    airborne ||= sourceHeight>0;
    if(airborne && !sourceHeight)result.sourceLand??=t;
    if(result.spike && result.sourceLand===null)result.maxGap=Math.max(result.maxGap,Math.abs(source.y-target.y));
    result.stage=match.stageLevel;
  }
  assert.equal(source.y,WORLD.floor);
  assert.equal(target.y,WORLD.floor);
  assert.ok(result.land!==null && result.sourceLand!==null);
  return result;
}

test('the high spike sends the opponent down first and brings the striker down behind them',()=>{
  for(const fighter of ROSTER)for(const side of [0,1])for(const superMove of (fighter.super?[false,true]:[false])){
    const r=playSpike(fighter.id,side,{superMove});
    assert.equal(r.stage,1);
    assert.ok(r.spike && r.airHeavy<r.spike.t);
    assert.ok(r.spike.targetHeight>2300 && r.spike.targetHeight<2350);
    assert.ok(r.spike.sourceVelocity>0 && r.spike.sourceVelocity<r.spike.targetVelocity);
    assert.equal(r.spike.targetVelocity,18);
    assert.equal(r.bounce-r.spike.t,62);
    assert.equal(r.land-r.bounce,19);
    assert.ok(r.sourceLand-r.bounce>=15 && r.sourceLand-r.bounce<=30);
    assert.ok(r.maxGap<700);
  }
});

test('a low spike or a missed aerial heavy leaves ordinary jump physics intact',()=>{
  for(const side of [0,1]){
    const low=playSpike('hamel',side,{jab:null,heavy:28});
    assert.equal(low.stage,0);
    assert.ok(low.spike.targetHeight>500 && low.spike.targetHeight<530);
    assert.ok(low.spike.sourceVelocity<0);
    assert.ok(low.sourcePeak>550 && low.sourcePeak<590);
    const miss=playSpike('hamel',side,{heavy:60});
    const chase=playSpike('hamel',side,{heavy:null});
    assert.equal(miss.stage,1);
    assert.ok(miss.airHeavy>0);
    assert.equal(miss.spike,null);
    assert.equal(miss.sourcePeak,chase.sourcePeak);
    assert.equal(miss.sourceLand,chase.sourceLand);
    assert.equal(miss.bounce,chase.bounce);
  }
});
