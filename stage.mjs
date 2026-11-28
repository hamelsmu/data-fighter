import {shadowSoldier,shadowAction} from './verrsane-fx.mjs';
import {drawFloorCrossSection} from './floor-break.mjs';
import {drawUpperSky,preloadUpperSky} from './altitude-sky.mjs';
import {fighterById, moveByKind} from './roster.mjs';
import {tourTurn, WORLD} from './engine.mjs';
import {preloadVenue,drawVenue,VENUES} from './venues.mjs';
import {loadArtImage} from './artwork.mjs';
import {drawPortrait} from './fighters.mjs';
export {drawVenue as drawStage} from './venues.mjs';
import {preloadPower,drawPower} from './power-fx.mjs';
import {preloadAddon,drawAddon} from './addon-fx.mjs';
import {drawStrikeDraft} from './speculative-strike.mjs';
import {modalInk,drawSandboxFront,drawSandboxShot,drawSandboxCast} from './charles-fx.mjs';

// All stage geometry, ambient motion and effects use the game's 1280 × 720 world space.
const TAU = Math.PI * 2;

const inks = { verrsane:'#6c4bff', hamel: '#59e6df', shreya: '#d3a9ff', chris: '#ffd577', hugo: '#79e6f3', bryan: '#ff9b6d', charles: modalInk[0] };
const clamp = (v,a,b)=>Math.min(b,Math.max(a,v));
const hash = n=>{const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v);};

function poly(c, pts, fill, stroke, width = 1) {
  c.beginPath(); c.moveTo(pts[0], pts[1]);
  for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);
  c.closePath();
  if(fill){c.fillStyle=fill;c.fill();}
  if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}
}
function line(c,pts,color,w=2){
  c.beginPath(); c.moveTo(pts[0],pts[1]);
  for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);
  c.lineJoin='round';c.lineCap='round';c.strokeStyle=color;c.lineWidth=w;c.stroke();
}
function dot(c,x,y,r,col){c.beginPath();c.arc(x,y,r,0,TAU);c.fillStyle=col;c.fill();}
function ellipse(c,x,y,rx,ry,fill,stroke,w=2) {
  c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=w;c.stroke();}
}
function rect(c,x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h);}
function circle(c,x,y,r,col,w=2){ellipse(c,x,y,r,r,null,col,w);}
function glow(c,x,y,r,inner){
  const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,inner);g.addColorStop(1,'rgba(0,0,0,0)');rect(c,x-r,y-r,r*2,r*2,g);
}
const deckScarArt=()=>loadArtImage('./broken-deck.webp');
export function preloadStage(){
  preloadPower();preloadAddon();preloadVenue('aie');preloadUpperSky();deckScarArt();
}

const isProjectile = kind => moveByKind.get(kind)?.speed > 0;
const shadowInk=['#997aff','#efe6ff','#32175c'];
const palettes={
  autoMode:shadowInk,shadowExchange:shadowInk,auraFarm:shadowInk,arise:shadowInk,
  sandbox:modalInk,speculativeStrike:modalInk,infiniteScale:modalInk,
  scan:['#19eeda','#d9fffa','#087293'],prompt:['#8affb2','#f5fff1','#145547'],eval:['#1bdfff','#f1ffff','#176da3'],
  paper:['#f859fa','#fff1ff','#9328ae'],drift:['#b278ff','#f4e6ff','#5730ac'],quail:['#ff80eb','#fff4cf','#8d308a'],
  card:['#ffce32','#fff8ce','#b05a20'],book:['#ffb540','#fff2c4','#995620'],python:['#54c8ff','#ffe16b','#14283f'],
  mic:['#45e9f6','#e4ffff','#167da0'],gradient:['#64a3ff','#e8f5ff','#374ab1'],question:['#58dcff','#eaffff','#263d81'],
  route:['#ff9564','#fff1cb','#ab4660'],coffee:['#ff7756','#ffe5a5','#9a3948'],math:['#ff6fa7','#fff1d7','#9d397b']
};
const superMotifs = {holdout:'scan', reviewer:'drift', shuffle:'card', hotMic:'mic'};
for(const [kind,source] of Object.entries(superMotifs))palettes[kind]=palettes[source];
palettes.routeLow=palettes.route;
function kindFor(owner,key,proposed){
  if (proposed && Object.hasOwn(palettes,proposed)) return proposed;
  const slot=Number(String(key).slice(1))-1;
  return fighterById.get(owner)?.moves[slot]?.kind;
}
function stageText(c,str,x,y,size,color){
  c.font='900 '+size+'px ui-monospace, Menlo, Consolas, monospace';c.textAlign='center';c.textBaseline='middle';c.fillStyle=color;c.fillText(str,x,y);
}
function sheet(c,x,y,w,h,rot,color,lines=true){
  c.save();c.translate(x,y);c.rotate(rot);
  poly(c,[-w/2,-h/2,w/2-6,-h/2,w/2,-h/2+6,w/2,h/2,-w/2,h/2],color,'#36404f',1.7);
  poly(c,[w/2-6,-h/2,w/2,-h/2+6,w/2-7,-h/2+6],'#a3a5ab');
  if(lines){
    rect(c,-w*.36,-h*.29,w*.57,2.5,'#775e88');rect(c,-w*.36,-h*.09,w*.66,1.4,'#9988a9');
    rect(c,-w*.36,h*.04,w*.6,1.4,'#9988a9');rect(c,-w*.36,h*.18,w*.45,1.4,'#9988a9');
  }
  c.restore();
}
function book(c,t){
  c.save();c.rotate(-.2+.1*Math.sin(t*7));
  poly(c,[-24,-15,0,-11,21,-21,25,13,1,22,-23,16],'#b16e32','#3e3441',2.5);
  poly(c,[-23,-20,-2,-15,0,15,-20,10],'#fff0cf','#674c4e',1.5);
  poly(c,[-1,-15,18,-25,21,7,0,16],'#ffdeb2','#674c4e',1.5);
  for(let i=0;i<4;i++){
    line(c,[-18,-13+i*5,-5,-10+i*5],'#a98f7c',1.5);line(c,[3,-10+i*5,14,-16+i*5],'#a98f7c',1.5);
  }
  line(c,[13,-19,14,-6,11,-9,8,-5,7,-17],'#77b4b4',2);
  c.restore();
}
function bird(c,x,y,s,t){
  c.save();c.translate(x,y);c.scale(s,s);
  const wing=Math.sin(t*18)*8;
  poly(c,[-19,-3,-31,-11,-26,1,-16,7],'#805a91','#593d68',1);
  ellipse(c,-4,1,17,11,'#b99fc0','#5b426e',1.6);
  poly(c,[-9,2,-19,-13+wing,-4,-7+wing,5,1],'#e2cad2','#766281',1.5);
  dot(c,10,-5,8,'#c7adbc');poly(c,[14,-5,25,-2,15,0],'#e4ba79');
  dot(c,13,-6,1.9,'#292036');line(c,[9,-12,12,-19,19,-20],'#42344e',2.5);ellipse(c,18,-20,4,2.5,'#51415c');
  line(c,[-3,10,-6,16,-14,15],'#efc788',1.7);c.restore();
}
function lattice(c,t,a,b,geo=false){
  c.save();c.rotate(t*(geo?2.8:1.2));
  if(geo){
    for(let j=0;j<3;j++){
      c.save();c.rotate(j*Math.PI/3);
      for(let i=-1;i<=1;i++){line(c,[-18,i*7,18,i*7],i===0?a:b,i===0?2.8:1.45);}
      for(let i=-1;i<=1;i++){line(c,[i*7,-18,i*7,18],i===0?b:a,1.15);}
      c.restore();
    }
    poly(c,[0,-26,26,0,0,26,-26,0],null,b,1.5);
  }else{
    for(let j=0;j<2;j++){
      c.save();c.rotate(j*Math.PI/4);
      poly(c,[0,-20,20,0,0,20,-20,0],null,j?b:a,j?1.4:3.3);
      for(const f of [-1,1])dot(c,20*f,0,2.5,b);c.restore();
    }
    line(c,[-31,0,-23,0, -17,-7,-7,8,1,-2,18,-2],b,2);
  }
  c.restore();
}
function acoustic(c,t,a,b){
  const phase=(t*25)%8;
  for(let i=0;i<4;i++){
    c.save();c.translate(-i*8,0);
    const rad=8+i*4+phase*.35;
    c.beginPath();c.ellipse(0,0,rad*.58,rad,-.04,-1.1,1.1);c.strokeStyle=i===0?b:a;c.lineWidth=(4-i*.58);c.stroke();c.restore();
  }
  const points=[];for(let i=0;i<13;i++){points.push(-49+i*4,Math.sin(i*2.21+t*20)*(i%2?2:8));}line(c,points,b,1.5);
}
function mic(c,t,a,b) {
  acoustic(c,t,a,b);
  c.save();c.rotate(.4);ellipse(c,3,-7,7,10,'#293f50',b,2);
  for(let i=0;i<3;i++)line(c,[-1,-11+i*3,7,-11+i*3],a,1.1);
  c.beginPath();c.arc(3,-4,10,0,Math.PI);c.strokeStyle=a;c.lineWidth=2;c.stroke();
  line(c,[3,7,3,14,-4,15,10,15],b,2);c.restore();
}
const questionScale=index=>index===2?.59:index===1?.73:1;
function questionWave(c,t,dir,index,returned=false){
  const [blue,white,ink]=palettes.question,size=questionScale(index)*(returned?.72:1);
  c.save();c.scale(size,size);
  if(!returned){
    // The changing waveform tapers into the leading wall of sound.
    const wake=[];
    for(let i=0;i<17;i++){
      const amplitude=(1-i/17)*2+10*Math.sin(Math.PI*i/17);
      wake.push(-95+i*5,amplitude*Math.sin(i*1.65+t*15));
    }
    line(c,wake,ink,5);line(c,wake,blue,2.2);
    brushCrescent(c,-10,0,32,43,-.05,ink,blue);
  }
  brushCrescent(c,7,0,51,57,-.06,ink,blue);
  brushCrescent(c,15,-1,41,51,-.06,blue,white);
  // A fat ink outline keeps the punctuation legible over each venue.
  c.translate(-8,0);c.scale(dir,1);
  c.font='italic 900 60px system-ui, sans-serif';c.textAlign='center';c.textBaseline='middle';
  c.lineJoin='round';c.lineWidth=7;c.strokeStyle='#122840';c.strokeText('?',0,1);
  c.fillStyle=!index?'#ffe78b':white;c.fillText('?',0,1);
  c.restore();
}
function questionMic(c,hand,f){
  const action=f.action;
  if(action?.kind!=='question'||!hand)return;
  const start=moveByKind.get('question').start;
  const tilt=action.frame<start?-2.32:-.26;
  c.save();c.translate(hand.x,hand.y);c.scale(f.facing,1);c.rotate(tilt);
  poly(c,[-9,-2,12,-5,15,4,-9,3],'#263345','#0c1829',2);
  line(c,[3,-2,10,-3],'#74bad3',2);
  ellipse(c,18,-1,9,7,'#c7ecf0','#10243f',2.6);
  for(const x of [15,19,23])line(c,[x,-5,x-2,3],'#486a83',1.3);
  c.restore();
}
function broadcastSource(c,e,reduced){
  const elapsed=e.life-e.ttl,firstEcho=moveByKind.get('question').echoDelays[0];
  const primed=clamp(elapsed<firstEcho?elapsed/firstEcho:(elapsed-firstEcho)/(e.life-firstEcho),0,1);
  const [blue,white,ink]=palettes.question;
  const y=flightPoint(e).y,dir=e.dir===-1?-1:1;
  c.save();c.translate(e.x,y);c.scale(dir,1);
  // The two lamps count down the outstanding questions. This is stationary
  // even when Hugo walks or changes sides after his line.
  poly(c,[-19,-9,0,-13,9,-8,9,8,-2,12,-19,8],ink,blue,2);
  poly(c,[-12,-5,0,-7,3,-4,3,4,-12,4],'#152743');
  dot(c,-8,0,2.4,'#ffe78b');dot(c,-1,0,2.4,elapsed<firstEcho?'#ffe78b':'#577080');
  const radius=13+(reduced?0:4*primed);
  for(let i=0;i<2;i++){
    c.beginPath();c.ellipse(3+i*4,0,radius*.64+i*2,radius+i*4,0,-1.18,1.18);
    c.strokeStyle=i?blue:white;c.lineWidth=i?2:3.2;c.stroke();
  }
  c.restore();
}
function map(c,t) {
  c.save();c.rotate(-.1+.07*Math.sin(t*8));poly(c,[-25,-14,-10,-19,5,-14,20,-19,23,11,7,18,-8,12,-23,17],'#e4cba8','#724e50',2);
  line(c,[-10,-17,-8,12,7,17,5,-14],'#a89789',1.5);
  for(let j=0;j<4;j++)line(c,[-21,-10+j*6,14,-14+j*6],'#a89c8e',1);
  line(c,[-17,9,-12,8,-12,-5,0,-7,1,5,12,2,11,-7],'#c75353',2.7);
  dot(c,11,-8,3,'#cc4650');c.restore();
}
function lens(c,t,a,b){
  circle(c,0,0,17,a,3.4);circle(c,0,0,12,b,1.1);
  const pts=[];for(let i=0;i<9;i++)pts.push(-11+i*2.7,3*Math.sin(i*1.7+t*8)+Math.cos(i*1.2)*3);line(c,pts,b,1.5);
  line(c,[-12,13,-23,24],a,5.4);line(c,[-13,13,-23,23],b,1.4);
  for(const v of [-1,1]){line(c,[v*21,0,v*25,0],a,1.5);line(c,[0,v*21,0,v*25],a,1.5);}
}
// Each cast travels as a snake with the input or output riding in its wake.
// Mirror the body into the lane, then restore screen-facing type for both seats.
function pythonBolt(c,t,dir,result,returned=false){
  const [blue,gold,ink]=palettes.python,body=result?gold:blue,band=result?blue:gold;
  const light=result?'#fff2b1':'#caf6ff',shade=result?'#b86c27':'#257cab';
  const wave=Math.sin(t*14)*4;
  c.save();
  if(returned)c.scale(.82,.82);
  c.lineJoin='round';
  c.beginPath();c.moveTo(-115,-4);
  c.bezierCurveTo(-83,6+wave,-78,-27+wave,-57,-16);
  c.bezierCurveTo(-30,0,-37,6-wave,-18,-6);
  c.lineTo(-6,-13);c.lineTo(3,3);
  c.bezierCurveTo(-28,27-wave,-36,10,-63,-5);
  c.bezierCurveTo(-76,-13+wave,-85,11+wave,-115,-4);c.closePath();
  c.fillStyle=body;c.fill();c.strokeStyle=ink;c.lineWidth=3;c.stroke();
  c.beginPath();c.moveTo(-75,-10+wave);c.bezierCurveTo(-56,-25,-37,20-wave,-21,8-wave);
  c.bezierCurveTo(-39,24-wave,-55,-13,-75,-10+wave);c.fillStyle=shade;c.fill();
  // The narrower coil passes behind the neck and across the tail.
  c.beginPath();c.moveTo(-100,-15);c.bezierCurveTo(-74,-25-wave,-68,19,-48,7);
  c.bezierCurveTo(-31,-4,-26,-25+wave,-9,-17);
  c.bezierCurveTo(-28,-15+wave,-24,-2,-43,12);
  c.bezierCurveTo(-67,31,-76,-15-wave,-100,-15);c.closePath();
  c.fillStyle=band;c.fill();c.strokeStyle=ink;c.lineWidth=2;c.stroke();
  poly(c,[-21,-5,-11,-18,3,-21,13,-13,24,-9,23,-3,8,0,0,6,-12,5,-19,1],body,ink,2.8);
  poly(c,[-19,-5,-10,-16,2,-20,9,-13,0,-13,-8,-10],light);
  poly(c,[-15,0,-6,-5,0,-4,7,-8,23,-8,22,-4,2,4,-9,5],shade);
  line(c,[-11,-9,-6,-12,-1,-11],ink,1.15);
  line(c,[-10,-6,-6,-9,-3,-8],light,1.25);
  poly(c,[-13,1,-6,3,5,-1,23,-6,22,-3,7,1,0,6,-12,5],band);
  ellipse(c,5,-11,3.6,2.7,'#fff6cf',ink,1.4);ellipse(c,6,-11,1,2,ink);
  dot(c,19,-9,1.2,ink);
  line(c,[19,-3,29,-1,34,-4],ink,2.7);line(c,[29,-1,34,1],ink,2.7);
  line(c,[20,-3,29,-1,34,-4],'#ff8699',1.4);line(c,[29,-1,34,1],'#ff8699',1.4);
  const half=result?26:53;
  c.translate(-half-4,22);c.scale(dir,1);
  poly(c,[-half-3,-12,half-2,-12,half+3,-7,half+3,10,-half+1,10,-half-3,6],
    '#0e2135',returned?palettes.prompt[0]:body,2);
  stageText(c,result?'True':'>>> win()',0,0,18,result?gold:'#e3f7ff');
  c.restore();
}
// The bare shape survives the reversal. Keep the source recognizable without its aura.
function sourceCore(c,kind,t,dir,index){
  const ink='#252735',ivory='#fff8da',silver='#a3afad';
  if(Object.hasOwn(superMotifs,kind)){superCore(c,kind,t,index,dir);return;}
  if(kind==='autoMode'){shadowSoldier(c);c.restore();return;}
  if(kind==='sandbox'){drawSandboxShot(c,t,true);return;}
  if(kind==='card'){
    c.rotate(-.27);
    poly(c,[-31,-19,29,-19,32,-15,32,18,-30,18],ivory,ink,3.5);
    line(c,[-23,-12,-23,11,23,11],ink,2);
    for(let i=0;i<4;i++)rect(c,-16+9*i,5-i*4,5,5+i*4,i===3?'#ba8242':'#555563');
    line(c,[-29,-16,25,-16],silver,1.7);
    poly(c,[19,-18,28,-18,30,-10],silver,ink,1.2);
  }else if(kind==='paper'){
    poly(c,[-32,5,25,-19,15,17,-1,10,-9,18,-7,8],ivory,ink,3);
    poly(c,[-7,8,25,-19,-1,10,-9,18],silver,ink,1.3);
  }else if(kind==='quail')bird(c,0,0,1.12,t);
  else if(kind==='python')pythonBolt(c,t,dir,index===1,true);
  else if(kind==='question')questionWave(c,t,dir,index,true);
  else if(kind==='eval'){
    for(let i=0;i<3;i++)brushCrescent(c,4-i*9,0,17,18-i*3,.09,ink,ivory);
  }else if(street(kind))map(c,t);
  else token(c,t,kind);
}
function breakAura(c,e,dir,hand,reduced){
  const age=e.life-e.ttl,span=clamp(age/11,0,1);
  const move=moveByKind.get(e.kind);
  if(span>=1 || !move)return;
  const [jade,ivory]=palettes.prompt, gold='#ffcf73';
  const impactY=move.speed?e.y+move.height-laneHeight(e.kind,move.height):e.y-72;
  c.translate(hand?.x??e.x,hand?.y??impactY);c.scale(dir,1);
  c.globalAlpha*=1-span*span;
  for(const side of [-1,1]){
    c.save();c.scale(1,side);
    const travel=reduced?4:Math.sqrt(span)*54;
    c.translate(12+travel*.55,-11-travel);
    c.rotate(-.61-span*.46);
    brushCrescent(c,2,-2,51-span*26,45,-.16,'#172b32',gold);
    streak(c,38,7,52,4,-.18,ivory);
    if(!reduced){
      streak(c,40+travel*.3,-9,44-span*35,5,-.4,palettes[e.kind][0]);
      streak(c,-17,-16,26,3,-.4,jade);
    }
    c.restore();
  }
}
function returnedShot(c,p,center,dir,t,hand,catchEffect,reduced){
  const travel=catchEffect?Math.max(0,(p.x-catchEffect.x)*dir):100;
  const blend=clamp(travel/40,0,1),[jade,ivory,ink]=palettes.prompt;
  if(hand){center.x+=(hand.x-center.x)*(1-blend);center.y+=(hand.y-center.y)*(1-blend);}
  c.save();c.translate(center.x,center.y);c.scale(dir,1);
  if(travel>0){
    const length=Math.min(travel,reduced?40:82);
    streak(c,17,2,length,39,-.05,ink);
    streak(c,21,0,length*.95,24,-.065,jade);
    streak(c,25,-2,length*.77,13,-.08,ivory);
    if(!reduced){
      streak(c,-9,9,length*.59,3,.12,jade);
      c.scale(1,.86+.14*Math.cos(t*23));
    }
    glow(c,0,0,34,'#c8fff099');
  }
  sourceCore(c,p.kind,reduced?0:t,dir,p.index);
  c.restore();
}
function token(c,t,kind,upright=1){
  const [a,b,d]=palettes[kind]||palettes.eval;
  switch(kind){
    case 'card':
      sheet(c,-16,-4,23,32,-.41,'#ffd68b',false);sheet(c,-7,-1,24,33,-.18,'#f2ab59',false);
      sheet(c,2,1,26,33,.13,'#ffedc1',false);
      c.save();c.scale(upright,1);stageText(c,'∑',2,1,17,'#785630');c.restore();break;
    case 'paper':
      sheet(c,-11,5,23,29,.36,'#cdb5d8');sheet(c,0,0,28,37,-.23,'#fffbec');
      line(c,[4,8,8,11,15,3],'#bb656a',1.8);break;
    case 'book':book(c,t);break;
    case 'quail':bird(c,-13,-12,.57,t+.3);bird(c,0,3,1,t);break;
    case 'drift':lattice(c,t,a,b);break;
    case 'math':lattice(c,t,a,b,true);break;
    case 'gradient':
      for(let i=0;i<4;i++){poly(c,[-35+i*9,-16+i*3,-18+i*8,0,-35+i*9,16-i*3,-28+i*8,0],i%2?b:a);}break;
    case 'coffee':
      poly(c,[-10,-14,13,-14,9,14,-7,14],'#a87560','#ffe1a4',2);rect(c,-11,-13,25,3,'#f5c492');
      poly(c,[-8,-3,11,-3,10,6,-8,6],'#ffce90');ellipse(c,2,-1,4,2.4,'#8e5c51');
      for(let j=0;j<2;j++){
        c.beginPath();c.moveTo(-5+j*9,-17);c.quadraticCurveTo(0+j*9+Math.sin(t*11)*3,-21,-4+j*9,-26);c.strokeStyle=b;c.lineWidth=1.45;c.stroke();
      }break;
    case 'route':map(c,t);break;
    case 'mic':mic(c,t,a,b);break;
    case 'scan':lens(c,t,a,b);break;
    case 'eval':
      poly(c,[-25,-10,-18,-15,15,-15,25,0,13,14,-18,14,-25,9],d,a,2.5);
      c.save();c.scale(upright,1);stageText(c,'EVAL',0,0,12,b);c.restore();break;
  }
}
// A brush crescent tapers to two points. The cutout along its inner edge
// keeps the opponent's guard and the projectile's core visible through it.
function brushCrescent(c, x, y, width, height, tilt, color, highlight) {
  c.save();c.translate(x,y);c.rotate(tilt);c.scale(width/100,height/100);
  c.beginPath();c.moveTo(-62,-94);
  c.bezierCurveTo(11,-77,51,-26,50,9);
  c.bezierCurveTo(48,40,13,71,-72,92);
  c.bezierCurveTo(-30,69,-9,51,2,37);
  c.lineTo(-18,48);
  c.bezierCurveTo(4,24,19,9,17,-9);
  c.lineTo(8,2);
  c.bezierCurveTo(11,-27,-23,-66,-62,-94);
  c.closePath();c.fillStyle=color;c.fill();
  c.beginPath();c.moveTo(-29,-73);
  c.bezierCurveTo(22,-49,49,-13,42,12);
  c.bezierCurveTo(37,29,26,41,2,54);
  c.bezierCurveTo(30,24,36,5,25,-16);
  c.lineTo(30,-13);
  c.bezierCurveTo(15,-41,-5,-60,-29,-73);
  c.closePath();c.fillStyle=highlight;c.fill();
  c.restore();
}
function streak(c,x,y,length,width,angle,color) {
  c.save();c.translate(x,y);c.rotate(angle);
  poly(c,[0,0,-length*.27,-width*.5,-length,0,-length*.17,width*.45],color);
  c.restore();
}
function streakWake(c,t,len,col,light) {
  for(let i=0;i<6;i++){
    const phase=(t*(1.7+i*.12)+hash(i*17))%1;
    const y=(i-2.5)*6+3*Math.sin(phase*TAU);
    const x=-11-phase*len*.55;
    streak(c,x,y,(.27+hash(i+1)*.61)*len,1.4+hash(i+10)*2.7,
      -.055*y/10,i===1||i===4?light:col);
  }
}
// The painted bodies stand 285 px tall. Keep this presentation mapping in
// world space so hosts and guests use the same palm, sweep and contact points.
function laneHeight(kind,height){return kind==='routeLow'?60:kind==='route'?211:height*1.61;}
function flightPoint(p){
  const move=moveByKind.get(p.kind);
  const h=move?.height??104;
  return {x:p.x,y:p.y+h-laneHeight(p.kind,h)};
}
// The release cel is a drawing, not a hitbox. Remember its wrist or toe on the
// first visible shot frame so an older projectile never follows the next windup.
const launchesByContext=new WeakMap(), contactsByContext=new WeakMap();
function launchPoint(p,fs,hand){
  const caster=fs[p.owner], move=moveByKind.get(p.kind);
  if(p.returned || !hand || !caster || caster.action?.kind!==p.kind || !move?.speed)return;
  const dir=p.dir, origin=caster.x+dir*((move.launchOffset||49)+move.speed);
  const travelled=(p.x-origin)*dir;
  if(travelled < -move.speed || travelled>2*move.speed)return;
  const span=clamp((fs[1-p.owner].x-origin)*dir-36,1,220);
  // At close range the hands can overlap the opponent in the full-body art.
  const dx=dir*Math.min((hand.x-origin)*dir,span-1);
  return {origin,span,dx,dy:hand.y-flightPoint(p).y};
}
const signaturePower={scan:'orb',card:'card'};
const addonWidth={paper:156,drift:148,quail:123,route:155,routeLow:155,coffee:177,math:142};
const street=kind=>kind==='route'||kind==='routeLow';
function routeMarks(c,x,y,dir,t,span){
  c.save();c.translate(x,y);c.scale(dir,1);
  const path=[-span,9,-span*.82,9,-span*.75,3,-span*.45,3,-span*.34,-3,-span*.14,-3,-span*.07,0,0,0];
  line(c,path,'#342b48',5);line(c,path,'#ffd17c',2);
  const progress=(t*1.6)%1;
  for(const i of [0,4,8,12])dot(c,path[i],path[i+1],2.2,'#fff4c4');
  for(let i=0;i<3;i++){
    const px=-span*((progress+i/3)%1);dot(c,px,13.5+2*Math.cos(px*.07),2,'#f8aa66');
  }
  c.restore();
}
// Paper, vertices and paw prints carry the corresponding move through contact.
function addonImpact(c,kind,u,dir){
  for(let i=0;i<7;i++){
    const theta=-1.36+i*.44+hash(i+11)*.17,travel=(18+u*67)*(i%2?.80:1.08);
    const x=Math.cos(theta)*travel-12,y=Math.sin(theta)*travel+u*u*22;
    c.save();c.translate(x,y);c.rotate(theta+dir*u*(i%2?-2:2));
    if(kind==='paper')sheet(c,0,0,12*(1-u)+5,15*(1-u)+4,i*.15,'#fff5e2');
    else if(kind==='quail'){
      c.beginPath();c.moveTo(-9,0);c.quadraticCurveTo(-1,-6,9,-1);c.quadraticCurveTo(4,4,-9,0);
      c.fillStyle=i%2?'#c89960':'#e2ceb3';c.fill();
    }else if(kind==='coffee'){
      ellipse(c,0,0,8*(1-u)+2,3+2*(1-u),'#d17a39','#ffe7af',1.2);
    }else if(kind==='route'){
      dot(c,0,0,3.7,'#ecb275');
      for(let j=0;j<3;j++)dot(c,-3+j*3,-4-Math.sin(j*Math.PI/2)*2,1.5,'#f8d39b');
    }else{
      const r=7*(1-u)+3;
      poly(c,[-r,-r*.28,r*.4,-r,r,r*.3,-r*.3,r],null,kind==='drift'?'#bbd6ff':'#ffd183',1.8);
    }
    c.restore();
  }
}
function diagnosticTrace(c,t){
  c.save();
  c.globalAlpha*=.88;
  c.rotate(-.14);
  const y=3*Math.sin(t*7);
  const path=[-29,y+5,-19,y+5,-14,y-4,-6,y+10,1,y-14,6,y+2,12,y-4,23,y-4];
  line(c,path,'#133f69',3.75);line(c,path,'#e6ffff',1.45);
  dot(c,23,y-4,2.15,'#e6ffff');
  c.restore();
}
function signatureWake(c,kind,t){
  if(kind==='paper'){
    for(let i=0;i<3;i++){
      const p=(t*2+i/3)%1;
      c.save();c.globalAlpha*=.65*(1-p);
      sheet(c,-26-p*70,Math.sin(p*TAU+i)*21,15+p*6,22,-p*1.8+i*.23,'#ebd6f1');
      c.restore();
    }
  }else if(kind==='mic'){
    for(let i=0;i<3;i++){
      const p=(t*1.9+i/3)%1, r=19+p*42;
      c.save();c.globalAlpha*=(1-p)*.78;
      c.beginPath();c.ellipse(-24-p*53,0,r*.28,r,0,-1.55,1.55);
      c.strokeStyle=i===1?'#c8fffb':'#50dfdc';c.lineWidth=(1-p)*3+.8;c.stroke();c.restore();
    }
  }else if(kind==='quail'){
    bird(c,-53,Math.sin(t*11)*17-10,.78,t+.27);
    bird(c,-91,Math.cos(t*8)*14+8,.55,t+.47);
  }else if(kind==='route'){
    const path=[-110,18,-94,18,-86,6,-65,6,-56,-3,-34,-3];
    line(c,path,'#502947',4);line(c,path,'#ffae73',1.6);
    for(let i=0;i<3;i++)dot(c,path[i*4],path[i*4+1],2.8,'#ffe6a7');
  }
}
function renderProjectile(c,p,fs,t,hand,effects,reduced,launch){
  const owner=fs[p.owner]?.id || p.fighterId, kind=kindFor(owner,p.key,p.kind);
  if(!kind||!Number.isFinite(p.x)||!Number.isFinite(p.y))return;
  const [color,light,dark]=palettes[kind],dir=p.dir||fs[p.owner]?.facing||1;
  const center=flightPoint(p);
  if(p.returned===true && p.kind===kind && isProjectile(kind)){
    const caught=effects.find(e=>e.type==='reveal'&&e.owner===p.owner&&e.kind===kind);
    returnedShot(c,p,center,dir,t,hand,caught,reduced);return;
  }
  if(launch){
    const fromHand=clamp(1-(p.x-launch.origin)*dir/launch.span,0,1);
    center.x+=launch.dx*fromHand;center.y+=launch.dy*fromHand;
  }
  c.save();c.translate(center.x,center.y);c.scale(dir,1);
  const phase=reduced?0:t+(Number.isFinite(p.id)?p.id:0)*.31;
  if(kind==='autoMode'){shadowSoldier(c);c.restore();return;}
  if(kind==='sandbox'){drawSandboxShot(c,phase);c.restore();return;}
  if(Object.hasOwn(superMotifs,kind)){
    superCore(c,kind,phase,p.index??0,dir);c.restore();return;
  }
  if(kind==='python'){
    pythonBolt(c,phase,dir,p.index===1);c.restore();return;
  }
  if(kind==='question'){
    questionWave(c,phase,dir,p.index);c.restore();return;
  }
  if(addonWidth[kind]){
    if(street(kind)){
      const low=kind==='routeLow', lift=low?6:20;
      routeMarks(c,-36,15,1,t,119);
      const wave=drawAddon(c,'routeWave',0,0,{width:low?171:201,time:t,phase:'flight'});
      const dog=drawAddon(c,'route',-50,-lift-3*Math.sin(phase*13),{width:low?89:105,time:t,phase:'flight'});
      if(wave||dog){c.restore();return;}
    }else{
      if(kind==='paper')signatureWake(c,kind,phase);
      const tilt=kind==='quail'?Math.cos(phase*8.4)*.22:
          kind==='paper'?.15*Math.sin(phase*9):kind==='math'?.13*Math.sin(phase*7):0;
      if(drawAddon(c,kind,0,0,{width:addonWidth[kind],time:phase,phase:'flight',rotation:tilt})){
        c.restore();return;
      }
    }
  }
  const power=signaturePower[kind];
  if(power){
    // Stretch the wake along the path; keep the graph on the leading head.
    c.scale(1.08,.84);
    const painted=drawPower(c,power+'Flight',0,0,{width:power==='orb'?210:196,
      rotation:power==='card'?.14*Math.sin(phase*15):0,time:phase});
    if(painted){
      if(power==='orb')diagnosticTrace(c,phase);
      c.restore();return;
    }
  }
  const wave=kind==='scan'||kind==='eval';
  const paper=kind==='card'||kind==='paper';
  c.save();c.globalAlpha*=.52;glow(c,0,0,wave?55:43,color);c.restore();
  streakWake(c,phase,wave?96:65,color,light);
  signatureWake(c,kind,phase);
  if(wave){
    const h=38+Math.sin(phase*12)*3;
    brushCrescent(c,6,0,50,h,.1,dark,color);
    brushCrescent(c,13,0,48,h*.93,-.015,color,light);
  }else if(paper){
    for(let i=0;i<3;i++){
      const y=(i-1)*13;
      streak(c,4-i*5,y,69-i*9,4-i*.7,-.1+(i-1)*.13,color);
    }
  }else if(kind==='drift'||kind==='math'){
    c.save();c.rotate(phase*2.1);c.scale(1.12,.82);
    for(let i=0;i<3;i++){
      c.rotate(TAU/3);
      brushCrescent(c,-2,0,46,26,-.5,i===1?dark:color,light);
    }
    c.restore();
  }else if(kind==='route'){
    line(c,[-63,12,-48,12,-43,5,-32,5,-29,-1,-14,-1],light,2.3);
    dot(c,-64,12,2.8,color);
  }
  c.save();c.scale(1.45,1.45);token(c,phase,street(kind)?'route':kind,dir);c.restore();c.restore();
}
function star(c,x,y,extent,seed,base,light){
  const pts=[];
  for(let j=0;j<16;j++){const ang=TAU*j/16+.12*seed,r=j%2?extent*.24:extent*(.71+.38*hash(j+seed));pts.push(x+Math.cos(ang)*r,y+Math.sin(ang)*r);}
  poly(c,pts,base,light,1.1);
}
function impact(c,e,u,dir,owner,guard,reduced){
  const seed=Number.isFinite(e.id)?e.id:Math.floor(e.x+e.y);
  const palette=palettes[e.kind];
  const accent=palette?.[0] || inks[owner] || '#ffab46';
  const [base,white,dark]=guard?['#77ddff','#e5ffff','#424bd0']:
    [accent,palette?.[1]||'#fff7df',palette?.[2]||'#a5432f'];
  const size=e.kind==='jab'?.71:e.kind==='heavy'||e.kind==='clash'?1.12:.94;
  c.save();c.translate(e.x,e.y);c.scale(dir*size,size);
  const power=signaturePower[e.kind];
  if(!guard && Object.hasOwn(superMotifs,e.kind)){
    superImpact(c,e,u,dir,reduced);c.restore();return;
  }
  if(e.kind==='question'){
    const scale=questionScale(e.index);c.scale(scale,scale);
    if(!guard){
      const expansion=reduced?10:Math.sqrt(u)*36;
      for(const offset of [0,9]){
        c.beginPath();c.ellipse(2+offset,0,13+expansion*.8,27+expansion,0,-1.39,1.39);
        c.strokeStyle=offset?white:base;c.lineWidth=(offset?4:8)*(1-u)+1;c.stroke();
      }
      if(u<.5)star(c,0,0,25*(1-u),seed,base,white);
      c.restore();return;
    }
  }
  if(!guard && e.kind==='python'){
    const travel=reduced?7:u*48;
    for(const angle of [-1.33,-.79,-.22,.33,.90]){
      c.save();c.rotate(angle);c.translate(17+travel,0);
      poly(c,[-8,0,2,-5,12,0,2,5],angle<0?base:white,dark,1.8);c.restore();
    }
    if(u<.55){
      const size=32*(1-u/.7);
      star(c,0,0,size,seed,dark,base);star(c,0,0,size*.63,seed,white,'#fffbe6');
    }
    c.restore();return;
  }
  if(!guard && addonWidth[e.kind]){
    // Ravioli keeps running after contact; the tether attaches to the target.
    // The other effects leave pieces of paper, feathers, foam or woven shards.
    if(u<.65){
      drawAddon(c,street(e.kind)?'routeWave':e.kind,-10+u*20,-6*u,{width:addonWidth[e.kind]*(.8+u*.32),
        time:u*.25,alpha:1-u/.65,progress:u,phase:'hit',rotation:u*.2});
    }
    addonImpact(c,street(e.kind)?'route':e.kind,u,dir);
  }
  if(!guard && power && preloadPower()?.naturalWidth){
    // One contact drawing during hitstop, then just material scattering beyond
    // the point of impact. A growing explosion throughout obscures the recoil.
    const burst=clamp(u/.50,0,1);
    if(burst<1 && drawPower(c,power+'Hit',0,0,{
      width:reduced?132:130+76*Math.sin(burst*Math.PI/2),time:0,progress:burst,alpha:1-burst*burst
    }) && u<.17){c.restore();return;}
    if(u>=.17){
      if(!reduced){
        for(let i=0;i<6;i++){
          const angle=-1.30+i*.51+hash(i+seed)*.18, distance=13+u*(49+hash(i+seed)*45);
          const x=Math.cos(angle)*distance,y=Math.sin(angle)*distance+u*u*20;
          if(power==='card'){
            c.save();c.translate(x,y);c.rotate(angle+u*(i%2?2:-2));
            poly(c,[-8,-3,5,-2,8,2,-4,4],i%2?base:white);c.restore();
          }else streak(c,x,y,17*(1-u)+3,2.5,angle,white);
        }
      }
      c.restore();return;
    }
  }
  if(guard){
    // The shield flattens against the forearms. Its fragments glance back
    // toward the incoming power, unlike the radial burst of a clean hit.
    const brace=reduced?0:Math.sin(Math.PI*u);
    c.translate(5*brace,0);
    brushCrescent(c,0,0,27-12*brace,51+8*brace,0,dark,base);
    brushCrescent(c,-5,0,19-9*brace,40+5*brace,0,base,white);
    if(!reduced){
      for(const angle of [-2.62,-2.05,2.14,2.70]){
        const distance=15+u*56;
        streak(c,Math.cos(angle)*distance,Math.sin(angle)*distance,20*(1-u)+3,3,angle,white);
      }
    }
  }else{
    // Every ray follows the original hit location as the fighters separate.
    // A short bright core gives way to outward-travelling needles and debris.
    const fade=1-u, distance=10+u*72, seedSpin=hash(seed)*.37;
    for(let i=0;i<15;i++){
      const angle=TAU*i/15+seedSpin+hash(seed+i)*.20;
      const power=.45+hash(seed+i+40)*.75;
      const reach=distance*power+32*fade;
      const length=(28+43*power)*fade+5;
      const x=Math.cos(angle)*reach,y=Math.sin(angle)*reach;
      streak(c,x,y,length,2+fade*(i%3===0?10:4),angle,i%3===1?white:base);
    }
    if(u<.52){
      const core=(1-u/.52), extent=(16+17*core);
      star(c,0,0,extent*1.45,seed,dark,base);
      star(c,0,0,extent,seed+1,base,white);
      star(c,0,0,extent*.68,seed,white,white);
    }
    for(let i=0;i<6;i++){
      const theta=hash(i+seed+552)*TAU,travel=18+u*(38+hash(i+249)*43);
      const xx=Math.cos(theta)*travel,yy=Math.sin(theta)*travel+u*u*16;
      const r=1+fade*2.4;
      poly(c,[xx-r*2.1,yy,xx+1,yy-r,xx+r*2.1,yy,xx-1,yy+r],i%2?base:white);
    }
  }
  c.restore();
}
function castAura(c,e,kind,t,u,dir,trackedHand,frame,reduced){
  if(!kind||kind==='prompt'||kind==='speculativeStrike'||kind==='infiniteScale'||Object.hasOwn(superMotifs,kind))return;
  if(kind==='sandbox'){
    c.save();c.translate(e.x,e.y);c.scale(dir,1);drawSandboxCast(c,t,frame,moveByKind.get(kind).start);c.restore();return;
  }
  const [a,b,d]=palettes[kind];
  const ranged=isProjectile(kind);
  c.save();c.translate(e.x,e.y);c.scale(dir,1);
  const power=signaturePower[kind];
  const start=moveByKind.get(kind).start;
  const charge=clamp(frame/start,0,1),fade=clamp((1-u)/.27,0,1);
  if(ranged){
    const age=frame-start;
    if(age>=0){
      if(age<3 && !reduced){
        c.globalAlpha*=(3-age)/3;
        // One white tear at the launch point; the detached core carries the color.
        streak(c,23,0,43,8,0,b);
        streak(c,-6,-8,24,3,.4,a);streak(c,-6,8,24,3,-.4,a);
      }
      c.restore();return;
    }
    const size=.68+.32*charge-.24*clamp((age+3)/3,0,1);
    c.scale(size,size);
  }
  if(kind==='python'){
    const radius=12+charge*15;
    // The two coils cinch around the wrist before the command leaves it.
    for(const side of [-1,1]){
      c.save();c.scale(1,side);c.rotate(-.42+charge*.8);
      c.beginPath();c.ellipse(0,0,radius,radius*.62,0,-.30,2.72);
      c.strokeStyle=d;c.lineWidth=7;c.stroke();c.strokeStyle=side<0?b:a;c.lineWidth=4.5;c.stroke();
      c.restore();
    }
    c.scale(dir,1);stageText(c,'>>>',0,1,13,'#fff9d8');
    c.restore();return;
  }
  if(kind==='question'){
    const radius=9+charge*14;
    for(const offset of [-5,2]){
      c.beginPath();c.ellipse(offset,0,radius*.5,radius,0,-1.14,1.14);
      c.strokeStyle=offset<0?a:b;c.lineWidth=offset<0?3:2;c.stroke();
    }
    c.restore();return;
  }
  if(addonWidth[kind]){
    if(street(kind)){
      c.save();c.translate(trackedHand?0:-22+charge*18,3);c.scale(.8+charge*.65,.8+charge*.65);
      drawAddon(c,'routeWave',0,0,{width:54+55*charge,time:t,progress:charge,phase:'charge',alpha:fade});
      c.scale(.75,.75);map(c,t);c.restore();routeMarks(c,-16,26,1,t,50+charge*34);
      c.restore();return;
    }
    if(drawAddon(c,kind,trackedHand?0:-25*(1-charge),4*(1-charge),{
      width:(48+charge*65)*(kind==='coffee'?1.12:1),time:t,progress:charge,phase:'charge',
      rotation:kind==='paper'?.22-.44*charge:0,alpha:fade
    })){c.restore();return;}
  }
  if(power){
    // The charge gathers as the hands pull back, then opens at the release pose.
    const hand=trackedHand?0:-(1-charge)*45;
    if(drawPower(c,power+'Charge',hand,3*(1-charge),{
      width:(power==='card'?75:48)+charge*(power==='card'?73:77),alpha:fade,
      rotation:power==='card'?(.29-charge*.53):0,time:t,progress:charge
    })){
      c.restore();return;
    }
  }
  const arc=1-Math.pow(1-u,2);
  const span=18+arc*(ranged?41:63);
  c.save();c.globalAlpha*=.57;
  glow(c,0,0,20+u*45,a);c.restore();
  brushCrescent(c,-7+u*9,0,span*.72,span,.15+arc*.8,d,a);
  brushCrescent(c,-2+u*12,-2,span*.66,span*.82,.11+arc*.8,a,b);
  for(let j=0;j<5;j++){
    const theta=(j-2)*.43,dist=16+u*(39+hash(j+17)*21);
    streak(c,Math.cos(theta)*dist,Math.sin(theta)*dist,14+24*(1-u),2.6,theta,b);
  }
  if(!ranged){c.save();c.translate(12*u,-7*u);c.scale(.95,.95);token(c,t,kind,dir);c.restore();}
  c.restore();
}
function renderStun(c,e,t,u){
  for(let i=0;i<3;i++){
    const a=t*5+TAU*i/3,x=e.x+Math.cos(a)*23,y=e.y-15+Math.sin(a)*6-u*9;
    star(c,x,y,6,i,'#ffcb44','#fff6d8');
  }
}
function dustKick(c,f,dir,progress){
  if(f.y<599)return;
  c.save();c.translate(f.x-dir*15,f.y-2);c.scale(dir,1);
  const p=clamp(progress,0,1);
  for(let i=0;i<6;i++){
    const x=-10-(9+i*8)*p-hash(i+8)*20;
    const y=-4-Math.sin(p*Math.PI)*i*2.8;
    const size=(1-p*.83)*(.45+hash(i+6)*.68);
    c.save();c.translate(x,y);c.scale(size,size);
    c.beginPath();c.moveTo(16,1);c.quadraticCurveTo(4,-1,-12,-12);
    c.quadraticCurveTo(-22,-18,-13,-6);c.quadraticCurveTo(-18,-9,-25,-8);
    c.quadraticCurveTo(-18,-1,-3,2);c.closePath();
    c.fillStyle=i%2?'#9a91c4':'#d1c5e0';c.fill();c.restore();
  }
  c.restore();
}
function paintMeleeTrail(c,f,t,hand,reduced){
  const action=f.action;if(!action||action.key==='taunt'||action.key==='super')return;
  const kind=kindFor(f.id,action.key,action.kind);
  const p=clamp((action.frame??0)/Math.max(1,action.duration??1),0,1);
  if(p<.12||p>.82)return;
  if(isProjectile(kind)||kind==='speculativeStrike')return;
  const dir=f.facing||1,variant=action.kind;
  const light=action.key==='light'||action.key==='l';
  const sweep=variant==='sweep',air=variant==='air';
  const jab=light&&!kind;
  const phase=(p-.12)/.7, punch=Math.sin(Math.PI*phase);
  const col=palettes[kind]?.[0]||inks[f.id]||'#f6c255';
  const dark=palettes[kind]?.[2]||'#50509f';
  c.save();c.globalAlpha*=Math.min(1,punch*1.9);
  if(!jab && !(kind==='prompt'&&reduced))dustKick(c,f,dir,phase);
  if(variant==='rising'){
    const age=action.frame-(action.spec?.start??action.start??12);
    if(age>=-2&&age<=6&&hand){
      c.translate(hand.x,hand.y);c.rotate(-Math.PI/2+dir*.17);
      const stroke=reduced?45:82+age*4;
      streak(c,-6,0,stroke,16,-.02,dark);streak(c,-5,-3,stroke*.82,8,-.035,col);
      if(!reduced)streak(c,-14,10,stroke*.73,3,.06,'#fff1d2');
    }
    c.restore();return;
  }
  if(kind==='prompt'){
    const age=(action.frame-moveByKind.get(kind).start+5)/15;
    if(age>=0 && age<1){
      c.translate(hand?.x??f.x+dir*135,hand?.y??f.y-190);c.scale(dir,1);
      c.globalAlpha*=1-age;
      if(!reduced)streakWake(c,t,112,col,palettes.prompt[1]);
      brushCrescent(c,-19,0,34+age*18,49,-.31+age*.63,dark,col);
    }
    c.restore();return;
  }
  c.translate(f.x,f.y-(sweep?65:air?112:jab?187:197));c.scale(dir,1);
  if(kind==='coffee'){
    // The cup and crema wrap the driving shoulder through the dash.
    const cx=38+punch*72;
    streakWake(c,t,97,'#e0934b','#ffdd9c');
    if(drawAddon(c,kind,cx,-1-punch*9,{width:128+punch*54,
      time:t,progress:phase,phase:'flight',rotation:-.11+.12*phase})){
      c.restore();return;
    }
  }
  if(jab){
    const reach=56+punch*85;
    for(let i=0;i<4;i++)streak(c,reach-i*7,(i-1.5)*5,35+punch*(32-i*4),i===1?6:2,i*.02-.03,i===1?'#f1ffff':col);
  }else{
    if(sweep){c.rotate(-.33);c.scale(1.22,.50);}
    if(air)c.rotate(.48);
    const tilt=-.39+phase*1.1;
    const x=56+punch*60;
    brushCrescent(c,x+4,-3,76,55,tilt+.08,dark,col);
    brushCrescent(c,x,-5,74,51,tilt,col,'#fff8ee');
    for(let i=0;i<4;i++){
      const yy=(i-1.5)*12, xx=x+12-Math.abs(i-1.5)*9;
      streak(c,xx,yy,38+punch*38-i*5,i===1?3.8:1.6,i*.10-.19,col);
    }
    if(kind){
      c.save();c.translate(59+punch*56,-7);c.rotate(kind==='book'?p*1.5-.7:0);
      token(c,t,kind,dir);c.restore();
    }
  }
  c.restore();
}
const quailMove=moveByKind.get('quail');
const kickTips=[[236,73],[225,203],[178,282]]; // x reach and height above the ground for each painted toe
function paintQuailKicks(c,f,t,point){
  if(f.action?.kind!=='quail')return;
  for(let i=0;i<kickTips.length;i++){
    const age=f.action.frame-(quailMove.start+i*quailMove.gap);
    if(age< -2||age>5)continue;
    const phase=(age+2)/7,dir=f.facing||1;
    const [reach,height]=kickTips[i];
    c.save();c.translate(point?.x??f.x+dir*reach,point?.y??f.y-height);c.scale(dir,1);
    const alpha=Math.sin(Math.PI*phase)*.94;
    if(!drawAddon(c,'quailKick',0,0,{width:131+43*phase,time:t,progress:phase,phase:'flight',alpha,rotation:(phase-.5)*.55})){
      c.globalAlpha*=alpha;brushCrescent(c,2,0,74,56,-.40+phase*.86,'#9777d1','#ffeab9');
    }
    c.restore();
  }
}
export function fighterStatus(f){
  if(f.tour>0)return f.tour>tourTurn?'BERKELEY · 99% MAPPED':'LAP 2 OF BERKELEY';
  if(f.sandboxed>0)return 'SANDBOXED';
  if(f.booked>0)return 'GUEST BOOKED';
  if(f.slow>0)return 'CRITERIA DRIFT';
  return f.combo>1?f.combo+' HIT COMBO':'';
}
// Ravioli, Bryan's husky, leads the mandatory return trip down Shattuck.
function drawWalkingDog(c, walker, t){
  const direction=walker.tourDir || (walker.tour>tourTurn?-walker.facing:walker.facing);
  const dogX=clamp(walker.x+direction*164,83,1197), dogY=walker.y-3;
  const stride=Math.sin(t*20),bounce=Math.abs(stride)*2.5;
  c.save();
  routeMarks(c,dogX,dogY+2,direction,t,174);
  const dogCenterY=dogY-41-bounce;
  const handX=walker.x+walker.facing*42, handY=walker.y-(walker.low?105:155);
  const collarX=dogX+direction*37,collarY=dogCenterY-16;
  c.beginPath();c.moveTo(handX,handY);
  c.quadraticCurveTo((handX+collarX)/2,(handY+collarY)/2+13+stride*3,collarX,collarY);
  c.strokeStyle='#33203c';c.lineWidth=5;c.stroke();c.strokeStyle='#ffa273';c.lineWidth=2.4;c.stroke();
  ellipse(c,dogX,dogY+1,52,7,'#15102c77');
  if(drawAddon(c,'route',dogX,dogCenterY,{width:166,facing:direction,time:t,phase:'flight'})){
    c.restore();return;
  }
  c.translate(dogX,dogY-bounce);c.scale(direction*.93,.93);
  c.fillStyle='#25303a77';c.beginPath();c.ellipse(0,2+bounce,31,5,0,0,Math.PI*2);c.fill();
  for(const [x,phase,col] of [[-17,-1,'#617383'],[12,1,'#617383'],[-21,1,'#ccd3d2'],[16,-1,'#eff0dc']]){
    const paw=x+stride*phase*9;
    line(c,[x,-18,x-stride*phase*3,-9,paw,-1,paw+3,-1],col,4.8);
  }
  c.strokeStyle='#adb9bd';c.lineWidth=6;c.beginPath();c.moveTo(-21,-21);
  c.bezierCurveTo(-50,-34,-28,-47,-26,-35);c.stroke();
  poly(c,[-27,-19,-25,-26,-16,-30,-3,-28,10,-29,17,-36,25,-29,18,-18,7,-13,-9,-12,-19,-15], '#677784','#293642',1.8);
  poly(c,[-23,-19,-10,-19,3,-18,15,-27,16,-18,7,-13,-10,-12], '#ede9d8');
  poly(c,[11,-29,14,-49,21,-42,27,-51,30,-37,39,-33,38,-29,29,-25,20,-22], '#707e89','#27333d',1.7);
  poly(c,[17,-42,18,-46,21,-41,19,-38], '#dca299');
  poly(c,[18,-36,23,-34,30,-37,31,-34,37,-32,35,-29,29,-29,24,-25,17,-25], '#ebe9df');
  dot(c,27,-36,1.6,'#112332');dot(c,39,-33,2.1,'#23313b');
  poly(c,[13,-30,21,-24,17,-14,12,-24], '#ff7750','#60423d',1);
  c.restore();
}
export function drawEffects(c,match,t=0,opts={}){
  if(!match)return;
  const fs=match.fighters||[];
  const clock=Number.isFinite(t)?t:0;
  const airContacts=(match.effects??[]).filter(e=>e.type==='spike'||e.type==='boost');
  const airContact=(e,kind,side)=>e.owner===1-side && (kind==='air'?e.type==='spike':kind==='jab'&&e.type==='boost');
  const contactEffects=[...airContacts,...(match.effects??[]).filter(e=>
    e.type==='hit'&&e.kind==='rising' || (e.type==='hit'||e.type==='guard')&&e.kind==='speculativeStrike')];
  let contacts=contactsByContext.get(c);
  if(contactEffects.length && !contacts){contacts=new Map();contactsByContext.set(c,contacts);}
  for(const e of contactEffects){
    const strike=e.kind==='speculativeStrike';
    const victim=e.type==='hit'||strike?1-e.owner:e.owner;
    const point=strike && e.life-e.ttl<4 ? opts.hands?.[e.owner] : opts.landmarks?.[victim]?.torso;
    if(point&&!contacts.has(e.id))contacts.set(e.id,{x:point.x,y:point.y});
  }
  if(contacts?.size)for(const id of contacts.keys())if(!contactEffects.some(e=>e.id===id))contacts.delete(id);
  for(const f of fs){
    const hand=opts.hands?.[f.side];
    if(f.action?.kind==='speculativeStrike')drawStrikeDraft(c,f,match.effects,opts.reducedMotion);
    if(f.action?.key==='super')superAction(c,f,fs[1-f.side],hand,opts.reducedMotion?0:clock);
    if(f.id==='verrsane')shadowAction(c,f);
    questionMic(c,hand,f);
    if(!airContacts.some(e=>airContact(e,f.action?.kind,f.side)))paintMeleeTrail(c,f,clock,hand,opts.reducedMotion);
    paintQuailKicks(c,f,clock,hand);
    if(f.tour>0 && match.phase==='fight')drawWalkingDog(c,f,clock);
  }
  const shots=match.projectiles||[];
  let launches=launchesByContext.get(c);
  if(shots.length && !launches){launches=new Map();launchesByContext.set(c,launches);}
  for(const p of shots){
    const hand=opts.hands?.[p.owner];
    if(!launches.has(p.id))launches.set(p.id,launchPoint(p,fs,hand));
    if(p.kind==='hotMic' && !p.returned && fs[p.owner]?.action?.kind==='hotMic'){
      const end=flightPoint(p), caster=fs[p.owner];
      micCable(c,hand??{x:caster.x,y:caster.y-160},end,16);
    }
    renderProjectile(c,p,fs,clock,hand,match.effects||[],opts.reducedMotion,launches.get(p.id));
  }
  if(launches?.size)for(const id of launches.keys())if(!shots.some(p=>p.id===id))launches.delete(id);
  for(const e of match.effects||[]){
    if(!Number.isFinite(e.x)||!Number.isFinite(e.y))continue;
    if(e.type==='broadcast'){
      if(match.phase==='fight' && e.kind==='question' && Number.isFinite(e.ttl))broadcastSource(c,e,opts.reducedMotion);
      continue;
    }
    const f=fs[e.owner], life=Math.max(1,e.life||20),u=clamp(1-(e.ttl??life)/life,0,1);
    const kind=kindFor(f?.id,e.key,e.kind),dir=e.dir===-1||e.dir===1?e.dir:f?.facing||1;
    c.save();
    if(physicalContacts.has(e.type)){
      const anchored=contacts?.get(e.id);
      const impact=anchored?{...e,...anchored}:e;
      contactSurface(c,impact,u,opts.reducedMotion,inks[fs[1-e.owner]?.id]);c.restore();continue;
    }
    if(e.type==='reveal'){breakAura(c,e,dir,opts.hands?.[e.owner],opts.reducedMotion);c.restore();continue;}
    c.globalAlpha=1-Math.pow(u,1.8);
    if(e.type==='hit'||e.type==='guard'||(e.type==='burst'&&e.kind==='clash')){
      // A caught jump strike has its own contact on the airborne victim. The
      // standard strike assumes two upright torsos and would spark in midair.
      if(airContacts.some(s=>airContact(s,e.kind,e.owner) && s.life-s.ttl===e.life-e.ttl)){
        c.restore();continue;
      }
      let y=e.y;
      if(isProjectile(kind))y=flightPoint(e).y;
      else if(e.kind==='clash')y-=65;
      else if(e.kind==='sweep'||e.kind==='air')y-=e.kind==='sweep'?23:71;
      else if(e.kind==='jab'&&f && f.y<599)y-=62;
      else y-=e.kind==='heavy'?93:72;
      impact(c,{...e,y,...contacts?.get(e.id)},u,dir,f?.id,e.type==='guard',opts.reducedMotion);
    }
    else if(e.type==='stun')renderStun(c,{...e,y:e.y-111},clock,u);
    else if(e.type==='cast'||e.type==='burst'){
      const gap=fs[1-e.owner]?(fs[1-e.owner].x-e.x)*dir-39:91;
      const lead=clamp(gap,0,91);
      const hand=opts.hands?.[e.owner], tracked=Number.isFinite(hand?.x)&&Number.isFinite(hand?.y);
      const x=tracked?hand.x:e.x+dir*lead,y=tracked?hand.y:kind==='routeLow'&&f?f.y-73:e.y-87;
      if(kind && f?.action?.kind===kind)castAura(c,{...e,x,y},kind,opts.reducedMotion?0:clock,u,dir,tracked,f.action.frame,opts.reducedMotion);
    }
    c.restore();
  }
  for(const f of fs)drawSandboxFront(c,f,opts.reducedMotion);
}

// Supers share the existing fighter inks and atlas art. The projectiles
// have different profiles at gameplay size, even when Hamel sends one back.
function superCore(c,kind,t,index,dir){
  const [accent,light,ink]=palettes[kind];
  if(kind==='holdout'){
    streak(c,5,0,179,55,0,ink);streak(c,7,0,174,41,0,accent);
    drawPower(c,'orbFlight',11,0,{width:242,time:t});
    c.save();c.rotate(-.14);rect(c,-24,-15,45,30,light);rect(c,-21,-12,39,24,ink);
    line(c,[-17,6,-8,6,-4,1,3,5,9,-5,15,-7],accent,3);c.restore();
    for(let i=0;i<3;i++){
      const x=-61-i*28, y=Math.sin(t*9+i)*13;
      line(c,[x-7,y-7,x+7,y-7,x+7,y+7,x-7,y+7,x-7,y-7],light,2.4);
    }
  }else if(kind==='shuffle'){
    const angle=[-.29,.24,-.16,.06][index%4];
    c.rotate(angle);const gold=index===3;
    streak(c,3,-1,gold?142:106,gold?47:31,-.06,gold?accent:'#dc773c');
    c.scale(gold?1.22:1,gold?1.22:1);
    sheet(c,0,0,61,43,0,gold?'#ffda64':'#fff2c9',false);
    const data=[[3,8,5,14],[12,5,15,9],[5,9,14,20],[4,9,15,22]][index%4];
    c.scale(dir,1);line(c,[-23,-13,-23,13,24,13],ink,2);
    for(const [i,h] of data.entries())rect(c,-18+i*10,11-h,6,h,gold?'#8d422a':'#af6852');
  }else if(kind==='hotMic'){
    c.rotate(-.12);streak(c,9,1,108,27,0,ink);
    poly(c,[-49,-6,-8,-11,-1,-6,-1,6,-8,11,-49,4],'#355368',accent,3);
    ellipse(c,4,0,17,14,'#d5edef',ink,3);
    for(const x of [-3,3,9])line(c,[x,-11,x+2,10],'#48788c',2.3);
    c.beginPath();c.moveTo(-7,9);c.bezierCurveTo(14,35,35,10,27,-6);
    c.strokeStyle=ink;c.lineWidth=8;c.stroke();c.strokeStyle=light;c.lineWidth=3;c.stroke();
  }
}
function micCable(c,hand,tip,sag){
  const dx=tip.x-hand.x, dy=tip.y-hand.y;
  c.save();c.beginPath();c.moveTo(hand.x,hand.y);
  c.bezierCurveTo(hand.x+dx*.28,hand.y+dy*.22+sag,hand.x+dx*.65,hand.y+dy*.77+sag,tip.x,tip.y);
  c.strokeStyle='#12303e';c.lineWidth=8;c.stroke();c.strokeStyle='#9cecdf';c.lineWidth=3.2;c.stroke();c.restore();
}
function superAction(c,f,foe,hand,t){
  const a=f.action,kind=a.kind,spec=moveByKind.get(kind);
  if(!spec||!Object.hasOwn(superMotifs,kind))return;
  const dir=f.facing,at=hand??{x:f.x+dir*60,y:f.y-152},p=clamp(a.frame/spec.start,0,1);
  if(kind==='hotMic' && foe?.reel>0){
    const tip={x:foe.x,y:foe.y-159};
    micCable(c,at,tip,clamp(Math.abs(tip.x-at.x)*.040,3,17));
    c.save();c.translate(tip.x,tip.y);c.scale(dir*.8,.8);superCore(c,kind,t,0,dir);c.restore();return;
  }
  if(kind==='reviewer'){
    // Three separately timed foot sweeps: low near the knee, high at the jaw,
    // then a broad rising brush. The marks vanish in the gap between kicks.
    const strikes=spec.strikes;
    const index=strikes.findIndex(frame=>a.frame>=frame-2 && a.frame<frame+6);
    if(index>=0){
      const phase=(a.frame-strikes[index]+2)/8, height=[87,177,234][index];
      const x=hand?.x??f.x+dir*95,y=hand?.y??f.y-height;
      c.save();c.translate(x,y);c.scale(dir,1);c.globalAlpha*=Math.sin(Math.PI*phase);
      const rotation=[.44,-.35,-.89][index]+phase*.38;
      brushCrescent(c,3,0,88+16*index,48+18*index,rotation,'#5a297e','#cd98ff');
      brushCrescent(c,8,-3,77+16*index,42+18*index,rotation,'#db9dff','#fff1e1');
      c.restore();return;
    }
  }
  if(a.frame>=spec.start)return;
  const [color,white,ink]=palettes[kind];
  c.save();c.translate(at.x,at.y);c.scale(dir,1);
  const radius=55-33*p;
  if(kind==='shuffle'){
    for(let i=0;i<4;i++){
      c.save();c.rotate((i-1.5)*(.32+p*.13));sheet(c,15,-18-7*p,27,41,0,i===3?'#ffcf59':'#fff0c6',false);
      rect(c,13,-24,5,12,ink);c.restore();
    }
  }else if(kind==='hotMic'){
    c.scale(.6,.6);superCore(c,kind,t,0,dir);
  }else{
    c.rotate((kind==='reviewer'?.1:.45)-p*.2);
    for(const sign of [-1,1]){
      const x=sign*radius;line(c,[x-sign*12,-radius,x,-radius,x,radius,x-sign*12,radius],ink,7);
      line(c,[x-sign*12,-radius,x,-radius,x,radius,x-sign*12,radius],color,3);
    }
    if(kind==='holdout'){drawPower(c,'orbCharge',0,0,{width:39+p*65,time:t,progress:p});diagnosticTrace(c,t);}
    else{line(c,[-9,1,-2,8,14,-11],ink,6);line(c,[-9,1,-2,8,14,-11],white,3);}
  }
  c.restore();
}
function superImpact(c,e,p,dir,reduced){
  const [accent,light,ink]=palettes[e.kind];
  const span=reduced?17:15+Math.sqrt(p)*68, fade=1-p;
  const count=e.kind==='hotMic'?3:5;
  for(let i=0;i<count;i++){
    const angle=-1.26+i*2.52/(count-1), x=Math.cos(angle)*span,y=Math.sin(angle)*span;
    c.save();c.translate(x,y);c.rotate(angle+p*(i%2?-.65:.65));
    if(e.kind==='shuffle')sheet(c,0,0,10+7*fade,9+5*fade,0,i%2?'#ffdc6e':'#fff3d9',false);
    else if(e.kind==='holdout')poly(c,[-7,-7,7,-7,7,7,-7,7],null,i%2?light:accent,3*fade+1);
    else if(e.kind==='reviewer')line(c,[-7,0,-2,6,9,-8],i%2?light:accent,3*fade+1);
    else brushCrescent(c,2,0,14+16*p,16+21*p,0,ink,accent);
    c.restore();
  }
  if(p<.42){
    const size=54*(1-p/.42);
    star(c,0,0,size,e.id,ink,accent);star(c,0,0,size*.68,e.id,light,light);
  }
}

const physicalContacts=new Set(['launch','boost','spike','wall','bounce','land']);
function contactSurface(c,e,p,reduced,accent='#ffcb72'){
  const dir=e.dir<0?-1:1, ink='#2b2335', cream='#fff0c7';
  c.translate(e.x,e.y);c.scale(dir,1);c.globalAlpha*=1-p*p;
  if(e.type==='launch'||e.type==='spike'||e.type==='boost'){
    c.rotate(e.type==='spike'?1.09:-.94);
    const radius=reduced?28:28+42*Math.sqrt(p);
    if(e.type==='boost'){
      for(const side of [-1,1]){
        streak(c,22,-31*side,reduced?39:86*(1-p)+24,10,-.48*side,accent);
        streak(c,26,-30*side,reduced?30:61*(1-p)+19,4,-.48*side,cream);
      }
      if(p<.62)star(c,0,0,47*(1-p/.62),e.id,cream,accent);
    }
    if(e.type==='spike' && p<.65){
      const extent=44*(1-p/.65);
      streak(c,-5,0,extent*2.5,12,-.12,ink);streak(c,-4,0,extent*2.3,5,-.12,accent);
      star(c,0,0,extent,e.id,accent,ink);star(c,0,0,extent*.65,e.id,cream,cream);
    }
    for(const side of [-1,1]){
      c.save();c.scale(1,side);c.translate(-radius*.55,18+radius*.2);
      streak(c,0,0,46*(1-p)+9,7,-.42,ink);streak(c,0,-1,38*(1-p)+7,3,-.42,accent);c.restore();
    }
  }else if(e.type==='wall'){
    // A thin vertical split stays fixed at the wall while splinters kick back.
    const h=58+29*p;
    const crack=[0,-h,-5,-h*.66,0,-h*.33,-10,-2,2,h*.14,-5,h*.46,0,h];
    line(c,crack,ink,7);line(c,crack,cream,2.6);
    for(let i=0;i<5;i++){
      const angle=2.1+i*.46,travel=reduced?17:11+48*p;
      const x=Math.cos(angle)*travel,y=Math.sin(angle)*travel*1.15;
      streak(c,x,y,23*(1-p)+6,5,angle,accent);
    }
  }else{
    const heavy=e.type==='bounce', spread=(heavy?79:43)*(reduced?.6:Math.sqrt(p));
    ellipse(c,0,0,24+spread*1.15,4+spread*.085,null,'#ffe3ab',heavy?3.5:1.7);
    for(const side of [-1,1]){
      c.save();c.scale(side,1);c.translate(12+spread*.71,0);
      const h=(heavy?31:17)*(1-p*.67);
      poly(c,[-16,0,8,-h*.30,27,-h,24,-h*.44,41,-h*.58,34,-5,55,-1,22,2],ink);
      poly(c,[-13,0,14,-h*.26,25,-h*.78,19,-h*.21,35,-h*.40,26,0],cream);
      if(!reduced)streak(c,35+spread*.24,-h*.76,17*(1-p)+3,3,-.4,accent);
      c.restore();
    }
  }
}
function launchWake(c,f){
  if(!['launch','rebound'].includes(f.pose))return;
  const speed=Math.hypot(f.vx||0,f.vy||0);
  if(speed<6)return;
  const width=clamp(speed*3.8,26,115);
  c.save();c.translate(f.x,f.y-(f.pose==='rebound'?37:101));
  c.rotate(Math.atan2(f.vy,f.vx));
  for(const [i,offset] of [-38,-21,18,38].entries()){
    const tip=-30-Math.abs(offset)*.3,length=width*(i%2?.84:1.1);
    streak(c,tip,offset,length,i%2?3.2:6,Math.sign(offset)*.08,'#242136');
    streak(c,tip-1,offset-1,length*.88,i%2?1.6:3.2,Math.sign(offset)*.08,i%2?'#fff1d2':inks[f.id]);
  }
  c.restore();
}
const roofInks={
  aie:['#101e2c','#3e5061','#8fb0bb','#f8cf8a'],jupyter:['#29232a','#654337','#bd8754','#ffdd92'],
  pydata:['#242e3a','#695648','#bf9b75','#ffd78b'],council:['#1b232a','#584744','#a38464','#96dbbe']
};
const deckHeight=WORLD.floor-WORLD.roofHeight-112;
const ceilingArt=new Map(VENUES.map(v=>[v.id,v]));
const fade=(x,a,b)=>clamp((x-a)/(b-a),0,1);
const eased=x=>x*x*(3-2*x);
const fixedAltitude=h=>.80*Math.min(h,140)+.17*Math.min(Math.max(0,h-140),800)+.057*Math.max(0,h-940);
const fixedY=y=>y>=WORLD.floor?y:WORLD.floor-fixedAltitude(WORLD.floor-y);

export function fixedFightView(match){
  const offsets=match.fighters.map(f=>fixedY(f.y)-f.y);
  if(!offsets.some(Boolean))return match;
  return {...match,worldView:match,fighters:match.fighters.map((f,i)=>({...f,y:f.y+offsets[i],
    visualScale:1-.54*eased(fade(WORLD.floor-f.y,160,930))})),
    projectiles:match.projectiles.map(p=>{
      const bodyY=p.y+(moveByKind.get(p.kind)?.height??100);
      return {...p,y:p.y+fixedY(bodyY)-bodyY};
    }),
    effects:match.effects.map(e=>{
      const victim=e.type==='hit'||e.type==='guard'||e.type==='stun';
      const anchored=victim||e.type==='cast'||e.type==='reveal'||physicalContacts.has(e.type);
      return {...e,y:e.y+(anchored?offsets[victim?1-e.owner:e.owner]??0:0)};
    })};
}

export function flightCamera(match){
  const [a,b]=match.fighters;
  const time=match.visualTick??match.tick;
  const inBreach=match.stageLevel===1 && match.roofTick!=null &&
    (match.roofLandTick==null?time-match.roofTick<155:time<match.roofLandTick);
  const subject=inBreach?match.fighters[match.roofSide??1]:match.fighters.find(f=>f.pose==='launch'||f.pose==='rebound');
  const top=subject?.y??WORLD.floor, height=Math.max(0,WORLD.floor-top);
  const pullback=match.stageLevel && !inBreach ? .22 : .48;
  const scale=1-pullback*eased(fade(height,45,900));
  const climb=.74*Math.min(height,205)+.163*Math.min(Math.max(0,height-205),740)+.082*Math.max(0,height-945);
  const focusX=clamp((a.x+b.x)*.5,180,1100);
  const landing=Math.min(...match.fighters.map(f=>
    (f.pose==='launch'&&f.vy>0)||['rebound','knockdown','ko'].includes(f.pose)?665-f.y*scale:Infinity));
  const headroom=95*eased(fade(height,30,890));
  return {scale,x:(640-(focusX-640)*.18)*(1-scale),
    y:Math.min(Math.max(0,WORLD.floor-climb+headroom-top*scale),landing)};
}
function breakAge(match){return match.roofTick==null?null:(match.visualTick??match.tick)-match.roofTick;}

// The simulator addresses both venues in local combat coordinates. On the way
// back, the original impact plane becomes that local floor, once per round.
export function landingPlane(match){
  const age=breakAge(match);
  if(!match.stageLevel||age==null||age<0)return deckHeight;
  if(match.roofLandTick!=null && (match.visualTick??match.tick)>=match.roofLandTick)return WORLD.floor;
  const victim=match.fighters[match.roofSide??1],height=Math.max(0,WORLD.floor-victim.y);
  const descentStart=(WORLD.floor-WORLD.ceiling)*.75;
  const descent=clamp(1-height/descentStart,0,1)*eased(fade(age,18,38));
  return deckHeight+(WORLD.floor-deckHeight)*descent;
}

function rigging(c,venue,left,right,y,baseY){
  const [deep,base,edge,lamp]=roofInks[venue]??roofInks.aie;
  const height=baseY-y;if(height<=0)return;
  const ceiling=c.createLinearGradient(0,y,0,baseY);
  ceiling.addColorStop(0,deep);ceiling.addColorStop(.65,base);ceiling.addColorStop(1,deep);
  rect(c,left,y,right-left,height,ceiling);
  const v=ceilingArt.get(venue),art=v&&loadArtImage(v.url);
  if(art?.ready){
    const {image}=art,w=image.naturalWidth,h=image.naturalHeight;
    const depth={aie:.115,jupyter:.055,pydata:.14,council:.072}[venue];
    c.save();c.globalAlpha*=.57;
    c.drawImage(image,w*.12,0,w*.76,h*depth,left,y,right-left,height);
    c.restore();
  }
  for(let x=Math.floor(left/185)*185;x<right+275;x+=185){
    const far=640+(x-640)*.86;
    poly(c,[x-15,y,x+1,y,far+4,baseY,far-5,baseY],deep);
    line(c,[x+2,y,far+4,baseY],edge,2);
  }
  for(const u of [.43,.89]){
    const v=y+height*u;
    rect(c,left,v,right-left,5,deep);line(c,[left,v+17,right,v+17],edge,2.7);
    for(let x=Math.floor(left/94)*94;x<right;x+=94){
      line(c,[x,v,x+47,v+17,x+94,v],edge,2);
      if(u<.5 && Math.abs(Math.round(x/94))%3===1){rect(c,x+24,v+17,32,6,deep);rect(c,x+27,v+22,26,3,lamp);}
    }
  }
}
const feathered=new WeakMap();
function roofPainting(image){
  let plate=feathered.get(image);
  if(plate||typeof document==='undefined')return plate??image;
  plate=document.createElement('canvas');plate.width=image.naturalWidth;plate.height=image.naturalHeight;
  const c=plate.getContext('2d');c.drawImage(image,0,0);
  c.globalCompositeOperation='destination-in';
  const g=c.createLinearGradient(0,0,0,plate.height*.24);
  g.addColorStop(0,'transparent');g.addColorStop(1,'#fff');c.fillStyle=g;c.fillRect(0,0,plate.width,plate.height);
  feathered.set(image,plate);return plate;
}
function venuePlate(c,t,opts,left,right,top,scaleY,upper){
  const v=ceilingArt.get(opts.venue),entry=v&&loadArtImage(upper?v.roof:v.url);
  c.save();c.translate(left,top);c.scale((right-left)/WORLD.width,scaleY);
  if(entry?.ready){
    const image=upper?roofPainting(entry.image):entry.image;
    c.drawImage(image,0,0,WORLD.width,WORLD.height);
  }else drawVenue(c,t,{...opts,stageLevel:upper?1:0});
  c.restore();
}
function openingInterior(c,x,y,height,venue){
  const [deep,base,edge]=roofInks[venue]??roofInks.aie;
  c.save();c.translate(x,y);c.scale(1.54,height);
  const shadow=c.createLinearGradient(0,-19,0,87);
  shadow.addColorStop(0,base);shadow.addColorStop(.20,'#25242a');shadow.addColorStop(.70,deep);shadow.addColorStop(1,'#171a21');
  poly(c,[-111,-11,-81,-19,-53,-15,-16,-22,7,-18,29,-22,62,-18,88,-20,106,-10,116,80,-112,80],shadow);
  line(c,[-104,-11,-81,-19,-52,-14,-16,-21,7,-17,30,-21,63,-17,88,-19,105,-10],edge,3.3);
  line(c,[-103,58,-34,39,-21,42,44,23,101,18],base,6);c.restore();
}
function drawScar(c,x,y,venue){
  const art=deckScarArt();
  if(!art?.ready){
    ellipse(c,x,y+5,112,15,'#27242a');
    return;
  }
  c.save();
  if(venue==='aie')c.filter='saturate(.16) brightness(.88)';
  c.drawImage(art.image,x-159,y-27,318,63);
  c.restore();
}
function arcadeSection(c,opts,detail){
  c.save();c.translate(0,opts.y);c.scale(1,opts.scaleY);
  drawFloorCrossSection(c,{...opts,y:0,detail});c.restore();
}
function materialScene(c,match,t,venue,camera,reduced){
  const {scale,x,y}=camera,left=-x/scale,right=(WORLD.width-x)/scale,top=-y/scale,bottom=(WORLD.height-y)/scale;
  const raw=match.worldView??match,age=breakAge(raw),roof=raw.stageLevel===1 && age!=null && age>=0;
  const airborne=Math.max(0,WORLD.floor-Math.min(...raw.fighters.map(f=>f.y)));
  const landing=landingPlane(raw);
  // The static cutaway reserves the victim's painted torso below the soffit.
  // As the deck settles on the play lane, the perspective offset goes to zero.
  const base=reduced?fixedY(landing)-80*(1-fade(landing,deckHeight,WORLD.floor)):landing;
  const rising=airborne>110&&raw.fighters.some(f=>f.pose==='launch'||f.pose==='rebound');
  const settled=roof && landing>=WORLD.floor-1;
  const backdrop={venue,reducedMotion:reduced,cameraX:(raw.fighters[0].x+raw.fighters[1].x)/2};
  const where=raw.roofX??(roof?raw.fighters[raw.roofSide??1].x:null);
  if(settled && (reduced || !rising&&airborne<120)){
    drawVenue(c,t,{...backdrop,stageLevel:1});
    drawScar(c,where,WORLD.floor+28,venue);return;
  }
  if(!roof && !rising && camera.scale===1){drawVenue(c,t,backdrop);return;}
  // The ground, ceiling, roof and high clouds occupy separate world heights.
  // The camera moves through that stack and back down the same outside facade.
  const skyHeight=(bottom-top)*1.42,pan=fade(airborne,850,2400);
  rect(c,left,top,right-left,bottom-top,'#444b68');
  drawUpperSky(c,{venue,x:left,y:top-(skyHeight-(bottom-top))*(1-pan),width:right-left,height:skyHeight});
  const outsideScale=(reduced?.52:1)/scale,photoY=base-WORLD.floor*outsideScale;
  if(photoY<bottom && base+115*outsideScale>top){
    c.save();c.beginPath();c.rect(left,photoY,right-left,Math.min(WORLD.height*outsideScale,base-photoY+1));c.clip();
    venuePlate(c,t,backdrop,left,right,photoY,outsideScale,true);c.restore();
  }
  const intact=!roof || landing<WORLD.floor-5;
  const floorScale=reduced?.46:1;
  const hallTop=reduced?Math.max(350,base+60):Math.max(base+115,0);
  if(intact && base+65*floorScale<bottom){
    rigging(c,venue,left,right,base+62*floorScale,hallTop+3);
    if(hallTop<bottom){
      const hallScale=(reduced?.61:1)/scale;
      const photoTop=hallTop+WORLD.floor*((reduced?.61:1)-hallScale);
      c.save();c.beginPath();c.rect(left,hallTop,right-left,bottom-hallTop);c.clip();
      venuePlate(c,t,backdrop,left,right,photoTop,hallScale,false);c.restore();
    }
  }
  // Once the descent reaches the playable roof, lower the side elevation into
  // the foreground of the existing perspective painting. The hole stays put.
  const profile=roof?1-eased(fade(landing,WORLD.floor-220,WORLD.floor)):1;
  if(roof && profile<1){
    c.save();c.globalAlpha*=1-profile;
    venuePlate(c,t,backdrop,left,right,photoY,outsideScale,true);
    drawScar(c,where,base+28*outsideScale,venue);c.restore();
  }
  if(profile<=.01 || base-70*floorScale>bottom || base+115*floorScale<top)return;
  const slab={x:left-10,width:right-left+20,y:base,scaleY:floorScale*profile,
    breakX:roof?where:null,age:Math.max(0,age??0),venue,reducedMotion:reduced};
  if(roof)openingInterior(c,where,base,slab.scaleY,venue);
  arcadeSection(c,slab);
  if(!roof){
    const target=match.fighters.find(f=>f.pose==='launch');
    if(target && target.y-260*(target.visualScale??1)<base+70*slab.scaleY){
      const color=(roofInks[venue]??roofInks.aie)[3];
      c.save();c.translate(target.x,base);c.scale(1,slab.scaleY);
      line(c,[-78,62,-48,57,-24,60,-5,49,10,56,32,51,51,55,76,43],'#26232a',4.5);
      line(c,[-44,56,-23,58,-5,47,10,54,31,49],color,2.2);c.restore();
    }
  }
  if(!roof || match.fighters.some(f=>f.y>base-12 && f.y-340*(f.visualScale??1)<base+110*slab.scaleY))return slab;
}
export function drawFloorForeground(c,slab){if(slab)arcadeSection(c,slab,'foreground');}

function offscreenMarker(c,f,camera){
  const feet=f.y*camera.scale+camera.y,above=feet<141;
  if(!above && feet<720+155*camera.scale)return;
  const x=clamp(f.x*camera.scale+camera.x,73,1207),y=above?174:648,accent=f.side?'#ffabe1':'#91f5ef';
  c.save();c.translate((x-camera.x)/camera.scale,(y-camera.y)/camera.scale);c.scale(1/camera.scale,1/camera.scale);
  const pointer=above?[-9,-26,0,-38,9,-26]:[],lower=above?[]:[9,18,0,29,-9,18];
  poly(c,[-64,-26,...pointer,61,-26,66,-19,66,18,...lower,-65,18], '#15212e',accent,2.8);
  drawPortrait(c,f.id,-60,-22,37,36);
  c.textAlign='left';c.textBaseline='middle';c.font='bold 17px system-ui,sans-serif';c.fillStyle='#fff4df';
  c.fillText(fighterById.get(f.id).name.split(' ')[0],-16,-5);c.restore();
}
export function drawFightStage(c,match,t,{venue,reducedMotion=false}={}){
  const camera=reducedMotion?{scale:1,x:0,y:0}:flightCamera(match);
  c.translate(camera.x,camera.y);c.scale(camera.scale,camera.scale);
  const [a,b]=match.fighters,caster=match.fighters.find(f=>f.action?.key==='super');
  let focus=0;
  if(caster){
    const action=caster.action,start=moveByKind.get(action.kind)?.start??14;
    focus=clamp(Math.min(action.frame/5,1,(start+8-action.frame)/8),0,1);
  }
  if(focus>0&&!reducedMotion&&camera.scale===1){
    const zoom=1+.1*focus*clamp(1-(Math.abs(a.x-b.x)-410)/575,0,1);
    const x=clamp((a.x+b.x+2*caster.x)/4,135,1145);c.translate(x,416);c.scale(zoom,zoom);c.translate(-x,-416);
  }
  const slab=materialScene(c,match,t,venue,camera,reducedMotion);
  if(focus>0)rect(c,0,0,WORLD.width,WORLD.height,`rgba(13,17,34,${.23*focus})`);
  if(!reducedMotion)for(const f of match.fighters){launchWake(c,f);offscreenMarker(c,f,camera);}
  return slab;
}
