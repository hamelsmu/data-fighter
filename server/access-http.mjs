export class BodyTooLarge extends Error {}

// Node supplies a stream. Vercel may already have parsed the body.
export async function readRequestBody(req, maxBytes, format = 'json') {
  function checkSize(bytes) {
    if (bytes > maxBytes) throw new BodyTooLarge('Request too large.');
  }
  checkSize(Number(req.headers['content-length']));

  let body = req.body;
  if (body === undefined) {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += Buffer.byteLength(chunk);
      checkSize(bytes);
      chunks.push(Buffer.from(chunk));
    }
    body = Buffer.concat(chunks);
  } else if (typeof body !== 'string' && !Buffer.isBuffer(body)) {
    checkSize(Buffer.byteLength(JSON.stringify(body)));
    return body;
  }

  checkSize(Buffer.byteLength(body));
  const text = body.toString();
  return format === 'form' ? Object.fromEntries(new URLSearchParams(text)) : JSON.parse(text);
}

export function sameRequestHost(req) {
  try {
    const origin = new URL(req.headers.origin);
    return (origin.protocol === 'http:' || origin.protocol === 'https:') && origin.host === req.headers.host;
  } catch {
    return false;
  }
}

export function clientIP(req, env = process.env) {
  if (env.VERCEL) {
    const forwarded = req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'];
    if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}
