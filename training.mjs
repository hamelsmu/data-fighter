import {activeMelee, meleeRange} from './engine.mjs';
import {contact, hurtHeight, shotRadius} from './contact.mjs';
import {moveByKind} from './roster.mjs';

// Give the player a second to get set, then repeat the same move every 2.5 seconds.
export function framesUntilDrillAttack(mode, match) {
  if (mode !== 'heavy' && mode !== 's1') return Infinity;
  const elapsed = match.tick - (match.practiceStart ?? 0);
  return (60 - elapsed % 150 + 150) % 150;
}

export function trainingInput(mode, match) {
  const remaining = framesUntilDrillAttack(mode, match);
  if (!Number.isFinite(remaining)) return {guard:mode === 'stand' || mode === 'crouch', crouch:mode === 'crouch'};
  const [player, dummy] = match.fighters;
  const gap = player.x - dummy.x;
  const range = mode === 'heavy' ? 105 : 420;
  if (remaining === 0) return {[mode]:true};
  if (Math.abs(gap) > range) return {[gap > 0 ? 'right' : 'left']:true};
  return {};
}

export function trainingFeedback(e, match) {
  if(e.type==='roofBreak')return match.fighters[e.side].flight?.chased ? 'Roof break · Heavy when you catch up' : 'Roof break · Upper stage';
  if(e.type==='intercept')return 'Countered '+moveByKind.get(e.kind).name;
  if(e.type==='block')return (e.target===0?'You blocked':'Blocked')+' · '+e.damage+' chip';
  if(e.type!=='hit')return '';
  const flight=match.fighters[e.target].flight;
  if(e.side===0 && e.kind==='jab' && flight?.pursuitAt) return 'Air Jab · Keep holding up-forward';
  if(e.side===0 && !match.stageLevel && flight?.sky && !flight.deep && !flight.caught)
    return 'High launch · Hold up-forward. Jab as you catch up';
  const move=e.countered && moveByKind.get(e.countered);
  const name=move?(move.speed?'Returned ':'Countered ')+(move.shortName ?? move.name):e.name;
  const combo=e.combo>1?e.combo+' hits · ':'';
  return combo+(e.target===0?'Hit by ':'')+name+' · '+e.damage+' damage';
}

export function drawHitboxes(ctx, match) {
  function rect(x, y, width, height, tint, outline) {
    ctx.fillStyle=tint; ctx.strokeStyle=outline;
    ctx.fillRect(x,y,width,height); ctx.strokeRect(x,y,width,height);
  }
  ctx.save();
  ctx.lineWidth=2;
  for (const f of match.fighters) {
    const height=hurtHeight(f), top=f.y-height;
    rect(f.x-contact.halfWidth,top,contact.halfWidth*2,height,'#5bf7ff26','#66f0ff');
    ctx.beginPath(); ctx.moveTo(f.x,top); ctx.lineTo(f.x,f.y); ctx.stroke();
    const a=f.action, s=activeMelee(a, match.freeze>0)?.spec;
    if (!s) continue;
    const [minX,maxX]=meleeRange(f,s);
    rect(minX,f.y-s.height-contact.belowFeet,maxX-minX,contact.aboveHead+contact.belowFeet,'#ff9d3e5c','#ffbe62');
  }
  for (const p of match.projectiles) {
    const r=shotRadius(p.spec);
    rect(p.x-r,p.y-r,r*2,r*2,'#ff9d3e5c','#ffbe62');
  }
  ctx.restore();
}
