import { test, expect, offlineURL, createJoinedRoom, openSignedInGame } from './fixtures.mjs';
import { voiceClips } from '../voice-clips.mjs';
import { ROSTER } from '../roster.mjs';

const lines = {
  verrsane: 'Arise.',
  hamel: 'Let’s see your data.',
  shreya: 'Looks like slop to me.',
  chris: 'Do you even know what overfitting is?',
  bryan: 'Hey, where are the error bars?',
  hugo: 'Hey, let me pick your brain?',
  charles: 'Are you running on a CPU?',
};

async function observeVoices(page, ids, key = 'taunt') {
  const voices = ids.map(id => {
    const [, clip] = Object.entries(voiceClips).find(([name, clip]) => (clip.fighter ?? name) === id && clip.key === key);
    const pcm = Buffer.from(clip.pcm, 'base64');
    const samples = [.2, .4, .5, .7, .8].map(fraction => {
      const index = Math.floor(clip.frames * fraction);
      return [index, pcm.readInt16LE(index * 2) / 32768];
    });
    return {id, frames:clip.frames, rate:clip.rate, samples, words:clip.words ?? [lines[id]]};
  });
  await page.addInitScript(voices => {
    const starts = [], captions = {}, captionLead = {}, scheduled = {};
    window.voiceCues = {starts, captions, captionLead};
    const nodes = new WeakMap();
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function(...args) {
      const clip = !this.loop && voices.find(v => this.buffer?.length === v.frames &&
        this.buffer.sampleRate === v.rate && v.samples.every(([i, sample]) => this.buffer.getChannelData(0)[i] === sample));
      if (clip) {
        const at = args[0] ?? this.context.currentTime;
        const play = {id:clip.id, at, until:at + this.buffer.duration};
        starts.push(play);
        nodes.set(this, play);
        scheduled[clip.id] = {context:this.context, at};
      }
      return start.apply(this, args);
    };
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop = function(at = this.context.currentTime) {
      const play = nodes.get(this);
      if (play) play.until = Math.min(play.until, at);
      return stop.call(this, at);
    };
    window.overlapSeconds = () => {
      const [first, second] = starts;
      if (!second || first.id === second.id) return 0;
      const now = scheduled[first.id].context.currentTime;
      return Math.min(now, first.until, second.until) - Math.max(first.at, second.at);
    };
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, x, y, ...args) {
      if (this.canvas.id === 'battle') {
        for (const {id,words:spoken} of voices) {
          if (text.length<3 || !spoken.some(line=>line.includes(text))) continue;
          const width = this.measureText(text).width;
          // Captions are drawn centered on the 1280×720 battlefield.
          if (x - width/2 >= 0 && x + width/2 <= this.canvas.width && y > 0 && y <= this.canvas.height) {
            const words = captions[id] ??= [];
            if (!words.includes(text)) words.push(text);
            if (scheduled[id]) captionLead[id] ??= scheduled[id].at - scheduled[id].context.currentTime;
          }
        }
      }
      return fillText.call(this, text, x, y, ...args);
    };
  }, voices);
}

async function expectTaunts(page, ids) {
  const expected = ids.map(id => lines[id]);
  await expect.poll(() => page.evaluate(ids => ({
    voices: window.voiceCues.starts.map(play => play.id).toSorted(),
    captions: ids.map(id => window.voiceCues.captions[id]?.join(' ')),
  }), ids)).toEqual({voices:ids.toSorted(), captions:expected});
}

for (const id of Object.keys(lines)) {
  test(`${id} speaks the requested taunt in the offline game`, async ({page}) => {
    if (id === 'chris') await page.setViewportSize({width:568, height:320});
    await observeVoices(page, [id]);
    await page.clock.install();
    await page.goto(offlineURL);
    await page.getByRole('button', {name:/Play vs CPU/}).click();
    await page.locator(`#cardlist [data-fighter="${id}"]`).click();
    await page.getByRole('button', {name:/Choose fighter/}).click();
    await page.getByRole('button', {name:/Start fight/}).click();
    await page.clock.runFor(1600);
    await page.keyboard.press('t');
    await page.clock.runFor(80);
    if(id==='chris'){
      const caption=page.locator('#moveNotice b').first();
      await expect(caption).toHaveText('Chris · '+lines.chris);
      await expect(caption).toHaveCSS('font-size','12px');
      expect(await page.evaluate(()=>window.voiceCues.starts.map(v=>v.id))).toEqual(['chris']);
      expect(await page.evaluate(()=>window.voiceCues.captions.chris)).toBeUndefined();
    }else await expectTaunts(page,[id]);
  });
}

test('U plays Charles’s sandbox call once with the matching caption', async ({page}) => {
  await observeVoices(page,['charles'],'s1');
  await page.goto(offlineURL);
  await page.getByRole('button',{name:/Training/}).click();
  await page.getByRole('button',{name:'Charles Frye',exact:true}).click();
  await page.getByRole('button',{name:/Choose fighter/}).click();
  await page.getByRole('button',{name:/Start training/}).click();
  await page.waitForFunction(()=>window.dataFighter.snapshot().match?.phase==='fight');
  await page.keyboard.press('u');
  await expect.poll(()=>page.evaluate(()=>({
    calls:window.voiceCues.starts.map(play=>play.id),line:window.voiceCues.captions.charles?.join(' ')
  }))).toEqual({calls:['charles'],line:'Put it in a sandbox!'});
});

test('each training super plays its own audio and shows the matching line', async ({page}) => {
  const ids=ROSTER.filter(fighter=>fighter.super).map(fighter=>fighter.id);
  await observeVoices(page,ids,'super');
  for(const id of ids){
    await page.goto(offlineURL);
    await page.getByRole('button',{name:/Training/}).click();
    await page.locator('#cardlist [data-fighter="'+id+'"]').click();
    await page.getByRole('button',{name:/Choose fighter/}).click();
    await page.getByRole('button',{name:/Start training/}).click();
    await expect(page.locator('#trainingTools')).toBeVisible();
    await page.waitForFunction(() => window.dataFighter.snapshot().match?.phase === 'fight');
    await page.keyboard.down('p');
    try {
      await page.waitForFunction(() => window.voiceCues.starts.length > 0);
    } finally {
      await page.keyboard.up('p');
    }
    const words=voiceClips[id+'Super'].words.join(' ');
    await expect.poll(()=>page.evaluate(id=>({
      sounds:window.voiceCues.starts.map(p=>p.id),
      line:window.voiceCues.captions[id]?.join(' ')
    }),id)).toEqual({sounds:[id],line:words});
  }
});

test('both seats hear overlapping taunts once over relay and the guest can still attack', async ({page:host, guest}) => {
  const seats = [host, guest], ids = ['hamel','chris'];
  await Promise.all(seats.map(p => observeVoices(p, ids)));
  await createJoinedRoom(host, guest, 'relay');
  for (const [side, page] of seats.entries()) {
    await page.locator(`#df-room-fighters [data-fighter="${ids[side]}"]`).click();
    await page.getByRole('button', {name:'Ready to fight'}).click();
  }
  for (const page of seats) await page.waitForFunction(() => window.dataFighter.snapshot().match?.phase === 'fight');
  const started = await host.evaluate(() => window.dataFighter.snapshot().match.tick);
  await guest.keyboard.down('t');
  try {
    await host.keyboard.press('t');
    await Promise.all(seats.map(page => page.waitForFunction(() => {
      const action = window.dataFighter.snapshot().match.fighters[1].action;
      return action?.kind === 'taunt' && action.frame > 45;
    })));
    // Keep T held longer than the taunt cooldown to catch accidental auto-repeat.
    await host.waitForFunction(tick => window.dataFighter.snapshot().match.tick >= tick + 210, started);
    for (const page of seats) {
      await expectTaunts(page, ids);
      expect(await page.evaluate(() => window.overlapSeconds())).toBeGreaterThan(.5);
      // Both bubbles track their own recording.
      const lead = await page.evaluate(() => Object.values(window.voiceCues.captionLead));
      expect(lead).toHaveLength(2);
      expect(Math.max(...lead)).toBeLessThan(.4);
    }
  } finally {
    await guest.keyboard.up('t');
  }
  await guest.keyboard.press('u');
  for (const page of seats) await page.waitForFunction(() => window.dataFighter.snapshot().match.fighters[0].hp < 100);
});

async function watchHamelAndBryan(page, seed) {
  await page.getByRole('button', {name:/Watch a match/}).click();
  for (const id of ['hamel', 'bryan']) {
    await page.locator(`#cardlist [data-fighter="${id}"]`).click();
    if (id === 'hamel') await page.getByRole('button', {name:/Choose fighter/}).click();
  }
  await page.evaluate(seed => { Math.random = () => seed / (2 ** 32); }, seed);
  await page.getByRole('button', {name:/Start fight/}).click();
  await expect(page.locator('#hud0 .fighterTag')).toHaveText('CPU 1');
  await expect(page.locator('#hud1 .fighterTag')).toHaveText('CPU 2');
}

test('watching CPU Hamel versus CPU Bryan plays both simultaneous special calls', async ({page}) => {
  await observeVoices(page, ['hamel','bryan'], 's3');
  await openSignedInGame(page);
  await watchHamelAndBryan(page, 14); // Same-tick special from each fighter.
  await expect.poll(() => page.evaluate(() => window.overlapSeconds())).toBeGreaterThan(.35);
  expect(await page.evaluate(() => window.voiceCues.starts.slice(0, 2).map(play => play.id).sort())).toEqual(['bryan', 'hamel']);
});

test('muted phone shows both seats’ current lines in the HUD and clears them on pause', async ({page}) => {
  await page.setViewportSize({width:360,height:740});
  await page.addInitScript(()=>localStorage.setItem('data-fighter.sound-muted','1'));
  await openSignedInGame(page);
  await watchHamelAndBryan(page,14);
  const quotes=page.locator('#moveNotice b');
  await expect(quotes).toHaveText(['Hamel · Evals, evals, evals!','Bryan · Math is art!']);
  for(const quote of await quotes.all()){
    await expect(quote).toBeVisible();
    await expect(quote).toHaveCSS('font-size','12px');
    const clearOfCourt=await quote.evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('#battle').getBoundingClientRect().bottom-1);
    expect(clearOfCourt).toBe(true);
  }
  await page.getByRole('button',{name:/Pause/}).click();
  await expect(quotes).toHaveText(['','']);
});

test('CPU Bryan finishes his apology even when he casts two other powers', async ({page}) => {
  await observeVoices(page, ['bryan'], 's1');
  await page.goto(offlineURL);
  await watchHamelAndBryan(page, 8); // Every Street, then Math Is Art and Espresso Shot.
  await page.waitForFunction(() => window.dataFighter.snapshot().match.tick >= 350);
  const [route] = await page.evaluate(() => window.voiceCues.starts);
  expect(route.until - route.at).toBeCloseTo(voiceClips.bryanS1.frames / voiceClips.bryanS1.rate, 3);
});
