import {WORLD} from './engine.mjs';
import {drawFighter,drawSpeculativePose} from './fighters.mjs';
import {moveByKind} from './roster.mjs';

const offsets=[42,85,99];
const unit=value=>Math.min(1,Math.max(0,value));
const smooth=value=>{const n=unit(value);return n*n*(3-2*n);};

// The three poses form one path in front of Charles. Shorten it near the wall
// so the final fist and its outline stay on screen when the fighters swap sides.
function stepX(f,index) {
  const dir=f.action.dir||f.facing;
  const room=dir>0?WORLD.width-55-f.x:f.x-55;
  return f.x+dir*offsets[index]*Math.max(.37,unit(room/190));
}

function brokenPose(c,x,y,index,dir,age,reduced,scale) {
  const dissolve=unit((age+1)/11);
  if(dissolve>=1)return;
  // The same silhouette splits along two slanted cuts. The lower, middle and
  // upper pieces leave in different directions; no strike emerges from them.
  const cuts=[-430,-171,-84,18];
  c.save();c.translate(x,y);c.scale(dir*scale,scale);
  c.globalAlpha*=1-dissolve*dissolve;
  for(let row=0;row<3;row++){
    c.save();
    const shift=reduced?4:7+33*dissolve;
    c.translate((row===1?-1:1)*shift*(index===2?1:.8),(row-1)*(reduced?2:15*dissolve));
    if(!reduced)c.rotate((row-1)*.06*dissolve);
    const lo=cuts[row],hi=cuts[row+1];
    c.beginPath();c.moveTo(-220,lo+25);c.lineTo(240,lo-24);c.lineTo(240,hi-24);c.lineTo(-220,hi+25);c.closePath();c.clip();
    drawSpeculativePose(c,0,0,index,1);
    if(!reduced && row===1){
      // Leading pieces of the broken wrist continue past the erased outline.
      c.beginPath();c.moveTo(54+age*2,lo+35);c.lineTo(73+age*2,lo+27);
      c.lineTo(66+age*2,lo+36);c.fillStyle='#bbef9d';c.fill();
    }
    c.restore();
  }
  c.restore();
}

export function drawStrikeDraft(c,f,effects,reduced) {
  const a=f.action, spec=moveByKind.get('speculativeStrike');
  const dir=a.dir||f.facing, scale=f.visualScale??1;
  const blocked=a.hit&&!a.connected;
  const guard=blocked&&effects?.findLast(e=>e.type==='guard'&&e.kind===a.kind&&e.owner===f.side);
  const blockedAge=guard?guard.life-guard.ttl:a.frame-spec.start;
  const whiff=!a.connected&&!a.hit&&a.frame>=spec.start+spec.active;
  // Paint the nearest outline last so its forward hand can be read against
  // the next pose. Clean contacts turn the corresponding outline solid.
  for(let i=2;i>=0;i--){
    const strike=spec.strikes[i];
    if((i===0 || a.connected) && a.frame>=strike)continue;
    const x=stepX(f,i), strength=unit((a.frame-i+.8)/2);
    if(!strength)continue;
    c.save();c.globalAlpha*=strength*(a.connected ? .72 : 1);
    if(blocked){
      brokenPose(c,x,f.y,i,dir,blockedAge,reduced,scale);
    }else{
      if(whiff)c.globalAlpha*=unit(1-(a.frame-spec.start-spec.active)/5);
      if(c.globalAlpha>.01)drawSpeculativePose(c,x,f.y,i,dir,'outline',scale);
    }
    c.restore();
  }
}

// Draw exactly one solid Charles. His feet recover to the simulation root;
// the two remaining poses can only be occupied after a clean opening hit.
export function drawCombatBody(c,f,pose) {
  const a=f.action;
  if(a?.kind!=='speculativeStrike')return drawFighter(c,f.id,f.x,f.y,pose);
  const spec=moveByKind.get(a.kind), frame=a.frame, dir=a.dir||f.facing;
  const [jab,body,upper]=spec.strikes;
  if(frame<jab || frame>=spec.duration-3)return drawFighter(c,f.id,f.x,f.y,{...pose,variant:undefined,pose:'guard'});
  const failed=!a.connected&&(a.hit||frame>=jab+spec.active);
  const i=a.connected?(frame>=upper?2:frame>=body?1:0):0;
  const advance=stepX(f,i)-f.x;
  const recovery=smooth((frame-(a.connected?upper+4:jab+15))/(a.connected?10:11));
  const lean=failed?(1-recovery)*.13:0;
  const sink=i===2 ? .72+.28*smooth((frame-upper)/4) : 1-.09*(failed?1-recovery:0);
  const x=f.x+advance*(1-recovery),scale=pose.scale??1;
  c.save();c.translate(x,f.y);c.scale(dir*scale,scale);c.transform(1,0,-lean,sink,0,0);
  const hand=drawSpeculativePose(c,0,0,i,1,'solid');
  c.restore();
  if(pose.landmark)pose.landmark.torso={x:x+dir*14*scale,y:f.y-165*scale};
  return hand&&{x:x+dir*scale*(hand.x-lean*hand.y),y:f.y+scale*sink*hand.y};
}
