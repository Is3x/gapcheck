// Shared helpers for the Pages Functions in functions/api/. Every failure returns a real HTTP status with a
// JSON body {error}; never a 200 carrying an error message.

export const MIN_CROWD = 30;            // no crowd average until a question has this many guesses
export const REACTIONS = ['surprised', 'expected', 'doubt'];
const MAX_BODY = 2048;                  // bytes
const WRITES_PER_MINUTE = 60;           // per (hashed) client, per isolate

export class HttpError extends Error {
  constructor(status, message, headers) { super(message); this.status = status; this.headers = headers || {}; }
}

export function json(status, body, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(headers || {}) },
  });
}

// Wrap a handler so thrown HttpErrors (and anything unexpected) become proper error responses.
export function handle(methods, fn) {
  return async context => {
    if (!methods.includes(context.request.method)) {
      return json(405, { error: 'method not allowed' }, { Allow: methods.join(', ') });
    }
    try {
      return await fn(context);
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, { error: e.message }, e.headers);
      return json(500, { error: 'internal error' });
    }
  };
}

export async function readJson(request) {
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') || '')) throw new HttpError(415, 'expected application/json');
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > MAX_BODY) throw new HttpError(413, 'request body too large');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'request body too large');
  try { return JSON.parse(text); } catch { throw new HttpError(400, 'invalid JSON'); }
}

export const today = () => new Date().toISOString().slice(0, 10);

// Question ids and slider ranges, read once per isolate from the deployed search index.
let rangesPromise = null;
export function questionRanges(env, requestUrl) {
  if (!rangesPromise) {
    rangesPromise = env.ASSETS.fetch(new URL('/data/search-index.json', requestUrl))
      .then(res => { if (!res.ok) throw new Error('index HTTP ' + res.status); return res.json(); })
      .then(index => new Map(index.entries.map(e => [e[0], { min: e[7], max: e[8] }])))
      .catch(e => { rangesPromise = null; throw e; });
  }
  return rangesPromise;
}
export function resetRangesForTests() { rangesPromise = null; }

export async function knownQuestion(env, requestUrl, id) {
  if (typeof id !== 'string' || !id || id.length > 160) throw new HttpError(400, 'id must be a question id');
  let ranges;
  try { ranges = await questionRanges(env, requestUrl); } catch { throw new HttpError(503, 'question index unavailable'); }
  const range = ranges.get(id);
  if (!range) throw new HttpError(404, 'unknown question');
  return range;
}

// Rate limiting without storing anything about the person: the client address is hashed with a daily salt
// and only kept in this isolate's memory for a minute.
const buckets = new Map();
let now = () => Date.now();
// Tests pin the clock: a run that straddled a minute boundary used to reset the bucket and flake.
export function setClockForTests(fn) { now = fn || (() => Date.now()); }
export async function rateLimit(request) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const data = new TextEncoder().encode(today() + '|' + ip);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const key = [...new Uint8Array(digest).slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
  const minute = Math.floor(now() / 60000);
  const b = buckets.get(key);
  if (!b || b.minute !== minute) { buckets.set(key, { minute, n: 1 }); if (buckets.size > 10000) buckets.clear(); return; }
  if (++b.n > WRITES_PER_MINUTE) throw new HttpError(429, 'too many requests', { 'Retry-After': '60' });
}
export function resetRateLimitForTests() { buckets.clear(); }

export async function db(fn) {
  try { return await fn(); } catch { throw new HttpError(503, 'database unavailable'); }
}
