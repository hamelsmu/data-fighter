import { voiceClips } from './voice-clips.mjs';
import { fighterById } from './roster.mjs';

// The venue recordings share the music bus with the synthesized menu and result cues.
const venueTracks = new Map([
  ['aie', './venue-aie.mp3'], ['jupyter', './venue-jupyter.mp3'],
  ['pydata', './venue-pydata.mp3'], ['council', './venue-council.mp3'],
]);
const musicLevel = 0.48, effectsLevel = 0.87;
const PREF = 'data-fighter.sound-muted';
const midi = n => 440 * 2 ** ((n - 69) / 12);
const chords = [[50, 53, 57, 64], [46, 53, 57, 60], [48, 55, 58, 62], [45, 52, 55, 61]];
const leads = [[69, 72, 76], [65, 69, 72], [67, 70, 74], [64, 67, 73]];

function loadMute() {
  try { return globalThis.localStorage?.getItem(PREF) === '1'; }
  catch { return false; }
}

const linesByMove = new Map(Object.entries(voiceClips).map(([id, clip]) => [
  (clip.fighter ?? id) + ':' + clip.key, clip
]));
export function moveDialogue(id, key) {
  const clip = linesByMove.get(id + ':' + key);
  if (!clip) return null;
  const words = clip.words ?? [fighterById.get(id).taunt];
  return { words, frames: Math.ceil((clip.delay + clip.frames / clip.rate) * 60) };
}

export function createAudio() {
  let ctx, master, music, fx, limiter, echo, echoLevel, noiseBuffer;
  let scene = 'menu', muted = loadMute(), disposed = false;
  let timer = null, nextBeat = 0, step = 0, musicChannel = null;
  const sceneGain = { menu: 1.5, fight: 1, result: 0.85 };
  const lastEffect = new Map();
  const lastVolleyRelease = [null, null];
  const voiceBuffers = new Map();
  const voices = new Set();
  const voicePans = [];
  let track = null, decoding = null;
  const now = () => ctx.currentTime;

  function volume(param, value, at, fade = 0.025) {
    param.cancelScheduledValues(at);
    param.setTargetAtTime(value, at, fade);
  }

  function prepare() {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio || disposed) return false;
    ctx = new Audio({latencyHint: 'interactive'});
    master = ctx.createGain();
    music = ctx.createGain();
    fx = ctx.createGain();
    limiter = ctx.createDynamicsCompressor();
    echo = ctx.createDelay(1);
    echoLevel = ctx.createGain();
    master.gain.value = muted ? 0 : 0.68;
    music.gain.value = musicLevel;
    fx.gain.value = effectsLevel;
    limiter.threshold.value = -15;
    limiter.knee.value = 14;
    limiter.ratio.value = 5;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.13;
    echo.delayTime.value = 0.187;
    echoLevel.gain.value = 0.11;
    echo.connect(echoLevel).connect(music);
    music.connect(limiter);
    fx.connect(limiter);
    if (ctx.createStereoPanner) {
      for (let side = 0; side < 2; side++) {
        voicePans[side] = ctx.createStereoPanner();
        voicePans[side].connect(limiter);
      }
    }
    limiter.connect(master).connect(ctx.destination);

    const length = ctx.sampleRate;
    noiseBuffer = ctx.createBuffer(1, length, length);
    const samples = noiseBuffer.getChannelData(0);
    let seed = 17729;
    for (let i = 0; i < samples.length; i++) {
      seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
      samples[i] = seed / 2147483648 - 1;
    }
    globalThis.document?.addEventListener('visibilitychange', visibility);
    ctx.addEventListener?.('statechange', refreshClock);
    return true;
  }

  function resetChannel(dry = false) {
    if (!ctx) return;
    if (musicChannel) {
      const old = musicChannel;
      volume(old.gain, 0, now(), 0.04);
      setTimeout(() => { old.disconnect(); }, 450);
    }
    musicChannel = ctx.createGain();
    musicChannel.gain.setValueAtTime(0, now());
    musicChannel.gain.linearRampToValueAtTime(sceneGain[scene], now() + 0.22);
    musicChannel.connect(music);
    if (!dry) musicChannel.connect(echo);
    step = 0;
    nextBeat = now() + 0.035;
  }

  function mixForDialogue(active, time) {
    // Keep the impact and venue audible under the words. Both voices bypass these gains.
    const fade = active ? .012 : .13;
    volume(music.gain, musicLevel * (active ? .29 : 1), time, fade);
    volume(fx.gain, effectsLevel * (active ? .56 : 1), time, fade);
  }

  function cancelVoice(voice, time) {
    voices.delete(voice);
    if (!voice.source) return; // Captions are also scheduled when sound is off.
    if (voice.start > time) voice.source.stop(time);
    else {
      volume(voice.env.gain, 0, time, 0.006);
      voice.source.stop(time + 0.032);
    }
  }

  function stopVoice(roundEnding = false) {
    if (!voices.size) return;
    const time = ctx?.currentTime ?? 0;
    for (const voice of voices) {
      // Let the winning move finish, but discard any unplayed follow-up.
      if (roundEnding && voice.source && (!voice.deferred || voice.start <= time) && voice.clip.key !== 'taunt') continue;
      cancelVoice(voice, time);
    }
    if (ctx && !voices.size) mixForDialogue(false, time);
  }

  function speak(clip, {side = 0, pan = 0, tick}, audible) {
    const time = audible ? now() : (tick ?? 0) / 60;
    const at = time + .004 + clip.delay;
    let start = at;
    for (const other of voices) {
      if (other.side !== side) continue;
      // Finish this fighter’s spoken special. Keep only the latest unplayed follow-up.
      // A taunt can interrupt or be interrupted. Let its last word ring out when nearly done.
      const specialToSpecial = clip.key !== 'taunt' && other.clip.key !== 'taunt';
      const finishing = time >= other.start && other.end - time <= .48;
      if (Boolean(other.source) === audible && (specialToSpecial || finishing) &&
          (!other.deferred || other.start <= time) && time < other.end) {
        start = Math.max(at, other.end);
      } else cancelVoice(other, time);
    }
    const voice = {clip, side, start, end:start + clip.frames / clip.rate, deferred:start > at};
    voices.add(voice);
    const delay = Math.ceil((start - at) * 60);
    if (!audible) return delay || undefined;
    let buffer = voiceBuffers.get(clip);
    if (!buffer) {
      // Unpack the embedded PCM synchronously so even the first cast plays on time offline.
      const bytes = atob(clip.pcm);
      buffer = ctx.createBuffer(1, clip.frames, clip.rate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        const offset = i * 2;
        const value = bytes.charCodeAt(offset) | (bytes.charCodeAt(offset + 1) << 8);
        samples[i] = (value >= 32768 ? value - 65536 : value) / 32768;
      }
      voiceBuffers.set(clip, buffer);
    }
    const source = ctx.createBufferSource();
    const env = ctx.createGain();
    source.buffer = buffer;
    env.gain.value = 1.10;
    const panner = voicePans[side];
    if (panner) {
      panner.pan.cancelScheduledValues(start);
      panner.pan.setTargetAtTime(Math.max(-.45, Math.min(.45, pan)), start, .012);
    }
    source.connect(env).connect(panner ?? limiter);
    Object.assign(voice, {source, env});
    source.onended = () => {
      if (voices.delete(voice) && !voices.size) mixForDialogue(false, now());
      source.disconnect();
      env.disconnect();
    };
    mixForDialogue(true, Math.max(time, start - 0.045));
    source.start(start);
    return delay;
  }

  function gainEnvelope(dest, at, duration, amplitude, attack, hold = 0) {
    const env = ctx.createGain();
    const peak = Math.max(0.0002, amplitude);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.linearRampToValueAtTime(peak, at + attack);
    if (hold) env.gain.setValueAtTime(peak, at + attack + hold);
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    env.connect(dest);
    return env;
  }

  function tone(dest, at, hz, endHz, dur, amp, wave = 'sine', cutoff = 0, attack = 0.005, hold = 0) {
    const osc = ctx.createOscillator();
    const env = gainEnvelope(dest, at, dur, amp, attack, hold);
    osc.type = wave;
    osc.frequency.setValueAtTime(hz, at);
    if (hz !== endHz) osc.frequency.exponentialRampToValueAtTime(endHz, at + dur);
    let filter;
    if (cutoff) {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoff, at);
      filter.frequency.exponentialRampToValueAtTime(Math.max(hz, cutoff * 0.34), at + dur);
      filter.Q.value = 0.72;
      osc.connect(filter).connect(env);
    } else osc.connect(env);
    osc.onended = () => { osc.disconnect(); filter?.disconnect(); env.disconnect(); };
    osc.start(at);
    osc.stop(at + dur + 0.012);
  }

  function hiss(dest, at, dur, amp, low, high, mode = 'bandpass', attack = 0.003) {
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const env = gainEnvelope(dest, at, dur, amp, attack);
    src.buffer = noiseBuffer;
    filter.type = mode;
    filter.Q.value = mode === 'bandpass' ? 1.1 : 0.707;
    filter.frequency.setValueAtTime(low, at);
    filter.frequency.exponentialRampToValueAtTime(high, at + dur);
    src.connect(filter).connect(env);
    src.onended = () => { src.disconnect(); filter.disconnect(); env.disconnect(); };
    src.start(at, ((at * 1.731) % 0.48));
    src.stop(at + dur + 0.01);
  }

  function kick(dest, at, amp) {
    tone(dest, at, 138, 41, 0.19, amp);
    tone(dest, at, 480, 115, 0.026, amp * 0.25, 'triangle');
  }

  function snare(dest, at, amp) {
    hiss(dest, at, 0.12, amp, 2900, 1070);
    tone(dest, at, 192, 126, 0.11, amp * 0.54, 'triangle');
    hiss(dest, at + 0.021, 0.066, amp * 0.65, 5300, 2300, 'highpass');
  }

  function beat(at, index) {
    const playing = scene === 'fight';
    const bar = Math.floor(index / 16) % 8, slot = index % 16;
    const harmony = Math.floor(bar / 2);
    const root = chords[harmony][0];
    const channel = musicChannel;
    if (scene === 'result') {
      if (index >= 32) return;
      if (index === 0 || index === 16) {
        const chord = index === 0 ? [50, 57, 64, 69] : [50, 57, 62, 66, 69];
        chord.forEach((n, i) => tone(channel, at + i * 0.055, midi(n), midi(n), 1.4, 0.13, 'triangle', 2100, 0.026, 0.2));
      }
      if ([2, 6, 10, 14, 18].includes(index)) {
        const n = [62, 65, 69, 72, 74][Math.floor((index - 2) / 4)];
        tone(channel, at, midi(n), midi(n), 0.58, 0.17, 'sine');
      }
      return;
    }
    if (slot === 0 || (playing && (slot === 10 || (bar % 2 && slot === 7)))) kick(channel, at, playing ? 0.43 : 0.24);
    if (slot === 4 || slot === 12) snare(channel, at, playing ? 0.36 : 0.16);
    if ((playing && slot % 2 === 0) || slot % 4 === 2) {
      const open = playing && slot === 14 && bar % 2;
      hiss(channel, at, open ? 0.13 : 0.046, playing ? 0.16 : 0.10, 7700, 5700, 'highpass');
    }
    if (playing && bar === 7 && slot >= 13) snare(channel, at, 0.12 + (slot - 13) * 0.04);
    const bassSlots = playing ? [0, 3, 6, 10, 14] : [0, 7, 10];
    const bassIndex = bassSlots.indexOf(slot);
    if (bassIndex !== -1) {
      const offset = (playing ? [0, 0, 7, 0, 12] : [0, 7, 12])[bassIndex];
      const hz = midi(root - 12 + offset);
      tone(channel, at, hz, hz * 0.997, playing ? 0.20 : 0.39, playing ? 0.28 : 0.19, 'sawtooth', playing ? 670 : 410, 0.008);
    }
    if (slot === 2 || slot === (playing ? 11 : 12)) {
      chords[harmony].slice(1).forEach((n, i) => {
        const hz = midi(n + (playing ? 0 : 12));
        tone(channel, at + i * 0.012, hz * 0.999, hz, playing ? 0.19 : 0.64, playing ? 0.073 : 0.059, 'triangle', 2000, 0.012);
      });
    }
    if (bar % 2 && [3, 8, 14].includes(slot)) {
      const n = leads[harmony][[3, 8, 14].indexOf(slot)] + (playing && bar === 7 ? 12 : 0);
      tone(channel, at, midi(n), midi(n), 0.28, playing ? 0.082 : 0.068, 'sine', 0, 0.009);
    }
  }

  function schedule() {
    if (!ctx || ctx.state !== 'running' || muted || globalThis.document?.hidden) return;
    const t = now();
    if (nextBeat < t - 0.08) nextBeat = t + 0.015;
    const interval = 15 / (scene === 'fight' ? 128 : scene === 'menu' ? 88 : 100);
    while (nextBeat < t + 0.12) {
      beat(nextBeat, step++);
      nextBeat += interval;
    }
    if (scene === 'result' && step >= 32) stopClock();
  }

  function stopClock() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  async function loadTrack(song) {
    song.request = new AbortController();
    try {
      const response = await fetch(import.meta.resolve(song.url), {signal:song.request.signal});
      if (!response.ok) return;
      const data = await response.arrayBuffer();
      // Browsers cannot cancel an in-progress audio decode. Decode at most one
      // theme at a time, and keep a buffer only while its venue is selected.
      if (decoding) await decoding.catch(() => {});
      if (song !== track) return;
      decoding = ctx.decodeAudioData(data);
      try {
        const buffer = await decoding;
        if (song !== track) return;
        song.buffer = buffer;
      } finally { decoding = null; }
      refreshClock();
    } catch { /* The synthesized fight score continues if the file is unavailable. */ }
  }

  function pauseTrack() {
    if (!track?.source) return;
    track.offset = (now() - track.startedAt) % track.buffer.duration;
    track.source.stop(now() + 0.045);
    track.source = null;
  }

  function refreshClock() {
    if (!ctx || disposed || muted || ctx.state !== 'running' || globalThis.document?.hidden) {
      stopClock();
      pauseTrack();
      return;
    }
    if (track && !track.request) loadTrack(track);
    if (track?.buffer) {
      if (track.source) return;
      stopClock();
      resetChannel(true);
      const source = ctx.createBufferSource();
      source.buffer = track.buffer;
      source.loop = true;
      source.connect(musicChannel);
      source.onended = () => source.disconnect();
      track.source = source;
      track.startedAt = now() - track.offset;
      source.start(now(), track.offset);
      return;
    }
    if (timer !== null || (scene === 'result' && step >= 32)) return;
    if (!musicChannel) resetChannel();
    nextBeat = Math.max(nextBeat, now() + 0.018);
    timer = setInterval(schedule, 42);
    schedule();
  }

  function visibility() {
    if (!ctx || disposed) return;
    if (muted || globalThis.document?.hidden) stopVoice();
    volume(master.gain, muted || globalThis.document?.hidden ? 0 : 0.68, now(), 0.013);
    refreshClock();
  }

  function setScene(value, venue) {
    if (!['fight','result','menu'].includes(value) || disposed) return;
    const url = value === 'fight' ? venueTracks.get(venue) : undefined;
    if (value === scene && url === track?.url) return;
    stopVoice(value === 'result');
    pauseTrack();
    track?.request?.abort();
    track = url ? {url, offset:0} : null;
    scene = value;
    resetChannel();
    refreshClock();
  }

  function setMuted(value) {
    if (muted !== Boolean(value)) stopVoice();
    muted = Boolean(value);
    try { globalThis.localStorage?.setItem(PREF, muted ? '1' : '0'); } catch {}
    visibility();
  }

  async function unlock() {
    if (disposed) return false;
    try {
      if (!ctx && !prepare()) return false;
      if (ctx.state !== 'running') await ctx.resume();
      refreshClock();
      return ctx.state === 'running';
    } catch { return false; }
  }

  function pitched(at, notes, stride, dur, amp, wave = 'triangle') {
    notes.forEach((note, i) => tone(fx, at + i * stride, midi(note), midi(note), dur, amp, wave, 2800));
  }

  function signature(at, detail) {
    const {id, key} = detail;
    if(key==='super'){
      const notes={hamel:[50,62,69],shreya:[55,65,74],chris:[53,57,69],hugo:[48,55,67],charles:[48,60,72,84]}[id];
      if(!notes)return false;
      pitched(at,notes,.04,.15,.21);
      hiss(fx,at+.06,.15,.25,750,4300);
      return true;
    }
    const idx = ['s1', 's2', 's3'].indexOf(key);
    if (idx < 0) return false;
    switch (id) {
      case 'hamel':
        if (idx === 0) { // A scanner sweeps the screen and locks to its target.
          tone(fx, at, 1500, 460, 0.24, 0.23, 'sine');
          pitched(at + 0.18, [78, 85], 0.045, 0.07, 0.18);
        } else if (idx === 1) {
          hiss(fx, at, 0.15, 0.31, 860, 4200);
        } else {
          for (let i = 0; i < 3; i++) {
            const t = at + i * 0.094;
            tone(fx, t, 360 + i * 35, 220, 0.087, 0.23, 'sawtooth', 1600);
            tone(fx, t, 1900, 830, 0.071, 0.11, 'triangle');
          }
        }
        break;
      case 'shreya':
        if (idx === 0) {
          for (let i = 0; i < 3; i++) hiss(fx, at + i * 0.038, 0.09, 0.53, 1300, 5700);
        } else if (idx === 1) {
          tone(fx, at, 410, 890, 0.35, 0.17, 'triangle');
          tone(fx, at, 415, 560, 0.35, 0.14, 'triangle');
        } else {
          // Rustle on startup. Each bird chirps when its projectile launches.
          hiss(fx, at, 0.12, 0.18, 1100, 3050);
        }
        break;
      case 'chris':
        if (idx === 0) {
          for (let i = 0; i < 3; i++) {
            hiss(fx, at + i * 0.042, 0.065, 0.50, 2500, 7900, 'highpass');
            tone(fx, at + i * 0.042, 970, 280, 0.04, 0.22, 'triangle');
          }
        } else if (idx === 1) {
          hiss(fx, at, 0.13, 0.32, 950, 3700);
          kick(fx, at + 0.084, 0.5);
          hiss(fx, at + 0.087, 0.10, 0.60, 2800, 810);
        } else {
          // The Return key clicks before the command leaves Chris's hand.
          hiss(fx, at, 0.036, 0.22, 3100, 900);
        }
        break;
      case 'hugo':
        if (idx === 0) {
          for (let i = 0; i < 3; i++) {
            const t = at + i * 0.084;
            tone(fx, t, 275 + i * 20, 500 - i * 35, 0.16, 0.23, 'triangle', 1550);
            tone(fx, t, 820, 510, 0.13, 0.09);
          }
        } else if (idx === 1) {
          tone(fx, at, 920, 91, 0.41, 0.22, 'triangle');
          hiss(fx, at, 0.27, 0.33, 5500, 580);
        }
        break;
      case 'bryan':
        if (idx === 0) {
          for (let i = 0; i < 4; i++) {
            const t = at + i * 0.079;
            tone(fx, t, i % 2 ? 112 : 140, 52, 0.11, 0.32, 'triangle');
            hiss(fx, t, 0.071, 0.36, 1900, 740);
          }
        } else if (idx === 1) {
          hiss(fx, at, 0.26, 0.45, 1900, 6300, 'highpass', 0.025);
          pitched(at + 0.05, [82, 89], 0.045, 0.16, 0.18);
        } else pitched(at, [62, 68, 74, 80, 86], 0.053, 0.18, 0.23);
        break;
      case 'charles':
        if (key === 's1') pitched(at, [67, 74], .045, .075, .14);
        break;
      default: return false;
    }
    return true;
  }

  function play(type, detail = {}) {
    if (disposed || globalThis.document?.hidden) return;
    const {id, key} = detail;
    const clip = (type === 'taunt' || type === 'attack') &&
      linesByMove.get(id + ':' + (type === 'taunt' ? 'taunt' : key));
    if (!ctx || muted || ctx.state !== 'running') {
      if (type === 'roundEnd' || type === 'roundStart') stopVoice();
      if (clip) return speak(clip, detail, false);
      return;
    }
    const at = now() + 0.004;
    // A relay packet can contain both a normal and a signature from the same fighter.
    const cue = type === 'attack' && ['s1', 's2', 's3', 'super'].includes(key) ? key : '';
    const guardKey = type + (detail.side ?? '') + (type === 'release' ? detail.kind + detail.index : cue);
    if (at - (lastEffect.get(guardKey) ?? -10) < (type === 'move' ? 0.075 : 0.018)) return;
    lastEffect.set(guardKey, at);
    const delay = clip ? speak(clip, detail, true) : undefined;
    if (detail.kind === 'speculativeStrike' && detail.index === 0 && (type === 'hit' || type === 'block')) {
      // The draft jab either verifies the combo (rising) or rolls it back (falling).
      tone(fx, at + .065, 590, type === 'hit' ? 885 : 295, .075, .16, 'triangle');
    }
    switch (type) {
      case 'select': pitched(at, [74, 81], 0.046, 0.13, 0.23); break;
      case 'move': tone(fx, at, 510, 790, 0.052, 0.15, 'triangle'); break;
      case 'confirm': pitched(at, [62, 69, 74], 0.046, 0.19, 0.30); break;
      case 'attack': {
        if (signature(at, detail)) break;
        hiss(fx, at, key === 'heavy' ? 0.22 : 0.10, 0.47, 850, key === 'heavy' ? 2800 : 4800);
        break;
      }
      case 'release': {
        const {kind, index = 0, side = 0} = detail;
        if (kind !== 'quail' && kind !== 'python' && kind !== 'question') break;
        if (!Number.isInteger(index) || index < 0 || index >= (kind === 'python' ? 2 : 3)) break;
        // A relay can deliver a volley in one packet. Keep each release audible.
        const previous = lastVolleyRelease[side];
        const when = previous?.kind === kind && previous.index === index - 1 ? Math.max(at, previous.when + 0.075) : at;
        lastVolleyRelease[side] = {kind, index, when};
        if (kind === 'quail') {
          tone(fx, when, 1880 - index * 83, 1120 + index * 100, 0.072, 0.22);
          hiss(fx, when, 0.055, 0.25, 1800, 4100);
        } else if (kind === 'question') {
          // Each follow-up inflects upward a little more than the last.
          const hz = midi(60 + 3 * index);
          tone(fx, when, hz, hz * 1.5, 0.16, 0.22, 'triangle', 1800);
        } else if (index === 0) pitched(when, [60], 0, 0.11, 0.21);
        else pitched(when, [67, 72], 0.045, 0.10, 0.19);
        break;
      }
      case 'hit': {
        const hard = key === 'heavy' || /^s[123]$/.test(key ?? '') || detail.damage >= 10;
        tone(fx, at, hard ? 162 : 215, hard ? 37 : 63, hard ? 0.22 : 0.13, hard ? 0.73 : 0.57);
        hiss(fx, at, hard ? 0.17 : 0.095, 0.90, hard ? 2400 : 3800, 550);
        tone(fx, at, 840, 255, 0.041, 0.33, 'triangle');
        // The cube latches only when somebody is actually caught, including on a return.
        if (detail.kind === 'sandbox' || detail.countered === 'sandbox') pitched(at + .09, [79, 67], .05, .085, .23);
        if (hard) hiss(fx, at + 0.016, 0.053, 0.49, 6000, 2400, 'highpass');
        break;
      }
      case 'launch': case 'spike':
        hiss(fx, at, .22, .38, type==='launch'?820:4400, type==='launch'?4200:630);
        break;
      case 'roofBreak':
        // The underside takes the blow, then cracks across the slab over the next five frames.
        hiss(fx, at, .052, .73, 3200, 1100);
        tone(fx, at, 153, 126, .14, .37, 'triangle', 900, .002, .012);
        hiss(fx, at + .008, .14, 1.02, 760, 245);
        hiss(fx, at + .017, .040, .43, 4900, 2400, 'highpass');
        hiss(fx, at + .034, .080, .64, 1510, 635);
        hiss(fx, at + .063, .105, .60, 2460, 810);
        hiss(fx, at + .11, .31, .17, 510, 1050, 'bandpass', .075);
        // Grit scrapes the rim in clusters. A last piece falls back through the hole.
        for (const [delay, hz, gain] of [
          [.132, 670, .64], [.165, 1530, .44], [.219, 930, .43], [.284, 510, .62],
          [.312, 1780, .39], [.409, 810, .40], [.557, 560, .51], [.584, 1450, .28]
        ]) hiss(fx, at + delay, .073, gain, hz * 1.7, hz * .69);
        break;
      case 'wall':
        hiss(fx, at, .11, .49, 5100, 1100);tone(fx, at, 380, 125, .10, .33, 'triangle');
        break;
      case 'bounce': case 'land':
        kick(fx, at, type==='bounce'?.46:.29);
        hiss(fx, at, .10, .21, 1300, 330);break;
      case 'intercept':
        // The shell snaps shut. The low outward sweep starts as hitstop lifts.
        hiss(fx, at, 0.04, 0.72, 5100, 2300, 'highpass');
        tone(fx, at, 1410, 530, 0.075, 0.28, 'triangle');
        kick(fx, at + 0.083, 0.46);
        hiss(fx, at + 0.083, 0.17, 0.48, 780, 4900);
        break;
      case 'block':
        tone(fx, at, 440, 300, 0.13, 0.41, 'triangle');
        tone(fx, at, 879, 739, 0.17, 0.31);
        hiss(fx, at, 0.078, 0.85, 5200, 1700);
        break;
      case 'suddenDeath':
        tone(fx, at, 784, 784, 0.12, 0.35, 'triangle');
        tone(fx, at + 0.16, 587, 587, 0.21, 0.37, 'triangle');
        break;
      case 'roundStart':
        stopVoice();
        pitched(at, [57, 64, 69], 0.075, 0.18, 0.27, 'sawtooth');
        kick(fx, at + 0.15, 0.42);
        break;
      case 'roundEnd':
        stopVoice(true);
        kick(fx, at, 0.55);
        tone(fx, at + 0.04, 220, 54, 0.49, 0.34, 'triangle');
        break;
      case 'matchEnd':
        pitched(at, [62, 69, 74, 78], 0.085, 0.42, 0.28);
        break;
    }
    return delay;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopVoice();
    pauseTrack();
    track?.request?.abort();
    track = null;
    voiceBuffers.clear();
    stopClock();
    globalThis.document?.removeEventListener('visibilitychange', visibility);
    ctx?.removeEventListener?.('statechange', refreshClock);
    if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
  }

  return { unlock, setMuted, setScene, play, stopDialogue:stopVoice, dispose, get muted() { return muted; }, get ready() { return ctx?.state === 'running'; } };
}
