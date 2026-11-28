import {clips} from './downloads.mjs';

const encoder = new TextEncoder();
export const sessionName = '__Host-df-access';
export const sessionLifetime = 7 * 24 * 60 * 60;
const base = 'https://game.invalid';
let cachedKey;

export function passwordsConfigured(env) {
  const {DF_ADMIN_PASSWORD, DF_PLAYER_PASSWORD} = env;
  return [DF_ADMIN_PASSWORD, DF_PLAYER_PASSWORD].every(value =>
    typeof value === 'string' && value.length > 0) &&
    DF_PLAYER_PASSWORD !== DF_ADMIN_PASSWORD;
}

function keyFor(env) {
  if (!passwordsConfigured(env)) return null;
  const material = JSON.stringify(['df-access-v1', env.DF_ADMIN_PASSWORD, env.DF_PLAYER_PASSWORD]);
  if (cachedKey?.material !== material) {
    cachedKey = {
      material,
      key: crypto.subtle.importKey('raw', encoder.encode(material), {name:'HMAC', hash:'SHA-256'}, false, ['sign','verify'])
    };
  }
  return cachedKey.key;
}

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  return Uint8Array.from(hex.match(/../g), pair => Number.parseInt(pair, 16));
}

export async function roleForPassword(password, env = process.env) {
  if (typeof password !== 'string' || password.length === 0 || password.length > 512) return null;
  const key = await keyFor(env);
  if (!key) return null;
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(password));
  const [isPlayer, isAdmin] = await Promise.all([env.DF_PLAYER_PASSWORD, env.DF_ADMIN_PASSWORD].map(
    secret => crypto.subtle.verify('HMAC', key, sig, encoder.encode(secret))));
  return isAdmin ? 'admin' : isPlayer ? 'player' : null;
}

export async function issueSession(role, env = process.env, now = Date.now()) {
  const key = await keyFor(env);
  if (!key || !['admin','player'].includes(role)) throw new Error('Game access is not configured');
  const expires = Math.floor(now / 1000) + sessionLifetime;
  const payload = [1, role, expires, toHex(crypto.getRandomValues(new Uint8Array(16)))].join('.');
  const signature = toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
  return `${sessionName}=${payload}.${signature}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${sessionLifetime}`;
}

export async function readRoomSession(header, env = process.env, now = Date.now()) {
  if (typeof header !== 'string' || header.length > 16384) return null;
  const matches = header.split(';').map(part => part.trim()).filter(part => part.startsWith(sessionName + '='));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(sessionName.length + 1);
  const match = /^(1\.(admin|player)\.(\d{9,12})\.[0-9a-f]{32})\.([0-9a-f]{64})$/.exec(value);
  if (!match) return null;
  const [, payload, role, exp, signature] = match;
  const seconds = Math.floor(now / 1000);
  if (Number(exp) <= seconds || Number(exp) > seconds + sessionLifetime + 5) return null;
  const key = await keyFor(env);
  if (!key || !await crypto.subtle.verify('HMAC', key, fromHex(signature), encoder.encode(payload))) return null;
  // The room service hashes the exact verified cookie to identify a kicked
  // browser. Existing rooms use the name and value together for this hash.
  return {role, browserId:matches[0]};
}

export async function readSession(header, env = process.env, now = Date.now()) {
  const session = await readRoomSession(header,env,now);
  return session ? {role:session.role} : null;
}

export function safeReturn(value) {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/') ||
      value.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(value)) return '/';
  try {
    const url = new URL(value, base);
    if (url.origin !== base) return '/';
    if (clips.includes(url.pathname.slice(1))) return url.pathname;
    if (!['/', '/index.html'].includes(url.pathname)) return '/';
    const room = url.searchParams.get('room');
    if (room && /^[a-zA-Z0-9-]{1,32}$/.test(room)) return '/?room=' + encodeURIComponent(room);
    return url.searchParams.get('online') === '1' ? '/?online=1' : '/';
  } catch { return '/'; }
}
