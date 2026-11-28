import { test, expect, offlineURL } from './fixtures.mjs';

const pad = page => page.locator('#touchControls');
const snapshot = page => page.evaluate(() => window.dataFighter.snapshot());
const self = async page => (await snapshot(page)).match.fighters[0];
const unavailable = page => pad(page).evaluate(el => el.hidden || el.inert);

async function enterFight(page, watch = false) {
  await page.goto(offlineURL);
  await page.getByRole('button', {name: watch ? /Watch a match/ : /Play vs CPU/}).tap();
  await page.getByRole('button', {name: /Choose fighter/}).tap();
  await page.getByRole('button', {name: /Start fight/}).tap();
  await page.clock.runFor(1800);
  expect((await snapshot(page)).match.phase).toBe('fight');
}

// Send live contacts together. Sequential taps cannot exercise a two-thumb chord.
async function touchInput(page) {
  const session = await page.context().newCDPSession(page);
  return async (type, actions = []) => {
    const touchPoints = [];
    for (const [index, action] of actions.entries()) {
      const corner = action === 'downLeft';
      const target = pad(page).locator(corner ? '.touch-directions' : `[data-touch-action="${action}"]`);
      const box = await target.boundingBox();
      expect(box, `${action} must be visible`).not.toBeNull();
      const x = box.x + box.width * (corner ? .1 : .5);
      const y = box.y + box.height * (corner ? .9 : .5);
      touchPoints.push({id: index + 1, x, y});
    }
    await session.send('Input.dispatchTouchEvent', {type, touchPoints});
  };
}

test.describe('touch controls', () => {
  test.use({hasTouch: true, isMobile: true, viewport: {width: 390, height: 844}});

  test.beforeEach(async ({page}) => { await page.clock.install({time: 0}); });

  test('Bryan can use all three signatures and taunt without a super', async ({page}) => {
    await page.goto(offlineURL);
    await page.getByRole('button',{name:/Training/}).tap();
    await page.getByRole('button',{name:'Bryan Bischof',exact:true}).tap();
    await expect(page.locator('#moves strong')).toHaveText(['Every Street','Espresso Shot','Math Is Art']);
    await page.getByRole('button',{name:/Choose fighter/}).tap();
    await page.getByRole('button',{name:'Charles Frye',exact:true}).tap();
    await page.getByRole('button',{name:/Start training/}).tap();
    await expect(page.locator('#trainingTools')).toBeVisible();

    await expect(pad(page).locator('[data-touch-action="super"]')).toBeHidden();
    await expect(page.locator('#hud0 .superGauge')).toBeHidden();
    await expect(page.locator('#hud1 .superGauge')).toBeVisible();
    await expect(page.locator('#hotbar kbd')).toHaveText(['S1','S2','S3']);
    await page.locator('#fightGuide').tap();
    await expect(page.locator('#guideMoves [data-side="0"] kbd')).toHaveText(['S1','S2','S3']);
    await expect(page.locator('#guideMoves [data-side="1"] kbd')).toHaveText(['S1','S2','SUPER']);
    await page.locator('#manualDone').tap();

    await page.keyboard.press('p');
    await page.clock.runFor(70);
    expect((await self(page)).action).toBeNull();
    for(const [key,kind] of [['u','route'],['i','coffee'],['o','math'],['t','taunt']]){
      await page.getByRole('button',{name:'Reset position'}).tap();
      await page.keyboard.press(key);
      await page.clock.runFor(70);
      expect((await self(page)).action?.kind).toBe(kind);
    }
  });

  test('Charles has two touch signatures and the super, and a new fighter gets all their buttons back', async ({page}) => {
    await page.goto(offlineURL);
    await page.getByRole('button',{name:/Training/}).tap();
    const fighters=page.getByRole('group',{name:'Fighters'});
    await fighters.getByRole('button',{name:'Charles Frye'}).tap();
    await page.getByRole('button',{name:/Choose fighter/}).tap();
    await page.getByRole('button',{name:/Start training/}).tap();
    const special=key=>pad(page).locator('[data-touch-action="'+key+'"]');
    await expect(special('s2')).toBeVisible();
    await expect(special('s2')).toHaveAccessibleName('Signature 2: Speculative Strike');
    await expect(special('s3')).toBeHidden();
    await expect(special('super')).toHaveAccessibleName('Super: Infinite Scale');
    await expect(special('s1')).toHaveAccessibleName('Signature 1: Put It in a Sandbox');
    await special('s1').tap();
    await page.clock.runFor(360);
    expect((await snapshot(page)).match.fighters[1].sandboxed).toBeGreaterThan(0);

    await page.locator('#fightGuide').tap();
    await expect(page.locator('#guideMoves [data-side="0"] kbd')).toHaveText(['S1','S2','SUPER']);
    await page.locator('#manualDone').tap();
    await page.getByRole('button',{name:'Pause'}).tap();
    await page.getByRole('button',{name:'Fighter select'}).tap();
    await fighters.getByRole('button',{name:'Hamel Husain'}).tap();
    await page.getByRole('button',{name:/Choose fighter/}).tap();
    await page.getByRole('button',{name:/Start training/}).tap();
    await expect(special('s2')).toBeVisible();
    await expect(special('s2')).toHaveAccessibleName('Signature 2: Show Me the Prompt');
    await expect(special('s3')).toBeVisible();
    await expect(special('s3')).toHaveAccessibleName('Signature 3: Evals, Evals, Evals');
  });

  test('two fingers move and guard or jab, and a sliding thumb can crouch-block', async ({page}) => {
    // Only advance on runFor(). A CPU projectile can interrupt a jab during a slow CDP call.
    await page.clock.pauseAt(1000);
    await enterFight(page);
    const touch = await touchInput(page);
    const x = (await self(page)).x;
    await touch('touchStart', ['left', 'guard']);
    await page.clock.runFor(145);
    const walking = await self(page);
    expect(walking.prev.left && walking.prev.guard && walking.guard).toBe(true);
    expect(walking.x).toBeLessThan(x);
    await touch('touchMove', ['downLeft', 'guard']);
    await page.clock.runFor(50);
    const duck = await self(page);
    expect(duck.prev.left && duck.prev.crouch && duck.prev.guard).toBe(true);
    expect(duck.low).toBe(true);
    await touch('touchCancel');
    await page.clock.runFor(50);
    const released = await self(page);
    expect(released.prev.left || released.prev.crouch || released.prev.guard).toBeFalsy();
    await touch('touchStart', ['right', 'light']);
    await page.clock.runFor(35);
    const jab = await self(page);
    expect(jab.prev.right && jab.prev.light).toBe(true);
    expect(jab.action?.key).toBe('light');
    await touch('touchEnd');
  });

  test('the Super button sends its input and shows the charge a player still needs', async ({page}) => {
    await page.clock.pauseAt(1000);
    await enterFight(page);
    const touch=await touchInput(page);
    const superButton = pad(page).locator('[data-touch-action="super"]');
    await expect(superButton).toHaveAccessibleName(/Super: The Holdout Set/i);
    await expect(superButton.locator('span')).toHaveText('0%');
    await touch('touchStart',['super']);
    await page.clock.runFor(50);
    expect((await self(page)).prev.super).toBe(true);
    expect((await self(page)).action?.key).not.toBe('super');
    await touch('touchEnd');
  });

  test('a fast signature tap registers and held inputs clear on blur, pause and the move list', async ({page}) => {
    await enterFight(page);
    const touch = await touchInput(page);
    const palm = pad(page).locator('[data-touch-action="s2"]');
    await expect(palm).toHaveAccessibleName(/Show Me the Prompt/i);
    await touch('touchStart', ['s2']);
    await touch('touchEnd');
    await page.clock.runFor(50);
    expect((await self(page)).action?.kind).toBe('prompt');
    await expect(palm.locator('b')).toHaveText(/^[12]s$/);
    await touch('touchStart', ['left']);
    await page.clock.runFor(35);
    expect((await self(page)).prev.left).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.clock.runFor(35);
    expect((await self(page)).prev.left).toBeFalsy();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.clock.runFor(35);
    expect((await self(page)).prev.left).toBeFalsy();
    await touch('touchEnd');
    await touch('touchStart', ['right']);
    await page.clock.runFor(35);
    await page.keyboard.press('Escape');
    await expect.poll(() => unavailable(page)).toBe(true);
    await touch('touchEnd');
    await page.getByRole('button', {name:'Resume'}).tap();
    await expect(pad(page)).toBeVisible();
    await page.clock.runFor(50);
    expect((await self(page)).prev.right).toBeFalsy();
    await page.locator('#fightGuide').tap();
    await expect.poll(() => unavailable(page)).toBe(true);
    await page.locator('#manualDone').tap();
    await expect.poll(() => unavailable(page)).toBe(false);
  });

  test('phone controls fit in portrait and landscape', async ({page}) => {
    await enterFight(page);
    for (const size of [{width:390,height:844}, {width:844,height:390}, {width:320,height:568}, {width:568,height:320}]) {
      await page.setViewportSize(size);
      await page.evaluate(() => scrollTo(0, 0));
      const boxes = await pad(page).locator('[data-touch-action]').evaluateAll(buttons => buttons.map(button => {
        const rect = button.getBoundingClientRect();
        return {name:button.dataset.touchAction, width:rect.width, height:rect.height, x:rect.x, y:rect.y,
          right:rect.right, bottom:rect.bottom, hit:button.contains(document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2))};
      }));
      expect(boxes.map(b=>b.name)).toContain('taunt');
      expect(boxes.map(b=>b.name)).toContain('super');
      expect(boxes).toHaveLength(12);
      const title = pad(page).locator('[data-touch-action="s2"] .touch-move-name');
      await expect(title).toHaveText('Show Me the Prompt');
      expect(await title.evaluate(el => el.scrollHeight <= el.clientHeight),
        `full move name on ${size.width}×${size.height}`).toBe(true);
      for (const box of boxes) {
        const hint = `${box.name} on ${size.width}×${size.height}`;
        expect(box.width, hint).toBeGreaterThanOrEqual(44);
        expect(box.height, hint).toBeGreaterThanOrEqual(44);
        expect(box.x, hint).toBeGreaterThanOrEqual(0);
        expect(box.y, hint).toBeGreaterThanOrEqual(0);
        expect(box.right, hint).toBeLessThanOrEqual(size.width + 1);
        expect(box.bottom, hint).toBeLessThanOrEqual(size.height + 1);
        expect(box.hit, hint).toBe(true);
      }
      if (size.height > size.width) {
        const battle = await page.locator('#battle').boundingBox();
        const hud = await page.locator('.hud').boundingBox();
        const reference = boxes.find(button => button.name === 's2');
        expect(hud.y + hud.height).toBeLessThanOrEqual(battle.y);
        expect(reference.y + reference.height / 2).toBeGreaterThan(size.height * .65);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
    }
    await page.setViewportSize({width:320,height:568});
    await expect(pad(page).getByRole('button', {name:'Taunt', exact:true})).toBeVisible();
    const touch = await touchInput(page);
    await touch('touchStart', ['taunt']);
    await page.clock.runFor(50);
    expect((await self(page)).prev.taunt).toBe(true);
    await touch('touchEnd');
    await page.clock.runFor(50);
    expect((await self(page)).prev.taunt).toBe(false);
    await page.getByRole('button',{name:'Pause'}).tap();
    const resume = page.getByRole('button',{name:'Resume'});
    await expect(resume).toBeVisible();
    for (const button of await page.locator('#overButtons button').all()) {
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await resume.tap();
    await expect.poll(() => unavailable(page)).toBe(false);
  });

  test('spectator mode keeps the touch pad hidden', async ({page}) => {
    await enterFight(page, true);
    await expect(pad(page)).toBeHidden();
  });
});

test('keyboard and gamepad players keep their original controls', async ({page}) => {
  await page.clock.install({time:0});
  await page.clock.pauseAt(1000);
  await page.addInitScript(() => {
    const controller = {id:'Test controller', index:0, mapping:'standard', connected:true,
      axes:[0,0], buttons:Array.from({length:17}, () => ({pressed:false,value:0}))};
    Object.defineProperty(navigator, 'getGamepads', {value:() => [controller]});
    window.holdStick = value => { controller.axes[0] = value; };
  });
  await page.goto(offlineURL);
  await page.getByRole('button', {name:/Play vs CPU/}).click();
  await page.getByRole('button', {name:/Choose fighter/}).click();
  await page.getByRole('button', {name:/Start fight/}).click();
  await expect(pad(page)).toBeHidden();
  await page.clock.runFor(1800);
  await page.keyboard.down('j');
  await page.clock.runFor(35);
  expect((await self(page)).action?.key).toBe('light');
  await page.keyboard.up('j');
  await page.clock.runFor(400);
  await page.evaluate(() => window.holdStick(-1));
  const x = (await self(page)).x;
  await page.clock.runFor(140);
  expect((await self(page)).x).toBeLessThan(x);
  expect((await snapshot(page)).device.type).toBe('gamepad');
});
