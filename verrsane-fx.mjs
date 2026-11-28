// Original geometric shadow armor. All positions derive from the simulation snapshot.
import {moveByKind} from './roster.mjs';

const rim='#997aff', ink='#211338', light='#eee4ff';
function plate(c,points,fill=ink){
  c.beginPath();
  for(let i=0;i<points.length;i+=2){
    if(i===0)c.moveTo(points[i],points[i+1]);
    else c.lineTo(points[i],points[i+1]);
  }
  c.closePath();c.fillStyle=fill;c.strokeStyle=rim;c.lineWidth=2;c.fill();c.stroke();
}
export function shadowSoldier(c,rank=0){
  // Cloak, pauldrons, crowned helm and visor share a silhouette at projectile size.
  plate(c,[-37,34,-24,6,-19,-17,0,-27,21,-16,27,3,17,10,13,34,-4,19,-16,34,-15,17]);
  plate(c,[-20,-16,-12,-35,-5,-28,0,-48,7,-32,18,-39,14,-17,4,-10]);
  plate(c,[-5,-24,12,-26,5,-21],light);
  if(rank===0)plate(c,[13,6,20,8,60,-41,49,-37]);
  if(rank===1)plate(c,[12,9,20,14,40,-19,51,-15,59,-32,34,-45,25,-29,33,-24]);
  if(rank===2)plate(c,[11,10,26,3,37,-35,47,-51,33,-43,27,-32,31,-53,20,-40]);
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
    c.scale(f.facing*(wave===1?-1:1),1);
    const lift=Math.sin(Math.PI*(age+6)/17);
    c.translate(-45,-24-lift*(wave===2?148:65));
    c.scale(wave===1?2.3:1.8,1.8);c.rotate((wave===1?1:-1)*.45*pulse);
    shadowSoldier(c,wave);
  }
  c.restore();
}
