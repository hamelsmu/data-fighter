import {createHash, createHmac, randomInt, randomUUID, timingSafeEqual} from 'node:crypto';
import {VENUES, resolveVenue} from '../venues.mjs';
import {passwordsConfigured, roleForPassword} from './access-session.mjs';

import {fighterById} from '../roster.mjs';
const AUTH_ACTIONS = new Set(['sync', 'ready', 'rematch', 'venue', 'signal', 'relay', 'leave', 'kick']);
const VENUE_OPTIONS = new Set(['auto', ...VENUES.map(v => v.id)]);
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL = 4 * 60 * 60;
const LEASE_MS = 60_000;
const HEARTBEAT_MS = 6_000;

export class RoomError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
function fail(status, code, message) { throw new RoomError(status, code, message); }
const digest = value => createHash('sha256').update(String(value)).digest();
const equal = (a, b) => timingSafeEqual(digest(a), digest(b));
const tag = (key, ...parts) => createHmac('sha256', key).update(JSON.stringify(parts)).digest('base64url');
const textField = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max;
const validCode = v => typeof v === 'string' && /^[A-Z2-9]{8}$/.test(v);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function readFighter(value) {
  if (!fighterById.has(value)) fail(400, 'BAD_FIGHTER', 'Choose a fighter from the roster.');
  return value;
}
function roomCode(key, nonce, attempt) {
  const bytes = createHmac('sha256', key).update('room:' + nonce + ':' + attempt).digest();
  return Array.from(bytes.subarray(0, 8), n => CODE_ALPHABET[n % CODE_ALPHABET.length]).join('');
}
function clearMatchUpdates(room) {
  room.rematchVoter = null;
  room.offer = room.answer = room.snapshot = room.input = null;
}
function resetMatch(room) {
  clearMatchUpdates(room);
  room.matchId = room.rematchOf = room.seed = room.matchVenue = null;
  for (const member of room.seats) if (member) member.ready = false;
}
function actualMatchVenue(room) {
  return room.matchVenue ?? resolveVenue(room.venue ?? 'auto',room.seed);
}
function startMatch(room, venue = room.venue) {
  clearMatchUpdates(room);
  room.rematchOf = room.matchId;
  room.matchId = randomUUID();
  const previousSeed = room.seed;
  do { room.seed = randomInt(2 ** 32); } while (room.seed === previousSeed);
  room.matchVenue = resolveVenue(venue,room.seed);
}
function tidy(room, now) {
  let changed = false;
  for (let side = 0; side < 2; side++) {
    if (room.seats[side] && now - room.seats[side].seen >= LEASE_MS) {
      room.seats[side] = null; changed = true;
    }
  }
  if (changed) {
    resetMatch(room);
    if (!room.seats[0]) { room.seats[0] = room.seats[1]; room.seats[1] = null; }
  }
  return changed;
}
function emptyRoom(creator) {
  const room = {revision:0,creator,seats:[null,null],banned:[],venue:'auto'};
  resetMatch(room);
  return room;
}
function removeMember(room, side) {
  if (side === 0) room.seats[0] = room.seats[1];
  room.seats[1] = null;
  resetMatch(room);
}
function membership(body) {
  const code = String(body.code ?? '').toUpperCase();
  if (!validCode(code) || !textField(body.token,40,80)) fail(401,'UNAUTHORIZED','A valid room session is required.');
  return {code, tokenHash:digest(body.token).toString('hex')};
}
function memberSide(room, tokenHash, allowDeparted = false) {
  if (!room) fail(404,'NOT_FOUND','That room has closed.');
  if (room.banned.some(p => p.tokenHash === tokenHash)) fail(403,'KICKED','The admin removed you from this room.');
  const side = room.seats.findIndex(p => p?.tokenHash === tokenHash);
  if (side === -1 && !allowDeparted) fail(403,'EXPIRED','This seat is no longer active.');
  return side;
}
function view(room, code, side, token) {
  return {
    code, revision:room.revision, ...(token ? {token} : {}), side, admin:room.seats[side].admin,
    peerId:room.seats[1-side]?.publicId ?? null,
    venue:room.venue ?? 'auto',
    matchVenue:room.matchId ? actualMatchVenue(room) : null,
    rematchVotes:[room.rematchVoter === 0, room.rematchVoter === 1],
    seats:room.seats.map(p => p ? {name:p.name, fighter:p.fighter, ready:p.ready, admin:p.admin} : null),
    matchId:room.matchId, seed:room.seed, offer:room.offer, answer:room.answer,
    snapshot:side === 1 ? room.snapshot : null, input:side === 0 ? room.input : null,
  };
}

// Each successful write replaces a single version of the room. Multiple function
// instances can serve simultaneous joins, input batches, departures and kicks.
export function createRoomService({store, env=process.env, clock=Date.now}) {
  const playerPassword = env.DF_PLAYER_PASSWORD;
  const adminPassword = env.DF_ADMIN_PASSWORD;
  const configured = passwordsConfigured(env) && playerPassword.length <= 512 && adminPassword.length <= 512;
  const key = configured ? tag(adminPassword, 'data-fighter-v1', playerPassword) : null;

  async function readRoom(code, now) {
    const {value,version} = await store.get('room:' + code);
    const room = value === null ? null : JSON.parse(value);
    const expired = room ? tidy(room, now) : false;
    return {room,version,expired};
  }

  async function edit(code, now, change) {
    for (let i = 0; i < 16; i++) {
      const {room,version,expired} = await readRoom(code, now);
      const result = change(room);
      if (!result.persist && !expired) return result.response;
      result.room.revision++;
      if (result.response && Object.hasOwn(result.response,'revision')) result.response.revision = result.room.revision;
      if (await store.cas('room:' + code, version, JSON.stringify(result.room), ROOM_TTL)) return result.response;
      if (i > 1) await sleep(randomInt(3, Math.min(42, i * 5)));
    }
    fail(503, 'BUSY', 'The room is busy. Try again.');
  }

  async function entryRole(body, ip, session) {
    if (session?.role === 'admin') return 'admin';
    const signedPlayer = session?.role === 'player';
    if (signedPlayer && !body.adminPassword) return 'player';
    if (!signedPlayer && (!textField(body.password,1,512) ||
        (body.adminPassword !== undefined && !textField(body.adminPassword,0,512)))) {
      fail(401,'BAD_PASSWORD','Enter the room password.');
    }
    const bucket = 'login:' + tag(key,ip).slice(0,24);
    if (!await store.take(bucket,45,60)) fail(429,'RATE_LIMITED','Too many attempts. Try again in a minute.');
    const role = signedPlayer ? 'player' : await roleForPassword(body.password,env);
    if (!role) fail(401,'BAD_PASSWORD','Incorrect password.');
    if (role === 'admin' || !body.adminPassword) return role;
    if (await roleForPassword(body.adminPassword,env) === 'admin') return 'admin';
    fail(401,'BAD_PASSWORD',signedPlayer ? 'Incorrect admin password.' : 'Incorrect password.');
  }

  async function enter(body, ip, now, session) {
    const {op, clientId} = body;
    if (!textField(clientId, 22, 128) || !/^[A-Za-z0-9_-]+$/.test(clientId)) fail(400, 'BAD_CLIENT', 'A new browser session is required.');
    const isAdmin = (await entryRole(body,ip,session)) === 'admin';
    const name = typeof body.name === 'string' ? body.name.trim().replace(/[\p{Cc}\p{Cf}]/gu, '') : '';
    if (!textField(name,1,32)) fail(400,'BAD_NAME','Use a display name between 1 and 32 characters.');
    if (body.fighter !== undefined) readFighter(body.fighter);
    const nonce = tag(key, 'client', clientId);
    const browserTag = session?.browserId ? tag(key, 'browser', session.browserId) : nonce;
    const requested = String(body.code ?? '').trim().toUpperCase();
    if (op === 'join' && !validCode(requested)) fail(400,'BAD_CODE','Enter the eight-character room code.');
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = op === 'join' ? requested : roomCode(key, nonce, attempt);
      // Client IDs are private, independently random per browser tab. Signing the
      // membership makes an exact create/join retry return the same bearer.
      const response = await edit(code, now, existing => {
        if (op === 'create' && existing && existing.creator !== nonce) return {room:existing,response:null,persist:false};
        if (op === 'join' && (!existing || !existing.seats.some(Boolean))) fail(404,'NOT_FOUND','That room has closed.');
        const room = existing ?? emptyRoom(nonce);
        if (room.banned.some(o => o.nonce === nonce || o.browserTag === browserTag)) fail(403,'KICKED','The admin removed you from this room.');
        let side = room.seats.findIndex(p => p?.nonce === nonce);
        const publicId = side === -1 ? randomUUID() : room.seats[side].publicId;
        const token = tag(key,'seat',nonce,code,publicId,Boolean(isAdmin));
        const tokenHash = digest(token).toString('hex');
        if (side !== -1) {
          const previous = room.seats[side];
          if (!equal(previous.tokenHash,tokenHash)) fail(409,'SESSION_EXISTS','Leave this room before changing roles.');
          previous.seen = Math.max(previous.seen,now);
          return {room, persist:true, response:view(room,code,side,token)};
        }
        side = room.seats.indexOf(null);
        if (side === -1) fail(409,'FULL','Both seats are occupied. Try again when someone leaves, or create a room for another match.');
        room.seats[side] = {name,nonce,browserTag,tokenHash,publicId,admin:Boolean(isAdmin),fighter:body.fighter ?? (room.seats[0]?.fighter === 'hamel' ? 'shreya' : 'hamel'),ready:false,seen:now};
        return {room,persist:true,response:view(room,code,side,token)};
      });
      if (response) return response;
    }
    fail(503,'BUSY','Please create the room again.');
  }

  function act(room, code, tokenHash, body, now) {
    const side = memberSide(room,tokenHash,body.op === 'leave');
    if (side === -1) return {room,persist:false,response:{left:true}};
    const self = room.seats[side], peer = room.seats[1-side];
    let persist = now - self.seen >= HEARTBEAT_MS;
    switch (body.op) {
      case 'venue':
        if (side !== 0) fail(403,'FORBIDDEN','Only the room host can choose the venue.');
        if (self.ready || room.matchId) fail(409,'VENUE_LOCKED','Return to fighter selection to change the venue.');
        if (!VENUE_OPTIONS.has(body.venue)) fail(400,'BAD_VENUE','Choose a venue from the list.');
        if (room.venue !== body.venue) {room.venue = body.venue; persist = true;}
        break;
      case 'leave':
        removeMember(room,side);
        return {room,persist:true,response:{left:true}};
      case 'kick':
        if (!self.admin) fail(403,'FORBIDDEN','Only the admin can remove a player.');
        if (!peer || body.peerId !== peer.publicId) fail(409,'STALE_PEER','The opponent has changed.');
        room.banned.push({nonce:peer.nonce,browserTag:peer.browserTag,tokenHash:peer.tokenHash});
        if (room.banned.length > 64) room.banned.shift();
        removeMember(room,1-side);
        return {room,persist:true,response:view(room,code,room.seats.indexOf(self))};
      case 'ready': {
        if (typeof body.ready !== 'boolean') fail(400,'BAD_READY','Invalid readiness state.');
        const fighter = body.fighter === undefined ? self.fighter : readFighter(body.fighter);
        const expectedMatch = body.matchId ?? null;
        // A retried Return to room has already succeeded if we're in the lobby;
        // preserve any new fighter or readiness choice the player made there.
        if (!body.ready && expectedMatch && !room.matchId) break;
        if ((!body.ready || expectedMatch) && expectedMatch !== room.matchId) fail(409,'STALE_MATCH','The match has changed.');
        if (room.matchId && body.ready && fighter !== self.fighter) fail(409,'IN_MATCH','Finish the match before changing fighters.');
        if (room.matchId && !body.ready) resetMatch(room);
        self.ready = body.ready; self.fighter = fighter; persist = true;
        if (!room.matchId && room.seats.every(p => p?.ready)) startMatch(room);
        break;
      }
      case 'rematch': {
        if (!room.matchId || !peer || !body.matchId) fail(409,'STALE_MATCH','The match has changed.');
        // A retry after the second vote returns the new match without voting in it.
        if (body.matchId === room.rematchOf) break;
        if (body.matchId !== room.matchId) fail(409,'STALE_MATCH','The match has changed.');
        if (room.rematchVoter === side) break;
        if (room.rematchVoter === 1-side) startMatch(room,actualMatchVenue(room));
        else room.rematchVoter = side;
        persist = true;
        break;
      }
      case 'signal':
      case 'relay': {
        if (!room.matchId || !peer || body.matchId !== room.matchId) fail(409,'STALE_MATCH','The match has changed.');
        if (body.op === 'signal') {
          const kind = side === 0 ? 'offer' : 'answer';
          if (body.kind !== kind || !textField(body.sdp,1,32768) || Buffer.byteLength(body.sdp)>32768) fail(400,'BAD_SIGNAL','Invalid connection signal.');
          if (room[kind] !== body.sdp) {room[kind] = body.sdp; persist = true;}
        } else {
          if (!Number.isSafeInteger(body.seq) || body.seq < 0 || body.data === undefined || body.data === null) fail(400,'BAD_RELAY','Invalid gameplay update.');
          if (Buffer.byteLength(JSON.stringify(body.data)) > 192*1024) fail(413,'TOO_LARGE','Gameplay update is too large.');
          const field = side === 0 ? 'snapshot' : 'input';
          if (!room[field] || body.seq > room[field].seq) {room[field] = {seq:body.seq,data:body.data}; persist = true;}
        }
        break;
      }
    }
    if (persist) self.seen = Math.max(self.seen,now);
    return {room,persist,response:view(room,code,side)};
  }
  async function handle(body, {ip='unknown', session=null}={}) {
    if (!configured) fail(503,'NOT_CONFIGURED','Online rooms are not configured.');
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400,'BAD_REQUEST','Invalid room request.');
    const now=clock();
    if (body.op === 'create' || body.op === 'join') return enter(body,ip,now,session);
    if (!AUTH_ACTIONS.has(body.op)) fail(400,'BAD_REQUEST','Unknown room action.');
    const {code,tokenHash} = membership(body);
    return edit(code, now, room=>act(room,code,tokenHash,body,now));
  }

  // A relay server verifying an open socket is not a player heartbeat.
  // Only activity from the browser should keep the seat reserved.
  handle.inspectMember = async body => {
    if (!configured) fail(503,'NOT_CONFIGURED','Online rooms are not configured.');
    const {code,tokenHash} = membership(body);
    const {room} = await readRoom(code,clock());
    const side = memberSide(room,tokenHash);
    return {side,matchId:room.matchId,peerId:room.seats[1-side]?.publicId ?? null};
  };
  return handle;
}
