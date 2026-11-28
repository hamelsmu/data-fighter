// Redis uses atomic Lua writes. Private Blob uses ETags and bypasses the read cache.
// All room data is transient; individual providers apply their own physical cleanup.
import {createHash, randomUUID} from 'node:crypto';

const missing = () => ({value: null, version: null});
const prefix = 'data-fighter:v1:';
const keyHash = key => createHash('sha256').update(key).digest('hex');

function positiveInt(n) {
  if (!Number.isSafeInteger(n) || n < 1) throw new TypeError('Expected a positive integer');
  return n;
}

const redisCAS = `
local current = redis.call('GET', KEYS[1])
if current then
  if string.sub(current, 1, 36) ~= ARGV[1] then return 0 end
elseif ARGV[1] ~= '' then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1`;
const redisQuota = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
if count >= tonumber(ARGV[1]) then return 0 end
if ARGV[3] == '1' and redis.call('INCR', KEYS[1]) == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[2])
end
return 1`;

function redisStore(url, token) {
  async function command(args) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
      body: JSON.stringify(args), cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(6500)
    });
    if (!res.ok) throw new Error('Room store unavailable (HTTP ' + res.status + ')');
    const body = await res.json();
    if (body.error || !Object.hasOwn(body, 'result')) throw new Error('Room store rejected command');
    return body.result;
  }
  return {
    async get(key) {
      const raw = await command(['GET', prefix + 'state:' + key]);
      if (raw === null) return missing();
      return {version: raw.slice(0, 36), value: raw.slice(36)};
    },
    async cas(key, version, value, ttlSec) {
      const raw = randomUUID() + value;
      const ok = await command(['EVAL', redisCAS, '1', prefix + 'state:' + key,
        version ?? '', raw, String(positiveInt(ttlSec))]);
      return ok === 1;
    },
    async take(key, limit, windowSec, {consume = true} = {}) {
      const ok = await command(['EVAL', redisQuota, '1', prefix + 'quota:' + keyHash(key),
        String(positiveInt(limit)), String(positiveInt(windowSec)), consume ? '1' : '0']);
      return ok === 1;
    }
  };
}

export function createMemoryStore(now = Date.now) {
  const records = new Map(), quotas = new Map();
  // Local-only store for a single dev server or test. Evict abandoned keys on use.
  let lastSweep = 0;
  function sweep() {
    const t = now();
    if (t - lastSweep < 30000) return;
    lastSweep = t;
    for (const map of [records, quotas])
      for (const [key, record] of map) if (record.expires <= t) map.delete(key);
  }
  function read(key) {
    sweep();
    const r = records.get(key);
    return r && r.expires > now() ? r : null;
  }
  return {
    async get(key) {
      const r = read(key);
      return r ? {value: r.value, version: r.version} : missing();
    },
    async cas(key, version, value, ttlSec) {
      if ((read(key)?.version ?? null) !== version) return false;
      records.set(key, {value, version: randomUUID(), expires: now() + positiveInt(ttlSec) * 1000});
      return true;
    },
    async take(key, limit, windowSec, {consume = true} = {}) {
      sweep();
      const t = now();
      positiveInt(limit); positiveInt(windowSec);
      const bucket = quotas.get(key);
      const active = bucket && bucket.expires > t;
      if (active && bucket.count >= limit) return false;
      if (consume) {
        if (active) bucket.count++;
        else quotas.set(key, {count: 1, expires: t + windowSec * 1000});
      }
      return true;
    }
  };
}

export function createBlobStore(auth, load = () => import('@vercel/blob'), now = Date.now) {
  const opts = {access: 'private', ...auth};
  const path = key => 'data-fighter/v1/' + keyHash(key) + '.json';
  async function read(key) {
    const {head, get, BlobNotFoundError} = await load();
    const pathname = path(key);
    let metadata;
    try {
      metadata = await head(pathname, {...opts, abortSignal: AbortSignal.timeout(6500)});
    } catch (error) {
      if (error instanceof BlobNotFoundError) return null;
      throw error;
    }
    // Use the management ETag that put(ifMatch) expects. Read it FIRST: a write
    // between head and get makes our eventual CAS stale. The reverse ordering
    // could grant permission to replace a newer revision with an older body.
    const result = await get(pathname, {...opts, useCache: false, abortSignal: AbortSignal.timeout(6500)});
    if (!result) return null;
    const r = await new Response(result.stream).json();
    if (!metadata.etag || !Number.isSafeInteger(r.expires) || typeof r.value !== 'string')
      throw new Error('Invalid room store record');
    return {...r, etag: metadata.etag};
  }
  async function cas(key, version, value, ttlSec) {
    positiveInt(ttlSec);
    const {put, BlobPreconditionFailedError} = await load();
    let etag = null;
    if (version !== null) {
      const parsed = JSON.parse(version);
      if (parsed[0] <= now()) return false;
      etag = parsed[1];
    } else {
      // Logical expiry is measured in seconds. Reclaim an expired object using
      // its ETag, so two creators cannot both reuse the same pathname.
      const physical = await read(key);
      if (physical) {
        if (physical.expires > now()) return false;
        etag = physical.etag;
      }
    }
    const body = JSON.stringify({expires: now() + ttlSec * 1000, revision: randomUUID(), value});
    try {
      await put(path(key), body, {
        ...opts, contentType: 'application/json', addRandomSuffix: false,
        allowOverwrite: etag !== null, ...(etag ? {ifMatch: etag} : {}),
        ttlDays: Math.max(1, Math.ceil(ttlSec / 86400)), abortSignal: AbortSignal.timeout(6500)
      });
      return true;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) return false;
      // The create-only collision can be a generic BlobError depending on SDK
      // and service version. Confirm that the competing object really exists.
      if (!etag && await read(key)) return false;
      throw error;
    }
  }
  async function get(key) {
    const r = await read(key);
    return r && r.expires > now() ? {value: r.value, version: JSON.stringify([r.expires, r.etag])} : missing();
  }
  return {
    get: key => get('state:' + key),
    cas: (key, version, value, ttlSec) => cas('state:' + key, version, value, ttlSec),
    async take(key, limit, windowSec, {consume = true} = {}) {
      positiveInt(limit); positiveInt(windowSec);
      const quotaKey = 'quota:' + keyHash(key);
      for (let attempt = 0; attempt < 12; attempt++) {
        const r = await get(quotaKey);
        const t = now();
        const bucket = r.value === null ? {ends: t + windowSec * 1000, count: 0} : JSON.parse(r.value);
        if (bucket.ends <= t) {bucket.ends = t + windowSec * 1000; bucket.count = 0;}
        if (bucket.count >= limit) return false;
        if (!consume) return true;
        bucket.count++;
        if (await cas(quotaKey, r.version, JSON.stringify(bucket), Math.max(1, Math.ceil((bucket.ends - t) / 1000)))) return true;
      }
      return false;
    }
  };
}

export function createStore(env = process.env) {
  if (env.DF_ROOM_STORE === 'memory') {
    if (env.NODE_ENV === 'production' || env.VERCEL === '1') throw new Error('Multiplayer needs persistent room storage');
    return createMemoryStore();
  }
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (url && token) return redisStore(url, token);
  if (env.BLOB_READ_WRITE_TOKEN) return createBlobStore({token: env.BLOB_READ_WRITE_TOKEN});
  if (env.BLOB_STORE_ID) return createBlobStore({storeId: env.BLOB_STORE_ID});
  throw new Error('Multiplayer room storage is not configured');
}
