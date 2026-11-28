import assert from 'node:assert/strict';
import test from 'node:test';
import {loadArtImage} from './artwork.mjs';
import {preloadPower} from './power-fx.mjs';
import {preloadAddon} from './addon-fx.mjs';
import {drawFighter, preloadFighters} from './fighters.mjs';
import {drawEffects} from './stage.mjs';

function fakeImages(t) {
  const requests = [];
  const originalImage = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  class FakeImage {
    constructor() {
      this.naturalWidth = this.naturalHeight = 100;
      requests.push(this);
    }
  }
  Object.defineProperty(globalThis, 'Image', {value: FakeImage, configurable: true});
  t.after(() => {
    if (originalImage) Object.defineProperty(globalThis, 'Image', originalImage);
    else delete globalThis.Image;
  });
  return requests;
}

test('effect atlases share in-flight requests and recover after a transient failure', async t => {
  fakeImages(t);
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const atlases = [['./power-fx.webp', preloadPower], ['./addon-fx.webp', preloadAddon]];
  for (const [url, preload] of atlases) {
    const initial = preload();
    const failed = loadArtImage(url);
    assert.equal(failed.image, initial);
    assert.equal(preload(), initial);
    initial.onerror();
    assert.equal(await failed.promise, false);
    assert.equal(preload(), initial);

    now += 15000;
    const next = preload();
    const retry = loadArtImage(url);
    assert.notEqual(next, initial);
    assert.equal(next, retry.image);
    await next.onload();
    assert.equal(await retry.promise, true);
    now += 20000;
    assert.equal(preload(), next);
  }
});

test('an explicit picker retry immediately reloads only the fighter that failed decoding', async t => {
  const requests = fakeImages(t);
  const initial = preloadFighters();
  const failed = requests.find(image => image.src === './cel-hugo.webp');
  failed.decode = async () => { throw new Error('Invalid image'); };
  const rejected = assert.rejects(initial, /Could not load fighter art: hugo/);
  await Promise.all(requests.map(image => image.onload()));
  await rejected;

  const count = requests.length;
  assert.equal(drawFighter(null, 'hugo', 0, 0), null);
  assert.equal(requests.length, count);
  const retry = preloadFighters();
  const concurrent = preloadFighters();
  assert.equal(requests.length, count + 1);
  const replacement = requests.at(-1);
  assert.equal(replacement.src, failed.src);
  await replacement.onload();
  await Promise.all([retry, concurrent]);
});

test('an interrupted High Signal cast from an older room snapshot can finish rendering', () => {
  const fighter = {id:'hugo', side:0, facing:1, x:390, y:600, action:null};
  const effect = {type:'cast', owner:0, kind:'signal', x:428, y:496, ttl:1, life:19};
  const ctx = {save() {}, restore() {}};
  drawEffects(ctx, {fighters:[fighter], effects:[effect]});
});
