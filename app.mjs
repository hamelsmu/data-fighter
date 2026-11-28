import {drawUndeadLegion} from './verrsane-fx.mjs';
import {drawHitboxes, framesUntilDrillAttack, trainingFeedback, trainingInput} from './training.mjs';
import { WORLD, createMatch, stepMatch, cpuInput } from './engine.mjs';
import {contactTypes, createGuestView, maxFlightSpeedY, recordFlight} from './guest-motion.mjs';
import { ROSTER, fighterById, fighterMoves } from './roster.mjs';
import { fillFighterCards, markFighterCards, paintPortrait, fillVenueChoices } from './fighter-picker.mjs';
import {showFeaturedFighter, showMovePreviews} from './move-preview.mjs';
import {drawCombatBody} from './speculative-strike.mjs';
import { preloadFighters } from './fighters.mjs';
import {drawCharlesBackdrop, sandboxScale} from './charles-fx.mjs';
import { drawFightStage, drawFloorForeground, fixedFightView, drawEffects, preloadStage, fighterStatus } from './stage.mjs';
import { VENUES, paintVenuePreview, resolveVenue, preloadVenue } from './venues.mjs';
import { createInput } from './input.mjs';
import { createTouchControls } from './touch-controls.mjs';
import { showRoundCard, wireRematch } from './match-result.mjs';
import { createAudio, moveDialogue } from './audio.mjs';

const $ = id => document.getElementById(id);
const hud = [0, 1].map(i => $('hud' + i));
const ctx = $('battle').getContext('2d', {alpha:false});
const speechStrip=$('moveNotice');
const speechSeats=[...speechStrip.children].map(seat=>({quote:seat.firstElementChild,notice:seat.lastElementChild}));
// 17 world pixels fall below 12 CSS pixels on small arenas, including a
// landscape phone where two touch-control rails narrow the canvas.
let compactSpeech=false;
new ResizeObserver(([entry])=>{
  if(!entry.contentRect.width)return;
  compactSpeech=entry.contentRect.width<900;
  $('fightScreen').classList.toggle('compactSpeech',compactSpeech);
}).observe(ctx.canvas);
const sound = createAudio();
const padLabels = {s1:'B / ○',s2:'Y / △',s3:'RB / R1',super:'RT / R2'};
const keyLabels = {s1:'U',s2:'I',s3:'O',super:'P'};
const locales = {room:'roomScreen',title:'titleScreen',select:'selectScreen',fight:'fightScreen'};
const levels = ['easy','normal','hard'];
let chosenLevel;
let screen = 'title', overlay = null, mode = 'play', paused = false, match = null;
let p1 = 0, p2 = 1, cursor = 0, choosing = 0, menuCursor = 0;
let accumulator = 0, lastTime = 0, pending = {};
let guidePaused = false, introFight = 0, shake = 0, frameLabel = '';
let notices = ['', ''], noticeUntil = [0, 0];
let hudParts = [], hotParts = [];
let dialogue = [null, null];
let net = null, roomUI = null, localSide = 0;
let latestSnapshot = null, snapshotAt = 0, guestView = createGuestView();
const flightHistory=[];
let waitingForHost = false;
let roomLoading = null, navigation = 0, updateRematch = null;
const onlineGame = () => mode === 'online' && screen === 'fight';
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
let activeVenue=VENUES[0].id;
const animationClocks = [null, null];
let pendingBout = null;
const localFile = location.protocol === 'file:';
const touchControls = createTouchControls($('touchControls'));
const input = createInput({touchControls, onCommand: command, onDeviceChange: updateDevice});
const readingPad = () => input.device.type === 'gamepad';
const touchLabels = {s1:'S1',s2:'S2',s3:'S3',super:'SUPER'};
const helperKeys = () => input.device.type === 'touch' ? touchLabels : readingPad() ? padLabels : keyLabels;
function unlock() {
  return sound.unlock().then(ready => { updateMute(); return ready; });
}
function playCue(name) {
  if (sound.ready) { sound.play(name); return; }
  const requested = performance.now();
  unlock().then(ready => {
    // Ignore menu sounds queued on a gamepad before the browser permits audio.
    if (ready && performance.now() - requested < 300) sound.play(name);
  });
}
function setText(element, value) {
  const text = String(value);
  if (element.textContent !== text) element.textContent = text;
}
function focusGame() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
function resetInput() { input.reset(); pending = {}; net?.sendInput({}); }
function clearControls() { resetInput(); accumulator = 0; }
function changeScreen(next) {
  closeGuide();
  navigation++;
  updateRematch = null;
  pendingBout = null;
  screen = next;
  for (const [key,id] of Object.entries(locales)) $(id).hidden = key !== next;
  overlay = null; paused = false; menuCursor = 0;
  $('overlay').hidden = true;
  clearControls(); focusGame(); window.scrollTo(0,0); updateDevice(input.device);
  document.querySelectorAll('.menuSelected').forEach(e=>e.classList.remove('menuSelected'));
}
function updateDevice(device) {
  const pad = device.type === 'gamepad';
  const touch = device.type === 'touch';
  document.documentElement.dataset.input = device.type;
  $('touchGuide').hidden = !touch;
  if (touch) {
    $('device').lastChild.textContent = ' Touch controls';
    $('hint').textContent = screen === 'select' ? 'Tap a fighter to select' : '';
  } else {
    $('device').lastChild.textContent = pad ? ' ' + device.name.split(' (STANDARD')[0].slice(0,60) : ' Keyboard ready';
    $('hint').textContent = screen === 'select' ? (pad ? '← → Fighter  ·  LB / RB Venue  ·  A / × Select' : '← → Fighter  ·  Q / E Venue  ·  Enter select') :
      screen === 'fight' ? (pad ? (onlineGame() ? 'Start opens room controls' : 'Start pauses') : 'H opens move list') : (pad ? 'A / × Select' : 'Keyboard + gamepad');
  }
  $('guide').querySelector('kbd').hidden = screen === 'fight';
  setText($('moveShortcut'), pad ? 'View / Create' : 'H');
  if ($('manual').open) {
    document.querySelectorAll('#guideMoves [data-local] kbd').forEach(key => setText(key, helperKeys()[key.closest('[data-move]').dataset.move]));
  }
  if (screen === 'fight') {
    $('fightBasics').hidden = mode === 'watch';
    setText($('fightBasics'), pad ? 'D-pad move · A / × jab · X / □ heavy · LB / L1 guard' : 'Arrows / WASD move · J jab · K heavy · L guard');
  }
  if (screen === 'fight' && match) hotParts.forEach(p=>setText(p.key,helperKeys()[p.move.key]));
  if (screen === 'select' || screen === 'room') {
    const list = $(screen === 'select' ? 'moves' : 'df-room-kit');
    list?.querySelectorAll('kbd').forEach(key=>setText(key,helperKeys()[key.closest('[data-move]').dataset.move]));
    if (list) setText(list.previousElementSibling.querySelector('span'), pad ? 'Y / △ Replay all moves' : 'Choose a move to replay');
  }
}
function title() {
  changeScreen('title'); match = null; mode='play'; localSide=0; roomUI?.setInMatch(false); sound.setScene('menu');
}
function select(modeChoice, reuse=false) {
  playCue('confirm'); mode = modeChoice;
  $('level').value = chosenLevel ?? (mode === 'play' ? 'easy' : 'normal');
  changeScreen('select'); match = null; choosing = 0;
  $('level').parentElement.hidden=mode==='training';
  if (!reuse) { p1 = 0; p2 = 1; }
  cursor = p1; paintSelect();paintVenueChoice(); sound.setScene('menu');
}
function paintVenueChoice(){
  const id = $('venueSelect').value;
  paintVenuePreview($('venueThumb'), $('venuePlace'), id);
  if (id !== 'auto') preloadVenue(id);
}
function matchCaption(modeLabel){
  setText($('modeText'),modeLabel+' · '+VENUES.find(v=>v.id===activeVenue).name);
}
function moveRows(parent,f,bindings=helperKeys()) {
  parent.replaceChildren();
  fighterMoves(f).forEach(m=>{
    const row=document.createElement('div'); row.className='move';row.dataset.move=m.key;
    const key=document.createElement('kbd'); key.textContent=bindings[m.key];
    const content=document.createElement('div'), name=document.createElement('b'), description=document.createElement('p');
    name.textContent=m.name; description.textContent=m.description;
    content.append(name,description);row.append(key,content);parent.append(row);
  });
}
function paintCardPortrait(index) {
  const card = $('cardlist').children[index];
  paintPortrait(card.querySelector('canvas'), ROSTER[index].id);
}
function paintSelect() {
  const f=ROSTER[cursor];
  if (!choosing || pendingBout?.opponent !== cursor) pendingBout = null;
  $('pickstep').textContent = choosing ? (mode==='watch'?'CPU 2':'Opponent') + '  /  02' : (mode==='watch'?'CPU 1':'Player 1') + '  /  01';
  $('picktitle').textContent = choosing ? (mode==='training'?'Pick the training dummy':'Pick the opponent') : mode==='watch' ? 'Pick the first fighter' : 'Pick your fighter';
  const pick = $('pick');
  pick.disabled = Boolean(pendingBout && !pendingBout.failed);
  pick.firstChild.textContent = pick.disabled ? 'Loading fighters… ' : pendingBout?.failed ? 'Retry artwork ' : choosing ? (mode==='training'?'Start training ':'Start fight ') : 'Choose fighter ';
  $('role').textContent=f.role; $('selectedName').textContent=f.name;
  document.querySelector('.feature').style.setProperty('--accent',f.color);
  paintCardPortrait(cursor);
  showFeaturedFighter($('featurePortrait'), f);
  markFighterCards($('cardlist'), f.id, id => choosing && id === ROSTER[p1].id);
  showMovePreviews($('moves'),f,helperKeys());
}
function cycle(delta) {
  do { cursor=(cursor+delta+ROSTER.length)%ROSTER.length; } while(choosing && cursor===p1);
  playCue('move');paintSelect();
}
async function startSelectedBout() {
  if (pendingBout && !pendingBout.failed) return;
  const retryNow = Boolean(pendingBout?.failed);
  const request = {opponent: cursor, failed: false};
  pendingBout = request;
  const pair = [p1, cursor];
  const loading = preloadFighters(pair.map(index => ROSTER[index].id), {retryNow});
  if (retryNow) paintCardPortrait(p1);
  paintSelect();
  try {
    await loading;
  } catch {
    if (pendingBout === request) {
      request.failed = true;
      paintSelect();
    }
    return;
  }
  if (pendingBout !== request) return;
  p2 = request.opponent;
  start();
}

function choose() {
  if (choosing) { startSelectedBout(); return; }
  playCue('select');p1=cursor;choosing=1;
  if(p2===p1)p2=(p1+1)%ROSTER.length;
  cursor=p2;clearControls();focusGame();paintSelect();
}
function backSelect() {
  playCue('move');
  if(choosing){choosing=0;cursor=p1;clearControls();paintSelect();}else title();
}
function buildHUD() {
  hudParts = hud.map((parent,i)=>{
    const f=fighterById.get(match.fighters[i].id);
    parent.innerHTML='<div class="hudface"><canvas width="122" height="122"></canvas></div><div class="hudtext"><div class="fighterTag"></div><b class="hudname"></b><div class="hp"><i></i></div><div class="energy"><i></i></div><div class="superGauge" role="meter" aria-label="Super" aria-valuemin="0" aria-valuemax="100"><span>SUPER</span><i></i></div><div class="markers"><i></i><i></i></div></div>';
    parent.style.setProperty('--accent',f.color);
    paintPortrait(parent.querySelector('canvas'),f.id);
    parent.querySelector('.fighterTag').textContent=mode==='online'?(i===localSide?'You':'Opponent')+' · P'+(i+1):mode==='watch'?'CPU '+(i+1):i?(mode==='training'?'Dummy':'CPU'):'Player 1';
    parent.querySelector('.hudname').textContent=f.name;
    const superGauge=parent.querySelector('.superGauge');
    superGauge.hidden=!f.super;
    return {hp:parent.querySelector('.hp i'),energy:parent.querySelector('.energy i'),superGauge,marks:[...parent.querySelectorAll('.markers i')]};
  });
  const fighter=fighterById.get(match.fighters[localSide].id);
  const moves=fighterMoves(fighter);
  touchControls.setMoves(moves);
  $('hotbar').replaceChildren(); hotParts=moves.map(m=>{
    const h=document.createElement('div');h.className='hot';
    h.innerHTML='<kbd></kbd><b class="hotName"></b><span class="hotCap"></span>';
    const key=h.querySelector('kbd'),status=h.querySelector('.hotCap');key.textContent=helperKeys()[m.key];
    h.querySelector('b').textContent=m.name;
    h.title=m.description+(m.key==='super'?' Requires full super meter.':' Costs '+m.cost+' energy.');
    h.classList.toggle('hotSuper',m.key==='super');
    status.id = 'move-status-' + m.key;
    const touchButton = touchControls.setMove(m);
    touchButton.setAttribute('aria-describedby', status.id);
    $('hotbar').append(h);return {el:h,key,status,touchButton,move:m};
  });
}
function start() {
  localSide = 0;
  playCue('confirm');
  beginFight($('venueSelect').value);
}
function beginFight(venue, seed) {
  changeScreen('fight');
  $('roundCard').replaceChildren();
  $('resultStatus').textContent='';
  const training=mode==='training';
  match = createMatch(ROSTER[p1].id, ROSTER[p2].id, {seed,training});
  $('trainingTools').hidden=!training;
  if(training){
    const firstSpecial=ROSTER[p2].moves[0];
    $('dummyGuard').querySelector('[value="s1"]').textContent='Repeat '+(firstSpecial.shortName ?? firstSpecial.name);
  }
  $('trainingResult').textContent='';
  const online = onlineGame();
  waitingForHost = false;
  activeVenue = resolveVenue(venue, seed ?? match.brains[0].seed);
  preloadVenue(activeVenue);
  shake = introFight = 0;
  dialogue = [null, null]; notices = ['', '']; noticeUntil = [0, 0]; frameLabel = '';
  animationClocks.fill(null);
  $('onlineTools').hidden = !online;
  $('pause').hidden = online;
  $('pause').disabled = false;
  $('pause').firstChild.textContent=training?'Pause / tools ':'Pause ';
  setText($('callout'), '');
  roomUI?.setInMatch(online);
  matchCaption(online ? 'Online versus' : mode === 'watch' ? 'CPU exhibition' : training ? 'Training' : 'Player vs CPU');
  buildHUD();
  sound.setScene('fight', activeVenue);
  draw();
}
function buttonsForMenu() {
  return screen==='title'?[$('play'),$('onlinePlay'),$('watch'),$('training')]:[...$('overButtons').querySelectorAll('button')];
}
function setMenuCursor(step,show=true) {
  const buttons=buttonsForMenu();
  if(!buttons.length)return;
  // Keep confirm on the same action when a rematch vote disables its button.
  if(!show)menuCursor=0;
  else for(let i=0;i<buttons.length;i++) {
    menuCursor=(menuCursor+step+buttons.length)%buttons.length;
    if(!buttons[menuCursor].disabled)break;
  }
  buttons.forEach((button,i)=>button.classList.toggle('menuSelected',show&&i===menuCursor));
}
function showOverlay(kind, choosingDummy=false) {
  if(kind==='result')closeGuide();
  overlay=kind;paused=kind==='pause';clearControls();focusGame();
  if(paused)clearDialogue();
  $('overlay').dataset.kind=kind;
  const result = kind === 'result';
  const online = onlineGame();
  const watching = mode === 'watch';
  const names = match.fighters.map((f,i) => online ? (net.room.players[i]?.name || f.name) : f.name);
  $('overLabel').textContent = result ? (online ? 'Match result · You are P'+(localSide+1) : 'Match result') : 'Time out';
  const heading = choosingDummy ? 'Choose dummy action' : !result ? 'Paused' : watching ? names[match.winner]+' wins' : match.winner===localSide ? 'You win' : 'You lose';
  $('overTitle').textContent=heading;
  $('overTitle').dataset.text=heading;
  $('overScore').textContent = result ? 'P1 · '+names[0]+'   '+match.wins.join(' – ')+'   '+names[1]+' · P2' : names.join('  vs.  ');
  $('resultStatus').textContent='';
  if(result)showRoundCard($('roundCard'),match);
  const actions = choosingDummy ? [...$('dummyGuard').options].map(option=>[option.text,()=>{
    $('dummyGuard').value=option.value;
    setTrainingDummy();
    resume();
  }]) : online ? [['Rematch'],['Return to room'],['Leave room',()=>roomUI.leave()]] :
    result ? [['Rematch',start],['Fighter select',()=>select(mode,true)],['Main menu',title]] :
    [['Resume',resume],['Move list',openMoveList],['Fighter select',()=>select(mode,true)]];
  $('overButtons').dataset.menu=choosingDummy?'dummy':'main';
  if(choosingDummy)actions.push(['Back',()=>showOverlay('pause')]);
  else if(!result && mode==='training'){
    actions.push(['Reset position',resetTraining],['Dummy: '+$('dummyGuard').selectedOptions[0].text,()=>showOverlay('pause',true)],
      ['Hitboxes: '+(showHitboxes()?'on':'off'),()=>{toggleHitboxes();resume();}]);
  } else if(!result && !online){
    actions.push(['Train this matchup',()=>{mode='training';beginFight(activeVenue);}]);
  }
  const buttons = actions.map(([label,action],i) => {
    const button=document.createElement('button');
    button.className=i?'secondary':'primary';button.textContent=label;
    if(action)button.onclick=action;
    return button;
  });
  $('overButtons').replaceChildren(...buttons);
  if(online)updateRematch=wireRematch(net,buttons[0],buttons[1],$('resultStatus'),()=>overlay==='result' && buttons[0].isConnected);
  $('overlay').hidden=false;setMenuCursor(0,false);
  $('pause').disabled=result;
  if(result) {
    sound.setScene('result');
    requestAnimationFrame(() => {
      const panel = $('overlay');
      if (overlay === 'result' && getComputedStyle(panel).position === 'relative'
          && panel.getBoundingClientRect().bottom > innerHeight) {
        panel.scrollIntoView({block:'start', behavior:'instant'});
      }
    });
  }
}
function pause() { if(onlineGame()){roomUI.openRoomControls();return;}if(screen!=='fight'||!match||overlay||$('manual').open)return;showOverlay('pause'); }
function resume() { if(overlay!=='pause')return;overlay=null;paused=false;$('overlay').hidden=true;clearControls();focusGame(); }
function openMoveList() { openGuide('moves'); }

function openGuide(view='controls') {
  if ($('manual').open) return;
  if (pendingBout) { pendingBout = null; paintSelect(); }
  const inFight = screen === 'fight' && match;
  const movesFirst = inFight && view === 'moves';
  guidePaused = Boolean(inFight && !onlineGame() && !overlay);
  if (guidePaused) { paused = true; clearDialogue(); }
  clearControls();

  const manual = $('manual'), moves = $('guideMoves'), controls = $('guideControls');
  manual.dataset.view = movesFirst ? 'moves' : 'controls';
  $('manualTitle').textContent = movesFirst ? 'Move list' : 'Controls';
  $('manualLive').hidden = !onlineGame() || match.phase === 'matchOver';
  $('closeGuide').textContent = inFight && !overlay ? 'Back to fight' : 'Close';
  moves.replaceChildren();
  if (inFight) {
    for (const side of [localSide, 1 - localSide]) {
      const fighter = fighterById.get(match.fighters[side].id);
      const local = mode !== 'watch' && side === localSide;
      const seat = mode === 'watch' ? 'CPU ' + (side + 1) : local ? 'Your moves' : 'Opponent';
      const section = document.createElement('section'), heading = document.createElement('h3'), list = document.createElement('div');
      heading.textContent = seat + ' — ' + fighter.name;
      section.dataset.side = side;
      section.toggleAttribute('data-local', local);
      moveRows(list, fighter, local ? helperKeys() : touchLabels);
      section.append(heading, list);
      moves.append(section);
    }
  }
  if (movesFirst) controls.before(moves);
  else controls.after(moves);
  manual.showModal();
  manual.scrollTop = 0;
}
function closeGuide() {
  const manual = $('manual');
  if (!manual.open) return;
  manual.close();
  if (guidePaused) paused = false;
  guidePaused = false;
  // The native close event is queued and may arrive after the next combat input.
  clearControls();
  focusGame();
}
$('manual').addEventListener('cancel', event => {
  event.preventDefault();
  closeGuide();
});
function command(cmd,meta) {
  if (cmd === 'previewMoves') {
    if (!$('manual').open && !roomUI?.modalOpen && (screen === 'select' || screen === 'room')) {
      const list = $(screen === 'select' ? 'moves' : 'df-room-kit');
      if (list?.getClientRects().length) for (const button of list.children) button.click();
    }
    return;
  }
  if (cmd === 'confirm' && meta.type === 'keyboard' && document.activeElement === $('audio')) {
    $('audio').click();
    return;
  }
  unlock();
  if(roomUI?.modalOpen){roomUI.command(cmd,meta);return;}
  if($('manual').open){
    if(['back','guide','confirm','pause'].includes(cmd))closeGuide();
    if(cmd==='down'||cmd==='up')$('manual').scrollBy(0,cmd==='down'?75:-75);
    return;
  }
  if(cmd==='guide'){if(screen==='fight')openMoveList();else openGuide();return;}
  const el=document.activeElement;
  if(cmd==='confirm'&&meta.type==='keyboard'&&el instanceof HTMLButtonElement && el.matches(':focus-visible')&&!el.disabled){el.click();return;}
  if(screen==='room'){roomUI?.command(cmd,meta);return;}
  if(screen==='select'){
    if(cmd==='venuePrev'||cmd==='venueNext'){
      const list=$('venueSelect');
      list.selectedIndex=(list.selectedIndex+(cmd==='venueNext'?1:-1)+list.options.length)%list.options.length;
      paintVenueChoice();playCue('move');
    }
    if(cmd==='left'||cmd==='right')cycle(cmd==='right'?1:-1);
    if(mode!=='training' && (cmd==='up'||cmd==='down')){const l=$('level');l.value=levels[(levels.indexOf(l.value)+(cmd==='down'?1:2))%3];l.dispatchEvent(new Event('change'));}
    if(cmd==='confirm')choose();
    if(cmd==='back')backSelect();
    return;
  }
  if(screen==='title'||overlay){
    if(cmd==='back' && overlay==='pause' && $('overButtons').dataset.menu==='dummy'){showOverlay('pause');return;}
    if(cmd==='back'||cmd==='pause'){if(overlay==='pause')resume();return;}
    if(['left','right','up','down'].includes(cmd)){setMenuCursor(['right','down'].includes(cmd)?1:-1);playCue('move');}
    if(cmd==='confirm')buttonsForMenu()[menuCursor]?.click();
    return;
  }
  if(cmd==='pause'||(cmd==='back'&&meta.type==='keyboard'))pause();
}
function notice(side, text, ticks) {
  notices[side] = text;
  noticeUntil[side] = match.tick + ticks;
}
function clearDialogue(){
  dialogue=[null,null];
  for(const {quote} of speechSeats)setText(quote,'');
  sound.stopDialogue();
}
function currentDialogue(side){
  const line=dialogue[side];
  if(line?.next && match.tick>=line.next.from)dialogue[side]=line.next;
  return dialogue[side];
}
function handleEvents(events=match.events){
  for(const e of events){
    const fighter=match.fighters[e.side], id=fighter?.id;
    const rival=match.fighters[1-e.side];
    const left=fighter && (fighter.x<rival.x || fighter.x===rival.x && e.side===0);
    const pan=fighter ? (fighter.x/WORLD.width-.5)*.32+(left?-.29:.29) : 0;
    const wait=sound.play(e.type,{...e,id,pan,tick:match.tick}) || 0;
    if(mode==='training'){
      const feedback=trainingFeedback(e,match);
      if(feedback)setText($('trainingResult'),feedback);
    }
    if(e.type==='hit')shake=Math.min(5,1+e.damage*.16);
    if(e.type==='block')notice(1-e.side, 'Blocked', 35);
    if(e.guardMiss==='low')notice(1-e.side, 'Low hit · crouch to block', 75);
    if(e.guardMiss==='overhead')notice(1-e.side, 'Overhead · stand to block', 75);
    if(e.type==='attack' || e.type==='taunt'){
      if(e.type==='attack' && e.key.startsWith('s'))notice(e.side,e.name,85);
      const line=moveDialogue(id,e.type==='taunt'?'taunt':e.key);
      if(line){
        const from=match.tick+wait;
        const speaker=id===rival.id?'P'+(e.side+1)+' '+fighter.name.split(' ')[0]:fighter.name.split(' ')[0];
        const caption={words:line.words,text:speaker+' · '+line.words.join(' '),from,until:from+line.frames};
        const current=currentDialogue(e.side);
        if(wait && current){
          current.until=from;
          current.next=caption;
        } else dialogue[e.side]=caption;
      }
    }
    if(e.type==='roundEnd')dialogue=[null,null];
    if(e.type==='roundStart'){introFight=26;noticeUntil=[0,0];dialogue=[null,null];}
    if(e.type==='matchEnd' && match.phase==='matchOver' && !overlay)showOverlay('result');
  }
}
// The simulation allows close throws. Give the two illustrated torsos enough
// room to read at that distance and keep their contact effects attached.
function stageView(state){
  const [a,b]=state.fighters;
  const span=b.x-a.x, distance=Math.abs(span);
  const spread=Math.max(0,1-distance/220)*Math.min(1,distance/60)
    *Math.max(0,1-Math.abs(a.y-b.y)/115)*53;
  if(spread<.1)return state;
  const left=Math.min(a.x,b.x),right=Math.max(a.x,b.x);
  const shift=Math.max(0,80-left+spread)-Math.max(0,right+spread-1200);
  function projectX(x){
    const ratio=Math.min(1,Math.max(0,(x-left)/distance));
    return x+spread*(2*ratio-1)+shift;
  }
  function project(item){
    const result={...item,x:projectX(item.x)};
    if(Number.isFinite(item.action?.markX))result.action={...item.action,markX:projectX(item.action.markX)};
    return result;
  }
  return {...state,fighters:state.fighters.map(project),projectiles:state.projectiles.map(project),effects:state.effects.map(project)};
}
function labelX(x,width){
  const {a:scale,e:offset}=ctx.getTransform();
  const inset=width/2+6;
  const left=-offset/scale, right=(ctx.canvas.width-offset)/scale;
  return Math.max(left+inset,Math.min(right-inset,x));
}
function draw() {
  if(!match)return;
  const boxes=mode==='training' && showHitboxes();
  const stage=boxes?match:stageView(match);
  const view=motionPreference.matches?fixedFightView(stage):stage;
  const t=match.tick/60;
  ctx.save();
  if(shake>.15&&!motionPreference.matches){
    ctx.translate(Math.sin(match.tick*1.7)*shake,Math.cos(match.tick*2.2)*shake*.5);
  }
  const floorEdge=drawFightStage(ctx,view,t,{venue:activeVenue,reducedMotion:motionPreference.matches});
  const hands=[],landmarks=[{},{}];
  const spike=view.effects.findLast(e=>e.type==='spike' && e.ttl>0 &&
    view.fighters[1-e.owner]?.action?.kind==='air');
  for(const f of view.fighters){
    const elevation=WORLD.floor-f.y, width=Math.max(24,58-elevation*.15);
    ctx.fillStyle='rgba(10,22,27,.35)';ctx.beginPath();ctx.ellipse(f.x,WORLD.floor,width,width*.18,0,0,Math.PI*2);ctx.fill();
  }
  // A spike needs the victim's torso first. Bring Charles's single confirmed
  // pose forward so it stays readable as he steps into the prediction.
  const draftCaster=view.fighters.find(f=>f.action?.kind==='speculativeStrike');
  const back=spike?.owner ?? (draftCaster ? 1-draftCaster.side : 0);
  const bodyOrder=back===1?[view.fighters[1],view.fighters[0]]:view.fighters;
  const underFloor=floorEdge&&floorEdge.breakX==null;
  if(underFloor){
    const soffit=floorEdge.y+66*floorEdge.scaleY;
    ctx.save();ctx.beginPath();ctx.rect(floorEdge.x,soffit,floorEdge.width,6000);ctx.clip();
  }
  drawUndeadLegion(ctx,view,motionPreference.matches);
  drawCharlesBackdrop(ctx,view,t,motionPreference.matches);
  for(const f of bodyOrder){
    const a=f.action, progress=a?Math.min(1,a.frame/a.duration):0;
    let clock=animationClocks[f.side];
    if(!clock || clock.round!==match.round || match.tick<clock.lastTick || clock.pose!==f.pose){
      clock=animationClocks[f.side]={pose:f.pose,previous:clock?.pose,start:match.tick,lastTick:match.tick,round:match.round};
    }
    clock.lastTick=match.tick;
    const poseAge=match.tick-clock.start;
    if(onlineGame() && match.fighters[0].id===match.fighters[1].id){
      ctx.save();ctx.font='bold 16px monospace';ctx.textAlign='center';
      ctx.fillStyle=f.side?'#ff8059':'#6ff9e4';ctx.fillRect(f.x-17,f.y-321,34,20);
      ctx.fillStyle='#182222';ctx.fillText('P'+(f.side+1),f.x,f.y-306);ctx.restore();
    }
    const startup=a?.spec?.start ?? a?.start;
    const reelHit=a?.kind==='hotMic' && view.effects.find(e=>e.kind==='hotMic' && e.type==='hit' && e.index===1 && e.owner===f.side);
    const pose={facing:f.facing,pose:f.pose,time:t+f.side*.25,progress,scale:(f.visualScale??1)*sandboxScale(f,motionPreference.matches),
      special:a?.key==='super'?4:Number(a?.key[1])||0,variant:a?.kind,stun:f.stun,blockStun:f.blockStun,poseAge,
      reel:view.fighters[1-f.side].reel,reelHitAge:reelHit?reelHit.life-reelHit.ttl:undefined,
      softLaunch:f.flight?f.flight.ordinary&&!f.flight.caught:f.softLaunch,
      elevation:WORLD.floor-match.fighters[f.side].y,
      chasing:match.fighters[1-f.side].pose==='launch' || match.fighters[1-f.side].pose==='rebound',
      landmark:landmarks[f.side],spikeAt:spike && spike.owner!==f.side?landmarks[spike.owner].torso:null,
      spikeAge:spike?spike.life-spike.ttl:undefined,
      previousPose:clock.previous,low:f.low,airborne:f.y<WORLD.floor,vy:f.vy,fallProgress:Math.min(1,poseAge/25),
      startFraction:startup == null ? undefined : startup/a.duration,actionFrame:a?.frame,duration:a?.duration,reducedMotion:motionPreference.matches};
    hands[f.side]=drawCombatBody(ctx,f,pose);
  }
  drawEffects(ctx,view,t,{hands,landmarks,reducedMotion:motionPreference.matches});
  if(underFloor)ctx.restore();
  drawFloorForeground(ctx,floorEdge);
  if(boxes) drawHitboxes(ctx,view);
  const activeFighters=match.phase==='fight'?view.fighters:[];
  let firstBubble;
  for(const f of view.fighters){
    const line=currentDialogue(f.side);
    const speaking=match.phase==='fight' && line && line.from<=match.tick && match.tick<line.until;
    setText(speechSeats[f.side].quote,compactSpeech && speaking?line.text:'');
    if(!speaking || compactSpeech)continue;
    ctx.save();ctx.font='bold 17px Arial';ctx.textAlign='center';ctx.lineWidth=3;
    const w=Math.max(...line.words.map(word=>ctx.measureText(word).width))+27;
    const x=labelX(f.x+f.facing*42,w);
    const h=12+line.words.length*21;
    let y=Math.max(130,f.y-375-f.side*30);
    if(firstBubble && Math.abs(x-firstBubble.x)<(w+firstBubble.w)/2+5 &&
       y<firstBubble.bottom && y+h+15>firstBubble.top){
      y=firstBubble.top-h-15;
    }
    firstBubble={x,w,top:y,bottom:y+h+15};
    ctx.fillStyle='#fff1ce';ctx.strokeStyle='#182624';ctx.beginPath();
    ctx.moveTo(x-w/2,y);ctx.lineTo(x+w/2,y-2);ctx.lineTo(x+w/2-3,y+h);
    ctx.lineTo(x+5,y+h);ctx.lineTo(x-f.facing*12,y+h+13);ctx.lineTo(x-8,y+h);ctx.lineTo(x-w/2,y+h-2);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle='#172321';line.words.forEach((word,i)=>ctx.fillText(word,x,y+21+i*21));ctx.restore();
  }
  for(const f of activeFighters){
    const status=fighterStatus(f);
    if(!status)continue;
    ctx.save();ctx.font='bold 15px monospace';ctx.textAlign='center';
    const w=ctx.measureText(status).width+18;
    const x=labelX(f.x,w),y=Math.max(128,f.y-310);
    ctx.fillStyle='#162322ec';ctx.fillRect(x-w/2,y-16,w,23);ctx.fillStyle='#ffdd8a';ctx.fillText(status,x,y);
    ctx.restore();
  }
  ctx.restore();
  for(const [i,f] of match.fighters.entries()){
    const h=hudParts[i];h.hp.style.transform='scaleX('+f.hp/f.maxHp+')';h.energy.style.transform='scaleX('+f.meter/100+')';
    const charge=Math.floor(f.superMeter);
    if(!h.superGauge.hidden && h.superGauge.getAttribute('aria-valuenow')!==String(charge)){
      h.superGauge.setAttribute('aria-valuenow',charge);
      h.superGauge.style.setProperty('--charge',charge+'%');
      h.superGauge.classList.toggle('is-full',charge===100);
    }
    const health=f.hp/f.maxHp<=.25?'critical':f.hp/f.maxHp<=.55?'wounded':'full';
    if(h.hp.parentElement.dataset.health!==health)h.hp.parentElement.dataset.health=health;
    h.marks.forEach((m,j)=>m.classList.toggle('won',j<match.wins[i]));
    const wonRound = match.phase === 'roundOver' && i === match.roundWinner;
    const drill=mode==='training' && i===1 && framesUntilDrillAttack($('dummyGuard').value, match)<=35;
    const banner=speechSeats[i].notice;
    banner.toggleAttribute('data-incoming',Boolean(drill));
    const message=drill ? ($('dummyGuard').value==='heavy'?'Heavy incoming':'Special incoming') : notices[i];
    setText(banner,wonRound ? f.name+' wins the round' : drill || noticeUntil[i]>match.tick && match.phase==='fight' ? message : '');
  }
  const roundTag=$('roundTag'), sudden=match.overtime && (match.phase==='intro' || match.phase==='fight');
  roundTag.classList.toggle('sudden',sudden);
  setText(roundTag,mode==='training'?'Practice':sudden?'Next clean hit wins':match.round===3?'Tiebreak':'Round '+match.round);
  setText($('timer'),mode==='training'?'∞':match.overtime?'SD':String(match.timer).padStart(2,'0'));
  const label=waitingForHost?'Waiting for host…':match.phase==='intro'?(match.overtime?'Sudden death':'Round '+match.round):match.phase==='roundOver'?(match.fighters.some(f=>f.hp<=0)?'K.O.':'Time over'):match.phase==='fight'&&introFight>0?'Fight!':'';
  if(frameLabel!==label){
    const callout=$('callout');setText(callout,label);callout.dataset.text=label;
    callout.dataset.cue=waitingForHost?'waiting':label==='K.O.'?'ko':label==='Fight!'?'fight':'round';frameLabel=label;
  }
  const f=match.fighters[localSide];
  hotParts.forEach(({el,status,touchButton,move})=>{
    const isSuper=move.key==='super';
    const cd=f.cooldowns[move.key];
    const unavailable = isSuper ? f.superMeter < 100 : cd > 0 || f.meter < move.cost;
    el.classList.toggle('hotDim', unavailable);
    touchButton.classList.toggle('hotDim', unavailable);
    const availability = cd ? Math.ceil(cd/60)+'s' : unavailable ? (isSuper ? Math.floor(f.superMeter)+'%' : 'Charging') : 'Ready';
    setText(status, availability);
    if(isSuper)setText(touchButton.lastElementChild,availability);
    else setText(touchButton.firstElementChild, unavailable ? availability : touchLabels[move.key]);
  });
}
function frame(now){
  const delta=lastTime?Math.min((now-lastTime)/1000,.12):0;lastTime=now;
  const guest=onlineGame() && localSide===1;
  if(guest){
    const stalled=!overlay && now-snapshotAt>2000;
    if(stalled!==waitingForHost){
      waitingForHost=stalled;input.reset();
      if(stalled)net.discardInput();
    }
  }
  const playableTouch = screen === 'fight' && overlay !== 'result' && mode !== 'watch' && input.device.type === 'touch';
  touchControls.setState(playableTouch, Boolean(overlay || roomUI?.modalOpen || $('manual').open));
  const controls=input.poll();
  if(guest){
    net.sendInput(waitingForHost||overlay||roomUI.modalOpen||$('manual').open?{}:controls);
    if(!overlay && (latestSnapshot||waitingForHost)){
      if(latestSnapshot){
        const presentation=guestView.sample(now);
        match=presentation.frame;
        handleEvents(presentation.events);
      }
      draw();
    }
  }else if(screen==='fight'&&!paused&&!overlay&&match){
    for(const [k,v] of Object.entries(controls))if(v)pending[k]=true;
    accumulator+=delta;
    while(accumulator>=1/60&&!overlay){
      accumulator-=1/60;const liveInput={...controls,...pending};pending={};
      const lv=$('level').value;
      if(onlineGame()){
        stepMatch(match,roomUI.modalOpen||$('manual').open?{}:liveInput,net.getRemoteInput());
        net.sendSnapshot(networkState(match),match.events);
      }else if(mode==='training')stepMatch(match,liveInput,trainingInput($('dummyGuard').value,match));
      else stepMatch(match,mode==='watch'?cpuInput(match,0,lv):liveInput,cpuInput(match,1,lv));
      shake*=.8;introFight=Math.max(0,introFight-1);handleEvents();
    }
    draw();
  }
  requestAnimationFrame(frame);
}
// Each card warms its own atlas and paints as soon as that fighter is ready.
fillFighterCards($('cardlist'), ROSTER, 122, 135, (_, index) => {
  cursor = index; playCue('move'); paintSelect();
});
$('home').onclick=()=>{if(screen==='room'){roomUI.leave();return;}if(onlineGame()){roomUI.openRoomControls();return;}if(screen==='fight'&&!overlay){pause();return;}title();};
$('play').onclick=()=>select('play');$('watch').onclick=()=>select('watch');
$('training').onclick=()=>select('training');
function showHitboxes(){return $('showCollision').getAttribute('aria-pressed')==='true';}
function toggleHitboxes(){
  $('showCollision').setAttribute('aria-pressed',String(!showHitboxes()));
  focusGame(); draw();
}
function resetTraining(){
  if(mode!=='training' || screen!=='fight')return;
  clearDialogue();beginFight(activeVenue);
}
$('resetPosition').onclick=resetTraining;
$('showCollision').onclick=toggleHitboxes;
function setTrainingDummy(){match.practiceStart=match.tick;resetInput();focusGame();}
$('dummyGuard').onchange=setTrainingDummy;
$('selBack').onclick=backSelect;$('pick').onclick=choose;
$('pause').onclick=()=>overlay==='pause'?resume():pause();
$('guide').onclick=()=>openGuide();$('fightGuide').onclick=openMoveList;$('closeGuide').onclick=closeGuide;$('manualDone').onclick=closeGuide;
$('level').onchange=()=>{chosenLevel=$('level').value;focusGame();playCue('move');};
fillVenueChoices($('venueSelect'), VENUES[0].id);
$('venueSelect').onchange=()=>{paintVenueChoice();focusGame();playCue('move');};
function updateMute() {
  const enabled = sound.ready && !sound.muted;
  setText($('audio'), enabled ? 'Sound on' : sound.muted ? 'Sound off' : 'Enable sound');
  $('audio').setAttribute('aria-pressed', String(enabled));
}
$('audio').onclick = () => {
  const enable = sound.muted || !sound.ready;
  clearDialogue();
  sound.setMuted(!enable);
  if (enable) unlock();
  updateMute();
};
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{}};
if(!document.documentElement.requestFullscreen)$('full').hidden=true;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && screen==='fight'){
    clearDialogue();
    if(mode==='play' || mode==='training')pause();
  }
  lastTime=0;
});
document.addEventListener('pointerdown', event => {
  if (!event.target.closest?.('#audio')) unlock();
}, {once:true});
window.dataFighter=Object.freeze({snapshot:()=>structuredClone({screen,paused,mode,overlay,venue:screen==='fight'?activeVenue:null,online:net?.room?{side:net.side,transport:net.transport,phase:net.room.phase,code:net.room.code}:null,device:input.device,selection:{p1:ROSTER[p1].id,p2:ROSTER[p2].id,hover:ROSTER[cursor].id,choosing,level:$('level').value},match:match?{fighters:match.fighters,phase:match.phase,round:match.round,timer:match.timer,tick:match.tick,visualTick:match.visualTick??match.tick,stageLevel:match.stageLevel,roofTick:match.roofTick,roofLandTick:match.roofLandTick,roofSide:match.roofSide,roofX:match.roofX,events:match.events,projectiles:match.projectiles,effects:match.effects,wins:match.wins,roundResults:match.roundResults,roundWinner:match.roundWinner,winner:match.winner}:null})});
$('onlinePlay').onclick=()=>openOnline();
preloadStage();title();updateMute();requestAnimationFrame(frame);
for (const button of document.querySelectorAll('button[data-startup]')) button.disabled = false;
$('titleScreen').removeAttribute('aria-busy');
const invitation=new URLSearchParams(location.search);
if(!localFile&&(invitation.has('room')||invitation.has('online')))openOnline(invitation.get('room'));

function enterLobby(){
  match = null;
  if(screen!=='room')changeScreen('room');
  mode='online';
  sound.setScene('menu');
}
async function openOnline(code){
  if(localFile){$('localRoomHint').hidden=false;return;}
  unlock();
  const requested = navigation;
  if(!roomLoading){
    roomLoading=Promise.all([import('./net.mjs'),import('./room-ui.mjs')]).then(([network,ui])=>{
      net=network.createOnlineClient({
        onRoom:r=>{roomUI.updateRoom(r);updateRematch?.(r);},
        onStart:startOnline,
        onSnapshot:receiveGuest,
        onInputReset:()=>input.reset(),
        onStatus:message=>roomUI.updateStatus(message),
        onClose:reason=>roomUI.disconnected(reason)
      });
      roomUI=ui.mountRoomUI({parent:$('roomScreen'),fightControls:$('onlineTools'),client:net,
        playCue,previewKeys:helperKeys,onExit:title,onEnterLobby:enterLobby,onResetInput:resetInput});
    }).catch(e=>{roomLoading=null;throw e;});
  }
  try{await roomLoading;if(requested===navigation)roomUI.open(code);}
  catch{if(requested===navigation)setText($('hint'),'Online rooms are unavailable. Try again.');}
}
async function startOnline({matchId, seed, fighters, side, venue}){
  const code=net.room.code;
  if(screen==='fight'){roomUI.setInMatch(false);enterLobby();}
  try {
    await preloadFighters(fighters);
  } catch {
    if(net.room?.matchId!==matchId)return;
    try { await net.returnToRoom(matchId); }
    catch { if(net.room?.matchId===matchId)roomUI.setError('Fighter art could not load. Choose Change fighter to retry.'); return; }
    if(net.room?.code===code && !net.room.matchId)roomUI.setError('Fighter art could not load. Choose Ready to fight to retry.');
    return;
  }
  const firstSnapshot=await net.fightersReady(matchId);
  if(net.room?.matchId!==matchId)return;
  mode = 'online'; localSide = side;
  [p1, p2] = fighters.map(id => ROSTER.indexOf(fighterById.get(id)));
  latestSnapshot = null; snapshotAt = performance.now();
  guestView=createGuestView();flightHistory.length=0;
  beginFight(venue, seed);
  if(firstSnapshot)receiveGuest(firstSnapshot.frame,firstSnapshot.events);
}
const pickFields=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,obj[k]]));
const fighterFields=['id','side','x','y','vx','vy','low','facing','hp','maxHp','meter','superMeter','reel','pose','stun','blockStun','combo','tour','tourDir','slow','booked','sandboxed','cooldowns'];
const projectileFields=['id','owner','key','kind','x','y','dir','returned','index'];
const effectFields=['id','type','x','y','owner','kind','key','ttl','life','dir','index'];
function networkState(m){
  const frame={
    ...pickFields(m,['phase','round','tick','phaseTimer','timer','stageLevel','roofTick','roofLandTick','roofSide','roofX','wins','winner','roundWinner','overtime']),
    ...(m.phase==='matchOver' ? {roundResults:m.roundResults} : {}),
    fighters:m.fighters.map(f=>({...pickFields(f,fighterFields),softLaunch:!!f.flight?.ordinary&&!f.flight.caught,action:f.action?{...pickFields(f.action,['key','kind','frame','duration','markX','hit','connected']),start:f.action.spec.start}:null})),
    projectiles:m.projectiles.map(p=>pickFields(p,projectileFields)),
    effects:m.effects.map(e=>pickFields(e,effectFields))
  };
  recordFlight(flightHistory,frame,m.events);
  if(flightHistory.length)frame.motion=flightHistory;
  return frame;
}
const clampNum=(n,lo,hi,def=lo)=>Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):def;
const onlinePhases=['intro','fight','roundOver','matchOver'];
const statuses=['stun','blockStun','combo','tour','slow','booked','sandboxed'];
function receiveGuest(frame,events=[]){
  if(!onlineGame()||localSide!==1||!frame||!Number.isSafeInteger(frame.tick)||frame.tick<0||!Array.isArray(frame.fighters)||frame.fighters.length!==2||!onlinePhases.includes(frame.phase)||
    !Array.isArray(frame.wins)||frame.wins.length!==2 || (frame.phase==='matchOver'&&frame.winner!==0&&frame.winner!==1) ||
    frame.fighters.some((f,i)=>f?.id!==ROSTER[i?p2:p1].id||!Number.isFinite(f.x)||!Number.isFinite(f.y)))return;
  if(latestSnapshot && frame.tick<=latestSnapshot.tick)return;
  frame.stageLevel=frame.stageLevel===1?1:0;
  frame.roofTick=frame.stageLevel && Number.isSafeInteger(frame.roofTick) && frame.roofTick>=0 && frame.roofTick<=frame.tick?frame.roofTick:null;
  frame.roofLandTick=frame.roofTick!==null && Number.isSafeInteger(frame.roofLandTick) && frame.roofLandTick>=frame.roofTick && frame.roofLandTick<=frame.tick?frame.roofLandTick:null;
  frame.roofSide=frame.roofSide===0||frame.roofSide===1?frame.roofSide:null;
  frame.roofX=Number.isFinite(frame.roofX)?clampNum(frame.roofX,0,WORLD.width):null;
  if(frame.phase==='matchOver') {
    frame.roundResults=(Array.isArray(frame.roundResults)?frame.roundResults:[]).slice(0,3).filter(r=>
      (r?.winner===0 || r?.winner===1) && ['ko','time'].includes(r.finish) &&
      Array.isArray(r.hp) && r.hp.length===2 && r.hp.every(h=>Number.isInteger(h)&&h>=0&&h<=100) &&
      (r.move==null || (typeof r.move==='string'&&r.move.length<=90)));
  }
  const now=performance.now();snapshotAt=now;
  frame.fighters=frame.fighters.map((f,i)=>{
    const clean={id:f.id,name:fighterById.get(f.id).name,side:i,x:clampNum(f.x,0,WORLD.width),y:clampNum(f.y,WORLD.ceiling,WORLD.floor),facing:f.facing===-1?-1:1,
      tourDir:f.tourDir===1||f.tourDir===-1?f.tourDir:0,
      pose:typeof f.pose==='string'?f.pose:'idle',softLaunch:f.softLaunch===true,low:!!f.low,vx:clampNum(f.vx,-32,32,0),vy:clampNum(f.vy,-maxFlightSpeedY,maxFlightSpeedY,0),hp:clampNum(f.hp,0,100),maxHp:100,meter:clampNum(f.meter,0,100),
      superMeter:clampNum(f.superMeter,0,100),reel:Math.floor(clampNum(f.reel,0,22)),
      cooldowns:Object.fromEntries(['s1','s2','s3','taunt'].map(k=>[k,clampNum(f.cooldowns?.[k],0,300)])),
      action:f.action&&typeof f.action.key==='string'?{
        key:f.action.key,kind:f.action.kind,hit:f.action.hit===true,connected:f.action.connected===true,
        frame:clampNum(f.action.frame,0,200),duration:clampNum(f.action.duration,1,200),
        markX:Number.isFinite(f.action.markX)?clampNum(f.action.markX,0,WORLD.width):undefined,
        start:Number.isFinite(f.action.start)?clampNum(f.action.start,0,200):undefined
      }:null};
    for(const k of statuses)clean[k]=clampNum(f[k],0,1000);
    return clean;
  });
  const validArt=e=>e&&(e.owner===0||e.owner===1)&&Number.isFinite(e.x)&&Number.isFinite(e.y);
  frame.projectiles=(Array.isArray(frame.projectiles)?frame.projectiles:[]).slice(0,32).filter(validArt);
  frame.effects=(Array.isArray(frame.effects)?frame.effects:[]).slice(0,64).filter(e=>validArt(e)&&Number.isFinite(e.life)&&e.life>0);
  const elapsed=latestSnapshot?frame.tick-latestSnapshot.tick:1;
  guestView.receive(frame,events.filter(Boolean),now);
  latestSnapshot=frame;
  const shown=match;
  match=frame;shake*=.8;introFight=Math.max(0,introFight-elapsed);
  handleEvents(events.filter(e => {
    if (!e) return false;
    // Relay batches can arrive after the entire intro. The fight-start cue wins then.
    if (e.type==='suddenDeath') return frame.phase==='intro' && frame.overtime;
    if (['roundStart','roundEnd','matchEnd'].includes(e.type)) return true;
    if (e.side !== 0 && e.side !== 1) return false;
    return (contactTypes.has(e.type) && e.tick==null) || ['hit','block','release','intercept','taunt'].includes(e.type) || (e.type === 'attack' && typeof e.key === 'string');
  }));
  if(frame.phase==='matchOver'){
    if(!overlay)showOverlay('result');
    draw();
  }else if(shown)match=shown;
}
