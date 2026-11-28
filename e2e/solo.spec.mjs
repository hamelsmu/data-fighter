import { test, expect, openSignedInGame, baseURL, offlineURL } from './fixtures.mjs';

const snapshot = page => page.evaluate(() => window.dataFighter.snapshot());

async function chooseFighters(page, { watch = false } = {}) {
  await page.getByRole('button', { name: watch ? /Watch a match/ : /Play vs CPU/ }).click();
  const roster = page.getByRole('group', { name: 'Fighters' });
  await roster.getByRole('button', { name: 'Shreya Shankar' }).click();
  await page.getByRole('button', { name: /Choose fighter/ }).click();
  const self = roster.getByRole('button', { name: 'Shreya Shankar' });
  await expect(self).toBeDisabled();
  await roster.getByRole('button', { name: 'Hamel Husain' }).click();
  const level = page.getByLabel('CPU level');
  await expect(level).toHaveValue(watch ? 'normal' : 'easy');
  if (watch) await level.selectOption('hard');
  await page.getByRole('button', { name: /Start fight/ }).click();
  await expect(page.locator('#hud0 .hudname')).toHaveText('Shreya Shankar');
  await expect(page.locator('#hud1 .hudname')).toHaveText('Hamel Husain');
}

test('rolling down through forward and pressing Jab fires Peer Review from the keyboard', async ({ page }) => {
  await page.clock.install({time:0});
  await page.clock.pauseAt(1000);
  await openSignedInGame(page);
  await chooseFighters(page);
  await page.clock.runFor(1600);
  expect((await snapshot(page)).match.phase).toBe('fight');
  await page.keyboard.down('ArrowDown');
  await page.clock.runFor(32);
  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(32);
  await page.keyboard.up('ArrowDown');
  await page.clock.runFor(32);
  await page.keyboard.down('j');
  await page.clock.runFor(32);
  await page.keyboard.up('j');
  await page.keyboard.up('ArrowRight');
  const player=(await snapshot(page)).match.fighters[0];
  expect(player.action.kind).toBe('paper');
  await expect(page.locator('#moveNotice span').first()).toHaveText('Peer Review');
});

test('solo pause stops the match clock and Resume returns control to the player', async ({ page }) => {
  await page.clock.install();
  await openSignedInGame(page);
  expect(new URL(page.url()).origin).toBe(new URL(baseURL).origin);
  await chooseFighters(page);
  await page.clock.runFor(1800);
  expect((await snapshot(page)).match.phase).toBe('fight');

  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await expect(page.locator('#fightBasics')).toContainText('L guard');
  const paused = await snapshot(page);
  expect(paused.paused).toBe(true);
  await page.clock.runFor(1200);
  expect((await snapshot(page)).match.tick).toBe(paused.match.tick);

  await page.getByRole('button', { name: 'Resume' }).click();
  await page.clock.runFor(300);
  const resumed = await snapshot(page);
  expect(resumed.paused).toBe(false);
  expect(resumed.overlay).toBeNull();
  expect(resumed.match.tick).toBeGreaterThan(paused.match.tick);
  await page.keyboard.press('o');
  await expect(page.locator('#moveNotice span').first()).toHaveText('Quail Storm');
});

test('choosing solo while online rooms load keeps the solo selection', async ({ page }) => {
  await openSignedInGame(page);
  const pending = Promise.withResolvers();
  await page.route('**/room-ui.mjs', route => pending.resolve(route), { times: 1 });
  await page.getByRole('button', { name: /Play online/ }).click();
  const request = await pending.promise;
  await page.getByRole('button', { name: /Play vs CPU/ }).click();
  const fighters = page.getByRole('group', { name: 'Fighters' });
  await fighters.getByRole('button', { name: 'Shreya Shankar' }).click();

  // Finish the pending import after the player has already chosen a solo fighter.
  await request.continue();
  await page.evaluate(() => import('./room-ui.mjs').then(() => new Promise(requestAnimationFrame)));
  await expect(fighters).toBeVisible();
  await page.getByRole('button', { name: /Choose fighter/ }).click();
  await fighters.getByRole('button', { name: 'Hamel Husain' }).click();
  await page.getByRole('button', { name: /Start fight/ }).click();
  await expect(page.locator('#hud0 .hudname')).toHaveText('Shreya Shankar');
  await expect.poll(async () => (await snapshot(page)).match?.phase).toBe('fight');
  await page.keyboard.press('o');
  await expect(page.locator('#moveNotice span').first()).toHaveText('Quail Storm');
});

test('an exhibition scores real rounds, announces the winner, and starts a fresh rematch', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install();
  await openSignedInGame(page);
  await chooseFighters(page, { watch: true });
  const finishedRounds = new Map();
  const startedRounds = new Set();
  let state = await snapshot(page);

  // Each jump fits within the game's 120 ms frame cap. Both CPU fighters and every
  // combat tick run normally, with up to six simulation ticks per rendered frame.
  while (state.match.phase !== 'matchOver' && state.match.tick < 11_000) {
    if (state.match.phase === 'fight') startedRounds.add(state.match.round);
    if (state.match.phase === 'roundOver' && !finishedRounds.has(state.match.round)) {
      finishedRounds.set(state.match.round, state.match.wins);
      const side = state.match.roundWinner;
      await expect(page.locator('#moveNotice span').nth(side)).toHaveText(state.match.fighters[side].name + ' wins the round');
    }
    for (let i = 0; i < 5; i++) await page.clock.fastForward(100);
    state = await snapshot(page);
  }

  const { round, wins, winner, fighters } = state.match;
  expect(state.match.phase).toBe('matchOver');
  expect([2, 3]).toContain(round);
  expect([...startedRounds]).toContain(1);
  expect([...startedRounds]).toContain(2);
  for (let n = 1; n <= round; n++) {
    expect(finishedRounds.get(n)?.reduce((a, b) => a + b, 0)).toBe(n);
  }
  expect(wins[winner]).toBe(2);
  expect(wins[1 - winner]).toBe(round - 2);
  await expect(page.getByRole('heading', { name: fighters[winner].name + ' wins' })).toBeVisible();
  const rows = page.getByRole('list', { name: 'Round results' }).getByRole('listitem');
  await expect(rows).toHaveCount(round);
  for (const [i, result] of state.match.roundResults.entries()) {
    await expect(rows.nth(i)).toContainText('P' + (result.winner + 1) + ' · ' + fighters[result.winner].name.split(' ')[0]);
    await expect(rows.nth(i)).toContainText(result.finish === 'time' ? result.hp.join('–') + ' HP' : result.move);
  }
  await page.getByRole('button', { name: 'Rematch' }).click();
  const rematch = await snapshot(page);
  expect(rematch.overlay).toBeNull();
  expect(rematch.match.round).toBe(1);
  expect(rematch.match.roundResults).toEqual([]);
  expect(rematch.match.wins).toEqual([0, 0]);
  expect(rematch.match.fighters.map(f => f.hp)).toEqual([100, 100]);
});

test('the standalone HTML plays from disk with the browser offline', async ({ page, context }) => {
  expect(new URL(offlineURL).protocol).toBe('file:');
  const requests = [];
  context.on('request', request => {
    const url = new URL(request.url());
    if (['file:', 'http:', 'https:'].includes(url.protocol)) requests.push(url.href);
  });
  await context.setOffline(true);
  await page.goto(offlineURL);
  await page.getByRole('button', {name:'Play online'}).click();
  await expect(page.getByRole('status').filter({hasText:'start the multiplayer server'})).toBeVisible();
  await chooseFighters(page);
  await expect.poll(async () => (await snapshot(page)).match.phase).toBe('fight');
  await page.keyboard.press('o');
  await expect(page.locator('#moveNotice span').first()).toHaveText('Quail Storm');
  await expect.poll(async () => (await snapshot(page)).match.fighters[0].cooldowns.s3).toBeGreaterThan(0);
  expect(page.url()).toBe(new URL(offlineURL).href);
  expect(requests).toEqual([page.url()]);
});

test('guard held as the controls close works on the next combat frame', async ({ page }) => {
  await openSignedInGame(page);
  await chooseFighters(page);
  await page.waitForFunction(() => window.dataFighter.snapshot().match.phase === 'fight');
  await page.keyboard.press('h');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.down('l');
  try {
    await page.waitForFunction(() => {
      const state = window.dataFighter.snapshot();
      return !state.paused && state.match.fighters[0].guard;
    }, undefined, { timeout: 1000 });
  } finally {
    await page.keyboard.up('l');
  }
});

test('Every Street shows both legs inside the arena and clears the route at KO', async ({ page }) => {
  await page.clock.install();
  await openSignedInGame(page);
  await page.getByRole('button', { name: /Watch a match/ }).click();
  await page.getByRole('button', { name: 'Bryan Bischof' }).click();
  await page.getByRole('button', { name: /Choose fighter/ }).click();
  await page.getByRole('button', { name: 'Hamel Husain' }).click();
  await page.evaluate(() => {
    // This seed takes the route to a wall and ends the round with Every Street.
    Math.random = () => 6 / 2 ** 32;
    window.routePaint = { labels: [], clipped: false, afterKO: false };
    const drawText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (this.canvas.id === 'battle' && text.includes('BERKELEY')) {
        const seen = window.routePaint;
        if (!seen.labels.includes(text)) seen.labels.push(text);
        const {a:scale,e:offset} = this.getTransform();
        const center = x * scale + offset;
        const half = this.measureText(text).width * scale / 2;
        seen.clipped ||= center - half < 0 || center + half > this.canvas.width;
        seen.afterKO ||= window.dataFighter.snapshot().match.phase === 'roundOver';
      }
      return drawText.call(this, text, x, y, ...rest);
    };
  });
  await page.getByRole('button', { name: /Start fight/ }).click();
  await expect(page.locator('#hud0 .hudname')).toHaveText('Bryan Bischof');
  await expect.poll(async () => {
    await page.clock.runFor(400);
    return page.locator('#callout').textContent();
  }, {timeout:25_000, intervals:[0]}).toBe('K.O.');
  expect(await page.evaluate(() => window.dataFighter.snapshot().match.roundResults[0].move)).toBe('Every Street');
  expect(await page.evaluate(() => window.routePaint)).toEqual({
    labels: ['BERKELEY · 99% MAPPED', 'LAP 2 OF BERKELEY'], clipped: false, afterKO: false,
  });
});
