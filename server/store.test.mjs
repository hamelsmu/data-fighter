import test from 'node:test';
import assert from 'node:assert/strict';
import {createBlobStore, createMemoryStore, createStore} from './store.mjs';

function blobSDK() {
  const data = new Map();
  class BlobPreconditionFailedError extends Error {}
  class BlobNotFoundError extends Error {}
  return {
    BlobPreconditionFailedError, BlobNotFoundError,
    async head(key, opts) {
      assert.equal(opts.access, 'private');
      const record = data.get(key);
      if (!record) throw new BlobNotFoundError();
      return {etag: record.etag};
    },
    async get(key, opts) {
      assert.equal(opts.access, 'private');
      assert.equal(opts.useCache, false);
      const record = data.get(key);
      if (!record) return null;
      return {blob: {etag: 'W/"delivery-variant"'}, stream: new Response(record.body).body};
    },
    async put(key, body, opts) {
      assert.equal(opts.access, 'private');
      assert.equal(opts.addRandomSuffix, false);
      assert.ok(opts.ttlDays > 0);
      const record = data.get(key);
      if (record && !opts.allowOverwrite) throw new Error('Already exists');
      if (opts.ifMatch && opts.ifMatch !== record?.etag) throw new BlobPreconditionFailedError();
      data.set(key, {body, etag: JSON.stringify(crypto.randomUUID())});
    }
  };
}

for (const type of ['memory', 'blob']) {
  test(type + ' prevents stale writes and honors logical expiry', async () => {
    let t = 10000;
    const sdk = blobSDK();
    const store = type === 'memory' ? createMemoryStore(() => t) : createBlobStore({}, async () => sdk, () => t);
    assert.deepEqual(await store.get('A'), {value:null,version:null});
    const created = await Promise.all(Array.from({length: 6}, () => store.cas('A', null, 'round 1', 5)));
    assert.equal(created.filter(Boolean).length, 1);
    const {value,version}=await store.get('A');
    assert.equal(value,'round 1'); assert.ok(version);
    const updates = await Promise.all(Array.from({length: 4}, () => store.cas('A', version, 'round 2', 5)));
    assert.equal(updates.filter(Boolean).length, 1);
    const active = await store.get('A');
    assert.equal(active.value, 'round 2');
    t += 5000;
    assert.deepEqual(await store.get('A'), {value:null,version:null});
    assert.equal(await store.cas('A', active.version, 'resurrection', 7), false);
    assert.equal(await store.cas('A', null, 'fresh game', 7), true);
    assert.equal((await store.get('A')).value, 'fresh game');
  });
  test(type + ' quotas are independent, bounded and reset after the fixed window', async () => {
    let t=10000;
    const sdk=blobSDK();
    const store=type === 'memory' ? createMemoryStore(()=>t) : createBlobStore({},async()=>sdk,()=>t);
    const check=()=>store.take('ip1',3,5,{consume:false});
    assert.ok((await Promise.all(Array.from({length:16},check))).every(Boolean));
    t+=1000;
    const batch=()=>Promise.all(Array.from({length:9},()=>store.take('ip1',3,5)));
    assert.equal((await batch()).filter(Boolean).length,3);
    assert.equal(await check(),false);
    assert.equal(await store.take('ip2',3,5),true);
    t+=4999; assert.equal(await store.take('ip1',3,5),false);
    t+=1; assert.equal((await batch()).filter(Boolean).length,3);
  });
}

test('memory is explicit and disabled on deployed instances', () => {
  assert.throws(()=>createStore({}));
  assert.throws(()=>createStore({DF_ROOM_STORE:'memory',VERCEL:'1'}));
  assert.throws(()=>createStore({DF_ROOM_STORE:'memory',NODE_ENV:'production'}));
  assert.equal(typeof createStore({DF_ROOM_STORE:'memory'}).cas,'function');
});

test('Redis REST uses bearer POST, checks replies and scopes keys', async t => {
  const commands = [];
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(url,'https://test.invalid');
    assert.equal(opts.headers.Authorization,'Bearer test-token');
    assert.equal(opts.redirect,'error');
    const args=JSON.parse(opts.body); commands.push(args);
    if(args[0]==='GET')return Response.json({result:'0'.repeat(36)+'state'});
    return Response.json({result:1});
  });
  const store=createStore({KV_REST_API_URL:'https://test.invalid',KV_REST_API_TOKEN:'test-token'});
  const record=await store.get('A');
  assert.equal(record.value,'state');
  assert.equal(await store.cas('A',record.version,'new',20),true);
  assert.equal(await store.take('A',5,10),true);
  assert.equal(await store.take('A',5,10,{consume:false}),true);
  assert.equal(commands[0][1],commands[1][3]);
  assert.notEqual(commands[0][1],commands[2][3]);
  assert.deepEqual(commands[2].slice(3,-1),commands[3].slice(3,-1));
  assert.deepEqual([commands[2].at(-1),commands[3].at(-1)],['1','0']);
});

test('a write between Blob metadata and contents invalidates the reader’s CAS', async () => {
  const sdk = blobSDK();
  const store = createBlobStore({}, async () => sdk);
  assert.equal(await store.cas('A',null,'initial',60),true);
  const original = await store.get('A');
  const get = sdk.get;
  let interleave = true;
  sdk.get = async (...args) => {
    if (interleave) {
      interleave = false;
      assert.equal(await store.cas('A',original.version,'concurrent',60),true);
    }
    return get(...args);
  };
  const raced = await store.get('A');
  assert.equal(raced.value,'concurrent');
  assert.equal(await store.cas('A',raced.version,'from stale read',60),false);
  const fresh = await store.get('A');
  assert.equal(await store.cas('A',fresh.version,'correct',60),true);
});

test('Blob metadata permission or network errors never look like missing rooms', async () => {
  const sdk = blobSDK();
  sdk.head = async () => { throw new Error('Permission denied'); };
  const store = createBlobStore({},async()=>sdk);
  await assert.rejects(store.get('A'),/Permission denied/);
});
