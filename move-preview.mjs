import {drawUndeadLegion} from './verrsane-fx.mjs';
import {fighterMoves} from './roster.mjs';
import {WORLD, createMatch, stepMatch} from './engine.mjs';
import {drawCombatBody} from './speculative-strike.mjs';
import {drawPortrait,preloadFighters} from './fighters.mjs';
import {drawEffects} from './stage.mjs';
import {drawCharlesBackdrop, sandboxScale} from './charles-fx.mjs';
import {scaleWingX} from './charles-scale.mjs';

// Hold an identifying frame after each demonstration. These are simulation ticks.
const poses = {scan:23, prompt:37, eval:35, paper:28, drift:31, quail:33,
  autoMode:21, shadowExchange:12, auraFarm:24, arise:34,
  card:18, book:18, python:30, mic:23, gradient:13, question:20, route:24, coffee:10, math:30,
  sandbox:58, speculativeStrike:6, infiniteScale:52,
  holdout:29, reviewer:32, shuffle:28, hotMic:36};
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const pending = new WeakMap();
const visible = new IntersectionObserver(entries => {
  for (const {target,isIntersecting} of entries) if (isIntersecting) {
    visible.unobserve(target);
    if (!reduced.matches) pending.get(target)?.();
    pending.delete(target);
  }
}, {threshold:.25});
const motions = {
  s1:['↓ ↘ → + Jab', 'quarter-circle toward the opponent, then jab'],
  s2:['↓ ↙ ← + Jab', 'quarter-circle away from the opponent, then jab'],
  s3:['↓ ↘ → + Heavy', 'quarter-circle toward the opponent, then heavy'],
};

function practiceScene(id, move) {
  const state = createMatch(id, id==='charles'?'hamel':id, {introFrames:0, seed:1});
  const [fighter, partner] = state.fighters;
  fighter.x = 460;
  partner.x = fighter.x + (move.kind === 'speculativeStrike' ? 131 : move.kind === 'question' ? 275 : move.speed || move.kind === 'prompt' ? 360 : 165);
  fighter.superMeter = 100;
  return state;
}

function advance(state, move, tick) {
  // Feed Hamel a real incoming scan so the palm has something to return.
  const counter = move.kind === 'prompt';
  while (state.tick < tick) {
    stepMatch(state, {[move.key]:state.tick === (counter ? 19 : 0)}, {s1:counter && state.tick === 0});
  }
}

function figure(ctx, f, state) {
  const a = f.action;
  const reelHit = a?.kind === 'hotMic' && state.effects.find(e => e.kind === 'hotMic' && e.type === 'hit' && e.index === 1 && e.owner === f.side);
  return drawCombatBody(ctx, f, {pose:f.pose, facing:f.facing, time:state.tick / 60,
    scale:sandboxScale(f,reduced.matches), progress:a ? a.frame / a.duration : 0, actionFrame:a?.frame, duration:a?.duration,
    startFraction:a && a.spec.start / a.duration, special:a?.key === 'super' ? 4 : Number(a?.key[1]) || 0,
    variant:a?.kind, airborne:f.y < WORLD.floor, vy:f.vy, stun:f.stun, blockStun:f.blockStun,
    poseAge:a?.frame ?? (f.stun ? state.tick - f.lastHit : undefined), reel:state.fighters[1-f.side].reel,
    reelHitAge:reelHit ? reelHit.life-reelHit.ttl : undefined,
    low:f.low, reducedMotion:reduced.matches});
}

export function showFeaturedFighter(canvas, fighter) {
  canvas.dataset.fighter = fighter.id;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  preloadFighters([fighter.id], {retryNow:false}).then(() => {
    if (canvas.dataset.fighter !== fighter.id) return;
    if(fighter.id==='verrsane'){
      drawPortrait(ctx,fighter.id,0,0,canvas.width,canvas.height);
      return;
    }
    const move = fighter.moves[fighter.id === 'shreya' ? 2 : 0], state = practiceScene(fighter.id, move);
    advance(state, move, move.start + 2);
    const f = state.fighters[0];
    ctx.save(); ctx.translate(canvas.width * .44 - f.x, canvas.height - 16 - f.y);
    figure(ctx, f, state);
    ctx.restore();
  }).catch(() => {});
}

function paint(canvas, state) {
  const ctx = canvas.getContext('2d'), t = state.tick / 60;
  const [fighter, partner] = state.fighters;
  const mark=fighter.action?.markX;
  const scaling=Number.isFinite(mark);
  const left = Math.min(fighter.x-174, partner.x-174, scaling?scaleWingX(mark,-1)-86:Infinity);
  const right = Math.max(fighter.x+140, partner.x+140, scaling?scaleWingX(mark,1)+86:-Infinity);
  const drafting=fighter.action?.kind==='speculativeStrike';
  const headroom=scaling?475:drafting?386:322;
  const gutter=fighter.id==='charles'?24:5;
  const scale = Math.min(canvas.width / (right - left), (canvas.height-gutter+5) / (WORLD.floor - Math.min(fighter.y, partner.y) + headroom));
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate((canvas.width - (left + right) * scale) / 2, canvas.height - gutter - WORLD.floor * scale);
  ctx.scale(scale, scale);
  drawUndeadLegion(ctx,state,reduced.matches);
  drawCharlesBackdrop(ctx,state,t,reduced.matches);
  const hands = [];
  for (const f of [partner, fighter]) {
    ctx.globalAlpha = f.side && drafting && !fighter.action.hit ? .28 : f.side && f.id===fighter.id ? .52 : 1;
    hands[f.side] = figure(ctx, f, state);
  }
  ctx.globalAlpha = 1;
  drawEffects(ctx, state, t, {hands, reducedMotion:reduced.matches});
  ctx.restore();
}

function previewButton(fighter, move, binding, sheetId) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'movePreview';
  button.setAttribute('aria-label', 'Preview ' + move.name);
  button.dataset.move = move.key;
  const canvas = document.createElement('canvas');
  canvas.width = 600; canvas.height = 228;
  canvas.setAttribute('aria-hidden', 'true');
  const key = document.createElement('kbd'), name = document.createElement('strong'), description = document.createElement('span');
  const inputs = document.createElement('span');
  inputs.className = 'moveInputs';
  inputs.id = sheetId + '-' + move.key + '-inputs';
  key.textContent = binding;
  inputs.append(key);
  if (motions[move.key]) {
    const [arrows, words] = motions[move.key], motion = document.createElement('span');
    motion.textContent = arrows;
    motion.setAttribute('role','img');
    motion.setAttribute('aria-label',words);
    motion.title = words + ' (shown facing right)';
    inputs.append(' or ',motion);
  } else inputs.append('Full super meter');
  name.textContent = move.name;
  description.className = 'moveDescription';
  description.id = sheetId + '-' + move.key + '-description';
  description.textContent = move.description;
  button.setAttribute('aria-describedby', inputs.id + ' ' + description.id);
  button.append(canvas,name,inputs,description);

  let playId = 0;
  const hold = poses[move.kind] ?? move.start + 10;
  const duration = Math.max(90, move.duration + 30, move.kind === 'question' ? 122 : 0, move.key === 'super' ? 150 : 0);
  function still() {
    const state = practiceScene(fighter.id, move);
    advance(state, move, hold);
    paint(canvas, state);
  }
  function play() {
    const ticket = ++playId;
    const state = practiceScene(fighter.id, move);
    const start = performance.now();
    let painted = -1;
    function frame(now) {
      if (ticket !== playId || !canvas.isConnected || !canvas.getClientRects().length || document.hidden) return;
      const tick = Math.max(0, Math.floor((now - start) * .06));
      if (tick >= duration) { still(); return; }
      // Render twenty pictures per second while preserving the engine's 60 Hz timeline.
      if (Math.floor(tick / 3) !== painted) {
        painted = Math.floor(tick / 3);
        advance(state, move, tick);
        paint(canvas, state);
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  button.onclick = play;
  preloadFighters(fighter.id==='charles'?[fighter.id,'hamel']:[fighter.id], {retryNow:false}).then(() => {
    if (!canvas.isConnected) return;
    still();
    if (!reduced.matches) {
      pending.set(button,play);
      visible.observe(button);
    }
  }).catch(() => {}); // The written move list stays usable if the atlas is unavailable.
  return button;
}

export function showMovePreviews(parent, fighter, bindings) {
  // Lobby snapshots and artwork retries can repaint the picker several times per second.
  if (parent.dataset.fighter !== fighter.id) {
    for (const old of parent.children) visible.unobserve(old);
    parent.dataset.fighter = fighter.id;
    parent.style.setProperty('--accent', fighter.color);
    parent.replaceChildren(...fighterMoves(fighter).map(m => previewButton(fighter, m, bindings[m.key], parent.id)));
  } else {
    parent.querySelectorAll('kbd').forEach(key => { key.textContent = bindings[key.closest('[data-move]').dataset.move]; });
  }
}
