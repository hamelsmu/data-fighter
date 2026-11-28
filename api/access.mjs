import {createHash} from 'node:crypto';
import {createStore} from '../server/store.mjs';
import {lockedHeaders, loginPage} from '../server/access-page.mjs';
import {clientIP, readRequestBody, sameRequestHost} from '../server/access-http.mjs';
import {issueSession, passwordsConfigured, readSession, roleForPassword, safeReturn, sessionName} from '../server/access-session.mjs';

const maxBodyBytes = 4096;

function response(res, status, value, json = true) {
  res.statusCode = status;
  res.setHeader('Content-Type', json ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8');
  res.end(json ? JSON.stringify(value) : value);
}

export function makeAccessHandler({env = process.env, getStore = () => createStore(env)} = {}) {
  let store;
  return async (req, res) => {
    for (const [key, value] of Object.entries(lockedHeaders)) res.setHeader(key, value);
    if (req.method === 'GET' || req.method === 'HEAD') {
      const current = await readSession(req.headers.cookie, env);
      return response(res, 200, {authenticated:Boolean(current), admin:current?.role === 'admin'});
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, HEAD, POST');
      return response(res, 405, {error:'Method not allowed'});
    }
    if (req.headers.origin && !sameRequestHost(req)) return response(res, 403, {error:'Cross-site request rejected'});
    const type = String(req.headers['content-type'] || '').split(';')[0].toLowerCase().trim();
    const json = type === 'application/json';
    if (!json && type !== 'application/x-www-form-urlencoded') return response(res, 415, {error:'Unsupported content type'});
    let body;
    try { body = await readRequestBody(req, maxBodyBytes, json ? 'json' : 'form'); } catch { return response(res, 400, {error:'Invalid request'}); }
    if (!body || Array.isArray(body) || typeof body !== 'object') return response(res, 400, {error:'Invalid request'});
    if (body.action === 'logout') {
      res.setHeader('Set-Cookie', sessionName+'=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
      return response(res, 200, {authenticated:false, admin:false});
    }
    const target = safeReturn(body.returnTo);
    if (!passwordsConfigured(env)) {
      return response(res, 503, json ? {error:'Game access is unavailable'} : loginPage(target,'unavailable'), json);
    }
    const bucket = 'gate:' + createHash('sha256').update(clientIP(req, env)).digest('hex');
    const role = await roleForPassword(body.password, env);
    try {
      store ??= getStore();
      if (!await store.take(bucket, 25, 300, {consume: !role})) {
        res.setHeader('Retry-After', '300');
        return response(res, 429, json ? {error:'Too many attempts'} : loginPage(target,'limited'), json);
      }
    } catch {
      return response(res, 503, json ? {error:'Game access is unavailable'} : loginPage(target,'unavailable'), json);
    }
    if (!role) return response(res, 401, json ? {error:'Incorrect game password'} : loginPage(target,'invalid'), json);
    res.setHeader('Set-Cookie', await issueSession(role, env));
    if (json) return response(res, 200, {authenticated:true, admin:role === 'admin'});
    res.writeHead(303,{Location:target});res.end();
  };
}

export default makeAccessHandler();
