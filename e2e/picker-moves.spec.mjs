import {test, expect, openSignedInGame, offlineURL} from './fixtures.mjs';
import {ROSTER} from '../roster.mjs';

const movesOf = fighter => fighter.super ? [...fighter.moves, fighter.super] : fighter.moves;
const picture = canvas => canvas.toDataURL();

test('every fighter has a playable move sheet before either fighter is confirmed', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await openSignedInGame(page);
  await page.getByRole('button', {name:/Watch a match/}).click();
  const gallery = page.locator('#moves');
  const roster = page.getByRole('group', {name:'Fighters'});
  for (const fighter of ROSTER) {
    await roster.getByRole('button', {name:fighter.name}).click();
    await expect(gallery.locator('strong')).toHaveText(movesOf(fighter).map(move => move.name));
    await expect.poll(() => gallery.locator('canvas').evaluateAll(canvases => canvases.every(c =>
      c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i) => i%4===3 && v>0)
    ))).toBe(true);
  }
  await roster.getByRole('button', {name:'Bryan Bischof'}).click();
  const example = gallery.getByRole('button', {name:'Preview Every Street', exact:true});
  const still = await example.locator('canvas').evaluate(picture);
  await example.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => example.locator('canvas').evaluate(picture)).not.toBe(still);
  await expect.poll(() => example.locator('canvas').evaluate(picture)).toBe(still);
  await expect(roster.getByRole('button', {name:'Bryan Bischof'})).toHaveAttribute('aria-pressed','true');
  await page.evaluate(async () => {
    const pad = {index:0,id:'Test pad',mapping:'standard',buttons:Array(16).fill(0)};
    Object.defineProperty(navigator,'getGamepads',{value:() => [pad]});
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    pad.buttons[3] = 1;
  });
  await expect(gallery.locator('kbd').first()).toHaveText('B / ○');
  await expect.poll(() => example.locator('canvas').evaluate(picture)).not.toBe(still);
  await expect(page.getByRole('heading', {name:'Pick the first fighter'})).toBeVisible();
  await page.getByRole('button', {name:/Choose fighter/}).click();
  await expect(page.getByRole('heading', {name:'Pick the opponent'})).toBeVisible();
  await expect(gallery).toHaveAttribute('data-fighter','shreya');
});

test('the online lobby and standalone phone picker show the same move sheet', async ({page}) => {
  await page.setViewportSize({width:375,height:812});
  await openSignedInGame(page);
  await page.getByRole('button', {name:/Play online/}).click();
  await page.getByRole('button', {name:'Create room',exact:true}).click();
  await page.locator('#df-room-fighters [data-fighter=bryan]').click();
  await expect(page.locator('#df-room-kit strong')).toHaveText(['Every Street','Espresso Shot','Math Is Art']);
  await page.locator('#df-room-fighters [data-fighter=hugo]').click();
  const hugo = ROSTER.find(f => f.id === 'hugo');
  await expect(page.locator('#df-room-kit strong')).toHaveText(movesOf(hugo).map(move => move.name));
  await page.getByRole('button', {name:'Preview One Last Question',exact:true}).click();
  await expect(page.getByRole('button', {name:'Ready to fight'})).toBeEnabled();
  await page.goto(offlineURL);
  await page.getByRole('button', {name:/Play vs CPU/}).click();
  await page.getByRole('button', {name:hugo.name,exact:true}).click();
  await expect(page.locator('#moves strong')).toHaveText(movesOf(hugo).map(move => move.name));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
