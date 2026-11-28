import { test, expect, login, createJoinedRoom, configureClient, joinRoom } from './fixtures.mjs';
import { voiceClips } from '../voice-clips.mjs';

async function startMatch(host, guest, transport, guestFighter = 'chris', hostFighter = 'hamel') {
  const invite = await createJoinedRoom(host, guest, transport);
  await readyBoth(host, guest, transport, 'council', 'Data Council', guestFighter, hostFighter);
  return invite;
}

async function readyBoth(host, guest, transport, venue, venueName, guestFighter = 'chris', hostFighter = 'hamel') {
  await host.getByLabel('Fight venue').selectOption(venue);
  await expect(guest.locator('#df-room-venue-readout')).toHaveText(venueName);
  await expect(guest.getByLabel('Fight venue')).toBeHidden();

  await host.locator(`#df-room-fighters button[data-fighter="${hostFighter}"]`).click();
  await guest.locator(`#df-room-fighters button[data-fighter="${guestFighter}"]`).click();
  await host.getByRole('button', { name: 'Ready to fight' }).click();
  await expect(host.getByLabel('Fight venue')).toBeDisabled();
  await guest.getByRole('button', { name: 'Ready to fight' }).click();
  for (const [side, p] of [host, guest].entries()) {
    await p.waitForFunction(expected => {
      const state = window.dataFighter.snapshot();
      return state.match?.phase === 'fight' && state.online?.transport === expected;
    }, transport, { timeout: 15_000 });
    const state = await p.evaluate(() => window.dataFighter.snapshot());
    expect(state.online.side).toBe(side);
    expect(state.venue).toBe(venue);
    expect(state.match.fighters.map(f => f.id)).toEqual([hostFighter, guestFighter]);
    await expect(p.locator('.liveStrip')).toContainText(venueName, { ignoreCase: true });
  }
}

async function verifyRemoteAttack(host, guest) {
  const initial = await host.evaluate(() => window.dataFighter.snapshot().match.fighters);
  const moved = x => window.dataFighter.snapshot().match.fighters[1].x < x - 35;
  await guest.keyboard.down('a');
  try {
    await host.waitForFunction(moved, initial[1].x);
  } finally {
    await guest.keyboard.up('a');
  }
  await guest.waitForFunction(moved, initial[1].x);

  // Observe the guest's shot on the authoritative host before it reaches the opponent.
  const projectile = host.waitForFunction(() =>
    window.dataFighter.snapshot().match.projectiles.some(p => p.owner === 1 && p.kind === 'card'),
  );
  await guest.keyboard.down('u');
  try {
    await projectile;
  } finally {
    await guest.keyboard.up('u');
  }
  const hp = p => p.evaluate(() => window.dataFighter.snapshot().match.fighters[0].hp);
  await expect.poll(() => hp(host)).toBeLessThan(initial[0].hp);
  const damaged = await hp(host);
  await expect.poll(() => hp(guest)).toBe(damaged);
  const earned=await host.locator('#hud1 [role="meter"]').getAttribute('aria-valuenow');
  expect(Number(earned)).toBeGreaterThan(0);
  await expect(guest.locator('#hud1 [role="meter"]')).toHaveAttribute('aria-valuenow',earned);
}

async function verifySoloAfterLeaving(page) {
  await page.getByRole('button', { name: /Play vs CPU/ }).click();
  const roster = page.getByRole('group', { name: 'Fighters' });
  await roster.getByRole('button', { name: 'Shreya Shankar' }).click();
  await page.getByRole('button', { name: /Choose fighter/ }).click();
  await roster.getByRole('button', { name: /Hugo Bowne/ }).click();
  await page.getByLabel('CPU level').selectOption('hard');
  await page.getByRole('button', { name: /Start fight/ }).click();

  async function expectFreshFight() {
    const state = await page.evaluate(() => window.dataFighter.snapshot());
    expect(state.mode).toBe('play');
    expect(state.online).toBeNull();
    expect(state.match.round).toBe(1);
    expect(state.match.wins).toEqual([0, 0]);
    expect(state.match.fighters.map(f => [f.id, f.hp])).toEqual([['shreya', 100], ['hugo', 100]]);
    await expect(page.locator('.hudname')).toHaveText(['Shreya Shankar', /Hugo Bowne/]);
    await expect(page.locator('.fighterTag')).toHaveText(['Player 1', 'CPU']);
    const healthBars = page.locator('.hud .hp i');
    expect(await healthBars.evaluateAll(bars => bars.map(bar => bar.style.transform))).toEqual(['scaleX(1)', 'scaleX(1)']);
    await expect(page.locator('.hud .markers .on')).toHaveCount(0);
    await expect(page.locator('#hotbar')).toContainText('Quail Storm');
    await expect(page.getByRole('button', { name: /^Pause/ })).toBeVisible();
    await expect(page.locator('#onlineTools')).toBeHidden();
  }
  await expectFreshFight();

  // Let the CPU finish the normal match, without advancing the host's clock.
  const rematch = page.getByRole('button', { name: 'Rematch', exact: true });
  for (let i = 0; i < 1800; i++) {
    if (i % 5 === 0 && await rematch.isVisible()) break;
    await page.clock.fastForward(100);
  }
  await expect(rematch).toBeVisible();
  await rematch.click();
  await expectFreshFight();
  await page.clock.runFor(1650);

  // Sample the left fighter's torso in the actual canvas before and during the cast.
  const fighterPixels = () => page.locator('#battle').evaluate(canvas => {
    const { x, y } = window.dataFighter.snapshot().match.fighters[0];
    const { data } = canvas.getContext('2d').getImageData(Math.round(x) - 50, Math.round(y) - 230, 100, 150);
    return Array.from(data.filter((_, i) => i % 128 === 0));
  });
  const idle = await fighterPixels();
  await page.keyboard.press('o');
  await page.clock.runFor(180);
  await expect(page.locator('#moveNotice span').first()).toHaveText('Quail Storm');
  expect(await fighterPixels()).not.toEqual(idle);
}

test('a guest fights, leaves, rejoins, and is removed by the admin', async ({ page: host, guest }) => {
  await guest.clock.install();
  const invite = await startMatch(host, guest, 'webrtc');
  // A guarded flashcard does one point of chip damage. Both seats see who blocked.
  await host.keyboard.down('l');
  try {
    await host.waitForFunction(() => window.dataFighter.snapshot().match.fighters[0].guard);
    await guest.locator('#battle').tap();
    await guest.locator('[data-touch-action="s1"]').tap();
    await Promise.all([host, guest].map(page =>
      expect(page.locator('#moveNotice span').first()).toHaveText('Blocked')));
    expect(await host.evaluate(() => window.dataFighter.snapshot().match.fighters[0].hp)).toBe(99);
  } finally {
    await host.keyboard.up('l');
  }
  await guest.waitForFunction(() => !window.dataFighter.snapshot().match.fighters[1].cooldowns.s1);
  await verifyRemoteAttack(host, guest);
  await expect(guest.getByRole('button', { name: 'Kick opponent' })).toBeHidden();
  await host.getByRole('button', {name:'Move list'}).click();
  await expect(host.locator('#manual')).toBeVisible();
  await guest.getByRole('button', { name: 'Leave room' }).click();
  await expect(host.locator('#manual')).toBeHidden();
  await expect(guest.getByRole('button', { name: /Play online/ })).toBeVisible();
  await expect(host.locator('#df-room-seats')).toContainText('Open seat');

  await verifySoloAfterLeaving(guest);
  await guest.goto(invite);
  await joinRoom(guest);
  await expect(host.locator('#df-room-seats')).toContainText('Guest tester');
  await host.getByRole('button', { name: 'Kick opponent' }).click();
  await host.locator('#df-confirm-kick').click();
  await expect(guest.getByRole('alert')).toContainText(/removed/i);
  await expect(host.locator('#df-room-seats')).toContainText('Open seat');
  await guest.goto(invite);
  await joinRoom(guest);
  await expect(guest.getByRole('alert')).toContainText(/removed/i);
  await expect(guest.locator('#df-room-lobby')).toBeHidden();
});

test('four signed-in players can fight in separate rooms and move into a vacant seat', async ({ page: host, guest, browser }) => {
  const invite = await startMatch(host, guest, 'socket');
  // browser.newPage gives each additional player an independent cookie jar and tab storage.
  const secondHost = await browser.newPage();
  const secondGuest = await browser.newPage();
  const leave = p => p.getByRole('button', { name: 'Leave room', exact: true }).click();
  try {
    await configureClient(secondHost, 'socket', true);
    await configureClient(secondGuest, 'socket');
    await login(secondHost, 'player', invite);
    await joinRoom(secondHost, 'Third player');
    await expect(secondHost.getByRole('alert')).toContainText(/both seats are occupied.*try again.*create a room/i);
    await expect(secondHost.locator('#df-room-lobby')).toBeHidden();

    await secondHost.getByRole('button', { name: 'Create a room', exact: true }).click();
    await expect(secondHost.getByLabel('Game password', { exact: true })).toBeHidden();
    await secondHost.getByRole('button', { name: 'Create room', exact: true }).click();
    await secondHost.getByRole('button', { name: 'Copy invite link' }).click();
    const secondInvite = await secondHost.getByLabel('Invite link').inputValue();
    expect(new URL(secondInvite).searchParams.get('room')).not.toBe(new URL(invite).searchParams.get('room'));
    expect(new URL(secondHost.url()).searchParams.get('room')).toBe(new URL(secondInvite).searchParams.get('room'));

    await login(secondGuest, 'player', secondInvite);
    await joinRoom(secondGuest, 'Fourth player');
    await readyBoth(secondHost, secondGuest, 'socket', 'pydata', 'PyData Berlin', 'hugo', 'shreya');
    await verifyRemoteAttack(host, guest);
    for (const player of [secondHost, secondGuest]) {
      const state = await player.evaluate(() => window.dataFighter.snapshot());
      expect(state.match.fighters.map(f => [f.id, f.hp])).toEqual([['shreya', 100], ['hugo', 100]]);
    }

    await leave(guest);
    await expect(host.locator('#df-room-seats')).toContainText('Open seat');
    await expect(secondGuest.locator('#fightScreen')).toBeVisible();
    await leave(secondHost);
    await expect(secondGuest.getByLabel('Fight venue')).toBeEnabled();
    expect(new URL(secondHost.url()).searchParams.has('room')).toBe(false);
    await expect(secondGuest.locator('#df-room-seats')).toContainText('Open seat');

    await secondHost.goto(invite);
    await joinRoom(secondHost, 'Third player');
    await expect(host.locator('#df-room-seats')).toContainText('Third player');
    await expect(host.getByRole('button', { name: 'Kick opponent', exact: true })).toBeEnabled();
    await expect(secondGuest.locator('#df-room-seats')).not.toContainText('Third player');
    await leave(secondHost);
    await leave(host);
    await leave(secondGuest);
  } finally {
    await Promise.all([secondHost.close(), secondGuest.close()]);
  }
});

test('the kick dialog names its target and keeps keyboard focus in the room when the guest leaves', async ({page:host, guest}) => {
  const invite=await createJoinedRoom(host,guest,'relay');
  const kick=host.locator('#df-room-kick');
  const dialog=host.getByRole('dialog',{name:'Kick opponent?'});
  for(const method of ['Cancel','Escape']){
    await kick.click();
    await expect(dialog).toHaveAccessibleDescription('Guest tester will be removed from this room.');
    const cancel=dialog.getByRole('button',{name:'Cancel'});
    await expect(cancel).toBeFocused();
    if(method==='Cancel')await cancel.click();
    else await host.keyboard.press('Escape');
    await expect(kick).toBeFocused();
  }
  await kick.click();
  await dialog.getByRole('button',{name:'Kick opponent',exact:true}).focus();
  await guest.getByRole('button',{name:'Leave room',exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(host.getByRole('button',{name:'Copy invite link'})).toBeFocused();
  await guest.goto(invite);
  await joinRoom(guest,'Replacement guest');
  await expect(host.locator('#df-room-seats')).toContainText('Replacement guest');
  await expect(dialog).toBeHidden();
  await guest.getByRole('button',{name:'Leave room',exact:true}).click();
  await host.getByRole('button',{name:'Leave room',exact:true}).click();
});

test('a failed fighter image leaves both seats in the room and the round waits for a successful retry', async ({page:host, guest}) => {
  // An unrelated missing fighter must not prevent room entry or the selected fight.
  await host.route('**/cel-bryan.webp',route=>route.abort());
  let retry=false,release;
  const delayedImage=new Promise(resolve=>{release=resolve;});
  await guest.route('**/cel-hamel.webp',async route=>{
    if(!retry)return route.abort();
    await delayedImage;
    await route.continue();
  });
  const invite=await createJoinedRoom(host,guest,'relay');
  await guest.locator('#df-room-fighters [data-fighter="chris"]').click();
  const ready=page=>page.getByRole('button',{name:'Ready to fight'});
  await ready(host).click();
  await ready(guest).click();
  await expect(guest.getByRole('alert')).toContainText('Choose Ready to fight to retry');
  await expect(ready(host)).toBeEnabled();
  retry=true;
  await ready(host).click();
  await ready(guest).click();
  try {
    for(const page of [host,guest]){
      await expect(page.locator('#df-room-status')).toHaveText('Loading fighters for both players…');
      await expect(page.locator('#df-room-current-code')).toHaveText(new URL(invite).searchParams.get('room'));
      expect(await page.evaluate(()=>window.dataFighter.snapshot().match)).toBeNull();
    }
  } finally { release(); }
  for(const page of [host,guest])await page.waitForFunction(()=>window.dataFighter.snapshot().match?.phase==='fight');
  await verifyRemoteAttack(host,guest);
});

async function chargeGuestSuper(host, guest) {
  await guest.keyboard.down('l');
  await host.keyboard.down('d');
  try {
    const charge=host.locator('#hud1 [role="meter"]');
    while(Number(await charge.getAttribute('aria-valuenow'))<100){
      // A blocked jab pushes the guest back. Walk into reach before jabbing again.
      await host.waitForFunction(() => {
        const [attacker,defender]=window.dataFighter.snapshot().match.fighters;
        return !attacker.action && defender.guard && Math.abs(attacker.x-defender.x)<100;
      });
      const before=Number(await charge.getAttribute('aria-valuenow'));
      await host.keyboard.press('j');
      await expect.poll(async()=>Number(await charge.getAttribute('aria-valuenow'))).toBeGreaterThan(before);
    }
    await expect(guest.locator('#hud1 [role="meter"]')).toHaveAttribute('aria-valuenow','100');
  } finally {
    await guest.keyboard.up('l');
    await host.keyboard.up('d');
  }
}

test('a guest earns Hot Mic by guarding, then both seats see the reel and spent meter', async ({page:host, guest}) => {
  await startMatch(host, guest, 'socket', 'hugo');
  await chargeGuestSuper(host,guest);
  const reels=[host,guest].map(p=>p.waitForFunction(()=>window.dataFighter.snapshot().match.fighters[0].reel>0));
  await guest.keyboard.press('p');
  await Promise.all(reels);
  for(const seat of [host,guest]){
    await expect(seat.locator('#hud1 [role="meter"]')).toHaveAttribute('aria-valuenow','0');
    await expect.poll(()=>seat.evaluate(()=>window.dataFighter.snapshot().match.fighters[0].hp)).toBeLessThan(90);
  }
});

test('both seats draw Infinite Scale clones around the same mark and see the fourth hit launch', async ({page:host, guest}) => {
  await startMatch(host,guest,'socket','charles');
  await chargeGuestSuper(host,guest);
  for(const player of [host,guest]) await player.evaluate(()=>{
    const battle=document.querySelector('#battle').getContext('2d');
    const draw=battle.drawImage.bind(battle), positions=new Set();
    const result=window.scaleTrial={mark:null,clones:0,launched:false};
    battle.drawImage=function(image,...args) {
      // Each materializing clone is a fighter cel with a translucent lime rim.
      if(image instanceof HTMLCanvasElement && this.shadowColor==='#7fee64' && this.globalAlpha<1) {
        const {e,f}=this.getTransform();
        positions.add(Math.round(e/24)+','+Math.round(f/24));
      }
      draw(image,...args);
    };
    function sample() {
      const [target,charles]=window.dataFighter.snapshot().match.fighters;
      if(charles.action?.kind==='infiniteScale' && Number.isFinite(charles.action.markX)) {
        result.mark ??= charles.action.markX;
        result.clones=Math.max(result.clones,positions.size);
      }
      positions.clear();
      result.launched ||= charles.combo===4 && target.vy<0 && target.y<580;
      if(!result.launched)requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  await guest.keyboard.press('p');
  const marks=[];
  for(const player of [host,guest]) {
    await player.waitForFunction(()=>window.scaleTrial.launched);
    const {clones,mark}=await player.evaluate(()=>window.scaleTrial);
    expect(clones).toBeGreaterThanOrEqual(4);
    expect(mark).toEqual(expect.any(Number));
    marks.push(mark);
    await expect(player.locator('#hud1 [role="meter"]')).toHaveAttribute('aria-valuenow','0');
  }
  expect(marks[0]).toBe(marks[1]);
});

const promptCounters = [
  {fighter:'chris', move:'Data Science Flashcards', input:'u', kind:'card', hamelSide:0},
  {fighter:'hugo', move:'Podcast invite', input:'u', kind:'mic', status:'booked', hamelSide:1},
  {fighter:'bryan', move:'Every Street (low)', input:'u', kind:'routeLow', status:'tour', hamelSide:1},
  {fighter:'shreya', move:'Criteria Drift', input:'i', kind:'drift', status:'slow', hamelSide:1},
  {fighter:'charles', move:'Put It in a Sandbox', input:'u', kind:'sandbox', status:'sandboxed', hamelSide:0},
];

test('both players see the Python command and its result on separate projectiles', async ({page:host, guest}) => {
  await startMatch(host, guest, 'relay');
  for (const page of [host, guest]) {
    await page.evaluate(() => {
      window.pythonShots = new Set();
      const drawText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
        if (this.canvas.id === 'battle' && (text === '>>> win()' || text === 'True')) window.pythonShots.add(text);
        return drawText.call(this, text, ...args);
      };
    });
  }
  await guest.keyboard.press('o');
  for (const page of [host, guest]) {
    await expect.poll(() => page.evaluate(() => [...window.pythonShots])).toEqual(['>>> win()', 'True']);
  }
});

async function observeMoveCues(page, {frames, rate, words}) {
  await page.addInitScript(({frames, rate, words}) => {
    const cues = window.moveCues = {voiceStarts:0, caption:false};
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function(...args) {
      if (!this.loop && this.buffer?.length === frames && this.buffer.sampleRate === rate) cues.voiceStarts++;
      return start.apply(this, args);
    };
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
      if (this.canvas.id === 'battle' && words.includes(text)) cues.caption = true;
      return fillText.call(this, text, ...args);
    };
  }, {frames, rate, words});
}

for(const guarded of [false,true]) {
  const outcome=guarded?'guard erases the follow-ups and leaves Charles open to Heavy':'the opener confirms a three-hit launch';
  test('both seats see Speculative Strike when '+outcome, async ({page:host,guest}) => {
    const seats=[host,guest];
    expect(voiceClips.charlesS2.words).toEqual(['Already saw it!']);
    await Promise.all(seats.map(p=>observeMoveCues(p,voiceClips.charlesS2)));
    await host.clock.install();
    await startMatch(host,guest,'socket','charles');
    await host.keyboard.down('d');
    try {
      await host.waitForFunction(()=>{
        const [a,b]=window.dataFighter.snapshot().match.fighters;
        return Math.abs(a.x-b.x)<93;
      });
    } finally {await host.keyboard.up('d');}
    await host.clock.pauseAt(await host.evaluate(()=>Date.now()+120));

    for(const p of seats)await p.evaluate(async ()=>{
      const trial=window.strikeTrial={drafts:[],bodies:[],shattered:false,confirmed:false,rejected:false,launched:false};
      // Identify each cached outline without altering the game. The real battle
      // canvas must paint all three on the host and the remote player's screen.
      const {drawSpeculativePose}=await import('/fighters.mjs');
      const probe=document.createElement('canvas').getContext('2d'), cels=new Map(),fragments=[0,0,0];
      for(const mode of ['outline','solid'])for(let i=0;i<3;i++){
        probe.drawImage=image=>cels.set(image,{mode,i});
        drawSpeculativePose(probe,0,0,i,1,mode);
      }
      const battle=document.querySelector('#battle').getContext('2d'),draw=battle.drawImage.bind(battle);
      battle.drawImage=(image,...args)=>{
        const cel=cels.get(image);
        if(cel){
          const a=window.dataFighter.snapshot().match.fighters[1].action;
          if(a?.kind==='speculativeStrike'){
            const seen=cel.mode==='outline'?trial.drafts:trial.bodies;
            if(!seen.includes(cel.i))seen.push(cel.i);
            if(cel.mode==='outline' && a.hit && !a.connected)fragments[cel.i]++;
          }
        }
        draw(image,...args);
      };
      function observe(){
        const [target,charles]=window.dataFighter.snapshot().match.fighters;
        const a=charles.action;
        if(a?.kind==='speculativeStrike'){
          trial.confirmed ||= Boolean(a.connected);
          trial.rejected ||= Boolean(a.hit && !a.connected);
        }
        trial.shattered ||= fragments[1]>=3 && fragments[2]>=3;
        fragments.fill(0);
        trial.launched ||= charles.combo===3 && target.vy<0;
        requestAnimationFrame(observe);
      }
      requestAnimationFrame(observe);
    });

    if(guarded)await host.keyboard.down('l');
    await host.clock.runFor(48);
    await guest.keyboard.press('i');
    let heavy=false;
    for(let step=0;step<75;step++){
      await host.clock.runFor(32);
      // Give the real guest transport a render frame for every two host ticks.
      await guest.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
      const [target,charles]=await host.evaluate(()=>window.dataFighter.snapshot().match.fighters);
      if(guarded && !heavy && charles.action?.kind==='speculativeStrike' && charles.action.frame>=17){
        await host.keyboard.up('l');
        await host.keyboard.press('k');
        heavy=true;
      }
      if(guarded?charles.hp<100:charles.combo===3 && target.y<560)break;
    }
    expect(heavy).toBe(guarded);
    // Send a subsequent snapshot even when the hit landed on the last frame
    // before the paused host would normally broadcast its next update.
    await host.clock.runFor(120);
    const health=p=>p.evaluate(()=>window.dataFighter.snapshot().match.fighters.map(f=>f.hp));
    const [defenderHP,charlesHP]=await health(host);
    if(guarded){
      expect(defenderHP).toBeGreaterThanOrEqual(99);
      expect(charlesHP).toBeLessThan(100);
    }else{
      expect(defenderHP).toBeLessThan(90);
      expect(charlesHP).toBe(100);
    }
    await expect.poll(()=>health(guest)).toEqual([defenderHP,charlesHP]);
    for(const p of seats){
      await expect.poll(()=>p.evaluate(()=>{
        const t=window.strikeTrial;return {...t,drafts:t.drafts.toSorted(),bodies:t.bodies.toSorted()};
      })).toEqual({
        drafts:[0,1,2],bodies:guarded?[0]:[0,1,2],shattered:guarded,confirmed:!guarded,rejected:guarded,launched:!guarded
      });
      await expect.poll(()=>p.evaluate(()=>window.moveCues)).toEqual({voiceStarts:1,caption:true});
    }
  });
}

test('One Last Question plays once and sends both follow-ups to each player', async ({page:host, guest}) => {
  const players = [host, guest];
  await Promise.all(players.map(page => observeMoveCues(page, voiceClips.hugoS3)));
  await startMatch(host, guest, 'relay', 'hugo');
  const volleys = players.map(page => page.waitForFunction(() => {
    const waves = window.questionWaves ??= new Set();
    const {fighters, projectiles, effects} = window.dataFighter.snapshot().match;
    const source = effects.find(effect => effect.type === 'broadcast');
    if (source) {
      window.questionOrigin ??= [source.x, source.y, source.dir];
      window.hugoCastX ??= fighters[1].x;
      window.movedDuringBroadcast ||= fighters[1].x - window.hugoCastX > 30;
    }
    for (const shot of projectiles) {
      if (shot.kind === 'question') waves.add(shot.index);
    }
    return waves.size === 3 && !source;
  }));
  await guest.keyboard.press('o');
  await guest.keyboard.down('d');
  try { await Promise.all(volleys); }
  finally { await guest.keyboard.up('d'); }
  const origins = await Promise.all(players.map(page => page.evaluate(() => window.questionOrigin)));
  expect(origins[0]).toEqual(origins[1]);
  expect(origins[0]?.[2]).toBe(-1);
  for (const page of players) {
    expect(await page.evaluate(() => window.movedDuringBroadcast)).toBe(true);
    expect(await page.evaluate(() => [...window.questionWaves])).toEqual([0, 1, 2]);
    expect(await page.evaluate(() => window.moveCues)).toEqual({voiceStarts:1, caption:true});
  }
});

for (const {fighter, move, input, kind, status, hamelSide} of promptCounters) {
  test(`Show Me the Prompt returns ${move} to its sender on both screens`, async ({page:host, guest}) => {
    await host.clock.install();
    const ids = hamelSide === 0 ? ['hamel',fighter] : [fighter,'hamel'];
    const players = [host,guest], senderSide = 1-hamelSide;
    const hamel = players[hamelSide], sender = players[senderSide];
    await Promise.all(players.map(page => observeMoveCues(page, voiceClips.prompt)));
    await startMatch(host,guest,'webrtc',ids[1],ids[0]);
    await hamel.getByRole('button',{name:'Move list'}).click();
    await expect(hamel.locator(`#guideMoves [data-side="${hamelSide}"] .move`).filter({hasText:'Show Me the Prompt'}).locator('kbd')).toHaveText('I');
    await hamel.keyboard.press('Escape');
    await host.clock.pauseAt(await host.evaluate(() => Date.now()+150));

    if (kind === 'routeLow') await sender.keyboard.down('s');
    await sender.keyboard.press(input);
    // Read the incoming shot on the host, then time Hamel's actual counter input.
    await expect.poll(async () => {
      await host.clock.runFor(32);
      return host.evaluate(({kind,hamelSide}) => {
        const {fighters,projectiles} = window.dataFighter.snapshot().match;
        return projectiles.some(p=>p.kind===kind && p.owner!==hamelSide && Math.abs(p.x-fighters[hamelSide].x)<200);
      },{kind,hamelSide});
    },{intervals:[10]}).toBe(true);
    if (kind === 'routeLow') await sender.keyboard.up('s');
    await hamel.keyboard.press('i');
    // Give the guest a render frame to send the input before advancing its host.
    if (hamelSide===1) await guest.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await host.clock.runFor(250);

    for (const page of players) {
      await expect(page.locator('#moveNotice span').nth(hamelSide)).toHaveText('Show Me the Prompt');
      await expect.poll(()=>page.evaluate(()=>window.dataFighter.snapshot().match.projectiles))
        .toContainEqual(expect.objectContaining({owner:hamelSide, dir:hamelSide===0?1:-1, key:'s2', kind, returned:true}));
    }
    await host.clock.runFor(650);
    for (const page of players) {
      await expect.poll(()=>page.evaluate(({hamelSide,status})=>{
        const {fighters,projectiles}=window.dataFighter.snapshot().match;
        const target=fighters[1-hamelSide], defender=fighters[hamelSide];
        return {defenderHp:defender.hp, senderHp:target.hp, shots:projectiles.length,
          effectReturned:status ? target[status]>0 && defender[status]===0 && (status!=='tour' || Math.abs(target.tourDir)===1) : true};
      },{hamelSide,status})).toEqual({defenderHp:100,senderHp:91,shots:0,effectReturned:true});
      await expect.poll(()=>page.evaluate(()=>window.moveCues)).toEqual({voiceStarts:1, caption:true});
    }
  });
}

test('when the host leaves, the guest runs the next match without gaining admin access', async ({ page: host, guest, browser }) => {
  const invite = await startMatch(host, guest, 'webrtc');
  await host.getByRole('button', { name: 'Leave room' }).click();
  await expect(host.getByRole('button', { name: /Play online/ })).toBeVisible();
  await expect(guest.locator('#df-room-current-code')).toHaveText(new URL(invite).searchParams.get('room'));
  await expect(guest.getByLabel('Fight venue')).toBeEnabled();
  await expect(guest.getByLabel('Fight venue')).toHaveValue('council');
  await expect(guest.locator('#df-room-seats')).toContainText('Open seat');
  await expect(guest.locator('#df-room-seats .room-tag').first()).toHaveText('P1 · You');

  // The replacement joins in a fresh browser profile, without the departing admin's cookie.
  const context = await browser.newContext();
  try {
    const newcomer = await context.newPage();
    await configureClient(newcomer, 'webrtc');
    await login(newcomer, 'admin', invite);
    await joinRoom(newcomer, 'New entrant');
    await expect(guest.locator('#df-room-seats')).toContainText('New entrant');
    await expect(guest.getByRole('button', { name: 'Kick opponent' })).toBeHidden();
    await expect(newcomer.getByRole('button', { name: 'Kick opponent' })).toBeVisible();
    await readyBoth(guest, newcomer, 'webrtc', 'pydata', 'PyData Berlin');
    await expect(guest.getByRole('button', { name: 'Kick opponent' })).toBeHidden();
    await verifyRemoteAttack(guest, newcomer);
  } finally {
    await context.close();
  }
});

test('a guest missing the countdown draws the reset positions on the first frame', async ({page:host, guest})=>{
  await startMatch(host,guest,'relay');
  // Hold each gameplay snapshot until the next arrives. The guest misses all
  // intro packets at the tied buzzer and at a later double KO in sudden death.
  const firstTick=10000;
  let turn=0;
  const positions=[[597,683],[390,890],[540,626],[390,890]];
  await guest.route('**/api/room',async route=>{
    const response=await route.fetch(), room=await response.json();
    if(room.snapshot){
      const data=room.snapshot.data, frame=data.frame;
      Object.assign(frame,{round:1,phase:'fight',tick:firstTick+turn*100,overtime:turn>0});
      frame.fighters.forEach((fighter,i)=>{fighter.x=positions[turn][i];fighter.hp=turn?1:100;});
      data.events=turn===3?[[10000,{type:'roundStart'}]]:[];
    }
    await route.fulfill({response,json:room});
  });
  await guest.evaluate(first=>{
    window.firstPositions={};
    function sample(){
      const m=window.dataFighter.snapshot().match;
      if(m?.tick>=first)window.firstPositions[m.tick]??=m.fighters.map(f=>f.x);
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  },firstTick);
  for(let i=0;i<positions.length;i++){
    turn=i;
    const tick=firstTick+turn*100;
    await guest.waitForFunction(({tick,x})=>{
      const m=window.dataFighter.snapshot().match;
      return window.firstPositions[tick] && m.tick===tick && m.fighters[0].x===x;
    },{tick,x:positions[turn][0]});
    if(turn%2===1)expect(await guest.evaluate(t=>window.firstPositions[t],tick)).toEqual(positions[turn]);
  }
});

test('closing room controls with a gamepad leaves combat neutral until a fresh press', async ({ page: host, guest }) => {
  await startMatch(host, guest, 'webrtc');
  await guest.evaluate(() => {
    const pad = {index:0, id:'Standard test pad', mapping:'standard', buttons:Array(16).fill(0)};
    Object.defineProperty(navigator, 'getGamepads', {value:() => [pad]});
    window.pressPad = (...held) => { pad.buttons = pad.buttons.map((_, i) => Number(held.includes(i))); };
  });
  await guest.evaluate(() => window.pressPad(4));
  await host.waitForFunction(() => window.dataFighter.snapshot().match.fighters[1].guard);
  await guest.evaluate(() => window.pressPad(4, 9));
  const back = guest.getByRole('button', {name:'Back to match'});
  await expect(back).toBeFocused();
  await host.waitForFunction(() => !window.dataFighter.snapshot().match.fighters[1].guard);

  // A selects Back to match. Holding Guard and A through the dialog must not
  // reapply the guard or transmit a jab on the authoritative host.
  const observed = host.evaluate(() => new Promise(resolve => {
    const poses = new Set();
    const until = window.dataFighter.snapshot().match.tick + 40;
    function sample() {
      const match = window.dataFighter.snapshot().match;
      poses.add(match.fighters[1].pose);
      if (match.tick >= until) resolve([...poses]);
      else requestAnimationFrame(sample);
    }
    sample();
  }));
  await guest.evaluate(() => window.pressPad(4, 0));
  await expect(back).toBeHidden();
  expect(await observed).toEqual(['idle']);
  await guest.evaluate(async () => {
    window.pressPad();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.pressPad(0);
  });
  await host.waitForFunction(() => window.dataFighter.snapshot().match.fighters[1].action?.key === 'light');
});

for (const transport of ['socket', 'relay']) {
  test(`${transport} fallback carries movement and projectile damage`, async ({ page: host, guest }) => {
    await startMatch(host, guest, transport);
    await verifyRemoteAttack(host, guest);
    await guest.getByRole('button', { name: 'Leave room' }).click();
    await expect(host.locator('#df-room-seats')).toContainText('Open seat');
  });
}

async function finishOnlineMatch(host, guest) {
  // Host advances the real simulation. Only the browser clock is accelerated.
  await host.keyboard.down('d');
  try {
    for (let turn = 0; turn < 300; turn++) {
      const { phase, fighters } = await host.evaluate(() => window.dataFighter.snapshot().match);
      if (phase === 'matchOver') break;
      if (phase === 'fight' && Math.abs(fighters[0].x - fighters[1].x) < 135) {
        await host.keyboard.press('k');
      }
      for (let frame = 0; frame < 3; frame++) await host.clock.fastForward(100);
    }
  } finally {
    await host.keyboard.up('d');
  }
  for (const [side, page] of [host, guest].entries()) {
    await expect(page.locator('#overlay[data-kind="result"]')).toBeVisible();
    const match = await page.evaluate(() => window.dataFighter.snapshot().match);
    expect(match.wins).toEqual([2, 0]);
    expect(match.winner).toBe(0);
    await expect(page.locator('#overTitle')).toHaveText(side === 0 ? 'You win' : 'You lose');
    const rounds = page.locator('#roundCard li');
    await expect(rounds).toHaveCount(2);
    for (const row of await rounds.all()) {
      await expect(row).toContainText('P1');
      await expect(row).toContainText(/heavy strike/i);
    }
  }
}

test('a mirror match restarts only after both players request a rematch', async ({ page: host, guest }) => {
  await host.clock.install();
  const invite = await startMatch(host, guest, 'webrtc', 'hamel');
  await guest.keyboard.press('u');
  await expect.poll(() => host.evaluate(() => window.dataFighter.snapshot().match.fighters[0].hp)).toBeLessThan(100);
  await finishOnlineMatch(host, guest);

  // Keep the first vote pending while the player confirms a second time. A disabled
  // Rematch must never move that confirmation to Return to room or Leave room.
  const firstVote = Promise.withResolvers();
  let voteRequests = 0;
  await guest.route('**/api/room', async route => {
    if (route.request().postDataJSON()?.op !== 'rematch') return route.continue();
    if (++voteRequests === 1) { firstVote.resolve(route); return; }
    // The retry reaches the server, but its response gets lost. Room sync recovers the vote.
    await route.fetch();
    await route.abort('failed');
  });
  await guest.keyboard.press('Enter');
  const delayed = await firstVote.promise;
  const rematch = guest.getByRole('button', { name: 'Rematch', exact: true });
  await expect(rematch).toBeDisabled();
  await guest.keyboard.press('Enter');
  await delayed.fulfill({ status: 503, json: { error: 'Room temporarily unavailable.' } });
  await expect(guest.locator('#resultStatus')).toHaveText('Room temporarily unavailable.');
  await expect(rematch).toBeEnabled();
  await expect(host.locator('#resultStatus')).toBeEmpty();

  await guest.keyboard.press('Enter');
  await expect(guest.getByRole('button', { name: 'Rematch requested' })).toBeDisabled();
  await expect(guest.locator('#resultStatus')).toHaveText('Waiting for your opponent.');
  await expect(host.locator('#resultStatus')).toHaveText('Your opponent wants a rematch.');
  await guest.keyboard.press('Enter');
  await expect(host.getByRole('button', { name: 'Rematch', exact: true })).toBeEnabled();
  await expect(guest.locator('#overlay')).toBeVisible();
  await host.getByRole('button', { name: 'Rematch', exact: true }).click();

  for (const [side, page] of [host, guest].entries()) {
    await expect(page.locator('#overlay')).toBeHidden();
    await page.waitForFunction(() => window.dataFighter.snapshot().match?.round === 1);
    const { match, online, venue } = await page.evaluate(() => window.dataFighter.snapshot());
    expect(online.side).toBe(side);
    expect(online.code).toBe(new URL(invite).searchParams.get('room'));
    expect(venue).toBe('council');
    expect(match.wins).toEqual([0, 0]);
    expect(match.fighters.map(f => [f.id, f.hp])).toEqual([['hamel', 100], ['hamel', 100]]);
  }
  expect(voteRequests).toBe(2);
  await finishOnlineMatch(host, guest);
  await host.getByRole('button', { name: 'Return to room' }).click();
  for (const page of [host, guest]) await expect(page.getByRole('button', { name: 'Ready to fight' })).toBeVisible();
  await guest.getByRole('button', { name: 'Leave room' }).click();
  await expect(host.locator('#df-room-seats')).toContainText('Open seat');
  await guest.goto(invite);
  await joinRoom(guest);
  await expect(host.getByRole('button', { name: 'Kick opponent' })).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Kick opponent' })).toBeHidden();
});

test('a tied buzzer clears the old projectile and explains sudden death on both screens', async ({page: host, guest}) => {
  for(const p of [host,guest]) await p.addInitScript(()=>{
    window.warningNotes=0;
    const setValue=AudioParam.prototype.setValueAtTime;
    AudioParam.prototype.setValueAtTime=function(value,time){
      if(value===587)window.warningNotes++; // Second note of the sudden-death cue.
      return setValue.call(this,value,time);
    };
  });
  await host.addInitScript(()=>{
    window.droppedWarning=false;
    const send=RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send=function(value){
      const data=JSON.parse(value).data;
      if(!window.droppedWarning && data?.events?.some(([,e])=>e.type==='suddenDeath')){
        window.droppedWarning=true;return;
      }
      return send.call(this,value);
    };
  });
  await host.clock.install();
  await startMatch(host, guest, 'webrtc');
  await host.clock.pauseAt(await host.evaluate(() => Date.now() + 250));
  const state = () => host.evaluate(() => window.dataFighter.snapshot().match);
  while ((await state()).timer > 1) await host.clock.fastForward(100);
  for (let i = 0; i < 5; i++) await host.clock.fastForward(100);
  await host.keyboard.press('u'); // The scan leaves Hamel before regulation ends.
  while (!(await state()).projectiles.length && (await state()).timer) await host.clock.fastForward(50);
  expect((await state()).projectiles).toHaveLength(1);
  while ((await state()).timer) await host.clock.fastForward(50);

  // Let the host send newer snapshots while the guest waits for the retried cue.
  await expect.poll(async()=>{
    await host.clock.fastForward(100);
    return guest.locator('#callout').textContent();
  }).toBe('Sudden death');
  expect(await host.evaluate(()=>window.droppedWarning)).toBe(true);
  for (const p of [host, guest]) {
    await expect(p.locator('#callout')).toHaveText('Sudden death');
    await expect(p.locator('#roundTag')).toHaveText('Next clean hit wins');
    expect(await p.evaluate(()=>window.warningNotes)).toBe(1);
    expect(await p.evaluate(() => window.dataFighter.snapshot().match.fighters.map(f => f.hp))).toEqual([1, 1]);
  }
  expect((await state()).projectiles).toEqual([]);
  while ((await state()).phase === 'intro') await host.clock.fastForward(100);
  await host.keyboard.press('o');
  for (let i = 0; i < 20 && (await state()).phase === 'fight'; i++) await host.clock.fastForward(100);
  const result = await state();
  expect(result.roundResults).toMatchObject([{winner:0, move:'Evals, Evals, Evals', sudden:true}]);
  await expect.poll(async()=>{
    await host.clock.fastForward(100);
    return guest.locator('#callout').textContent();
  }).toBe('K.O.');
  expect(await guest.evaluate(()=>window.warningNotes)).toBe(1);
});

for (const transport of ['webrtc','relay']) {
  test(`a guest waits through a suspended host and resumes with fresh input over ${transport}`, async ({page:host,guest}) => {
    // A background host stops drawing, but the transport can still queue guest input.
    await host.addInitScript(() => {
      const raf=window.requestAnimationFrame.bind(window);
      let held;
      window.requestAnimationFrame = callback => raf(time => {
        if(window.holdGame && callback.name==='frame')held=callback;
        else callback(time);
      });
      window.resumeHost = () => {
        window.holdGame=false;
        if(held)raf(held);
      };
    });
    if(transport==='relay')await guest.route('**/api/room',async route=>{
      if(route.request().postDataJSON().op==='relay')await new Promise(done=>setTimeout(done,350));
      await route.continue();
    });
    await startMatch(host,guest,transport);
    const frozen=await host.evaluate(()=>{
      window.holdGame=true;return window.dataFighter.snapshot().match.tick;
    });
    await guest.keyboard.press('u');  // sent before the guest can detect the stall
    const warning=guest.locator('#callout');
    await expect(warning).toHaveText('Waiting for host…');
    await guest.keyboard.down('o');   // remains held across recovery
    await host.evaluate(()=>window.resumeHost());
    await expect(warning).not.toHaveText('Waiting for host…');
    await guest.waitForFunction(tick=>window.dataFighter.snapshot().match.tick>tick+75,frozen);
    for(const page of [host,guest]){
      const {fighters}=await page.evaluate(()=>window.dataFighter.snapshot().match);
      expect(fighters[0].hp).toBe(100);
      expect(fighters[1].cooldowns.s1).toBe(0);
      expect(fighters[1].cooldowns.s3).toBe(0);
    }
    await guest.keyboard.up('o');
    if(transport==='webrtc'){
      // The host can resume before the guest's two-second warning appears.
      const pausedAt=await host.evaluate(()=>{window.holdGame=true;return performance.now();});
      await guest.keyboard.down('u');
      await host.waitForFunction(t=>performance.now()-t>1200,pausedAt);
      await host.evaluate(()=>window.resumeHost());
      await guest.waitForFunction(t=>window.dataFighter.snapshot().match.tick>t+150,frozen);
      await guest.keyboard.up('u');
      expect(await host.evaluate(()=>window.dataFighter.snapshot().match.fighters[0].hp)).toBe(100);
    }
    await verifyRemoteAttack(host,guest);
  });
}

test('both seats see the same lane for a guest shadow soldier', async ({page:host,guest})=>{
  await startMatch(host,guest,'socket','verrsane');
  const lanes=[host,guest].map(page=>page.waitForFunction(()=>{
    const shot=window.dataFighter.snapshot().match.projectiles.find(p=>p.kind==='autoMode');
    return shot?.y;
  }).then(handle=>handle.jsonValue()));
  await guest.keyboard.press('u');
  const [local,remote]=await Promise.all(lanes);
  expect(remote).toBe(local);
});
