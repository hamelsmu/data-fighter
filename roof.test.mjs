import assert from 'node:assert/strict';
import test from 'node:test';
import {createMatch, ROSTER, stepMatch, WORLD} from './engine.mjs';

// Start each attempt by walking into range. The return trip can begin on either wall.
function rising(match, side, {jab, heavy, releaseAt=(heavy??95)+10, guard=false}={}) {
  const source=match.fighters[side], target=match.fighters[1-side];
  const forward=source.x<target.x?'right':'left', back=forward==='right'?'left':'right';
  const step=(a={},d={})=>stepMatch(match,...(side?[d,a]:[a,d]));
  for(let t=0;Math.abs(source.x-target.x)>96 && t<360;t++)step({[forward]:true},{[back]:true});
  assert.ok(Math.abs(source.x-target.x)<=96);
  const events=[];
  let launched=null,peak=0,crossings=0;
  let takeoffHeight=0,boostLead=0,overshoot=0,sourcePeak=0,boosted=false,spiked=false;
  for(let t=0;t<320;t++){
    const elapsed=launched===null?-1:t-launched;
    const chasing=jab!==undefined && elapsed>0 && elapsed<=releaseAt;
    const heightBefore=WORLD.floor-target.y, stageBefore=match.stageLevel;
    const velocityBefore=target.vy;
    const landedBefore=match.roofLandTick;
    step({[forward]:t===0 || chasing,crouch:t===0,heavy:t===0 || elapsed===heavy,
      jump:chasing,light:elapsed===jab},{heavy:!guard && t===6,guard});
    const height=WORLD.floor-target.y;
    peak=Math.max(peak,height);
    sourcePeak=Math.max(sourcePeak,WORLD.floor-source.y);
    if(launched!==null && source.y===WORLD.floor && target.vy<0 && !boosted){
      takeoffHeight=Math.max(takeoffHeight,height);
    }
    if(boosted && !spiked && target.vy<0){
      boostLead=Math.max(boostLead,source.y-target.y);
      if(height>=WORLD.roofHeight)overshoot=Math.max(overshoot,target.y-source.y);
    }
    assert.ok(source.y>=WORLD.ceiling && target.y>=WORLD.ceiling);
    const crossed=heightBefore<WORLD.roofHeight && height>=WORLD.roofHeight;
    if(crossed)crossings++;
    const broke=crossed && stageBefore===0;
    assert.equal(match.events.filter(e=>e.type==='roofBreak').length,Number(broke));
    assert.equal(match.stageLevel,broke?1:stageBefore);
    if(match.stageLevel && target.y===WORLD.floor && landedBefore===null){
      assert.ok(match.events.some(e=>e.type==='bounce' && e.side===target.side));
      assert.equal(match.roofLandTick,match.tick);
    }else assert.equal(match.roofLandTick,landedBefore);
    const roofAge=match.roofTick===null?-1:match.tick-match.roofTick;
    if(roofAge>=0 && roofAge<=4){
      const burst=match.effects.find(e=>e.type==='roofBreak');
      assert.equal(burst.life-burst.ttl,roofAge);
      if(roofAge<=3){
        assert.equal(height,WORLD.roofHeight);
        if(roofAge>0)assert.equal(target.vy,velocityBefore);
      }else assert.ok(height>WORLD.roofHeight && target.vy<0);
    }
    if(broke){
      assert.ok(target.vy<0);
      assert.equal(match.roofTick,match.tick);
      assert.equal(match.roofSide,target.side);
      const burst=match.effects.find(e=>e.type==='roofBreak');
      assert.equal(burst.x,match.roofX);
      assert.equal(burst.y,WORLD.floor-WORLD.roofHeight);
    }
    for(const e of match.events){
      if(e.type==='launch')launched=t;
      if(e.type==='boost')boosted=true;
      if(e.type==='spike')spiked=true;
      if(['launch','boost','roofBreak','spike','bounce','land','block'].includes(e.type))events.push(e.type);
    }
  }
  assert.equal(source.y,WORLD.floor);
  assert.equal(target.y,WORLD.floor);
  assert.ok(!target.flight);
  return {events,peak,sourcePeak,crossings,takeoffHeight,boostLead,overshoot};
}

test('a rising aerial jab takes either seat through the roof exactly once per round',()=>{
  for(const fighter of ROSTER)for(const side of [0,1]){
    const fighters=['hamel','hamel'];fighters[side]=fighter.id;
    const match=createMatch(...fighters,{introFrames:0,roundOverFrames:3});
    const sequence={jab:32,heavy:82};
    const first=rising(match,side,sequence);
    assert.deepEqual(first.events,['launch','boost','roofBreak','spike','bounce','land']);
    assert.equal(first.crossings,1);
    assert.ok(first.peak>2200);
    assert.ok(first.takeoffHeight>=250);
    assert.ok(first.boostLead>=650);
    const {roofTick,roofSide,roofX,roofLandTick}=match;
    assert.ok(roofLandTick>roofTick);
    const before=match.fighters[1-side].hp;
    // Let the second launch finish its full arc upstairs.
    const second=rising(match,side,{jab:31});
    assert.deepEqual(second.events,['launch','boost','bounce','land']);
    assert.ok(second.peak>2200);
    assert.ok(second.overshoot<115);
    assert.equal(second.crossings,1);
    assert.ok(match.fighters[1-side].hp<before);
    assert.deepEqual([match.stageLevel,match.roofTick,match.roofSide,match.roofX,match.roofLandTick],[1,roofTick,roofSide,roofX,roofLandTick]);
    match.clock=1;
    for(let i=0;i<6;i++)stepMatch(match);
    assert.equal(match.round,2);
    assert.deepEqual([match.stageLevel,match.roofTick,match.roofSide,match.roofX,match.roofLandTick],[0,null,null,null,null]);
  }
});

test('a bare counter, a mistimed air jab and a block keep the fight in the hall',()=>{
  for(const input of [{},{jab:7},{jab:52},{guard:true}]){
    const match=createMatch('hamel','bryan',{introFrames:0});
    const {events,peak,crossings}=rising(match,0,input);
    assert.deepEqual(events,input.guard?['block']:['launch','bounce','land']);
    if(input.guard)assert.equal(peak,0);
    else assert.ok(peak>500 && peak<600);
    assert.equal(crossings,0);
    assert.equal(match.roofTick,null);
  }
});

test('releasing Up after the air jab lets the opponent break through alone',()=>{
  for(const side of [0,1]){
    const match=createMatch('hamel','bryan',{introFrames:0});
    const {events,peak,sourcePeak}=rising(match,side,{jab:31,releaseAt:36});
    assert.deepEqual(events,['launch','boost','roofBreak','bounce','land']);
    assert.ok(peak>2200 && sourcePeak<WORLD.roofHeight);
    assert.equal(match.stageLevel,1);
  }
});

test('each venue warms its own rooftop once and keeps the interior visible until the upper image decodes', async t=>{
  const {preloadVenue,drawVenue,VENUES}=await import('./venues.mjs');
  const requested=[];
  class ImageFixture {
    constructor(){this.naturalWidth=1280;this.naturalHeight=720;requested.push(this);}
  }
  const previousImage=Object.getOwnPropertyDescriptor(globalThis,'Image');
  Object.defineProperty(globalThis,'Image',{configurable:true,value:ImageFixture});
  t.after(()=>{if(previousImage)Object.defineProperty(globalThis,'Image',previousImage);else delete globalThis.Image;});
  const painted=[];
  const ctx={save(){},restore(){},translate(){},scale(){},drawImage(image){painted.push(image.src);}};
  for(const venue of VENUES){
    const initial=requested.length;
    const decoded=preloadVenue(venue.id);
    const [ground,roof]=requested.slice(initial);
    assert.equal(ground.src,venue.url);assert.equal(roof.src,venue.roof);
    await ground.onload();
    assert.equal(await decoded,true);
    const upper={venue:venue.id,stageLevel:1,reducedMotion:true};
    drawVenue(ctx,0,upper);assert.equal(painted.at(-1),venue.url);
    await roof.onload();
    drawVenue(ctx,1,upper);assert.equal(painted.at(-1),venue.roof);
    await preloadVenue(venue.id);
    drawVenue(ctx,2,{...upper,stageLevel:0});assert.equal(painted.at(-1),venue.url);
    assert.equal(requested.length,initial+2);
  }
});
