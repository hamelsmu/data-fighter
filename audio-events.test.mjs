import test from 'node:test';
import assert from 'node:assert/strict';
import { createAudio, moveDialogue } from './audio.mjs';
import { voiceClips } from './voice-clips.mjs';
import { ROSTER } from './roster.mjs';
import { createMatch, stepMatch, WORLD } from './engine.mjs';

function playVolley(distance, counter, fighter = 'shreya', frames = 60) {
  const match = createMatch(fighter, 'chris', { seed: 9, introFrames: 0 });
  match.fighters[0].x = Math.min(420, WORLD.right - distance);
  match.fighters[1].x = match.fighters[0].x + distance;
  const events = [];
  for (let i = 0; i < frames; i++) {
    stepMatch(match, i === 0 ? { s3: true } : {}, i === 0 && counter ? { s1: true } : {});
    events.push(...match.events.map(event => ({ ...event, tick: match.tick })));
  }
  return events;
}

test('Quail Storm signals exactly one chirp at each actual projectile launch', () => {
  const releases = playVolley(650, false).filter(event => event.type === 'release');
  assert.deepEqual(releases.map(({ tick, side, kind, index }) => [tick, side, kind, index]),
    [[14, 0, 'quail', 0], [23, 0, 'quail', 1], [32, 0, 'quail', 2]]);
});

test('an interrupt before or during the volley cancels the remaining chirps', () => {
  for (const [distance, expected] of [[105, []], [230, [0]]]) {
    const events = playVolley(distance, true);
    assert.ok(events.some(event => event.type === 'hit' && event.target === 0));
    assert.deepEqual(events.filter(event => event.type === 'release').map(event => event.index), expected);
  }
});

test('Python sounds follow the command and result launches, including an interrupted cast', () => {
  for (const [distance, counter, expected] of [[650, false, [[15, 0], [25, 1]]], [105, true, []]]) {
    const releases = playVolley(distance, counter, 'chris').filter(event => event.type === 'release' && event.kind === 'python');
    assert.deepEqual(releases.map(({tick, index}) => [tick, index]), expected);
  }
});

const settle = () => new Promise(resolve => setImmediate(resolve));

function mixer(t) {
  const requests = [], decodes = [], started = [];
  const doc = new EventTarget();
  let clock = 10, schedule;
  function node(kind) {
    const param = {
      value: 1, targets: [],
      setTargetAtTime(value, at) { this.targets.push({value, at}); },
      setValueAtTime() {}, cancelScheduledValues() {}, cancelAndHoldAtTime() {},
      linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}
    };
    return {
      kind, gain:param, pan:param, frequency:param, Q:param, threshold:param, knee:param, ratio:param,
      attack:param, release:param, delayTime:param, outputs:[],
      connect(next) { this.outputs.push(next); return next; },
      disconnect() { this.outputs.length = 0; }, stop(at) { this.stopped = true; this.stoppedAt = at; },
      start(at, offset = 0) { this.startTime = at; this.offset = offset; started.push(this); }
    };
  }
  class AudioContext extends EventTarget {
    get currentTime() { return clock; }
    state = 'running';
    sampleRate = 8000;
    destination = node('destination');
    createGain = () => node('gain'); createBufferSource = () => node('source');
    createStereoPanner = () => node('panner');
    createOscillator = () => node('oscillator'); createBiquadFilter = () => node('filter');
    createDelay = () => node('delay'); createDynamicsCompressor = () => node('compressor');
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({length:channels}, () => new Float32Array(length));
      return {length, sampleRate, duration:length/sampleRate, getChannelData:i => data[i]};
    }
    decodeAudioData() {
      const pending = Promise.withResolvers();
      decodes.push(pending);
      return pending.promise;
    }
    async close() { this.state = 'closed'; }
  }
  for (const [name, value] of Object.entries({AudioContext, document:doc})) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {value, configurable:true});
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }
  t.mock.method(globalThis, 'setInterval', callback => (schedule = callback));
  t.mock.method(globalThis, 'clearInterval', timer => { if (schedule === timer) schedule = undefined; });
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(new URL(url, import.meta.url).href);
    return {ok:true, arrayBuffer:async () => new ArrayBuffer(64)};
  });
  const sound = createAudio();
  t.after(() => sound.dispose());
  return {
    sound, requests, decodes, started,
    now:() => clock,
    loops:() => started.filter(n=>n.loop),
    tick() { clock += .32; schedule?.(); },
    advance(seconds) { clock += seconds; },
    hidden(value) { doc.hidden = value; doc.dispatchEvent(new Event('visibilitychange')); }
  };
}

test('a signature following another attack in one network batch plays its recorded line', async t => {
  const {sound,started}=mixer(t);
  await sound.unlock();
  // The whole batch arrives at one AudioContext time, as on a slow relay.
  sound.play('attack', {side:0, id:'hamel', key:'light'});
  sound.play('attack', {side:0, id:'hamel', key:'s3'});
  assert.ok(started.some(source => source.buffer?.length === voiceClips.hamel.frames));
});

test('a ceiling break has a separate debris tail on the ducked effects bus during dialogue', async t => {
  const {sound, started} = mixer(t);
  await sound.unlock();
  sound.play('attack', {side:0, id:'shreya', key:'s2'});
  const voice = started.find(n => n.buffer?.length === voiceClips.shreyaS2.frames);
  assert.ok(voice);
  function play(type) {
    const count = started.length;
    sound.play(type, {side:1, tick:120});
    return started.slice(count);
  }
  function bus(source) {
    while (source.outputs[0]?.kind !== 'compressor') source = source.outputs[0];
    return source;
  }
  const launch = play('launch');
  const debris = play('roofBreak');
  const landing = play('land');
  const effects = bus(launch[0]);
  assert.ok(effects.gain.targets.at(-1).value < effects.gain.value);
  assert.ok(debris.length && debris.every(n => bus(n) === effects));
  const span = sources => Math.max(...sources.map(n => n.startTime)) - sources[0].startTime;
  const collision = debris[0].startTime;
  assert.equal(collision, launch[0].startTime, 'the roof impact starts on the contact tick');
  assert.ok(debris.some(n => n.startTime > collision + 1 / 60 && n.startTime <= collision + 5 / 60),
    'the slab buckles as the aperture opens');
  assert.ok(span(debris) >= .5 && span(debris) < .75, 'falling fragments return to the slab');
  assert.ok(span(launch) < .02 && span(landing) < .02);
  assert.equal(voice.stopped, undefined);
  assert.deepEqual(play('roofBreak'), [], 'a repeated event in the same frame must stay silent');
});

test('Hamel delivers all three Evals in one brisk signature line', async t => {
  const {sound, started} = mixer(t);
  await sound.unlock();
  sound.play('attack', {side:0, id:'hamel', key:'s3'});
  const clip = voiceClips.hamel;
  const frames = Buffer.from(clip.pcm, 'base64').length / 2;
  const voice = started.find(source => source.buffer?.length === frames && source.buffer.sampleRate === clip.rate);
  assert.deepEqual(moveDialogue('hamel','s3').words.join(' ').toLowerCase().match(/[a-z]+/g), ['evals','evals','evals']);
  assert.ok(voice?.buffer.getChannelData(0).some(sample => Math.abs(sample) > .05), 'expected the full recorded Evals line');
  assert.ok(voice.buffer.duration <= 1.5, 'Evals lasts ' + voice.buffer.duration.toFixed(3) + ' seconds');
});

test('Charles speaks his two signature calls and keeps the empty third slot silent', async t => {
  const {sound, started, tick} = mixer(t);
  await sound.unlock();
  assert.deepEqual(moveDialogue('charles','s1').words, ['Put it in a sandbox!']);
  assert.deepEqual(moveDialogue('charles','s2').words, ['Already saw it!']);
  assert.equal(moveDialogue('charles','taunt').words[0], 'Are you running on a CPU?');
  assert.deepEqual(Object.values(voiceClips).filter(clip => clip.fighter === 'charles').map(clip => clip.key).sort(), ['s1','s2','super','taunt']);
  for (const side of [0,1]) {
    tick();
    const start = started.length;
    sound.play('attack', {id:'charles', key:'s2', side});
    assert.ok(started.slice(start).some(node => node.buffer?.length === voiceClips.charlesS2.frames));
  }
  assert.equal(moveDialogue('charles','s3'), null);
  const before = started.length;
  sound.play('attack', {id:'charles', key:'s3', side:0});
  assert.equal(started.length, before);
});

test('the sandbox latch rings on a catch or reflection and stays silent on guard', async t => {
  const {sound, started, tick} = mixer(t);
  await sound.unlock();
  function lateNotes(type, detail) {
    tick();
    const before = started.length;
    sound.play(type, {key:'s1', side:0, ...detail});
    const contact = started.slice(before);
    return contact.filter(n => n.kind === 'oscillator' && n.startTime >= contact[0].startTime + .08).length;
  }
  assert.equal(lateNotes('hit', {kind:'sandbox'}), 2);
  assert.equal(lateNotes('hit', {key:'s2', kind:'prompt', countered:'sandbox'}), 2);
  assert.equal(lateNotes('block', {kind:'sandbox'}), 0);
  assert.equal(lateNotes('hit', {kind:'drift'}), 0);
});

test('only the opening draft jab sounds the verify or reject cue', async t => {
  const {sound, started, tick} = mixer(t);
  await sound.unlock();
  for (const type of ['hit','block']) {
    for (const index of [0,1,2]) {
      tick();
      const start = started.length;
      sound.play(type, {side:0, key:'s2', kind:'speculativeStrike', index});
      const nodes = started.slice(start);
      const earliest = Math.min(...nodes.map(n => n.startTime));
      const pitchCue = nodes.filter(n => n.kind === 'oscillator' && n.startTime > earliest + .06);
      assert.equal(pitchCue.length, index === 0 ? 1 : 0);
    }
  }
});

test('Hamel’s prompt plays on cast and keeps its own caption and buffer through a parry', async t => {
  const {sound,started}=mixer(t);
  const {prompt,hamel:evals}=voiceClips;
  assert.equal(moveDialogue('chris','heavy'), null);
  assert.deepEqual(moveDialogue('hamel','s2'),{
    words:['Show me the prompt!'], frames:Math.ceil((prompt.delay + prompt.frames/prompt.rate)*60)
  });
  await sound.unlock();
  const cast={side:1,id:'hamel',key:'s2',kind:'prompt'};
  sound.play('attack',cast);
  sound.play('intercept',cast);
  sound.play('hit',cast);
  sound.play('attack',{...cast,key:'s3',kind:'eval'});
  const lines=started.filter(source=>source.buffer?.length===prompt.frames || source.buffer?.length===evals.frames);
  assert.deepEqual(lines.map(source=>source.buffer.length),[prompt.frames,evals.frames]);
  assert.equal(lines[0].stopped, undefined);
  assert.equal(lines[1].startTime,lines[0].startTime+prompt.frames/prompt.rate);
});

test('every fighter has a recorded taunt with their roster caption and its actual duration', async t => {
  const {sound,started,tick}=mixer(t);
  await sound.unlock();
  for(const fighter of ROSTER){
    const clip=voiceClips[fighter.id+'Taunt'];
    assert.deepEqual(moveDialogue(fighter.id,'taunt'), {
      words:[fighter.taunt], frames:Math.ceil((clip.delay+clip.frames/clip.rate)*60)
    });
    assert.equal(sound.play('taunt',{id:fighter.id,side:0}),0);
    const voice=started.at(-1);
    assert.equal(voice.buffer.length,clip.frames);
    voice.onended();
    tick();
  }
});

test('every roster special starts its matching recorded dialogue on either seat', async t => {
  const {sound, started, tick} = mixer(t);
  await sound.unlock();
  for (const [side, fighter] of ROSTER.entries()) {
    for (const {key} of fighter.moves) {
      const clip = Object.entries(voiceClips).find(([name,c]) => (c.fighter ?? name) === fighter.id && c.key === key)?.[1];
      assert.ok(clip?.words.length, fighter.id + ' ' + key);
      assert.deepEqual(moveDialogue(fighter.id, key), {
        words:clip.words, frames:Math.ceil((clip.delay + clip.frames/clip.rate)*60)
      });
      const before = started.length;
      sound.play('attack',{id:fighter.id, key, side:side % 2});
      const voice = started.slice(before).find(n => n.buffer?.length === clip.frames);
      assert.ok(voice, fighter.id + ' ' + key);
      voice.onended();
      tick();
    }
  }
});

test('two seats can deliver the same taunt together, and muting stops both', async t => {
  const {sound,started,tick}=mixer(t);
  await sound.unlock();
  sound.play('taunt',{id:'chris',side:0,pan:.3});
  const first=started.at(-1);
  assert.equal(sound.play('taunt',{id:'chris',side:1,pan:-.3}),0);
  const second=started.at(-1);
  assert.equal(second.buffer,first.buffer);
  assert.equal(second.startTime,first.startTime);
  assert.equal(first.stopped,undefined);
  // The fighters have crossed sides. Their voices follow their positions.
  for (const [voice, pan] of [[first,.3],[second,-.3]]) {
    const panner = voice.outputs[0].outputs[0];
    assert.equal(panner.kind, 'panner');
    assert.equal(panner.pan.targets.at(-1).value, pan);
  }
  tick();
  sound.setMuted(true);
  assert.ok(first.stopped && second.stopped);
  const count=started.length;
  assert.equal(sound.play('taunt',{id:'bryan',side:1}),undefined);
  assert.equal(started.length,count);
  sound.setMuted(false);
  assert.equal(sound.play('taunt',{id:'hugo',side:0}),0);
  const fresh=started.at(-1);
  sound.play('roundEnd');
  assert.ok(fresh.stopped);
});

test('a power cuts only its own taunt and does not dismiss the other fighter’s line', async t => {
  const {sound,started,tick} = mixer(t);
  await sound.unlock();
  sound.play('taunt', {id:'hamel',side:0});
  const taunt = started.at(-1);
  sound.play('attack', {id:'bryan',side:1,key:'s3'});
  const bryan = started.find(n => n.buffer?.length === voiceClips.bryanS3.frames);
  assert.ok(bryan);
  tick();
  sound.play('attack', {id:'hamel',side:0,key:'s2'});
  const prompt = started.find(n => n.buffer?.length === voiceClips.prompt.frames);
  assert.ok(taunt.stopped && prompt);
  taunt.onended();
  assert.equal(bryan.stopped, undefined);
  assert.equal(prompt.stopped, undefined);
  sound.stopDialogue();
  assert.ok(prompt.stopped && bryan.stopped);
});

test('Every Street finishes, while the latest follow-up waits and both fighters’ effects stay on time', async t => {
  const {sound,started,tick} = mixer(t);
  await sound.unlock();
  const cast = key => sound.play('attack',{id:'bryan',side:1,key});
  const source = name => started.find(n=>n.buffer?.length === voiceClips[name].frames);
  cast('s1');
  const street = source('bryanS1');
  const end = street.startTime + voiceClips.bryanS1.frames / voiceClips.bryanS1.rate;
  tick();
  assert.ok(cast('s3') > 0);
  const math = source('bryanS3');
  assert.equal(math.startTime, end);
  tick();
  const before=started.length;
  const delay=cast('s2');
  const coffee=source('bryanS2');
  const effects=started.slice(before).filter(n=>n !== coffee);
  assert.ok(effects.some(n=>n.startTime < end - 1), 'Espresso Shot effects play on input');
  assert.equal(coffee.startTime,end);
  assert.ok(Math.abs(delay/60 - (end - effects[0].startTime)) < .06);
  assert.equal(street.stopped,undefined);
  assert.ok(math.stoppedAt < math.startTime, 'superseded call cannot leak any samples');
  sound.play('attack',{id:'hamel',side:0,key:'s3'});
  assert.ok(source('hamel').startTime < end);
  sound.play('roundEnd');
  assert.equal(street.stopped,undefined);
  assert.ok(coffee.stoppedAt < end, 'pending calls do not cross a round boundary');
});

test('muted Bryan captions follow combat ticks, and a taunt or a mute change clears the reservation', async t => {
  const {sound,started}=mixer(t);
  await sound.unlock();
  sound.setMuted(true);
  const fire=(type,key,tick)=>sound.play(type,{id:'bryan',key,side:1,tick});
  const before=started.length;
  fire('attack','s1',120);
  const delay=fire('attack','s3',180);
  assert.ok(Math.abs(delay - (voiceClips.bryanS1.frames/voiceClips.bryanS1.rate*60-60)) <= 1);
  assert.ok(fire('attack','s2',200) < delay);
  fire('taunt',null,201);
  assert.equal(fire('attack','s3',202),undefined);
  assert.equal(started.length,before);
  fire('attack','s1',360);
  sound.setMuted(false);
  assert.equal(fire('attack','s2',361),0);
});

test('Hugo finishes One Last Question before the first follow-up wave on a wide neutral cast', async t => {
  const {sound, started, now} = mixer(t);
  await sound.unlock();
  const move = ROSTER.find(f => f.id === 'hugo').moves.find(m => m.key === 's3');
  const events = playVolley(WORLD.right - WORLD.left, false, 'hugo', move.start + move.echoDelays.at(-1));
  const cast = events.find(e => e.type === 'attack' && e.key === move.key);
  const echo = events.find(e => e.type === 'release' && e.kind === move.kind && e.index === 1);
  assert.ok(cast && echo, 'expected the initial cast and its first follow-up wave');
  const echoTime = now() + (echo.tick - cast.tick) / 60;
  sound.play('attack', {...cast, id:'hugo'});
  const clip = voiceClips.hugoS3;
  const voice = started.find(source => source.buffer?.length === clip.frames);
  assert.ok(voice, 'expected the recorded question to play on cast');
  const end = voice.startTime + clip.frames / clip.rate;
  assert.ok(end <= echoTime, 'the first echo overlaps the spoken line by ' + Math.round((end - echoTime) * 1000) + ' ms');
});

test('a second Hugo special waits for the last question while its two echoes stay instrumental', async t => {
  const {sound, started, tick} = mixer(t);
  await sound.unlock();
  const play = (type, params) => sound.play(type, {id:'hugo', side:0, ...params});
  play('attack', {key:'s3'});
  const clip = voiceClips.hugoS3;
  const voice = started.find(source => source.buffer?.length === clip.frames);
  tick();
  assert.ok(play('attack', {key:'s2'}) > 0);
  assert.equal(voice.stopped, undefined);
  for (let index = 0; index < 3; index++) {
    const before = started.length;
    play('release', {kind:'question', index});
    assert.deepEqual(started.slice(before).map(source => source.kind), ['oscillator']);
  }
});

test('each venue plays its own loop once, even with repeated unlocks and scene updates', async t => {
  const {sound,requests,decodes,loops,started,tick} = mixer(t);
  for (const [i, id] of ['jupyter','pydata','aie','council'].entries()) {
    sound.setScene('fight', id);
    await sound.unlock();
    sound.setScene('fight', id);
    await sound.unlock();
    await settle();
    assert.deepEqual(requests.slice(i), [new URL('./venue-' + id + '.mp3', import.meta.url).href]);
    if (i) assert.ok(loops()[i-1].stopped);
    decodes[i].resolve({id, duration:32});
    await settle();
    const song = loops()[i];
    assert.equal(song.buffer.id, id);
    const pending = started.length;
    tick();
    assert.equal(started.length, pending, 'synth backing should stop after the recorded track starts');
  }
  sound.dispose();
  assert.ok(loops().every(loop=>loop.stopped));
});

test('a late decode cannot restore a song after the player switches stage or leaves the fight', async t => {
  const {sound,decodes,loops} = mixer(t);
  await sound.unlock();
  sound.setScene('fight','jupyter');
  await settle();
  sound.setScene('fight','pydata');
  await settle();
  decodes[0].resolve({id:'old', duration:60});
  await settle();
  assert.equal(loops().length, 0);
  sound.setScene('result');
  decodes[1].resolve({id:'later', duration:60});
  await settle();
  assert.equal(loops().length, 0);
});

test('failed decoding leaves a playable synthesized score and allows the next venue to load', async t => {
  const {sound,requests,decodes,started,tick,loops} = mixer(t);
  await sound.unlock();
  sound.setScene('fight','unknown');
  await settle();
  assert.equal(requests.length, 0);
  sound.setScene('fight','aie');
  await settle();
  decodes[0].reject(new Error('unsupported audio'));
  await settle();
  const pending = started.length;
  tick();
  assert.ok(started.length > pending);
  assert.equal(loops().length, 0);
  await sound.unlock();
  assert.equal(requests.length, 1, 'input activity must not retry a failing song every time');
  sound.setScene('fight','council');
  await settle();
  decodes[1].resolve({id:'council', duration:30});
  await settle();
  assert.equal(loops().at(-1).buffer.id, 'council');
});

test('an inaudible scene defers playback until the tab is visible and audio is enabled', async t => {
  const {sound,decodes,hidden,loops,tick} = mixer(t);
  await sound.unlock();
  sound.setScene('fight', 'jupyter');
  await settle();
  hidden(true);
  sound.setMuted(true);
  decodes[0].resolve({id:'jupyter', duration:32});
  await settle();
  assert.equal(loops().length, 0);
  sound.setMuted(false);
  await settle();
  assert.equal(loops().length, 0);
  hidden(false);
  await settle();
  assert.equal(loops().length, 1);
  tick();
  hidden(true);
  assert.ok(loops()[0].stopped);
  hidden(false);
  assert.ok(loops()[1].offset > 0, 'returning to the tab continues from the previous playhead');
  assert.equal(decodes.length, 1);
});

test('a venue recording stays dry and gets quieter when a fighter speaks', async t => {
  const {sound,decodes,loops,started} = mixer(t);
  sound.setScene('fight','aie');
  await sound.unlock();
  await settle();
  decodes[0].resolve({duration:45});
  await settle();
  const path = new Set(loops()[0].outputs);
  for (const node of path) for (const next of node.outputs) path.add(next);
  assert.ok([...path].some(node=>node.kind==='destination'));
  assert.ok([...path].every(node=>node.kind!=='delay'));
  const gains = [...path].filter(node=>node.kind==='gain').map(({gain})=>({
    gain, before:gain.targets.length, baseline:gain.value
  }));
  sound.play('attack',{id:'hamel', key:'s3'});
  const voice = started.find(n=>n.kind==='source' && !n.loop && n.buffer.length>8000);
  assert.ok(voice);
  const ducked = gains.find(({gain,before,baseline})=>gain.targets.slice(before).some(
    ({value,at})=>value < baseline && value > 0 && at <= voice.startTime
  ));
  assert.ok(ducked, 'music must dip by the first spoken sample');
  sound.play('taunt', {id:'bryan', side:1});
  const other = started.at(-1);
  voice.onended();
  assert.ok(ducked.gain.targets.at(-1).value < ducked.baseline, 'the opponent is still speaking');
  other.onended();
  const last = ducked.gain.targets.at(-1);
  assert.equal(last.value, ducked.baseline);
});


test('each super uses its own recording and captions on either seat, through a knockout', async t => {
  const {sound,started,tick}=mixer(t);
  await sound.unlock();
  for(const {id,super:move} of ROSTER){
    const clip=voiceClips[id+'Super'];
    if(!move){
      assert.equal(clip,undefined);
      assert.equal(moveDialogue(id,'super'),null);
      continue;
    }
    assert.equal(clip.fighter,id);
    assert.equal(clip.key,'super');
    assert.deepEqual(moveDialogue(id,'super'),{
      words:clip.words,frames:Math.ceil((clip.delay+clip.frames/clip.rate)*60)
    });
    assert.equal(clip.words.join(' ').replace(/[.!?]+$/,'').toLowerCase(),move.name.toLowerCase());
    assert.ok(!Object.values(voiceClips).some(c=>c!==clip && c.pcm===clip.pcm),id+' shares a recording');
    const voices=[];
    for(const side of [0,1]){
      tick();
      const from=started.length;
      sound.play('attack',{id,key:'super',side,pan:side?.4:-.4});
      const voice=started.slice(from).find(n=>n.outputs[0]?.outputs[0]?.kind==='panner');
      assert.equal(voice.buffer.length,clip.frames);
      voices.push(voice);
    }
    assert.equal(voices[0].buffer,voices[1].buffer);
    assert.notEqual(voices[0].outputs[0].outputs[0],voices[1].outputs[0].outputs[0]);
    sound.play('roundEnd');
    sound.setScene('result');
    assert.ok(voices.every(v=>!v.stopped),id+' final syllables must survive KO');
    voices.forEach(v=>v.onended());
  }
});


test('speech clears room in the hit effects and both voices stay above that gain', async t => {
  const {sound,started,tick}=mixer(t);
  await sound.unlock();
  const before=started.length;
  sound.play('hit',{side:1,key:'heavy',damage:12});
  const impact=started.slice(before).find(n=>n.kind==='oscillator' && n.outputs[0]?.outputs[0]?.kind==='gain');
  const effects=impact.outputs[0].outputs[0];
  const baseline=effects.gain.value;
  sound.play('attack',{id:'hamel',side:0,key:'s3'});
  sound.play('attack',{id:'bryan',side:1,key:'s2'});
  const getClip=clip=>started.find(n=>n.buffer?.length===clip.frames);
  const evals=getClip(voiceClips.hamel),bryan=getClip(voiceClips.bryanS2);
  assert.equal(evals.startTime,bryan.startTime);
  for(const line of [evals,bryan]) {
    const speechBus=line.outputs[0].outputs[0];
    assert.equal(speechBus.outputs[0],effects.outputs[0]);
    assert.notEqual(speechBus.outputs[0],effects);
  }
  const dip=effects.gain.targets.at(-1);
  assert.ok(dip.at<=evals.startTime && dip.value>0 && dip.value<baseline);
  tick();
  sound.play('attack',{id:'hamel',side:0,key:'s1'});
  const next=getClip(voiceClips.hamelS1);
  assert.equal(next.startTime,evals.startTime+voiceClips.hamel.frames/voiceClips.hamel.rate);
  evals.onended();
  assert.ok(effects.gain.targets.at(-1).value<baseline);
  bryan.onended();
  assert.ok(effects.gain.targets.at(-1).value<baseline);
  next.onended();
  assert.equal(effects.gain.targets.at(-1).value,baseline);
});


test('the last word of a taunt finishes over the next action', async t => {
  const {sound,started,advance}=mixer(t);
  await sound.unlock();
  sound.play('taunt',{id:'chris',side:1});
  const taunt=started.at(-1),clip=voiceClips.chrisTaunt;
  const end=taunt.startTime+clip.frames/clip.rate;
  advance(clip.frames/clip.rate-.42);
  const wait=sound.play('attack',{id:'chris',key:'s2',side:1});
  const next=started.find(n=>n.buffer?.length===voiceClips.chrisS2.frames);
  assert.equal(taunt.stopped,undefined);
  assert.equal(next.startTime,end);
  assert.ok(wait>0 && wait<=29);
});
