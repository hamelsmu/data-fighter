import { createJoinedRoom, expect, openSignedInGame, test } from './fixtures.mjs';
import { passwords } from './local.mjs';

test('public clip downloads work without a game session', async ({request}) => {
  for (const name of ['taunts.mp4', 'full-demo.mp4']) {
    for (const method of ['HEAD', 'GET']) {
      const response = await request.fetch('/' + name, {method});
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toBe('video/mp4');
      expect(response.headers()['content-disposition']).toBe('attachment; filename="' + name + '"');
      const bytes = await response.body();
      if (method === 'GET') expect(bytes.toString('ascii',4,8)).toBe('ftyp');
      else expect(bytes.length).toBe(0);
    }
  }
  for (const path of ['/api/room', '/source-break.mp4', '/show-me-the-prompt.mp4']) {
    expect((await request.get(path)).status()).toBe(401);
  }
});

test('sharing the game exposes a sign-in page and a large JPEG to a signed-out reader', async ({request}) => {
  const root=await request.get('/');
  expect(root.status()).toBe(200);
  const html=await root.text();
  expect(html).toContain('name="password"');
  expect(html).not.toContain('id="fightScreen"');
  expect(html).toContain('name="twitter:card" content="summary_large_image"');
  const image=html.match(/property="og:image" content="([^"]+)"/)[1];
  expect(image).toBe(new URL('/social-card.jpg',root.url()).href);
  const [{pathname},robots]=[new URL(image),await request.get('/robots.txt')];
  expect(await robots.text()).toContain('Allow: /social-card.jpg');
  for (const method of ['GET','HEAD']) {
    const card=await request.fetch(pathname,{method});
    expect(card.status()).toBe(200);
    expect(card.headers()['content-type']).toBe('image/jpeg');
    expect(card.headers()['content-disposition']).toBeUndefined();
    const bytes=await card.body();
    if (method==='GET') expect(bytes.subarray(0,3).toString('hex')).toBe('ffd8ff');
    else expect(bytes.length).toBe(0);
  }
  expect((await request.post(pathname)).status()).toBe(401);
});

test('the served standalone game opens rooms on its own server', async ({page}) => {
  await openSignedInGame(page);
  await page.goto('/Play%20Data%20Fighter.html');
  await page.getByRole('button', {name:'Play online'}).click();
  await expect(page.getByLabel('Your name')).toBeVisible();
  await expect(page.getByRole('button', {name:'Create room', exact:true})).toBeEnabled();
  expect(new URL(page.url()).pathname).toBe('/Play%20Data%20Fighter.html');
});

test('opening a clip link and signing in downloads the requested MP4', async ({page}) => {
  const locked = await page.goto('/source-break.mp4');
  expect(locked.status()).toBe(401);
  expect(locked.headers()['content-disposition']).toBeUndefined();
  await page.getByLabel('Game password').fill(passwords.player);
  const [clip] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', {name:'Enter game'}).click(),
  ]);
  expect(clip.suggestedFilename()).toBe('show-me-the-prompt.mp4');
  expect(await clip.failure()).toBeNull();
  for (const name of ['show-me-the-prompt.mp4', 'taunts.mp4', 'full-demo.mp4']) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.evaluate(name => location.assign('/' + name), name),
    ]);
    expect(download.suggestedFilename()).toBe(name);
    expect(await download.failure()).toBeNull();
  }
});

test('room creation waits for the signed-in player’s access check', async ({ page }) => {
  await openSignedInGame(page);
  const received = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route('**/api/access', async route => {
    received.resolve();
    await release.promise;
    await route.continue();
  });

  const submit = page.locator('#df-room-submit');
  const password = page.getByLabel('Game password', { exact: true });
  try {
    await page.getByRole('button', { name: /Play online/ }).click();
    await received.promise;
    await page.getByLabel(/Your name/).fill('Signed-in player');
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveText('Checking game access…');
    await expect(password).toBeHidden();
  } finally {
    release.resolve();
  }

  await expect(submit).toHaveText('Create room');
  await expect(password).toBeHidden();
  await submit.click();
  await expect(page.locator('#df-room-seats')).toContainText('Signed-in player');
});

test('keyboard players can open Controls before creating a room or readying their fighter', async ({page}) => {
  await openSignedInGame(page);
  await page.locator('#onlinePlay').click();
  const create=page.getByRole('button',{name:'Create room',exact:true});
  await expect(create).toBeEnabled();

  async function openControls(key) {
    await page.locator('#audio').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#guide')).toBeFocused();
    await page.keyboard.press(key);
    await expect(page.locator('#manual')).toBeVisible();
    await page.keyboard.press('Escape');
  }
  await openControls('Enter');
  await expect(create).toBeVisible();
  await create.click();
  const ready=page.getByRole('button',{name:'Ready to fight',exact:true});
  await expect(ready).toBeEnabled();
  await openControls('Space');
  await expect(ready).toBeVisible();
  await page.keyboard.press('h');
  await expect(page.locator('#manual')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Leave room',exact:true}).click();
});

test('phone guests see how to start after choosing a fighter', async ({page:host,guest}) => {
  await guest.setViewportSize({width:320,height:568});
  await createJoinedRoom(host,guest,'relay');
  await host.getByRole('button',{name:'Ready to fight'}).click();
  await guest.locator('#df-room-fighters [data-fighter="hugo"]').tap();
  await expect(guest.locator('#df-room-status')).toHaveText('Your opponent is ready. Press Ready to fight to start.');
  const ready=guest.getByRole('button',{name:'Ready to fight'});
  await expect(ready).toBeInViewport({ratio:1});
  await ready.tap();
  await expect(guest.locator('#fightScreen')).toBeVisible();
  const fighters=await guest.evaluate(()=>window.dataFighter.snapshot().match.fighters);
  expect(fighters[1].id).toBe('hugo');
  await guest.getByRole('button',{name:'Leave room',exact:true}).click();
  await expect(host.locator('#df-room-seats')).toContainText('Open seat');
  await host.locator('#df-room-lobby').getByRole('button',{name:'Leave room',exact:true}).click();
});

for (const result of ['guest', 'network error']) {
  test(`room entry asks for a password after a ${result} access check`, async ({ page }) => {
    await openSignedInGame(page);
    await page.route('**/api/access', route => result === 'guest'
      ? route.fulfill({ json: { authenticated: false, admin: false } })
      : route.abort('failed'));
    await page.getByRole('button', { name: /Play online/ }).click();

    const password = page.getByLabel('Game password', { exact: true });
    await expect(password).toBeVisible();
    await expect(password).toHaveJSProperty('required', true);
    await expect(page.getByRole('button', { name: 'Create room', exact: true })).toBeEnabled();
  });
}
