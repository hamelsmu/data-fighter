import { test, expect, openSignedInGame } from './fixtures.mjs';

async function holdBryanAtlas(page) {
  const pending = Promise.withResolvers();
  await page.route('**/cel-bryan.webp', route => pending.resolve(route), { times: 1 });
  return pending;
}

async function openWithBryanPending(page) {
  await openSignedInGame(page);
  const pending = await holdBryanAtlas(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Play vs CPU/ }).click();
  const roster = page.getByRole('group', { name: 'Fighters' });
  await roster.getByRole('button', { name: 'Hamel Husain' }).click();
  await page.getByRole('button', { name: /Choose fighter/ }).click();
  return { roster, route: await pending.promise };
}

async function confirmOpponent(page, roster, name) {
  await roster.getByRole('button', { name }).click();
  await page.getByRole('button', { name: /Start fight/ }).click();
}

async function expectFight(page, opponent) {
  await expect(page.locator('#hud0 .hudname')).toHaveText('Hamel Husain');
  await expect(page.locator('#hud1 .hudname')).toHaveText(opponent);
}

test('Hamel and Shreya can fight while Bryan’s artwork is still loading', async ({ page }) => {
  const { roster, route } = await openWithBryanPending(page);
  await confirmOpponent(page, roster, 'Shreya Shankar');
  await expectFight(page, 'Shreya Shankar');
  await route.continue();
});

for (const changeOpponent of [true, false]) {
  const action = changeOpponent ? 'changing the opponent' : 'leaving fighter select';
  test(`${action} cancels the pending fight when Bryan’s artwork arrives`, async ({ page }) => {
    const { roster, route } = await openWithBryanPending(page);
    await confirmOpponent(page, roster, 'Bryan Bischof');
    await expect(page.getByRole('button', { name: /Loading fighters/ })).toBeDisabled();
    if (changeOpponent) {
      await roster.getByRole('button', { name: 'Shreya Shankar' }).click();
    } else {
      await page.locator('#selBack').click();
      await page.locator('#selBack').click();
    }

    await route.continue();
    // Both screens keep the card canvas in the DOM. Its painted pixel confirms decode and repaint.
    const thumbnail = page.locator('#cardlist [data-fighter="bryan"] canvas');
    await expect.poll(() => thumbnail.evaluate(c => c.getContext('2d').getImageData(0, 0, 1, 1).data[3])).toBe(255);
    const state = await page.evaluate(() => window.dataFighter.snapshot());
    expect(state.screen).toBe(changeOpponent ? 'select' : 'title');
    expect(state.match).toBeNull();
    if (changeOpponent) {
      await page.getByRole('button', { name: /Start fight/ }).click();
      await expectFight(page, 'Shreya Shankar');
    }
  });
}

test('retrying selected artwork starts the confirmed pair as soon as the image loads', async ({ page }) => {
  const { roster, route } = await openWithBryanPending(page);
  await confirmOpponent(page, roster, 'Bryan Bischof');
  await expect(page.getByRole('button', { name: /Loading fighters/ })).toBeDisabled();
  await route.abort('failed');
  await expect(page.getByRole('button', { name: /Retry artwork/ })).toBeEnabled();

  const retry = await holdBryanAtlas(page);
  await page.getByRole('button', { name: /Retry artwork/ }).click();
  await expect(page.getByRole('button', { name: /Loading fighters/ })).toBeDisabled();
  await (await retry.promise).continue();
  await expectFight(page, 'Bryan Bischof');
});

test('launched and prone fighters keep their full silhouette at either wall', async ({ page }) => {
  await openSignedInGame(page);
  const samples = await page.evaluate(async () => {
    const { drawFighter, preloadFighters } = await import('/fighters.mjs');
    await preloadFighters(['hamel', 'bryan']);
    const canvas = document.createElement('canvas');
    canvas.width = 1280; canvas.height = 720;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const samples = [];
    for (const [id, facing, wall] of [['hamel', 1, 52], ['bryan', -1, 1228]]) {
      for (const pose of ['knockdown', 'launch']) for (const zoom of [1, 1.1]) {
        function area(x) {
          ctx.resetTransform();
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.setTransform(zoom, 0, 0, zoom, 640 * (1 - zoom), 416 * (1 - zoom));
          drawFighter(ctx, id, x, pose === 'launch' ? 420 : 605, { pose, facing, vy: 10, stun: 8 });
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let opaque = 0;
          for (let i = 3; i < pixels.length; i += 4) if (pixels[i] >= 128) opaque++;
          return opaque;
        }
        samples.push({ id, pose, zoom, ratio: area(wall) / area(640) });
      }
    }
    return samples;
  });
  for (const sample of samples) {
    expect(sample.ratio, JSON.stringify(sample)).toBeGreaterThanOrEqual(.98);
    expect(sample.ratio, JSON.stringify(sample)).toBeLessThanOrEqual(1.02);
  }
});

test('a confirmed roof spike puts the boot on the launched torso; a whiff has no contact', async ({ page }) => {
  await openSignedInGame(page);
  const contact = await page.evaluate(async () => {
    const { drawFighter, preloadFighters } = await import('/fighters.mjs');
    await preloadFighters(['hamel', 'bryan']);
    const canvas = document.createElement('canvas');
    canvas.width = 1280; canvas.height = 720;
    const ctx = canvas.getContext('2d');
    // Hamel meets Bryan just above the roof. The camera follows their world positions.
    ctx.translate(0, 341);
    const landmark = {};
    drawFighter(ctx, 'bryan', 916, 102, { pose: 'launch', facing: -1, vy: 18, landmark });
    const kick = { pose: 'heavy', variant: 'air', airborne: true, facing: 1, progress: .2, spikeAge: 0 };
    const miss = drawFighter(ctx, 'hamel', 773, 88, kick);
    if (!landmark.torso) return null;
    ctx.clearRect(0, -341, canvas.width, canvas.height);
    const toe = drawFighter(ctx, 'hamel', 773, 88, { ...kick, spikeAt: landmark.torso });
    const chest = ctx.getTransform().transformPoint(landmark.torso);
    const patch = ctx.getImageData(Math.round(chest.x) - 5, Math.round(chest.y) - 5, 11, 11);
    const bootVisible = patch.data.some((value, i) => i % 4 === 3 && value >= 128);
    const recovered = drawFighter(ctx, 'hamel', 773, 88, { ...kick, spikeAge: 14, spikeAt: landmark.torso });
    return { miss, recovered, bootVisible, distance: toe ? Math.hypot(toe.x - landmark.torso.x, toe.y - landmark.torso.y) : null };
  });
  expect(contact).not.toBeNull();
  expect(contact.miss).toBeNull();
  expect(contact.recovered).toBeNull();
  expect(contact.bootVisible).toBe(true);
  expect(contact.distance).not.toBeNull();
  expect(contact.distance).toBeLessThan(4);
});

test('a fighter tumbles head-first after a high launch while the pursuer stays upright', async ({page}) => {
  await openSignedInGame(page);
  const samples=await page.evaluate(async()=>{
    const {drawFighter,preloadFighters}=await import('/fighters.mjs');
    const {ROSTER}=await import('/roster.mjs');
    await preloadFighters();
    const canvas=document.createElement('canvas');
    canvas.width=1280;canvas.height=720;
    const ctx=canvas.getContext('2d'),draw=ctx.drawImage.bind(ctx);
    let cel;
    ctx.drawImage=(image,...args)=>{
      cel={image,up:ctx.getTransform().d};
      draw(image,...args);
    };
    const results=[];
    for(const {id} of ROSTER){
      const paint=(pose,elevation,vy,reducedMotion=false)=>{
        drawFighter(ctx,id,640,400,{pose,elevation,vy,reducedMotion,chasing:pose==='jump'});
        return cel;
      };
      const tuck=paint('launch',380,-40),apex=paint('launch',1750,0);
      results.push({id,changedCel:tuck.image!==apex.image,apex:apex.up,
        chaser:paint('jump',1600,-24).up,reduced:paint('launch',1750,0,true).up});
    }
    return results;
  });
  for(const fighter of samples){
    expect(fighter.changedCel,fighter.id).toBe(true);
    expect(fighter.apex,fighter.id).toBeLessThan(-.75);
    expect(fighter.chaser,fighter.id).toBeGreaterThan(.9);
    expect(fighter.reduced,fighter.id).toBeGreaterThan(0);
  }
});
