import { test, expect, createJoinedRoom, openSignedInGame, offlineURL } from './fixtures.mjs';

// Tap the native audio graph without replacing the decoder, playback, or speaker output.
function observeAudio() {
  let output, voice;
  const destinationOf = new WeakMap();
  function pathGain(node) {
    let gain = 1;
    for (; node; node = destinationOf.get(node)) if (node instanceof GainNode) gain *= node.gain.value;
    return gain;
  }
  const recordings = [], connect = AudioNode.prototype.connect, start = AudioBufferSourceNode.prototype.start;
  function meter(node) {
    const analyser = node.context.createAnalyser();
    connect.call(node, analyser);
    const samples = new Float32Array(analyser.fftSize);
    return () => {
      analyser.getFloatTimeDomainData(samples);
      return Math.max(...samples.map(Math.abs));
    };
  }
  AudioNode.prototype.connect = function(destination, ...ports) {
    if (destination instanceof AudioNode) destinationOf.set(this, destination);
    if (destination === this.context.destination) output = meter(this);
    return connect.call(this, destination, ...ports);
  };
  AudioBufferSourceNode.prototype.start = function(...args) {
    if (this.loop && this.buffer?.duration > 5) {
      const pcm = this.buffer.getChannelData(0);
      const signature = Array.from({length:12}, (_, i) => Math.round(1e6 * pcm[Math.floor(pcm.length * (i+1)/13)])).join(',');
      const recording = {signature, peak:meter(this), gain:() => pathGain(this), ended:false};
      recordings.push(recording);
      this.addEventListener('ended', () => { recording.ended = true; recording.peak = recording.gain = () => 0; }, {once:true});
    }
    if (!this.loop && this.buffer?.duration > 1.2) voice = meter(this);
    return start.apply(this, args);
  };
  window.stageAudio = () => ({
    active:recordings.filter(track => !track.ended).map(track => track.signature),
    starts:recordings.length,
    voice:voice?.() ?? 0,
    gain:recordings.at(-1)?.gain() ?? 0,
    peak:recordings.at(-1)?.peak() ?? 0,
    output:output?.() ?? 0,
  });
}

const sample = page => page.evaluate(() => window.stageAudio());
const choose = async (page, venue) => {
  await page.getByLabel('Venue', {exact:true}).selectOption(venue);
  await page.getByRole('button', {name:/Choose fighter/}).click();
  await page.getByRole('button', {name:/Start fight/}).click();
  await expect(page.locator('#fightScreen')).toBeVisible();
};
async function reselect(page) {
  await page.getByRole('button', {name:/^Pause/}).click();
  await page.getByRole('button', {name:'Fighter select'}).click();
}
async function audibleRecording(page, minStarts = 1) {
  await page.waitForFunction(min => {
    const {active, starts, peak, output} = window.stageAudio();
    return starts >= min && active.length === 1 && peak > .001 && output > .0001;
  }, minStarts, {timeout:10_000});
  return (await sample(page)).active[0];
}

test.beforeEach(async ({page}) => { await page.addInitScript(observeAudio); });

test('each venue plays a different real recording and the sound button mutes the mix', async ({page}) => {
  const requests = [];
  await page.clock.install();
  page.on('request', req => { if (req.url().endsWith('.mp3')) requests.push(new URL(req.url()).pathname); });
  await openSignedInGame(page);
  await page.getByRole('button', {name:/Play vs CPU/}).click();
  const signatures = new Set();
  for (const venue of ['jupyter','pydata','aie','council']) {
    await choose(page, venue);
    signatures.add(await audibleRecording(page, signatures.size + 1));
    expect(requests.at(-1)).toBe('/venue-' + venue + '.mp3');
    if (venue !== 'council') await reselect(page);
  }
  expect(signatures.size).toBe(4);
  await page.locator('#audio').click();
  await expect(page.locator('#audio')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await sample(page)).output).toBeLessThan(.00001);
  await page.locator('#audio').click();
  await expect(page.locator('#audio')).toHaveAttribute('aria-pressed', 'true');
  expect(signatures.has(await audibleRecording(page))).toBe(true);
  // Step into the first fight frame, then leave the CPU idle while the native
  // AudioContext plays Hamel's line. Another cast would correctly keep the music quiet.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 30));
  await expect.poll(async () => {
    await page.clock.runFor(16);
    return page.evaluate(() => window.dataFighter.snapshot().match.phase);
  }, {intervals:[0]}).toBe('fight');
  const gain = (await sample(page)).gain;
  await page.keyboard.press('o'); // Hamel's third signature plays his recorded line.
  await page.clock.runFor(60);
  await expect.poll(async () => {
    const mix = await sample(page);
    return mix.voice > .01 && mix.output > .001 && mix.gain < gain * .7;
  }, {timeout:3_000}).toBe(true);
  await expect.poll(async () => (await sample(page)).gain).toBeGreaterThan(gain * .9);
});

test('a late decode cannot replace the new venue and a missing track still allows combat', async ({page}) => {
  await openSignedInGame(page);
  await page.getByRole('button', {name:/Play vs CPU/}).click();
  await page.evaluate(() => {
    const decode = BaseAudioContext.prototype.decodeAudioData;
    const gate = Promise.withResolvers();
    window.releaseDecode = gate.resolve;
    BaseAudioContext.prototype.decodeAudioData = async function(...args) {
      BaseAudioContext.prototype.decodeAudioData = decode;
      const buffer = await decode.apply(this, args);
      window.decodeWaiting = true;
      await gate.promise;
      return buffer;
    };
  });
  await choose(page, 'jupyter');
  await page.waitForFunction(() => window.decodeWaiting, undefined, {timeout:10_000});
  await reselect(page);
  await choose(page, 'pydata');
  await page.evaluate(() => window.releaseDecode());
  await audibleRecording(page);
  expect((await sample(page)).starts).toBe(1);

  await reselect(page);
  await page.route('**/venue-council.mp3', route => route.abort('failed'));
  await choose(page, 'council');
  await page.waitForFunction(() => window.dataFighter.snapshot().match?.phase === 'fight');
  expect((await sample(page)).active).toEqual([]);
  await page.keyboard.press('u');
  await expect(page.locator('#moveNotice span').first()).toHaveText('Look at the Data');
});

test('the downloaded edition plays its venue recording with the browser offline', async ({page,context}) => {
  await context.setOffline(true);
  await page.goto(offlineURL);
  await page.getByRole('button', {name:/Play vs CPU/}).click();
  await choose(page, 'aie');
  await audibleRecording(page);
});

test('both seats hear the same recording on a random stage', async ({page:host,guest}) => {
  await guest.addInitScript(observeAudio);
  await createJoinedRoom(host, guest, 'relay');
  await host.getByLabel('Fight venue').selectOption('auto');
  await host.getByRole('button', {name:'Ready to fight'}).click();
  await guest.getByRole('button', {name:'Ready to fight'}).click();
  const [hostTrack, guestTrack] = await Promise.all([host,guest].map(page => audibleRecording(page)));
  expect(guestTrack).toBe(hostTrack);
  const venue = p => p.evaluate(() => window.dataFighter.snapshot().venue);
  expect(await venue(guest)).toBe(await venue(host));
});
