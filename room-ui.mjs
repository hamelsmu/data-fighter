import { ROSTER, fighterById } from './roster.mjs';
import { drawPortrait } from './fighters.mjs';
import { fillFighterCards, markFighterCards, paintPortrait, fillVenueChoices } from './fighter-picker.mjs';
import {showMovePreviews} from './move-preview.mjs';
import {VENUES, paintVenuePreview} from './venues.mjs';

/** Lobby and in-match room controls. The network client owns membership and authentication. */
export function mountRoomUI({
  parent, fightControls, client, previewKeys,
  onExit = () => {}, onEnterLobby = () => {}, onResetInput = () => {}, playCue = () => {}
}) {
  let access = null, checkingAccess = false;
  let room = null, selected = ROSTER[0].id, tab = 'create', inMatch = false;
  let busy = false, leaving = false, openKickTarget = null, copiedTimer = 0;
  let active = false, operation = 0;
  const host = document.createElement('div');
  parent.classList.add('roomScreen');
  parent.append(host);
  host.innerHTML = `
    <div class="room-heading">
      <div><div class="eyebrow"><i></i> Online multiplayer</div><h1 id="df-room-title">Play a friend</h1></div>
      <button type="button" id="df-room-back" class="textbtn">← Main menu</button>
    </div>
    <div id="df-room-gate" class="room-gate">
      <div class="room-formbox">
        <div class="room-tabs" role="group" aria-label="Room access">
          <button type="button" id="df-room-mode-create" aria-pressed="true">Create a room</button>
          <button type="button" id="df-room-mode-join" aria-pressed="false">Join a room</button>
        </div>
        <p id="df-room-help" class="room-help"></p>
        <form id="df-room-form" autocomplete="off">
          <label for="df-room-code" id="df-room-code-label" hidden>Room code
            <input id="df-room-code" type="text" maxlength="10" placeholder="Room code" autocomplete="off" autocapitalize="characters" spellcheck="false">
          </label>
          <label for="df-room-name">Your name <small>Optional</small>
            <input id="df-room-name" type="text" maxlength="24" placeholder="Player name" autocomplete="off" spellcheck="false">
          </label>
          <label id="df-room-password-label" for="df-room-password">Game password
            <input id="df-room-password" type="password" required autocomplete="off" maxlength="256">
          </label>
          <button id="df-room-admin-toggle" type="button" class="room-admin-toggle" aria-expanded="false">Admin access</button>
          <label for="df-room-admin-password" id="df-room-admin-label" hidden>Admin password
            <input id="df-room-admin-password" type="password" autocomplete="off" maxlength="256">
          </label>
          <button id="df-room-submit" type="submit" class="primary">Create room</button>
        </form>
      </div>
      <div class="room-promo" aria-hidden="true"><div class="room-promo-ring"></div><canvas width="580" height="310"></canvas></div>
    </div>
    <p id="df-room-status" role="status"></p><p id="df-room-error" role="alert" hidden></p>
    <div id="df-room-lobby" hidden>
      <div class="room-invite">
        <div><span class="smalltitle">Room code</span><strong id="df-room-current-code"></strong></div>
        <button class="secondary" id="df-room-invite" type="button">Copy invite link</button>
        <label class="room-copy-fallback" hidden>Invite link <input type="text" id="df-room-share-url" readonly></label>
      </div>
      <div id="df-room-seats" class="room-seats" aria-label="Room players"></div>
      <div class="room-pickline"><h2>Choose your fighter</h2><span id="df-room-self-name"></span></div>
      <div class="cardlist room-roster" id="df-room-fighters" role="group" aria-label="Your fighters"></div>
      <div class="room-lobby-actions">
        <button id="df-room-ready" type="button" class="primary">Ready to fight</button>
        <button id="df-room-kick" type="button" class="textbtn room-danger" hidden>Kick opponent</button>
        <button id="df-room-leave" type="button" class="textbtn">Leave room</button>
      </div>
      <div class="venueChoose room-venue">
        <img id="df-room-venue-thumb" alt="" hidden>
        <div>
          <label for="df-room-venue" id="df-room-venue-label">Fight venue</label>
          <select id="df-room-venue" aria-label="Fight venue" aria-describedby="df-room-venue-place"></select>
          <span id="df-room-venue-readout" hidden aria-live="polite"></span>
          <small id="df-room-venue-place"></small>
        </div>
      </div>
      <div class="movebox"><div class="moveHead"><h2 class="smalltitle">Signature moves</h2><span>Choose a move to replay</span></div><div id="df-room-kit" class="moveGallery" role="group" aria-label="Signature moves"></div></div>
    </div>`;
  const byId = id => host.querySelector('#df-room-' + id);
  const fightBar = document.createElement('div');fightBar.className='room-fight-tools';fightBar.hidden=true;
  fightBar.innerHTML='<button id="df-fight-kick" type="button" hidden>Kick opponent</button><button id="df-fight-leave" type="button">Leave room</button>';
  fightControls?.append(fightBar);
  const dialog=document.createElement('dialog');dialog.className='room-dialog';
  dialog.setAttribute('aria-labelledby','df-room-dialog-title');
  dialog.setAttribute('aria-describedby','df-room-dialog-copy');
  dialog.innerHTML='<div class="manualHead"><div><div class="eyebrow"><i></i> Online multiplayer</div><h2 id="df-room-dialog-title"></h2></div><button class="room-dialog-close" type="button" aria-label="Close room controls">×</button></div><p id="df-room-dialog-copy" class="room-dialog-copy"></p><div class="room-dialog-actions"></div>';
  document.body.append(dialog);
  const $fight = id => fightBar.querySelector('#df-fight-' + id);
  const gate=byId('gate'),lobby=byId('lobby'),form=byId('form');
  const codeField=byId('code'),nameField=byId('name'),passField=byId('password'),adminField=byId('admin-password');
  const keys=byId('fighters');
  const venueField=byId('venue'),venueReadout=byId('venue-readout');
  const venueThumb=byId('venue-thumb'),venuePlace=byId('venue-place');
  fillVenueChoices(venueField, 'auto');
  host.style.setProperty('--room-venue-image',`url("${VENUES[0].url}")`);
  function setError(message=''){
    byId('error').textContent=message;byId('error').hidden=!message;
  }
  function setStatus(message=''){byId('status').textContent=message;}
  function updateRoomAddress(code) {
    const url = new URL(window.location.href);
    if (code) url.searchParams.set('room', code);
    else url.searchParams.delete('room');
    url.searchParams.delete('online');
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }
  function clearSecrets() {passField.value='';adminField.value='';}
  function toggleAdmin(enabled) {
    byId('admin-toggle').setAttribute('aria-expanded',String(enabled));
    byId('admin-label').hidden=!enabled;
    if(!enabled)adminField.value='';
  }
  function updateEntryControls(){
    const signed=Boolean(access?.authenticated);
    const needsPassword = !checkingAccess && !signed;
    byId('password-label').hidden = !needsPassword;
    passField.required = needsPassword;
    if(signed)passField.value='';
    byId('admin-toggle').hidden=checkingAccess || Boolean(access?.admin);
    if(access?.admin)toggleAdmin(false);
    const submit = byId('submit');
    submit.disabled = busy || checkingAccess;
    submit.textContent = checkingAccess ? 'Checking game access…' : tab === 'join' ? 'Join room' : 'Create room';
  }
  async function detectSession(){
    if (access || checkingAccess) return;
    checkingAccess = true;
    updateEntryControls();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch('/api/access', {
        credentials:'same-origin', cache:'no-store', signal:controller.signal
      });
      if (response.ok) {
        const value = await response.json();
        if (typeof value?.authenticated === 'boolean') access = value;
      }
    } catch {
      // The room API also accepts the game password directly.
    } finally {
      clearTimeout(timeout);
      checkingAccess = false;
      updateEntryControls();
    }
  }
  function gateTab(next) {
    tab=next;codeField.required=tab==='join';
    byId('mode-create').setAttribute('aria-pressed',String(tab==='create'));
    byId('mode-join').setAttribute('aria-pressed',String(tab==='join'));
    byId('code-label').hidden=tab!=='join';
    updateEntryControls();
    byId('help').textContent=tab==='join'?'Enter the room code from your opponent.':'Each room holds two fighters. Send your opponent the invite link.';
    setError();setStatus();
  }
  function entry(code='') {
    room=null;selected=ROSTER[0].id;
    clearTimeout(copiedTimer);
    byId('invite').textContent='Copy invite link';
    byId('share-url').value='';
    byId('share-url').closest('label').hidden=true;
    lobby.hidden=true;gate.hidden=false;byId('back').hidden=false;byId('title').textContent='Play a friend';
    clearSecrets();toggleAdmin(false);codeField.value=String(code||'').toUpperCase();
    gateTab(code?'join':'create');
    setBusy(false);
  }
  function open(code=''){
    active=true;onEnterLobby();
    if(room){renderRoom();return;}
    entry(code);void detectSession();
  }
  function setBusy(value){
    busy=value;updateEntryControls();
    for(const id of ['mode-create','mode-join','ready','kick','admin-toggle','back'])byId(id).disabled=value;
    if(room)drawPick();
  }
  function oppose(r){return r?.players?.[1-r.side];}
  function updateFightTools(){
    fightBar.hidden=!inMatch||!room;
    $fight('kick').hidden=!room?.admin||!oppose(room);
  }
  function setInMatch(value){
    inMatch=Boolean(value);updateFightTools();
  }
  function isReady(){return Boolean(room?.players?.[room.side]?.ready);}
  function drawPick(){
    const f=fighterById.get(selected)||ROSTER[0],ready=isReady();
    const hostSeat=room?.side===0;
    venueField.value=room?.venue||'auto';
    venueField.hidden=!hostSeat;
    venueField.disabled=busy||!hostSeat||ready||room.phase!=='lobby';
    venueReadout.hidden=hostSeat;
    venueReadout.textContent=venueField.selectedOptions[0]?.textContent||'Random conference';
    paintVenuePreview(venueThumb,venuePlace,venueField.value);
    markFighterCards(keys, f.id, () => ready || busy);
    byId('self-name').textContent=f.name;
    showMovePreviews(byId('kit'),f,previewKeys());
    byId('ready').textContent=ready?'Change fighter':'Ready to fight';
    byId('ready').className=ready?'secondary':'primary';
  }
  function seat(member,i){
    const el=document.createElement('div');el.className='room-seat'+(member?'':' room-seat-empty');
    const portraitBox=document.createElement('div');portraitBox.className='room-seat-image';
    const f=member&&fighterById.get(member.fighter);
    if(f){portraitBox.style.setProperty('--seat-color',f.color);const c=document.createElement('canvas');c.width=110;c.height=110;paintPortrait(c,f.id);portraitBox.append(c);}
    else {portraitBox.textContent=member?'?':'+';}
    const words=document.createElement('div'),tag=document.createElement('div'),name=document.createElement('strong'),hero=document.createElement('div');
    tag.className='room-tag';tag.textContent='P'+(i+1)+(member&&room.side===i?' · You':'')+(member?.admin?' · Admin':'');
    name.textContent=member?.name||(!member?'Open seat':'Player '+(i+1));
    hero.className='room-seat-hero';hero.textContent=member?(member.ready?(f?.name||'Fighter selected'):'Picking a fighter'):'Waiting for a player';
    const ready=document.createElement('span');ready.className='room-ready-light';ready.textContent=member?.ready?'Ready':'';ready.hidden=!member?.ready;
    words.append(tag,name,hero,ready);el.append(portraitBox,words);return el;
  }
  function renderRoom(){
    if(!room)return;
    gate.hidden=true;lobby.hidden=false;byId('back').hidden=true;byId('title').textContent='Match room';
    byId('current-code').textContent=room.code;
    const slots=byId('seats');slots.replaceChildren(...room.players.map(seat));
    const player=room.players[room.side];
    if(player?.ready && fighterById.has(player.fighter))selected=player.fighter;
    byId('kick').hidden=!room.admin||!oppose(room);
    drawPick();
    if(!busy){
      const peer=oppose(room);
      const message=room.phase==='playing'?'Loading fighters for both players…':!peer?'Waiting for your opponent.':isReady()?'Ready. Waiting for your opponent.':peer.ready?'Your opponent is ready. Press Ready to fight to start.':'Both players must be ready to start.';
      setStatus(message);
    }
    updateFightTools();
  }
  function updateRoom(next) {
    if(!next)return;
    const wasPlaying=room?.phase==='playing'||inMatch;
    const previous=room;
    room=next;active=true;
    if(!previous){
      selected=fighterById.has(room.players?.[room.side]?.fighter)?room.players[room.side].fighter:ROSTER[room.side%ROSTER.length].id;
      clearSecrets();
      updateRoomAddress(room.code);
    }
    const lostKickTarget=openKickTarget && openKickTarget!==room.peerId;
    if(lostKickTarget)closeModal();
    if(wasPlaying && room.phase==='lobby'){closeModal();setInMatch(false);onEnterLobby();}
    renderRoom();
    if(lostKickTarget)byId('invite').focus();
  }
  function updateStatus(text){
    if(active && !room && !busy)setStatus(text);
    if(inMatch)$fight('leave').title=text||'';
  }
  function disconnected(reason='Connection ended.'){
    if(leaving||!active)return;
    operation++;closeModal();setInMatch(false);onEnterLobby();
    const lastCode=room?.code||codeField.value;entry(lastCode);setError(reason||'Connection ended.');
  }
  function exit(){
    active=false;operation++;closeModal();setInMatch(false);clearSecrets();
    updateRoomAddress(null);
    room=null;onExit();
  }
  async function leave(){
    if(leaving)return;
    if(!room){if(!busy)exit();return;}
    leaving=true;
    try{await client.leave();exit();}
    catch(err){setError(err.message||'Could not leave the room. Try again.');}
    finally{leaving=false;}
  }
  async function run(action,message) {
    if(busy)return;
    const token=++operation;setError();setBusy(true);setStatus(message);
    try{await action();}
    catch(err){if(token===operation){setStatus();setError(err.message||'Could not reach the room. Try again.');}}
    finally{
      if(token===operation){setBusy(false);if(room)renderRoom();else if(!byId('error').textContent)setStatus();}
    }
  }
  form.addEventListener('submit',ev=>{
    ev.preventDefault();if(checkingAccess || !form.reportValidity())return;
    const code=codeField.value.trim().toUpperCase();
    if(tab==='join'&&!code){codeField.focus();return;}
    const data={name:nameField.value.trim() || (tab==='create'?'Player 1':'Player 2'),password:passField.value,adminPassword:byId('admin-label').hidden?undefined:adminField.value,fighter:tab==='create'?ROSTER[0].id:ROSTER[1].id};
    run(()=>tab==='join'?client.join({...data,code}):client.create(data),tab==='join'?'Joining room…':'Creating room…');
  });
  function closeModal(){
    if(dialog.open){
      if(inMatch)onResetInput();
      dialog.close();
    }
    openKickTarget=null;
  }
  function modal(title,copy,actions){
    const h=dialog.querySelector('h2');h.textContent=title;
    dialog.querySelector('.room-dialog-copy').textContent=copy;
    const buttons=dialog.querySelector('.room-dialog-actions');buttons.replaceChildren();
    for(const [text,fn,primary,id] of actions){const b=document.createElement('button');b.type='button';b.textContent=text;b.className=primary?'primary':'secondary';if(id)b.id=id;b.onclick=fn;buttons.append(b);}
    if(!dialog.open){
      if(inMatch)onResetInput();
      dialog.showModal();
    }
    buttons.querySelector('button')?.focus();
  }
  function confirmKick(){
    if(!room||!room?.admin||!oppose(room))return;
    openKickTarget=room.peerId;
    const name=oppose(room).name||'the other player';
    modal('Kick opponent?',name+' will be removed from this room.',[
      ['Cancel',closeModal,false],
      ['Kick opponent',()=>{const target=openKickTarget;closeModal();if(room?.peerId!==target)return;run(()=>client.kick(target),'Removing opponent…');},true,'df-confirm-kick']
    ]);
  }
  function openRoomControls(){
    if(!room)return;
    openKickTarget=null;
    const actions=[['Back to match',closeModal,true],['Leave room',()=>{closeModal();leave();},false]];
    if(room?.admin&&oppose(room))actions.push(['Kick opponent',confirmKick,false]);
    modal('Room controls','Room '+room.code+' · The online match continues while these controls are open.',actions);
  }
  dialog.querySelector('.room-dialog-close').onclick=closeModal;
  dialog.addEventListener('cancel',event=>{event.preventDefault();closeModal();});
  async function copyInvite(){
    if(!room)return;
    const url=new URL(window.location.href);url.search='';url.hash='';url.searchParams.set('room',room.code);
    try{await navigator.clipboard.writeText(url.href);byId('invite').textContent='Link copied';clearTimeout(copiedTimer);copiedTimer=setTimeout(()=>{byId('invite').textContent='Copy invite link';},1800);}
    catch{const f=byId('share-url');f.value=url.href;f.closest('label').hidden=false;f.focus();f.select();}
  }
  function command(cmd,meta={}) {
    if(!dialog.open&&(!active||inMatch))return false;
    const area=dialog.open?dialog:parent;
    const focus=document.activeElement;
    const edit=focus?.matches('input:not([readonly]),textarea,select')&&area.contains(focus);
    if(edit && meta.type!=='gamepad')return false;
    if(cmd==='back'||cmd==='pause'){
      if(dialog.open)closeModal();else if(room)leave();else if(!busy)exit();return true;
    }
    if(!['left','right','up','down','confirm'].includes(cmd))return false;
    const targets=[...area.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)')].filter(n=>n.getClientRects().length);
    if(!targets.length)return true;
    if(focus===venueField && meta.type==='gamepad'){
      if(cmd==='left'||cmd==='right'){
        const count=venueField.options.length;
        venueField.selectedIndex=(venueField.selectedIndex+(cmd==='left'?-1:1)+count)%count;
        venueField.dispatchEvent(new Event('change'));
        return true;
      }
      if(cmd==='confirm'){byId('ready').focus();return true;}
    }
    if(cmd==='confirm'){
      const chosen=targets.includes(focus)?focus:room?byId('ready'):byId('submit');
      if(chosen?.matches('input'))chosen.focus();else chosen?.click();return true;
    }
    if(!dialog.open && room && (cmd==='left'||cmd==='right') && keys.contains(focus) && !isReady()){
      const all=[...keys.children],n=all.indexOf(focus),next=all[(n+(cmd==='right'?1:all.length-1))%all.length];next.focus();next.click();return true;
    }
    const i=targets.indexOf(focus),step=(cmd==='right'||cmd==='down')?1:-1;
    targets[i<0?(step>0?0:targets.length-1):(i+step+targets.length)%targets.length].focus();return true;
  }
  byId('mode-create').onclick=()=>gateTab('create');byId('mode-join').onclick=()=>gateTab('join');
  byId('admin-toggle').onclick=()=>{toggleAdmin(byId('admin-label').hidden);if(!byId('admin-label').hidden)adminField.focus();};
  byId('back').onclick=exit;byId('leave').onclick=leave;$fight('leave').onclick=leave;
  byId('kick').onclick=confirmKick;$fight('kick').onclick=confirmKick;
  byId('invite').onclick=copyInvite;
  venueField.onchange=async()=>{
    if(busy||room?.side!==0||room.phase!=='lobby'||isReady())return;
    const next=venueField.value,restoreFocus=document.activeElement===venueField;
    await run(()=>client.setVenue(next),'Changing venue…');
    if(restoreFocus&&!venueField.disabled&&document.activeElement===document.body)venueField.focus({preventScroll:true});
  };
  byId('ready').onclick=()=>{if(room)run(()=>isReady()?client.unready():client.ready(selected),isReady()?'Changing fighter…':'Locking in fighter…');};
  const promo=host.querySelector('.room-promo canvas'),c=promo.getContext('2d');
  drawPortrait(c,ROSTER[0].id,10,70,260,310);
  drawPortrait(c,ROSTER[1].id,300,5,260,310,{facing:-1});
  fillFighterCards(keys, ROSTER, 112, 112, id => {
    selected=id;playCue('move');drawPick();
    const ready=byId('ready');
    if(matchMedia('(max-width:420px)').matches && ready.getBoundingClientRect().bottom>innerHeight-16){
      ready.scrollIntoView({block:'center'});
    }
  });
  entry();
  return {open,leave,command,updateRoom,updateStatus,setError,disconnected,setInMatch,openRoomControls,get modalOpen(){return dialog.open;}};
}
