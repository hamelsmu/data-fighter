import { fighterById } from '../roster.mjs';
import { test, expect, createJoinedRoom, openSignedInGame } from './fixtures.mjs';

const manual = page => page.locator('#manual');
const moveSections = page => manual(page).locator('#guideMoves [data-side]');
const movesOf = id => {
  const fighter = fighterById.get(id);
  return [...fighter.moves, fighter.super].map(move => move.name);
};

async function startSolo(page) {
  await page.getByRole('button', {name:/Play vs CPU/}).click();
  await page.getByRole('group', {name:'Fighters'}).getByRole('button', {name:'Hugo Bowne-Anderson'}).click();
  await page.getByRole('button', {name:/Choose fighter/}).click();
  await page.getByRole('group', {name:'Fighters'}).getByRole('button', {name:'Shreya Shankar'}).click();
  await page.getByRole('button', {name:/Start fight/}).click();
  await expect(page.locator('#hud0 .hudname')).toHaveText('Hugo Bowne-Anderson');
}

test.describe('mobile move lookup', () => {
  test.use({hasTouch:true, isMobile:true, viewport:{width:568, height:320}});

  test('a solo fighter can see all four touch bindings at entry and read the opponent’s moves', async ({page}) => {
    await openSignedInGame(page);
    await startSolo(page);
    await page.locator('#guide').tap();
    await expect(manual(page)).toHaveAttribute('data-view', 'controls');
    await expect(manual(page).getByRole('heading', {name:'Controls'})).toBeVisible();
    await page.locator('#closeGuide').tap();
    await page.locator('#fightGuide').tap();
    await expect(manual(page)).toHaveAttribute('data-view', 'moves');
    const own = moveSections(page).first();
    await expect(own).toHaveAttribute('data-side', '0');
    await expect(own.getByRole('heading')).toContainText('Hugo Bowne-Anderson');
    await expect(own.locator('.move b')).toHaveText(movesOf('hugo'));
    await expect(own.locator('.move kbd')).toHaveText(['S1', 'S2', 'S3', 'SUPER']);
    // The viewport alone is insufficient; the dialog can clip names below its scrollport.
    for (const label of await own.locator('.move kbd, .move b').all()) {
      await expect(label).toBeInViewport({ratio:1});
    }
    const other = moveSections(page).nth(1);
    await expect(other.getByRole('heading')).toContainText('Shreya Shankar');
    await expect(other.locator('.move b')).toHaveText(movesOf('shreya'));
    const last = other.getByText('Quail Storm', {exact:true});
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ratio:1});
    await page.locator('#manualDone').tap();
    await expect(manual(page)).toBeHidden();
    expect(await page.evaluate(() => window.dataFighter.snapshot().paused)).toBe(false);
  });

  test('the guest’s seat comes first even for a mirror match, and the move list says the fight is live', async ({page:host, guest}) => {
    await createJoinedRoom(host, guest, 'socket');
    for (const page of [host, guest]) {
      await page.getByRole('button', {name:'Chris Albon'}).tap();
      await page.getByRole('button', {name:'Ready to fight'}).tap();
    }
    await guest.waitForFunction(() => window.dataFighter.snapshot().match?.phase === 'fight');
    await guest.locator('#fightGuide').tap();
    await expect(moveSections(guest)).toHaveCount(2);
    const [own, opponent] = await moveSections(guest).all();
    await expect(own).toHaveAttribute('data-side', '1');
    await expect(own.getByRole('heading')).toHaveText(/your.*Chris Albon/i);
    await expect(opponent).toHaveAttribute('data-side', '0');
    await expect(opponent.getByRole('heading')).toHaveText(/opponent.*Chris Albon/i);
    await expect(own.locator('.move b')).toHaveText(movesOf('chris'));
    await expect(guest.getByRole('button', {name:'Back to fight', exact:true}).first()).toBeInViewport();
    await expect(guest.locator('#manualLive')).toBeInViewport();
    await expect(guest.locator('#manualLive')).toContainText(/live|continues/i);
    const tick = await guest.evaluate(() => window.dataFighter.snapshot().match.tick);
    await guest.waitForFunction(tick => window.dataFighter.snapshot().match.tick > tick + 4, tick);
    await guest.locator('#closeGuide').tap();
    await expect(manual(guest)).toBeHidden();
  });
});

test('desktop move lookup uses keyboard and controller signature bindings', async ({page}) => {
  await openSignedInGame(page);
  await startSolo(page);
  await page.locator('#fightGuide').click();
  const keys = moveSections(page).first().locator('.move kbd');
  await expect(keys).toHaveText(['U', 'I', 'O', 'P']);
  await page.keyboard.press('Escape');
  await expect(manual(page)).toBeHidden();
  await page.evaluate(() => {
    const pad = {id:'Standard test pad', index:0, mapping:'standard', buttons:Array(16).fill(0)};
    Object.defineProperty(navigator, 'getGamepads', {value:() => [pad]});
    pad.buttons[8] = 1; // View / Create opens the guide in combat.
  });
  await expect(keys).toHaveText(['B / ○', 'Y / △', 'RB / R1', 'RT / R2']);
  await expect(moveSections(page).nth(1).locator('.move kbd')).toHaveText(['S1', 'S2', 'S3', 'SUPER']);
  await page.keyboard.press('l');
  await expect(keys).toHaveText(['U', 'I', 'O', 'P']);
});
