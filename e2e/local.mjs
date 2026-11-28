export const port = Number(process.env.DF_E2E_PORT || 43871);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('DF_E2E_PORT must be an integer from 1 to 65535');
}
export const baseURL = `http://127.0.0.1:${port}`;
export const passwords = { player: 'e2e-local-player', admin: 'e2e-local-admin' };
