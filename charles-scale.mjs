import {WORLD} from './engine.mjs';
import {drawFighter} from './fighters.mjs';
import {moveByKind} from './roster.mjs';

const lime = '#7fee64', offWhite = '#e3e5e1';
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const ease = x => { x = clamp(x); return x * x * (3 - 2 * x); };

// Coordinates are relative to the point Charles marked on cast. The first instance
// emerges alone. More copies emerge in pairs as the cast progresses.
const copies = [
  {side:-1, span:205, lift:0, size:.86, beat:0, lead:13, pose:'light'},
  {side:1, span:237, lift:23, size:.85, beat:1, lead:15, pose:'heavy'},
  {side:-1, lift:172, size:.76, beat:2, lead:17},
  {side:1, lift:242, size:.70, beat:2, lead:15},
  {side:-1, span:186, lift:60, size:.82, beat:2, lead:9, pose:'heavy'},
  {side:1, span:146, lift:0, size:.98, beat:3, lead:15, pose:'heavy', rising:true},
];

// The two elevated witnesses occupy opposite wings even if the strike is in a corner.
export function scaleWingX(mark, side) {
  const wing=side<0 ? Math.min(mark-465,WORLD.left+195) : Math.max(mark+465,WORLD.right-195);
  return clamp(wing,WORLD.left+62,WORLD.right-62);
}

// A thin isometric floor opens underneath each instance. Both the dark front
// lip and the lit back corner remain legible against bright conference stages.
function drawSlot(c, x, y, width, open) {
  if (open <= 0) return;
  const w = width * open, h = w * .17;
  c.beginPath();
  c.moveTo(x-w, y); c.lineTo(x-.19*w, y-h); c.lineTo(x+w, y);
  c.lineTo(x+.19*w, y+h); c.closePath();
  c.fillStyle='#101f19'; c.fill();
  c.lineWidth=3; c.strokeStyle=lime; c.stroke();
  c.beginPath();
  c.moveTo(x-w*.7, y-h*.1); c.lineTo(x-w*.18, y-h*.68); c.lineTo(x+w*.65, y-h*.1);
  c.strokeStyle=offWhite; c.lineWidth=1.7; c.stroke();
}

// These floor brackets stay at the exact horizontal bounds of the hitbox.
// A player walking out can see the copies keep swinging at the empty floor.
function drawStrikeZone(c, x, y, radius, cue) {
  const h=17;
  c.save(); c.translate(x,y);
  c.beginPath(); c.moveTo(-radius,0); c.lineTo(-radius+24,-h);
  c.lineTo(radius-24,-h); c.lineTo(radius,0); c.lineTo(radius-24,h);
  c.lineTo(-radius+24,h); c.closePath();
  c.fillStyle='rgba(6,28,11,.46)'; c.fill();
  c.lineWidth=1.5; c.strokeStyle=lime; c.stroke();
  for (const side of [-1,1]) {
    c.beginPath(); c.moveTo(side*(radius-37),-h); c.lineTo(side*(radius-24),-h);
    c.lineTo(side*radius,0); c.lineTo(side*(radius-24),h); c.lineTo(side*(radius-37),h);
    c.lineWidth=7; c.strokeStyle='#17301c'; c.stroke();
    c.lineWidth=3.2+cue*2; c.strokeStyle=cue>.4 ? offWhite : lime; c.stroke();
  }
  c.restore();
}

export function drawInfiniteScale(c, fighter, clock, reduced = false) {
  const a = fighter.action;
  if (a?.kind !== 'infiniteScale' || !Number.isFinite(a.markX)) return;
  const spec = moveByKind.get(a.kind);
  const mark = a.markX, frame = a.frame, strikes = spec.strikes;
  const last = strikes[strikes.length - 1], fade = 1 - ease((frame-last-3)/8);
  if (!fade) return;
  const direction = a.dir || fighter.facing;
  const floor = fighter.y;
  const cue = !reduced && strikes.some(strike => frame >= strike-2 && frame <= strike+3) ? 1 : 0;
  c.save(); c.globalAlpha *= fade;
  drawStrikeZone(c, mark, floor+3, spec.markRadius, cue);
  c.restore();
  for (const copy of copies) {
    const strike = strikes[copy.beat], age = frame-strike, entry = age+copy.lead;
    if (entry <= 0) continue;
    let side = copy.side * direction;
    // At the wall a portal can open on a different tier on the arena side.
    // Never slide the target point inward: the defender can leave it.
    const perform = Boolean(copy.pose);
    const redirect = perform && (mark + side * copy.span < WORLD.left-15 || mark + side*copy.span > WORLD.right+15);
    if (redirect) side = -side;
    const scale = copy.size*(fighter.visualScale??1);
    const lunge = perform ? ease((age+7)/7)*(1-ease((age-3)/6)) : 0;
    const gap = (copy.span??0) + (redirect ? 44 : 0);
    const near = copy.rising ? 55 : 92*copy.size;
    const distance = reduced && perform ? near + 39*(3-copy.beat) : gap-(gap-near)*lunge;
    const x = perform ? clamp(mark + side*distance, WORLD.left, WORLD.right) : scaleWingX(mark,side);
    const restY = floor-copy.lift-(redirect && !copy.rising ? 33 : 0);
    const rise = copy.rising && !reduced ? ease(age/6)*88 : 0;
    const y = restY-rise;
    const open = ease(entry/4);
    const intensity = perform ? .64+.27*lunge : .73;
    c.save();
    c.globalAlpha *= fade*open;
    const portalWidth = (perform ? 51 : 38)*scale;
    drawSlot(c, x, restY+3, portalWidth, 1-ease((age-2)/11)*.47);
    // The mint scan line follows the materialization front once, then clears.
    if (!reduced && entry < 6) {
      const frontY = y-302*scale*open;
      c.lineWidth=2; c.strokeStyle=lime;
      c.beginPath(); c.moveTo(x-40*scale,frontY+4); c.lineTo(x+39*scale,frontY-3); c.stroke();
    }
    // The first few frames reveal the feet and then the body out of the slot.
    if (!reduced && entry < 5) {
      c.beginPath(); c.rect(x-185, y-350*open, 370, 354*open); c.clip();
    }
    c.globalAlpha *= intensity;
    c.shadowColor=lime; c.shadowOffsetX=1.8*side; c.shadowOffsetY=-1;
    c.shadowBlur=0;
    const progress = clamp((age+7)/17);
    drawFighter(c, fighter.id, x, y, {
      pose:perform ? copy.pose : 'guard', facing:-side, time:clock, scale,
      variant:copy.rising ? 'rising' : undefined, progress,
      actionFrame:age+7, duration:17, startFraction:7/17, reducedMotion:reduced,
    });
    c.restore();
  }
}
