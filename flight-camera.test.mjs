import test from 'node:test';
import assert from 'node:assert/strict';
import {flightCamera, fixedFightView, landingPlane} from './stage.mjs';
import {WORLD} from './engine.mjs';

const floor=WORLD.floor;
const breach=floor-WORLD.roofHeight;

function scene(y,{wall=false,pursuit=false,roof=false,age=0,landed=null}={}){
  const attacker={side:0,x:wall?1138:489,y:pursuit?y+22:floor,pose:pursuit?'air':'idle'};
  const victim={side:1,x:wall?1228:815,y,pose:'launch',vy:-9};
  return {tick:70+age,roofTick:roof?70:null,roofSide:roof?1:null,stageLevel:Number(roof),
    roofLandTick:landed,fighters:[attacker,victim],projectiles:[],effects:[]};
}
function screenY(match,side=1){
  const camera=flightCamera(match);
  return match.fighters[side].y*camera.scale+camera.y;
}

test('the launching body climbs visibly from the hall past the deck to the cloud layer',()=>{
  for(const wall of [false,true])for(const pursuit of [false,true]){
    const seen=[floor,420,170,25,breach,-700,WORLD.ceiling].map(y=>
      screenY(scene(y,{wall,pursuit,roof:y<=breach})));
    for(let i=1;i<seen.length;i++)assert.ok(seen[i]<seen[i-1],`${seen[i]} must be higher than ${seen[i-1]}`);
    assert.ok(seen[0]-seen.at(-1)>285);
    assert.ok(seen[4]-seen.at(-1)>115);
  }
});

test('a pursuer overtaking the victim does not reverse the subject of the shot',()=>{
  const match=scene(-1410,{roof:true,age:32,pursuit:true});
  const y=screenY(match);
  match.fighters[0].y-=340;
  assert.equal(screenY(match),y);
  match.fighters[1].y-=120;assert.ok(screenY(match)<y);
});

test('the roof closes the distance on descent, then stays the floor through another launch',()=>{
  const fresh=scene(breach,{roof:true});
  assert.equal(landingPlane(fresh),landingPlane(scene(breach+10)));
  const upper=scene(-1400,{roof:true,age:60});
  const falling=scene(-300,{roof:true,age:85});
  const nearlyDown=scene(450,{roof:true,age:100});
  const gaps=[upper,falling,nearlyDown].map(m=>landingPlane(m)-m.fighters[1].y);
  assert.ok(gaps[0]>gaps[1] && gaps[1]>gaps[2] && gaps[2]>0);
  const again=scene(-400,{roof:true,age:130,landed:180});
  assert.equal(landingPlane(again),floor);
  again.visualTick=179.5;assert.ok(landingPlane(again)<floor);
});

test('the fixed-motion composition preserves altitude and leaves room for the upper fighter',()=>{
  const projected=[25,breach,WORLD.ceiling].map(y=>{
    const match=scene(y,{roof:y<=breach}),view=fixedFightView(match);
    assert.equal(match.fighters[1].y,y);
    assert.equal(view.fighters[0].y,floor);
    return view.fighters[1];
  });
  const [setup,roof,crown]=projected;
  assert.ok(setup.y-roof.y>47 && roof.y-crown.y>85);
  assert.ok(crown.y>235 && crown.visualScale<=.55 && setup.visualScale>crown.visualScale);
});
