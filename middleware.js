import {next} from '@vercel/functions';
import {gate} from './server/access-page.mjs';
import {readSession} from './server/access-session.mjs';
import {downloadHeaders} from './server/downloads.mjs';

export const config = {matcher:['/:path*'], runtime:'nodejs'};

export default async function middleware(request) {
  const locked = await gate(request, process.env, readSession);
  if (locked) return locked;
  return next({headers:{'cache-control':'private, no-store', ...downloadHeaders(new URL(request.url).pathname)}});
}
