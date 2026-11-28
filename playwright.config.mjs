import { defineConfig } from '@playwright/test';
import { baseURL, passwords, port } from './e2e/local.mjs';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  use: {
    baseURL,
    viewport: { width: 1280, height: 800 },
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  },
  webServer: {
    command: `node serve.mjs ${port}`,
    url: `${baseURL}/api/access`,
    reuseExistingServer: false,
    env: {
      PORT: String(port), NODE_ENV: 'test', VERCEL: '',
      DF_LOCAL_GATE: '1', DF_ROOM_STORE: 'memory',
      DF_PLAYER_PASSWORD: passwords.player, DF_ADMIN_PASSWORD: passwords.admin,
    },
  },
});
