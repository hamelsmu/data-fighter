import {moveByKind} from './roster.mjs';
import {loadArtImage} from './artwork.mjs';

const rim='#997aff';
const summons=[{"x": 4, "y": 4, "w": 527, "h": 413}, {"x": 818, "y": 4, "w": 806, "h": 589}, {"x": 4, "y": 677, "w": 626, "h": 665}, {"x": 818, "y": 677, "w": 524, "h": 610}];
export function shadowSoldier(c,rank=0){
  const art=loadArtImage('./verrsane-summons.webp');
  if(!art?.ready)return;
  const {x,y,w,h}=summons[rank],height=[94,142,147,151][rank],width=height*w/h;
  c.drawImage(art.image,x,y,w,h,-width*.51,-height*.69,width,height);
}
export function shadowAction(c,f){
  const a=f.action;
  if(!a || !['auraFarm','arise'].includes(a.kind))return;
  const spec=moveByKind.get(a.kind);
  const army=a.kind==='arise';
  const x=army?a.markX:f.x;
  if(!Number.isFinite(x))return;
  c.save();c.translate(x,f.y-4);
  const wave=Math.max(0,spec.strikes.findLastIndex(frame=>frame-6<=a.frame));
  const age=a.frame-spec.strikes[wave];
  const pulse=Math.max(0,Math.min(1,(age+6)/13));
  c.strokeStyle=rim;c.fillStyle='rgba(39,16,73,.63)';c.lineWidth=3;
  c.beginPath();c.ellipse(0,0,army?spec.markRadius:32+spec.reach*pulse,army?15:8+pulse*18,0,0,Math.PI*2);c.fill();c.stroke();
  if(army && age>=-6 && age<=10){
    c.scale(f.facing*(wave%2?-1:1),1);
    const lift=Math.sin(Math.PI*(age+6)/17);
    c.translate(-45,-24-lift*(wave===5?148:65));
    c.scale(wave===4?2.3:1.8,1.8);c.rotate((wave===4?1:-1)*.45*pulse);
    shadowSoldier(c,Math.max(0,wave-2));
  }
  c.restore();
}

// Draw the approaching ranks behind both fighters. Their progress is a function
// of the replicated cast frame so hitstop freezes every soldier on both seats.
export function drawUndeadLegion(c,match,reduced){
  for(const f of match.fighters){
    const a=f.action;
    if(a?.kind!=='arise' || !Number.isFinite(a.markX))continue;
    const fade=Math.min(1,a.frame/9,(a.duration-a.frame)/12);
    for(let row=0;row<3;row++){
      const progress=Math.max(0,Math.min(1,(a.frame-5*row)/26));
      if(!progress)continue;
      for(let slot=0;slot<10;slot++){
        const flank=slot%2?1:-1, column=Math.floor(slot/2);
        const scale=.59+row*.28;
        const gap=82+column*(70+row*10)+(reduced?0:110*(1-progress));
        c.save();
        c.translate(a.markX+flank*(gap+row*12),f.y-183+row*65+(1-progress)*43);
        c.scale(-flank*scale,scale);
        c.globalAlpha*=fade*progress*(.51+row*.13);
        shadowSoldier(c);
        c.restore();
      }
    }
  }
}
