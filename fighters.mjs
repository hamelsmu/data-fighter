import {drawMonarchBlades} from './monarch-blades.mjs';
import {atlases} from './cel-layout.mjs';
import {tauntFrames} from './taunt-layout.mjs';
import {risingFrames,getupFrames} from './rising-layout.mjs';
import {loadArtImage} from './artwork.mjs';
import {WORLD} from './engine.mjs';
import {moveByKind} from './roster.mjs';

const READY=0, STRIDE=1, CROUCH=2, JAB=3, KICK=4, CAST=5, AIR=6, HURT=7, WIN=8;
const PASS=9, BLOCK=10, WINDUP=11, CHAMBER=12, SWEEP=13, THROW=14, LAND=15, DOWN=16, SALUTE=17;
const PALM_GUARD=19, PALM_THRUST=20; // Hamel's two open-hand cels
const TAU=2*Math.PI;
const limit=(x,min=0,max=1)=>Math.max(min,Math.min(max,x));
const ease=t=>{t=limit(t);return t*t*(3-2*t);};
const height={hamel:285,shreya:280,chris:288,hugo:290,bryan:284,verrsane:319,charles:290};
const rim={hamel:'#27f9f6',shreya:'#fa31ed',chris:'#ffc34d',hugo:'#57daff',bryan:'#ff8d4e',verrsane:'#6c4bff',charles:'#7fee64'};
const ink={hamel:'#02576e',shreya:'#7b126d',chris:'#834325',hugo:'#194e89',bryan:'#883c36',verrsane:'#241447',charles:'#204b28'};
// Tight cel crops remove their common baseline. These proportions and root
// positions preserve body scale and plant the weight-bearing foot through cuts.
const heights={
  charles:[1,.96,.71,.90,.98,.88,.76,.92,1.13,1.04,.94,.90,1.03,.61,.89,.67,.23,.98,
    .96,.99,.90,1.04],
  hamel:[1,.98,.70,.87,1,.86,.80,.98,1.13, 1.03,.97,.91,1.03,.63,.90,.65,.22,1.04,
    .81,.84,.83],
  shreya:[1,1,.82,.85,1,.85,.90,.98,1.10, 1.01,.98,.85,1,.60,.90,.75,.20,1.04,
    1,1,.906,1,.903,.921,1.030,.998,1.032,.970,1.057,.978],
  chris:[1,.98,.75,.84,1.03,.81,.82,.97,1.07, 1.03,1.02,.93,1.01,.68,.91,.76,.42,1.03,
    1,.97,.90],
  hugo:[1,.98,.72,.87,.98,.83,.85,.98,1.05, 1.01,.95,.93,.99,.67,.90,.70,.25,1.02],
  bryan:[1,.99,.78,.80,.94,.92,.77,1.03,1.11, .99,.98,.92,.98,.69,.92,.65,.34,.99,
    1.013,.990,.960,.950,.942,.965,.997,.987,.977,.739,.752,.586]
};
const pivots={
  charles:[.48,.50,.50,.43,.19,.44,.45,.53,.49,.58,.48,.48,.40,.26,.43,.41,.48,.47,
    .48,.46,.45,.49],
  hamel:[.48,.46,.49,.48,.20,.47,.52,.51,.49, .58,.49,.50,.41,.27,.46,.44,.48,.49,
    .46,.46,.46],
  shreya:[.48,.46,.49,.48,.29,.47,.52,.51,.49, .40,.47,.50,.58,.31,.47,.40,.48,.48,
    .49,.47,.40,.48,.41,.40,.27,.22,.26,.46,.39,.15],
  chris:[.48,.46,.49,.48,.25,.42,.52,.51,.49, .60,.49,.49,.45,.24,.46,.49,.48,.49,
    .50,.42,.50],
  hugo:[.48,.46,.49,.52,.24,.47,.52,.51,.49, .58,.48,.51,.39,.32,.45,.46,.48,.49],
  bryan:[.48,.46,.49,.52,.24,.47,.52,.51,.49, .44,.48,.51,.48,.22,.47,.45,.48,.50,
    .48,.49,.43,.47,.48,.50,.47,.49,.39,.51,.49,.42]
};
heights.verrsane=[1.0, 0.99, 0.684, 0.939, 0.971, 0.987, 0.671, 0.955, 0.997, 0.99, 0.958, 0.958, 0.684, 0.971, 0.942, 0.652, 0.24, 0.994, 1.0, 0.997, 0.987, 0.748, 0.99];
const signatures={
  verrsane:{autoMode:18},
  charles:{sandbox:18},
  hamel:{scan:18,eval:18},chris:{card:18},
  shreya:{paper:18,drift:21,quail:24},bryan:{route:18,coffee:21,math:24,routeLow:27}
};
// Drawings for the setup, windup, impact(s), and recovery of each super.
const superCels={
  arise:[READY,WINDUP,[LAND,CAST,21,JAB,LAND,22],PASS],
  holdout:[18,PALM_GUARD,[PALM_THRUST],PALM_GUARD],
  reviewer:[BLOCK,24,[29,25,26],24],
  shuffle:[18,19,[CAST,20,CAST,20],18],
  hotMic:[BLOCK,WINDUP,[THROW],BLOCK],
  infiniteScale:[18,21,[CAST,21,JAB,21],PASS]
};
// Each entry is the effect origin on its tightly cropped animation cel.
const signatureHands={
  charles:[[.65,.24],[.92,.29],[.96,.31],[.96,.22]],
  hamel:[[.19,.45],[.62,.36],[.96,.21]],
  chris:[[.80,.12],[.24,.06],[.97,.21]],
  shreya:[[.729,.304],[.657,.206],[.734,.192],[.788,.324],[.684,.354],[.757,.240],[.663,.639],[.990,.275],[.983,.025],null,null,[.995,.734]],
  bryan:[[.718,.115],[.371,.209],[.969,.20],[.726,.332],[.741,.214],[.858,.234],[.817,.341],[.636,.382],[.820,.167],[.77,.191],[.287,.603],[.964,.606]]
};
signatureHands.verrsane=[[.51,.52],[.96,.14],[.82,.17],[.95,.24],[.68,.04]];
const cels = new WeakMap();
const pendingPortraits = new WeakMap();

// Spoken emphasis is timed in ticks of the 172-tick performance. Each entry
// changes the drawing at that tick. With reduced motion, hold the signature pose.
const taunts = {
  verrsane:{accent:55,hold:1,beats:[[0,0],[38,1],[95,2]]},
  charles: {accent: 80, hold: 2, beats: [[0,0],[36,1],[72,2],[140,0]]},
  hamel: {accent: 72, hold: 2, beats: [[0,0],[29,1],[54,2],[63,1],[72,2],[83,1],[94,2],[144,0]]},
  shreya: {accent: 46, hold: 2, beats: [[0,0],[19,1],[46,2],[101,3]]},
  chris: {accent: 83, hold: 1, beats: [[0,0],[48,2],[78,1],[140,2]]},
  hugo: {accent: 92, hold: 2, beats: [[0,0],[32,1],[87,2],[146,0]]},
  bryan: {accent: 76, hold: 1, beats: [[0,0],[46,1],[77,2],[147,0]]},
};

function tauntDrawing(id, body, opts, frames) {
  const {accent, hold, beats} = taunts[id];
  if (opts.reducedMotion) return frames[hold];
  const tick = limit(opts.progress ?? 0) * 172;
  let frame = beats[0][1];
  for (const [start, next] of beats) {
    if (tick < start) break;
    frame = next;
  }
  const anticipation = Math.sin(Math.PI * limit(tick / 20));
  const emphasis = Math.sin(Math.PI * limit((tick - accent + 8) / 21));
  body.shear = .008 * anticipation - .014 * emphasis;
  body.sy = 1 - .009 * anticipation + .006 * emphasis;
  return frames[frame];
}

export async function preloadFighters(ids = Object.keys(atlases), {retryNow = true} = {}) {
  await Promise.all(ids.map(async id => {
    const art = loadArtImage(atlases[id].url, {retryNow});
    if (art && !await art.promise) throw new Error('Could not load fighter art: ' + id);
  }));
}

function surface(w,h){
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;return canvas;
}
function silhouette(id,image,f,pad){
  const mask=surface(f.w+2*pad,f.h+2*pad), m=mask.getContext('2d');
  m.drawImage(image,f.x,f.y,f.w,f.h,pad,pad,f.w,f.h);
  m.globalCompositeOperation='source-in';m.fillStyle=rim[id];m.fillRect(0,0,mask.width,mask.height);
  return mask;
}
function cel(id,image,f,h,pivot,needsAfterimage=false) {
  const cached=cels.get(f);
  if(cached){
    if(needsAfterimage && !cached.mask)cached.mask=silhouette(id,image,f,cached.pad);
    return cached;
  }
  const w=h*f.w/f.h;
  const sourceScale=f.h/h, pad=Math.ceil(9*sourceScale)+2;
  const W=f.w+2*pad,H=f.h+2*pad;
  const mask=silhouette(id,image,f,pad);
  const art=surface(W,H), c=art.getContext('2d');
  // Bake the narrow edge light once. The inner ink line and face keep their
  // original contrast, even against the lightest parts of the arcade stage.
  c.shadowColor=rim[id];c.shadowBlur=6*sourceScale;c.globalAlpha=.7;c.drawImage(mask,0,0);
  c.shadowBlur=0;c.globalAlpha=.75;
  const edge=Math.max(1,1.35*sourceScale);
  c.drawImage(mask,-edge,0);c.drawImage(mask,edge,0);c.drawImage(mask,0,-edge);
  c.globalAlpha=1;c.drawImage(image,f.x,f.y,f.w,f.h,pad,pad,f.w,f.h);
  const margin=pad/sourceScale;
  // Only a cel drawn during an afterimage needs to keep its tint canvas.
  const cell={art,mask:needsAfterimage?mask:null,pad,w,h,pivot,dx:-w*pivot-margin,dy:-h-margin,dw:w+2*margin,dh:h+2*margin};
  cels.set(f,cell);
  return cell;
}

// The three speculative frames reuse Charles's real straight punch, low shoulder
// and rising uppercut. The inset lines trace his glasses and joints on each cel.
const draftPoses = [
  {frame:JAB, fist:[.97,.22], details:[
    [.42,.13,.47,.11,.54,.12,.53,.15,.49,.16],
    [.25,.33,.32,.26,.37,.21,.43,.20], [.58,.27,.75,.24,.79,.20],
    [.32,.58,.43,.50,.59,.60,.65,.72]
  ]},
  {frame:22, fist:[.94,.40], details:[
    [.85,.15,.90,.16,.98,.20,.97,.23,.92,.22], [.26,.16,.43,.09,.49,.08],
    [.84,.41,.87,.38,.89,.34,.94,.38], [.46,.49,.63,.53,.83,.58,.73,.74]
  ]},
  {fist:[.88,.04], details:[
    [.49,.17,.57,.13,.66,.13,.64,.16], [.73,.35,.84,.23,.89,.17,.93,.08],
    [.11,.52,.24,.44,.37,.36], [.32,.60,.52,.52,.80,.57,.56,.66]
  ]}
];

function draftInk(cell, source, details) {
  const mask=cell.mask, graphic=surface(mask.width,mask.height), c=graphic.getContext('2d');
  const pixels=source.h/cell.h;
  // Concentric stamps make an exterior keyline. Punching out the original
  // silhouette leaves the stage visible through the prediction.
  function stamp(radius) {
    for(let i=0;i<8;i++){
      const theta=i*Math.PI/4; c.drawImage(mask,radius*Math.cos(theta),radius*Math.sin(theta));
    }
  }
  stamp(5.4*pixels);
  c.globalCompositeOperation='source-in'; c.fillStyle='#102119'; c.fillRect(0,0,graphic.width,graphic.height);
  c.globalCompositeOperation='source-over'; stamp(2.9*pixels);
  c.globalCompositeOperation='destination-out'; c.drawImage(mask,0,0);
  c.globalCompositeOperation='source-over'; c.translate(cell.pad,cell.pad);
  c.beginPath();
  for(const path of details){
    c.moveTo(path[0]*source.w,path[1]*source.h);
    for(let j=2;j<path.length;j+=2)c.lineTo(path[j]*source.w,path[j+1]*source.h);
  }
  c.lineCap='round'; c.lineJoin='round';
  c.strokeStyle='#16361d'; c.lineWidth=4.4*pixels; c.stroke();
  c.strokeStyle='#b4ffa0'; c.lineWidth=1.9*pixels; c.stroke();
  return graphic;
}

export function drawSpeculativePose(ctx,x,feetY,index,facing,mode='outline',scale=1) {
  const pose=draftPoses[index], layout=atlases.charles;
  const image=loadArtImage(layout.url);
  if(!pose || !image?.ready)return null;
  const source=pose.frame!=null ? layout.frames[pose.frame] : layout.rising;
  const h=height.charles*(source.heightScale??heights.charles[pose.frame]);
  const pivot=source.pivot??pivots.charles[pose.frame];
  const outline=mode==='outline';
  const cell=cel('charles',image.image,source,h,pivot,outline);
  if(outline && !cell.draftInk)cell.draftInk=draftInk(cell,source,pose.details);
  const dir=facing<0?-1:1;
  ctx.save();ctx.translate(x,feetY);ctx.scale(dir*scale,scale);
  ctx.drawImage(outline?cell.draftInk:cell.art,cell.dx,cell.dy,cell.dw,cell.dh);
  ctx.restore();
  return {x:x+dir*scale*cell.w*(pose.fist[0]-pivot),y:feetY+scale*h*(pose.fist[1]-1)};
}

// World-space motion is paid for by the legs in the drawing. Pivot the torso
// around the planted soles; the combat root and all attack frames stay fixed.
function superPose(body,o,spec){
  const {kind,start,gap,hits}=spec;
  const [set,load,contacts,reset]=superCels[kind];
  const duration=o.duration??spec.duration,frame=o.actionFrame??limit(o.progress??0)*duration;
  if(frame<start){
    const coil=ease(frame/(start-2));
    body.frame=frame<start*.35?set:load;
    body.dx=-6*coil;body.shear=.092*coil;
    body.sy=1-.065*coil;
    return;
  }
  // Only a hooked microphone has a cable to haul. Its victim can be anywhere
  // along the projectile's flight when the twenty-two-tick pull starts.
  if(kind==='hotMic' && o.reel>0){
    const pull=1-limit(o.reel/spec.reel);
    body.frame=pull<.35?JAB:pull<.76?BLOCK:WINDUP;
    body.shear=.11*ease(pull);body.dx=-7*ease(pull);body.sy=1-.07*ease(pull);
    return;
  }
  if(kind==='hotMic' && Number.isFinite(o.reelHitAge) && o.reelHitAge>=0 && o.reelHitAge<7){
    const snap=1-ease(o.reelHitAge/7);
    body.frame=CAST;body.shear=-.09*snap;body.dx=8*snap;body.sy=1-.03*snap;
    return;
  }
  const beat=spec.strikes?spec.strikes.findLastIndex(t=>t<=frame):Math.min(hits-1,Math.floor((frame-start)/gap));
  const hit=spec.strikes?.[beat]??start+beat*gap,since=frame-hit;
  const next=beat+1<hits?(spec.strikes?.[beat+1]??hit+gap):null;
  const hold=next?Math.max(3,next-hit-3):kind==='holdout'?13:9;
  if(since<hold){
    const snap=1-ease((since-2)/Math.max(1,hold-2));
    body.frame=contacts[beat];
    body.dx=3+6*snap;body.shear=-.035-.069*snap;
    body.sy=1-.028*snap;
    body.after=.20*limit(1-since/3);
  }else if(next){
    body.frame=load;body.dx=-2;body.shear=.036;body.sy=.96;
  }else{
    const settle=ease((since-hold)/Math.max(1,duration-hit-hold-1));
    body.frame=settle<.8?reset:READY;
    body.dx=-3*(1-settle);body.shear=.048*(1-settle);body.sy=.96+.04*settle;
  }
}
function specialPose(body,id,o,spec) {
  if(superCels[spec.kind]){superPose(body,o,spec);return;}
  const kind=spec.kind, palm=kind==='prompt';
  if(kind==='shadowExchange'){
    const age=o.actionFrame??0;
    body.frame=age<4?READY:age<10?AIR:age<19?21:BLOCK;
    return;
  }
  const first=signatures[id]?.[kind];
  const drawn=first!=null && atlases[id].frames[first+2]?.w;
  const quail=kind==='quail' && drawn;
  const python=kind==='python';
  const chamber=palm?PALM_GUARD:drawn?first+1:python?BLOCK:kind==='gradient'?CROUCH:WINDUP;
  const extension=palm?PALM_THRUST:drawn?first+2:kind==='book'?THROW:kind==='gradient'||kind==='question'?JAB:kind==='quail'?KICK:CAST;
  const frame=o.actionFrame??limit(o.progress??0)*spec.duration;
  // The counter palm opens five ticks before its attack, at the first catch frame.
  const start=spec.start-(palm?5:0), age=frame-start;
  // Hugo releases the mic once. The follow-up questions come from the broadcast.
  const hits=kind==='question'?1:spec.hits;
  const last=spec.gap*(hits-1);
  const settleAt=palm?last+14:last+Math.max(6,Math.round((spec.duration-start-last)*.42));
  if(age<0){
    const load=ease(frame/Math.max(1,start-2));
    body.frame=quail?(frame<5?BLOCK:first):drawn && frame<start*.45?first:chamber;
    body.dx=-3*load;body.shear=.088*load;body.sy=1-.062*load;
  }else if(age<settleAt){
    const beat=Math.min(Math.floor(age/spec.gap),hits-1);
    const since=age-beat*spec.gap;
    const next=beat+1<hits;
    const winding=next && since>=spec.gap-(quail?4:2);
    const drive=1-ease((since-2)/7);
    // Each launch has a brief fully extended drawing. The limb returns to its
    // chamber for the next volley rather than holding one pose across all hits.
    body.frame=winding?(quail?first:chamber):quail?[atlases[id].frames[29]?.w?29:KICK,first+1,first+2][beat]:extension;
    if(python)body.frame=winding?WINDUP:beat===0?JAB:extension;
    body.dx=winding?-2:3+4*drive;
    body.shear=winding?.044:-.028-.081*drive;
    body.sy=winding?.955:1-.027*drive;
    body.after=winding?0:.19*limit(1-since/3);
  }else{
    const settle=ease((age-settleAt)/Math.max(1,spec.duration-start-settleAt-1));
    const replant=palm?PALM_GUARD:drawn?first:PASS;
    body.frame=settle<.32?extension:settle<.79?replant:READY;
    body.shear=-.028*(1-settle)+.026*Math.sin(Math.PI*settle);
    body.sy=1-.034*Math.sin(Math.PI*settle);
    body.dx=3*(1-settle);
  }
}
function action(body,id,o) {
  const p=limit(o.progress??0), v=o.variant;
  const spec=moveByKind.get(v);
  const dash=spec?.dash && spec.level!=='overhead';
  const sweep=v==='sweep', grab=v==='throw', air=o.airborne || v==='air';
  const heavy=o.pose==='heavy', special=o.pose==='special';
  const start=o.startFraction||(spec && spec.start/spec.duration)||(grab ? .17 : heavy ? (air ? .18 : .33) : .235);
  const follow=limit((p-start)/(1-start));
  if(special && spec){specialPose(body,id,o,spec);return;}
  if(o.chasing && o.pose==='light' && o.airborne){
    const age=(o.actionFrame??p*(o.duration??16))-(o.duration??16)*start;
    body.frame=age<0?AIR:age<4?JAB:CHAMBER;
    body.turn=.48;
    body.angle=o.reducedMotion?0:age<0?-.12:age<4?-.46:.16;
    if(age>=0 && age<4)body.dx=5*(1-ease(age/4));
    return;
  }
  if(v==='rising'){
    const age=(o.actionFrame??p*(o.duration??32))-(o.duration??32)*start;
    const drive=limit(age/6),finish=limit((age-6)/8);
    if(age<0){
      const load=ease(p/start);
      body.frame=CROUCH;body.shear=.046*load;body.sy=1-.075*load;
    }else if(age<14){
      body.frame=AIR;body.uppercut=true;
      body.dx=6+8*drive;body.dy=-9-20*Math.sin(Math.PI*drive/2)*(1-ease(finish));
      body.shear=-.069*(1-finish);body.after=.16*limit(1-age/3);
    }else{
      body.frame=age<18?LAND:READY;
    }
    if(o.reducedMotion){body.shear=0;body.dy*=.25;body.dx*=.4;}
    return;
  }
  let wind=heavy?CHAMBER:WINDUP, strike=heavy?KICK:JAB;
  if(v==='quickKick'){wind=atlases[id].frames[24]?.w?24:CHAMBER;strike=atlases[id].frames[29]?.w?29:KICK;}
  else if(sweep){wind=CROUCH;strike=SWEEP;}
  else if(grab){wind=BLOCK;strike=THROW;}
  else if(special){
    wind=o.special===3?BLOCK:WINDUP;
    if(v==='book'){wind=CHAMBER;strike=THROW;}
    else if(dash){wind=CROUCH;strike=JAB;}
    else strike=CAST;
  }
  if(air){wind=AIR;if(!heavy && v!=='quickKick')strike=JAB;}
  if(p<start){
    const a=ease(p/start);
    body.frame=wind;body.dx=-4*a;body.shear=.024*a;body.sy=1-.023*a;
    return;
  }
  // The strong drawing appears exactly at the first active frame; hold it for
  // contact, then break the silhouette again in the follow-through.
  const repeat=special?(spec?.hits??1):1;
  const recoil=repeat>1?Math.max(0,Math.sin(follow*repeat*TAU))*(1-follow):0;
  const recovery=special ? .78 : grab ? .63 : .57;
  if(follow<recovery){
    body.frame=strike;
    const snap=1-ease(follow/.40);
    body.dx=(dash?9:grab?3:special?4:5)*snap-3*recoil;
    body.shear=-(special ? .022 : .029)*snap+.015*recoil;
    body.sy=sweep?1:special?1-.012*recoil:1;
    body.after=(dash||heavy||special)&&follow<.18 ? (1-follow/.18)*(dash ? .28 : .16):0;
  }else{
    const end=(follow-recovery)/(1-recovery);
    body.frame=end<.55?(air?AIR:wind):(o.low?CROUCH:air?AIR:READY);
    body.sy=1-.027*(1-ease(end));body.shear=.021*(1-ease(end));
  }
}
// A launched fighter opens, tucks through a half turn, then unfolds head-first.
// Sampling the ballistic arc keeps the same rotation on either player's screen,
// even when a late snapshot arrives in the middle of the launch.
function tumble(body,id,elevation,vy,reducedMotion){
  const apex=elevation+vy*vy/(2*.91);
  if(apex<410 || vy<=0 && elevation<32)return false;
  const angleAt=h=>.18+.40*ease(h/120)+1.80*ease((h-80)/500)+
    .85*ease((h-550)/700)+.40*ease((h-1250)/800);
  const fall=limit(vy/Math.sqrt(2*.91*apex));
  const angle=vy<0?angleAt(elevation):angleAt(apex)+(TAU+1.57-angleAt(apex))*fall;
  // The compact airborne cel exposes both knees. The loose hit cel lets
  // the head and open hands lead the rest of the body over the top.
  const tuck=angle>.99 && angle<2.34 || angle>4.25 && angle<5.47;
  body.frame=tuck?AIR:HURT;body.turn=.48;
  body.angle=reducedMotion?-(.25+.76*ease(elevation/340)+.23*fall):-angle;
  body.dy=.48*height[id]*(heights[id][body.frame]-heights[id][HURT]);
  if(vy>0 && elevation<185){
    // Unfold onto the back before touchdown. The prone cel lies on its
    // baseline, while the tumbling cel turns around the hip above that line.
    const settle=ease((185-elevation)/162);
    body.flatten=1-.30*settle;
    body.dy+=.48*height[id]*(heights[id][HURT]*body.flatten-heights[id][DOWN])*settle;
    if(settle>.985){
      body.frame=DOWN;body.angle=0;body.dy=0;body.flatten=1;
    }
  }
  return true;
}
function pose(id,x,groundY,o) {
  const t=o.time||0,wave=o.reducedMotion?0:Math.sin(t*TAU*.9);
  const a={frame:READY,dx:0,dy:0,shear:0,sy:1,angle:0,after:0};
  switch(o.pose){
    case 'walk': {
      // Phase follows floor travel. Reversing direction reverses the step cycle;
      // holding into the corner leaves the feet still.
      const stride=156, phase=((x*(o.facing===-1?-1:1)/stride)%1+1)%1;
      const beat=phase*4, k=Math.floor(beat), contact=beat-k;
      const contactStep=id==='shreya'&&atlases[id].frames[28]?.w?28:READY;
      a.frame=[STRIDE,PASS,contactStep,PASS][k];
      a.dx=8*(.5-contact);a.sy=1-.018*Math.cos(phase*TAU*2);
      a.shear=-.015*Math.sin(phase*TAU);break;
    }
    case 'guard': {
      const brace=ease((o.blockStun??0)/8);
      a.frame=o.low?CROUCH:BLOCK;a.shear=.017+.099*brace;a.dx=-4*brace;
      a.sy=.98-.049*brace+.004*wave;break;
    }
    case 'crouch': a.frame=CROUCH;a.sy=1+.006*wave;break;
    case 'jump': {
      const elevation=o.elevation??Math.max(0,WORLD.floor-groundY);
      const vy=o.vy??0;
      if(o.chasing && elevation>75){
        // Lead the pursuit with a raised knee, fold at the apex, and open
        // the stride on descent. The thrower remains in control of their fall.
        a.frame=vy<-23?AIR:vy<-6?CHAMBER:vy<7?AIR:PASS;
        a.turn=.47;
        a.angle=o.reducedMotion?0:vy<-23?.19:vy<-6?.11:vy<7?-.12:.17;
        break;
      }
      if(vy < -13.5)a.frame=STRIDE;
      else if(vy<2)a.frame=AIR;
      else if(vy<10)a.frame=CHAMBER;
      else {
        const bend=limit(1-elevation/130);
        a.frame=bend<.3?PASS:bend<.63?AIR:bend<.85?CROUCH:LAND;
        // Share the change in drawing height between the head and the folding legs.
        const h=heights[id], reach=h[PASS]+(h[LAND]-h[PASS])*bend;
        if(!o.reducedMotion)a.sy=limit(reach/h[a.frame],.95,1.05);
        a.dy=.6*height[id]*(h[a.frame]*a.sy-reach);
      }
      if(!o.reducedMotion){
        a.shear=limit(vy/300,-.044,.044);
        if(a.frame===CHAMBER)a.sy=.92+.04*ease((vy-2)/8);
      }
      break;
    }
    case 'light':case 'heavy':case 'special':action(a,id,o);break;
    case 'hit': {
      a.frame=HURT;
      const recoil=1-ease((o.poseAge??4)/14);
      a.dx=-8*recoil;a.shear=.078*recoil;a.sy=1-.043*recoil;
      break;
    }
    case 'launch': {
      const elevation=o.elevation??Math.max(0,WORLD.floor-groundY),vy=o.vy??0;
      const lift=ease(elevation/90),fall=ease((vy+3)/10);
      if(o.softLaunch){
        // A short hit releases the defender as soon as their feet return.
        // Keep the hips under the shoulders so they can catch themselves.
        a.frame=HURT;a.turn=.40;
        a.angle=-(o.reducedMotion?.11:.24)*lift;
        a.sy=.92+.06*lift;a.dx=-4*lift;
        break;
      }
      if(tumble(a,id,elevation,vy,o.reducedMotion))break;
      // The torso turns around the hips while the feet travel through the
      // simulated arc. Unfold onto the back just before the landing drawing.
      const flatten=fall*(1-ease(elevation/155));
      if(vy>5 && elevation<(vy>16?28:15)){
        a.frame=DOWN;a.turn=.46;
        a.angle=o.reducedMotion?0:.12*limit(elevation/33);a.dx=-4;
      }else{
        a.frame=HURT;a.turn=.46;
        a.angle=-(.16+.65*lift+.31*fall+.70*fall*(1-lift));
        if(o.reducedMotion)a.angle+=.16*lift*(1-flatten);
        a.flatten=1-.48*flatten;
        a.dy=height[id]*.075*flatten;
        a.dx=-5*lift;a.shear=.024*(1-lift);
      }
      break;
    }
    case 'rebound': {
      const lift=limit((WORLD.floor-groundY)/32);
      a.frame=DOWN;a.turn=.45;
      a.angle=o.reducedMotion?0:.11*lift;a.sy=.84+.16*lift;
      break;
    }
    case 'knockdown': {
      const age=8-limit(o.stun??8-(o.poseAge??0),0,8);
      a.getup=age>=2 && age<4;
      a.frame=age<4?DOWN:age<6?LAND:age<7?CROUCH:PASS;
      const prone=heights[id][DOWN];
      a.riseHeight=age<1?.86*prone:prone+(1-prone)*(age-1)/7;
      break;
    }
    case 'ko': {
      if(o.previousPose==='launch'||o.previousPose==='rebound'||o.previousPose==='knockdown'){
        a.frame=DOWN;
        a.sy=o.reducedMotion?1:.78+.22*ease((o.poseAge??6)/5);
        break;
      }
      const f=limit(o.fallProgress??((o.poseAge??25)/25));
      if(f<.56){
        a.frame=HURT;a.angle=-.58*ease(f/.56);a.dx=-8*ease(f/.56);
        a.dy=-18*Math.sin(f/.56*Math.PI);a.sy=.98;
      }else{
        const settle=(f-.56)/.44;a.frame=DOWN;a.dx=-16;
        a.dy=-10*Math.sin(settle*Math.PI)*(1-settle);a.angle=-.09*(1-ease(settle));
      }
      break;
    }
    case 'win':a.frame=(o.poseAge??32)<17?SALUTE:WIN;a.shear=.004*wave;break;
    case 'taunt':a.frame=SALUTE;break;
    default:
      a.shear=.011*wave;a.sy=1+(o.reducedMotion?0:.007*Math.sin(t*TAU*.9+.5));
  }
  if(o.previousPose==='jump' && (o.pose==='idle' || o.pose==='walk') && o.poseAge<6){
    a.frame=o.poseAge<3?LAND:CROUCH;
    a.dx=0;a.shear=0;a.sy=o.reducedMotion?1:.96+.04*ease(o.poseAge/5);
  }
  // The initial nine drawings also work during incremental asset loads and in
  // an older installed offline atlas.
  if(!atlases[id].frames[a.frame]?.w)a.frame=[STRIDE,READY,READY,CROUCH,KICK,CAST,CROUCH,HURT,WIN][a.frame-9]??READY;
  if(a.frame===READY && id==='shreya' && atlases[id].frames[27]?.w)a.frame=27;
  // This profile faces right in the atlas; drawFighter mirrors it with the simulation.
  if(id==='verrsane' && o.pose==='idle' && a.frame===READY)a.frame=23;
  if(o.reducedMotion){
    a.after=0;
    if(o.pose==='special' || o.pose==='guard' || o.pose==='hit'){
      a.dx*=.25;a.shear*=.25;a.sy=1+(a.sy-1)*.25;
    }
  }
  return a;
}
// Normalized hand positions for the stock upper-body drawings used by Hugo's
// broadcasts and Chris's hand-cast specials. Values are relative to tight crops.
const commonHands={[WINDUP]:[.09,.23],[BLOCK]:[.69,.15],[CROUCH]:[.81,.39],
  [CAST]:[.97,.23],[JAB]:[.97,.20],[THROW]:[.98,.24]};
const kickToe={hamel:[.987,.215],shreya:[.990,.197],chris:[.990,.232],hugo:[.984,.195],bryan:[.981,.215],charles:[.985,.33]};
const lastSpike=new WeakMap();
function spikeContact(id,frame,x,y,o){
  const facing=o.facing===-1?-1:1,scale=o.scale??1;
  const tx=(o.spikeAt.x-x)*facing/scale,ty=(o.spikeAt.y-y)/scale;
  const [u,v]=kickToe[id],toeX=frame.w*(u-frame.pivot),toeY=frame.h*(v-1);
  // Find a hinge on the fighter's vertical centreline that lets the boot
  // reach the chest by rotation alone. Keep it between the hip and shoulder
  // for close cross-ups, and pay the remaining distance with a short lunge.
  const span=ty-toeY;
  const hinge=limit(Math.abs(span)>1?(tx*tx+ty*ty-toeX*toeX-toeY*toeY)/(2*span):-frame.h*.55,
    -frame.h*.91,-frame.h*.24);
  const angle=limit(Math.atan2(ty-hinge,tx)-Math.atan2(toeY-hinge,toeX),-.56,2.45);
  const cosine=Math.cos(angle),sine=Math.sin(angle);
  const tipX=toeX*cosine-(toeY-hinge)*sine,tipY=hinge+toeX*sine+(toeY-hinge)*cosine;
  const dx=tx-tipX,dy=ty-tipY,reach=Math.min(1,frame.h*.44/(Math.hypot(dx,dy)||1));
  return {angle,turn:-hinge/frame.h,dx:dx*reach,dy:dy*reach};
}
function aimSpike(ctx,body,id,frame,x,y,o){
  const age=o.spikeAge??0,start=Math.round((o.time??0)*60)-age;
  let contact=lastSpike.get(ctx);
  if(age<=7 || !contact || contact.start!==start || contact.id!==id){
    contact={...spikeContact(id,frame,x,y,o),id,start};
    lastSpike.set(ctx,contact);
  }
  // Release the boot after hitstop. The leg retracts from the held pose
  // while the victim falls away independently.
  const hold=1-ease((age-7)/7);
  body.angle=contact.angle*hold;body.turn=contact.turn;
  body.dx+=(contact.dx-body.dx)*hold;body.dy+=(contact.dy-body.dy)*hold;
  body.shear*=1-hold;body.sy+=(1-body.sy)*hold;
  body.spikeToe=kickToe[id];
}
// Sample opaque edges only if the rotated drawing actually reaches a wall.
// The mask is cached per cel. Transparent atlas corners never move a fighter.
function keepBodyInView(ctx,frame){
  const m=ctx.getTransform(),w=ctx.canvas.width;
  const x0=m.a*frame.dx,x1=m.a*(frame.dx+frame.dw);
  const y0=m.c*frame.dy,y1=m.c*(frame.dy+frame.dh);
  if(m.e+Math.min(x0,x1)+Math.min(y0,y1)>=0 && m.e+Math.max(x0,x1)+Math.max(y0,y1)<=w)return;
  if(!frame.edges){
    const n=64,s=surface(n,n).getContext('2d',{willReadFrequently:true});
    s.drawImage(frame.art,0,0,n,n);
    const rgba=s.getImageData(0,0,n,n).data;
    frame.edges=[];
    for(let y=0;y<n;y++){
      let left=n,right=-1;
      for(let x=0;x<n;x++)if(rgba[(y*n+x)*4+3]>64){left=Math.min(left,x);right=x;}
      if(left<=right)frame.edges.push([frame.dx+left*frame.dw/n,frame.dx+(right+1)*frame.dw/n,frame.dy+(y+.5)*frame.dh/n]);
    }
  }
  let lo=Infinity,hi=-Infinity;
  for(const [left,right,y] of frame.edges){
    const base=m.e+m.c*y;
    lo=Math.min(lo,base+m.a*left,base+m.a*right);hi=Math.max(hi,base+m.a*left,base+m.a*right);
  }
  const shift=Math.max(0,2-lo)-Math.max(0,hi-w+2);
  if(shift)ctx.setTransform(m.a,m.b,m.c,m.d,m.e+shift,m.f);
}
function attachment(id,x,groundY,opts,body,frame,rising){
  if(opts.pose!=='special'&&!body.uppercut)return null;
  // Hugo draws the mic to his mouth with his front fist before aiming it.
  const micHand=(opts.variant==='question'||opts.variant==='hotMic') && body.frame===WINDUP?[.94,.32]:null;
  const cardHand=opts.variant==='shuffle' && body.frame===CAST?[.87,.17]:null;
  const point=body.uppercut?(rising?[rising.fistX,.04]:[.66,.12]):
    micHand ?? cardHand ?? signatureHands[id]?.[body.frame-18] ?? commonHands[body.frame];
  if(!point)return null;
  const facing=opts.facing===-1?-1:1,scale=opts.scale??1;
  const hx=frame.w*(point[0]-frame.pivot),hy=frame.h*(point[1]-1);
  return {x:x+facing*scale*(body.dx+hx+body.shear*hy),y:groundY+scale*(body.dy+body.sy*hy)};
}
export function drawFighter(ctx,id,x,groundY,opts={}){
  const layout=atlases[id];
  const art=layout && loadArtImage(layout.url);
  if(!art?.ready)return null;
  // Warm the optional sheet at the first arena draw. A slow request can never
  // hold up a bout: the normal atlas already contains a salute for this case.
  const tauntArt=layout.taunts?art:loadArtImage('./cel-taunts.webp');
  const risingArt=layout.rising?art:loadArtImage('./cel-rising.webp');
  const body=pose(id,x,groundY,opts);
  const spike=opts.pose==='heavy' && opts.variant==='air' && (opts.spikeAge??0)<14 &&
    Number.isFinite(opts.spikeAt?.x) && Number.isFinite(opts.spikeAt?.y);
  if(spike){body.frame=KICK;body.after=0;}
  const taunt=opts.pose==='taunt' && tauntArt?.ready ? tauntDrawing(id,body,opts,layout.taunts??tauntFrames[id]) : null;
  const rising=body.uppercut && risingArt?.ready?(layout.rising??risingFrames[id]):null;
  const armed=id==='verrsane' && ['light','heavy','special','throw'].includes(opts.pose);
  if(armed && body.frame===KICK && !spike)body.frame=21;
  const getup=body.getup && risingArt?.ready?(layout.getup??getupFrames[id]):null;
  const extra=rising||getup,source=taunt || extra || layout.frames[body.frame];
  const ratio=taunt ? taunt.heightScale??taunt.h/400 : extra?.heightScale ?? heights[id][body.frame] ?? 1;
  const h=height[id]*ratio;
  if(body.riseHeight)body.sy=limit(body.riseHeight/ratio,.65,1.35);
  const pivot=source.pivot ?? pivots[id][body.frame] ?? .5;
  const frame=cel(id,taunt?tauntArt.image:extra?risingArt.image:art.image,source,h,pivot,body.after>0);
  const scale=opts.scale??1;
  if(spike)aimSpike(ctx,body,id,frame,x,groundY,opts);
  const camera=opts.landmark||spike?ctx.getTransform():null;
  let struckToe;
  ctx.save();
  ctx.translate(x,groundY);ctx.scale((opts.facing===-1?-1:1)*scale,scale);
  ctx.translate(body.dx,body.dy);
  if(body.flatten)ctx.scale(1,body.flatten);
  if(body.angle){
    const pivotY=-frame.h*(body.turn??0);
    ctx.translate(0,pivotY);ctx.rotate(body.angle);ctx.translate(0,-pivotY);
  }
  ctx.transform(1,0,body.shear,body.sy,0,0);
  if(opts.pose==='launch'||opts.pose==='rebound'||opts.pose==='knockdown'||opts.pose==='ko')keepBodyInView(ctx,frame);
  if(camera){
    const transform=camera.inverse().multiply(ctx.getTransform());
    const point=([u,v])=>transform.transformPoint({x:frame.w*(u-pivot),y:h*(v-1)});
    if(opts.landmark)opts.landmark.torso=point(body.frame===DOWN?[getup?.33:.29,.45]:[.43,.34]);
    if(body.spikeToe)struckToe=point(body.spikeToe);
  }
  if(body.after){
    ctx.save();ctx.globalAlpha*=body.after;ctx.drawImage(frame.mask,frame.dx-15,frame.dy+2,frame.dw,frame.dh);ctx.restore();
  }
  if(opts.variant==='shadowExchange' && opts.actionFrame>=4 && opts.actionFrame<10)ctx.globalAlpha*=.16;
  ctx.drawImage(frame.art,frame.dx,frame.dy,frame.dw,frame.dh);
  if(armed)drawMonarchBlades(ctx,rising?22:body.frame,frame,pivot);
  ctx.restore();
  return struckToe ?? attachment(id,x,groundY,opts,body,frame,rising);
}

export function drawPortrait(ctx,id,x,y,w,h,opts={}) {
  const layout=atlases[id];
  const art=layout && loadArtImage(layout.url);
  if(!art || w<=0 || h<=0)return;
  const key=[x,y,w,h].join(',');
  let slots=pendingPortraits.get(ctx);
  if(!art.ready){
    if(!slots){slots=new Map();pendingPortraits.set(ctx,slots);}
    const ticket=Symbol();slots.set(key,ticket);
    art.promise.then(ready=>{
      if(slots.get(key)!==ticket)return;
      slots.delete(key);
      if(ready)drawPortrait(ctx,id,x,y,w,h,opts);
    });
    return;
  }
  slots?.delete(key);
  const base=layout.frames[READY];
  const portrait=layout.portrait?.w?layout.portrait:{x:base.x+base.w*.08,y:base.y,w:base.w*.86,h:base.h*.46};
  const scale=Math.max(w/portrait.w,h/portrait.h), dw=portrait.w*scale,dh=portrait.h*scale;
  ctx.save();ctx.translate(x,y);ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
  if(opts.facing===-1){ctx.translate(w,0);ctx.scale(-1,1);}
  const g=ctx.createLinearGradient(0,0,w,h);g.addColorStop(0,ink[id]);g.addColorStop(1,'#101128');
  ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
  ctx.drawImage(art.image,portrait.x,portrait.y,portrait.w,portrait.h,(w-dw)*.5,(h-dh)*.12,dw,dh);
  ctx.restore();
}
