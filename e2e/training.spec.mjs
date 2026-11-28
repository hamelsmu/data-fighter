import {test, expect, openSignedInGame} from './fixtures.mjs';

const state = page => page.evaluate(() => window.dataFighter.snapshot());

test('Charles cages a clean hit, guard stops the cage, and Infinite Scale launches on its fourth hit', async ({page}) => {
  await page.clock.install({time:0});
  await page.clock.pauseAt(1000);
  await openSignedInGame(page);
  await page.getByRole('button',{name:/Training/}).click();
  await page.getByRole('button',{name:'Charles Frye',exact:true}).click();
  await expect(page.locator('#moves strong')).toHaveText(['Put It in a Sandbox','Speculative Strike','Infinite Scale']);
  await expect(page.locator('#moves kbd')).toHaveText(['U','I','P']);
  await page.getByRole('button',{name:/Choose fighter/}).click();
  await page.getByRole('button',{name:/Start training/}).click();
  await expect(page.locator('#trainingTools')).toBeVisible();
  await expect(page.locator('#hotbar kbd')).toHaveText(['U','I','P']);
  const dummy=page.getByLabel('Dummy',{exact:true});
  const result=page.locator('#trainingResult');
  const reset=page.getByRole('button',{name:'Reset position',exact:true});
  const defender=async ()=>(await state(page)).match.fighters[1];
  await dummy.selectOption('idle');
  await page.keyboard.press('o');
  await page.clock.runFor(80);
  expect((await state(page)).match.fighters[0].action).toBeNull();
  await page.keyboard.press('u');
  await expect.poll(async () => {
    await page.clock.runFor(32);
    return (await defender()).sandboxed;
  }).toBeGreaterThan(15);
  const held=await defender();
  expect(held.hp).toBeLessThan(100);
  await page.clock.runFor(160);
  const inside=await defender();
  expect([inside.x,inside.y]).toEqual([held.x,held.y]);
  expect(inside.sandboxed).toBeGreaterThan(0);
  await page.clock.runFor(850);
  expect((await defender()).sandboxed).toBe(0);

  await reset.click();
  await dummy.selectOption('stand');
  await page.keyboard.press('u');
  await page.clock.runFor(550);
  await expect(result).toContainText('Blocked');
  expect((await defender()).sandboxed).toBe(0);

  await reset.click();
  await dummy.selectOption('idle');
  await page.keyboard.press('p');
  await expect.poll(async () => {
    await page.clock.runFor(48);
    return (await state(page)).match.fighters[0].combo;
  },{intervals:[10]}).toBe(4);
  expect((await defender()).vy).toBeLessThan(0);
});

test('training supports block practice, hitbox overlays, reset, and a new matchup', async ({page}) => {
  await page.clock.install();
  await openSignedInGame(page);
  await page.getByRole('button',{name:/Training/}).click();
  await expect(page.getByLabel('CPU level')).toBeHidden();
  await page.getByRole('button',{name:/Choose fighter/}).click();
  await expect(page.getByRole('heading',{name:'Pick the training dummy'})).toBeVisible();
  await page.getByRole('button',{name:/Start training/}).click();
  await expect(page.locator('#trainingTools')).toBeVisible();
  await expect(page.locator('#hud1 .fighterTag')).toHaveText('Dummy');
  await expect(page.locator('#timer')).toHaveText('∞');
  const initial = await state(page);
  expect(initial.match.fighters[0].superMeter).toBe(100);
  const boxes=page.getByRole('button',{name:'Hitboxes',exact:true});
  await boxes.click();
  await expect(boxes).toHaveAttribute('aria-pressed','true');
  await page.getByLabel('Dummy',{exact:true}).selectOption('stand');
  await page.keyboard.press('j');
  await page.clock.runFor(510);
  await expect(page.locator('#trainingResult')).toHaveText('Blocked · 0 chip');
  await page.getByLabel('Dummy',{exact:true}).selectOption('idle');
  await page.keyboard.press('u');
  await page.clock.runFor(620);
  const hit = await state(page);
  expect(hit.match.fighters[0].meter).toBe(100);
  expect(hit.match.fighters[1].hp).toBeLessThan(100);
  await expect(page.locator('#trainingResult')).toContainText('damage');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading',{name:'Paused'})).toBeVisible();
  await page.getByRole('button',{name:'Reset position',exact:true}).last().click();
  const reset=await state(page);
  expect(reset.paused).toBe(false);
  expect(reset.match.fighters.map(f=>[f.x,f.y,f.hp])).toEqual(initial.match.fighters.map(f=>[f.x,f.y,f.hp]));
  await expect(boxes).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#trainingResult')).toBeEmpty();
  const dummy=page.getByLabel('Dummy',{exact:true});
  await expect(dummy.locator('[value="s1"]')).toHaveText('Repeat Peer Review');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Dummy: Stand idle'}).click();
  await page.getByRole('button',{name:'Repeat Peer Review',exact:true}).click();
  await expect(dummy).toHaveValue('s1');
  await page.keyboard.down('l');
  await page.clock.runFor(650);
  await expect(page.locator('#moveNotice')).toContainText('Special incoming');
  await page.clock.runFor(1100);
  await expect(page.locator('#trainingResult')).toHaveText('You blocked · 1 chip');
  await page.keyboard.up('l');
  await dummy.selectOption('idle');
  await page.clock.runFor(1800);
  expect((await state(page)).match.fighters[0].hp).toBe(100);
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Fighter select'}).click();
  await expect(page.getByRole('heading',{name:'Pick your fighter'})).toBeVisible();
  await page.getByRole('button',{name:'← Back'}).click();
  await page.getByRole('button',{name:/Play vs CPU/}).click();
  await expect(page.getByLabel('CPU level')).toBeVisible();
  await page.getByRole('button',{name:/Choose fighter/}).click();
  await page.getByRole('button',{name:/Start fight/}).click();
  await expect(page.locator('#trainingTools')).toBeHidden();
  await expect(page.locator('#timer')).toHaveText('60');
});

test('rolling the two throw buttons beats a standing guard', async ({page}) => {
  await page.clock.install();
  await openSignedInGame(page);
  await page.getByRole('button',{name:/Training/}).click();
  await page.getByRole('button',{name:/Choose fighter/}).click();
  await page.getByRole('button',{name:/Start training/}).click();
  await page.getByLabel('Dummy',{exact:true}).selectOption('stand');
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+300));
  await page.keyboard.down('d');
  await page.clock.runFor(100);
  await page.keyboard.up('d');
  await page.keyboard.down('j');
  await page.clock.runFor(34);
  const [attacker,defender]=(await state(page)).match.fighters;
  expect(attacker.action.kind).toBe('jab');
  expect(attacker.action.frame).toBeGreaterThan(0);
  expect(attacker.action.frame).toBeLessThan(4);
  expect(defender.guard).toBe(true);
  await page.keyboard.down('k');
  await page.clock.runFor(32);
  await page.keyboard.up('j');
  await page.keyboard.up('k');
  await page.clock.runFor(250);
  const result=page.locator('#trainingResult');
  await expect(result).toHaveText('Throw · 9 damage');

  await page.getByRole('button',{name:'Reset position',exact:true}).click();
  await page.getByLabel('Dummy',{exact:true}).selectOption('idle');
  await page.keyboard.down('j');
  await page.clock.runFor(84);
  await expect(result).toContainText('Jab');
  await page.keyboard.press('k');
  await page.keyboard.up('j');
  await page.clock.runFor(500);
  await expect(result).toContainText('2 hits · Heavy Strike');
});

test('Training requires a rising air Jab to break through the roof and keeps the fight upstairs', async ({page}) => {
  await page.clock.install({time:0});
  await page.clock.pauseAt(1000);
  await openSignedInGame(page);
  await page.getByRole('button',{name:/Training/}).click();
  await page.getByRole('button',{name:/Choose fighter/}).click();
  await page.locator('#cardlist').getByRole('button',{name:'Chris Albon'}).click();
  await page.getByRole('button',{name:/Start training/}).click();
  await page.getByLabel('Dummy',{exact:true}).selectOption('heavy');

  await page.evaluate(()=>{
    function observeFrame() {
      const {tick,stageLevel,roofTick,events,fighters}=window.dataFighter.snapshot().match;
      const frames=window.roofTrial;
      if (frames && tick!==frames.at(-1)?.tick) {
        frames.push({tick,stageLevel,roofTick,events:events.map(e=>e.type),feet:fighters.map(f=>f.y)});
      }
      requestAnimationFrame(observeFrame);
    }
    requestAnimationFrame(observeFrame);
  });
  // Advance the game clock while the keyboard stays held. Read the same
  // positions the Canvas draws to wait for each of the two catch-ups.
  async function waitForFlight(description, predicate) {
    for(let frame=0;frame<110;frame+=2){
      const {match}=await state(page);
      if(predicate(match))return;
      await page.clock.runFor(32);
    }
    throw new Error('Training never reached '+description);
  }
  async function playCounter(chase) {
    await page.getByRole('button',{name:'Reset position',exact:true}).click();
    await page.evaluate(()=>{window.roofTrial=[];});
    async function advanceTo(target) {
      let tick=(await state(page)).match.tick;
      while (tick<target) {
        await page.clock.runFor(Math.ceil((target-tick)*1000/60));
        tick=(await state(page)).match.tick;
      }
    }
    await page.keyboard.down('ArrowDown');
    await page.keyboard.down('ArrowRight');
    await advanceTo(54);
    await page.keyboard.down('k');
    await advanceTo(56);
    await page.keyboard.up('k');
    await page.keyboard.up('ArrowDown');
    if (chase) {
      await advanceTo(66);
      await page.keyboard.down('ArrowUp');
      const withinReach=(match,height)=>{
        const [self,target]=match.fighters;
        return self.vy<target.vy && target.vy<0 && self.y-target.y<height && Math.abs(self.x-target.x)<145;
      };
      await waitForFlight('first rising catch',m=>withinReach(m,150));
      await page.keyboard.down('j');
      await page.clock.runFor(64);
      await page.keyboard.up('j');
      await waitForFlight('the opponent pulling away above the roof',m=>m.stageLevel===1 && m.fighters[0].y-m.fighters[1].y>450);
      await waitForFlight('second rising catch',m=>withinReach(m,180));
      await page.keyboard.down('k');
      await page.clock.runFor(160);
      await page.keyboard.up('k');
      await page.keyboard.up('ArrowUp');
    }
    await page.keyboard.up('ArrowRight');
    await advanceTo(280);
    return page.evaluate(()=>window.roofTrial);
  }

  const raw=await playCounter(false);
  const floor=raw[0].feet[1];
  const height=frame=>floor-frame.feet[1];
  const rawPeak=Math.max(...raw.map(height));
  expect(rawPeak).toBeGreaterThan(500);
  expect(rawPeak).toBeLessThan(600);
  expect(raw.every(f=>f.stageLevel===0 && f.roofTick===null && !f.events.includes('roofBreak'))).toBe(true);

  const chase=await playCounter(true);
  const events=chase.flatMap(f=>f.events);
  const physical=new Set(['launch','boost','roofBreak','spike','bounce','land']);
  expect(events.filter(e=>physical.has(e))).toEqual(['launch','boost','roofBreak','spike','bounce','land']);
  const takeoff=chase.find(f=>f.feet[0]<floor);
  expect(height(takeoff)).toBeGreaterThan(250);
  const lead=f=>f.feet[0]-f.feet[1];
  const boost=chase.find(f=>f.events.includes('boost'));
  const spike=chase.find(f=>f.events.includes('spike'));
  expect(Math.max(...chase.filter(f=>f.tick>boost.tick && f.tick<spike.tick).map(lead))).toBeGreaterThan(rawPeak);
  expect(Math.abs(lead(spike))).toBeLessThan(160);
  expect(height(spike)).toBeGreaterThan(1800);
  const breach=chase.find(f=>f.events.includes('roofBreak'));
  expect(height(breach)).toBeGreaterThanOrEqual(900);
  expect(chase.filter(f=>f.tick<breach.tick).every(f=>f.stageLevel===0)).toBe(true);
  expect(chase.filter(f=>f.tick>=breach.tick).every(f=>f.stageLevel===1 && f.roofTick===breach.tick)).toBe(true);
  expect(chase.slice(-12).every(f=>f.feet.every(y=>y===floor))).toBe(true);
});

test('verrsane performs all four Shadow Monarch moves in Training', async ({page}, testInfo) => {
  await page.clock.install({time:0});
  await page.clock.pauseAt(1000);
  await openSignedInGame(page);
  await page.getByRole('button',{name:/Training/}).click();
  await page.getByRole('button',{name:'verrsane',exact:true}).click();
  await page.getByRole('button',{name:/Choose fighter/}).click();
  await page.getByRole('button',{name:/Start training/}).click();
  await page.getByLabel('Dummy',{exact:true}).selectOption('idle');
  for(const [key,kind,frame] of [['u','autoMode',22],['i','shadowExchange',10],['o','auraFarm',20],['p','arise',28]]){
    await page.getByRole('button',{name:'Reset position',exact:true}).click();
    if(key==='u'){
      await page.keyboard.down('ArrowLeft');
      await page.clock.runFor(550);
      await page.keyboard.up('ArrowLeft');
    }
    await page.keyboard.press(key);
    await expect.poll(async()=>{
      await page.clock.runFor(16);
      const f=(await state(page)).match.fighters[0];
      return f.action?.kind===kind ? f.action.frame : 0;
    },{intervals:[5]}).toBeGreaterThanOrEqual(frame);
    await page.screenshot({path:testInfo.outputPath(kind+'.png')});
  }
});
