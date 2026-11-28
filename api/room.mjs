import {RoomError} from '../server/rooms.mjs';
import {getRoomService} from '../server/room-runtime.mjs';
import {BodyTooLarge, clientIP, readRequestBody, sameRequestHost} from '../server/access-http.mjs';
import {readRoomSession} from '../server/access-session.mjs';

const MAX_BYTES = 210 * 1024;

export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options','nosniff');
  try {
    if (req.method !== 'POST') {res.setHeader('Allow','POST');throw new RoomError(405,'METHOD','Use POST.');}
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw new RoomError(415,'CONTENT_TYPE','Send JSON.');
    if (req.headers.origin && !sameRequestHost(req)) throw new RoomError(403,'ORIGIN','Unsupported origin.');
    let body;
    try {
      body = await readRequestBody(req, MAX_BYTES);
    } catch (error) {
      if (error instanceof BodyTooLarge) throw new RoomError(413,'TOO_LARGE',error.message);
      if (error instanceof SyntaxError) throw new RoomError(400,'BAD_REQUEST','Invalid JSON.');
      throw error;
    }
    const service = getRoomService();
    const session = ['create','join'].includes(body?.op) ? await readRoomSession(req.headers.cookie) : null;
    const result=await service(body,{ip:clientIP(req),session});
    res.statusCode=200; res.end(JSON.stringify(result));
  } catch (error) {
    if (!(error instanceof RoomError)) console.warn('Room storage or service unavailable:',error?.name || 'service error');
    res.statusCode = error instanceof RoomError ? error.status : 503;
    if (res.statusCode===429) res.setHeader('Retry-After','60');
    res.end(JSON.stringify({code:error instanceof RoomError ? error.code : 'UNAVAILABLE',error:error instanceof RoomError ? error.message : 'Online rooms are temporarily unavailable.'}));
  }
}
