import { test as base, expect } from '@playwright/test';
import { baseURL, passwords } from './local.mjs';

export { baseURL, expect };
export const offlineURL = new URL('../Play Data Fighter.html', import.meta.url).href;

export const test = base.extend({
  // Each multiplayer seat has its own Chromium process and cookie storage.
  guest: async ({ playwright, launchOptions, viewport }, use) => {
    const browser = await playwright.chromium.launch(launchOptions);
    try {
      const page = await browser.newPage({ viewport, hasTouch: true });
      await use(page);
    } finally {
      await browser.close();
    }
  },
});

export async function login(page, role = 'player', url = baseURL) {
  await page.goto(url);
  await page.locator('#password').fill(passwords[role]);
  await page.getByRole('button', { name: 'Enter game' }).click();
  if (new URL(url).searchParams.has('room')) {
    await expect(page.locator('#df-room-form')).toBeVisible();
  } else {
    await expect(page.getByRole('button', { name: /Play vs CPU/ })).toBeEnabled();
  }
}

// Exercise a signed-out invite once. Returning guests can open the next
// invite with their game cookie, then join with a fresh room seat.
const sessions = new Map();
export async function openSignedInGame(page, role = 'player', url = baseURL) {
  const key = new URL(url).searchParams.has('room') ? role + '-invite' : role;
  if (!sessions.has(key)) {
    await login(page, role, url);
    sessions.set(key, await page.context().cookies());
  } else {
    await page.context().addCookies(sessions.get(key));
    await page.goto(url);
  }
}

export async function configureClient(page, transport, host = false) {
  await page.addInitScript(({ transport, host }) => {
    if (transport === 'webrtc') {
      // LAN peers can exchange real ICE candidates without contacting public STUN servers.
      const Peer = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends Peer {
        constructor(config) { super({ ...config, iceServers: [] }); }
      };
    } else {
      window.RTCPeerConnection = undefined;
      if (transport === 'relay') window.WebSocket = undefined;
    }
    // Exercise the game's copy-link fallback without changing the system clipboard.
    if (host) Object.defineProperty(navigator, 'clipboard', { value: undefined });
  }, { transport, host });
}

export async function joinRoom(guest, name = 'Guest tester') {
  await guest.getByLabel(/Your name/).fill(name);
  await guest.getByRole('button', { name: 'Join room', exact: true }).click();
}

export async function createJoinedRoom(host, guest, transport) {
  await configureClient(host, transport, true);
  await configureClient(guest, transport);
  await openSignedInGame(host, 'admin');
  await host.getByRole('button', { name: /Play online/ }).click();
  await host.getByLabel(/Your name/).fill('Host tester');
  await host.getByRole('button', { name: 'Create room', exact: true }).click();
  await host.getByRole('button', { name: 'Copy invite link' }).click();
  const shareLink = host.getByLabel('Invite link');
  await expect(shareLink).toBeVisible();
  const invite = await shareLink.inputValue();
  const code = new URL(invite).searchParams.get('room');
  expect(code).toBeTruthy();
  await expect(host.locator('#df-room-current-code')).toHaveText(code);

  await openSignedInGame(guest, 'player', invite);
  await expect(guest.getByLabel('Room code')).toHaveValue(code);
  await joinRoom(guest);
  await expect(host.locator('#df-room-seats')).toContainText('Guest tester');
  await expect(guest.getByRole('button', { name: 'Kick opponent' })).toBeHidden();
  return invite;
}
