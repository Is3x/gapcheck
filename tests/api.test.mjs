// The backend endpoints against a real SQL engine (node:sqlite) standing in for Cloudflare D1.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { resetRangesForTests, resetRateLimitForTests, setClockForTests, MIN_CROWD } from '../lib/api.mjs';
import { onRequest as guess } from '../functions/api/guess.js';
import { onRequest as crowd } from '../functions/api/crowd.js';
import { onRequest as react } from '../functions/api/react.js';
import { onRequest as request } from '../functions/api/request.js';
import { onRequest as health } from '../functions/api/health.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'data', 'search-index.json'), 'utf8');
const Q = 'us-young-adults-want-marriage'; // range 0–100

// Minimal D1 over node:sqlite: prepare(sql).bind(...).run()/first()/all().
function d1(sqlite, { broken = false } = {}) {
  return {
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...a) { args = a; return stmt; },
        async run() { if (broken) throw new Error('db down'); sqlite.prepare(sql).run(...args); return { success: true }; },
        async first() { if (broken) throw new Error('db down'); return sqlite.prepare(sql).get(...args) || null; },
        async all() { if (broken) throw new Error('db down'); return { results: sqlite.prepare(sql).all(...args) }; },
      };
      return stmt;
    },
  };
}
function fresh(opts) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'migrations', '0001_init.sql'), 'utf8'));
  resetRangesForTests(); resetRateLimitForTests();
  return { sqlite, env: { DB: d1(sqlite, opts), ASSETS: { fetch: async () => new Response(INDEX, { status: 200 }) } } };
}
const call = async (fn, env, method, url, body, headers = {}) => {
  const init = { method, headers: { 'Content-Type': 'application/json', ...headers } };
  if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
  const res = await fn({ request: new Request('https://gapcheck.test' + url, init), env });
  return { status: res.status, body: await res.json(), headers: res.headers };
};

test('guess: valid guess is stored with only id, value and day', async () => {
  const { sqlite, env } = fresh();
  const r = await call(guess, env, 'POST', '/api/guess', { id: Q, value: 45 });
  assert.equal(r.status, 201);
  const rows = sqlite.prepare('SELECT * FROM guesses').all();
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['day', 'question_id', 'value']);
  assert.match(rows[0].day, /^\d{4}-\d{2}-\d{2}$/);
});

test('guess: rejects bad input with real error statuses', async () => {
  const { env } = fresh();
  assert.equal((await call(guess, env, 'POST', '/api/guess', { id: 'nope', value: 1 })).status, 404);
  assert.equal((await call(guess, env, 'POST', '/api/guess', { id: Q, value: 140 })).status, 400);
  assert.equal((await call(guess, env, 'POST', '/api/guess', { id: Q, value: 'a lot' })).status, 400);
  assert.equal((await call(guess, env, 'POST', '/api/guess', '{oops')).status, 400);
  assert.equal((await call(guess, env, 'POST', '/api/guess', { id: Q, value: 1 }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await call(guess, env, 'POST', '/api/guess', { id: Q, value: 1, pad: 'x'.repeat(5000) })).status, 413);
  const get = await call(guess, env, 'GET', '/api/guess');
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('Allow'), 'POST');
});

test('crowd: no average until enough guesses, then the true mean', async () => {
  const { env } = fresh();
  for (let i = 0; i < MIN_CROWD - 1; i++) await call(guess, env, 'POST', '/api/guess', { id: Q, value: 40 }, { 'CF-Connecting-IP': '10.0.0.' + i });
  let r = await call(crowd, env, 'GET', '/api/crowd?id=' + Q);
  assert.equal(r.status, 200);
  assert.equal(r.body.n, MIN_CROWD - 1);
  assert.equal(r.body.avg, null, 'average hidden below the threshold');
  await call(guess, env, 'POST', '/api/guess', { id: Q, value: 70 }, { 'CF-Connecting-IP': '10.0.1.1' });
  r = await call(crowd, env, 'GET', '/api/crowd?id=' + Q);
  assert.equal(r.body.n, MIN_CROWD);
  assert.equal(r.body.avg, (40 * (MIN_CROWD - 1) + 70) / MIN_CROWD);
  assert.equal((await call(crowd, env, 'GET', '/api/crowd?id=nope')).status, 404);
  assert.equal((await call(crowd, env, 'GET', '/api/crowd')).status, 400);
});

test('react: counts by kind, rejects unknown kinds', async () => {
  const { env } = fresh();
  assert.equal((await call(react, env, 'POST', '/api/react', { id: Q, kind: 'surprised' })).status, 200);
  assert.equal((await call(react, env, 'POST', '/api/react', { id: Q, kind: 'surprised' })).status, 200);
  assert.equal((await call(react, env, 'POST', '/api/react', { id: Q, kind: 'doubt' })).status, 200);
  assert.equal((await call(react, env, 'POST', '/api/react', { id: Q, kind: 'angry' })).status, 400);
  const r = await call(crowd, env, 'GET', '/api/crowd?id=' + Q);
  assert.deepEqual(r.body.reactions, { surprised: 2, expected: 0, doubt: 1 });
});

test('react: switching and undoing move one reaction, never below zero', async () => {
  const { env } = fresh();
  const counts = async () => (await call(crowd, env, 'GET', '/api/crowd?id=' + Q)).body.reactions;
  await call(react, env, 'POST', '/api/react', { id: Q, kind: 'surprised' });
  assert.equal((await call(react, env, 'POST', '/api/react', { id: Q, kind: 'doubt', previous: 'surprised' })).status, 200);
  assert.deepEqual(await counts(), { surprised: 0, expected: 0, doubt: 1 });
  assert.equal((await call(react, env, 'POST', '/api/react', { id: Q, kind: null, previous: 'doubt' })).status, 200);
  assert.deepEqual(await counts(), { surprised: 0, expected: 0, doubt: 0 });
  await call(react, env, 'POST', '/api/react', { id: Q, kind: null, previous: 'expected' }); // nothing to remove
  assert.deepEqual(await counts(), { surprised: 0, expected: 0, doubt: 0 });
  assert.equal((await call(react, env, 'POST', '/api/react', { id: Q, kind: null, previous: null })).status, 400);
  assert.equal((await call(react, env, 'POST', '/api/react', { id: Q, kind: 'doubt', previous: 'doubt' })).status, 400);
  assert.equal((await call(react, env, 'POST', '/api/react', { id: Q, kind: 'doubt', previous: 'angry' })).status, 400);
});

test('request: stores cleaned text only, enforces length', async () => {
  const { sqlite, env } = fresh();
  assert.equal((await call(request, env, 'POST', '/api/request', { text: '  Aliens built\n\nthe pyramids  ' })).status, 201);
  assert.deepEqual(sqlite.prepare('SELECT text FROM requests').all().map(r => r.text), ['Aliens built the pyramids']);
  assert.equal((await call(request, env, 'POST', '/api/request', { text: '' })).status, 400);
  assert.equal((await call(request, env, 'POST', '/api/request', { text: 'x'.repeat(281) })).status, 400);
});

test('rate limit: too many writes from one client get 429 with Retry-After', async (t) => {
  const { env } = fresh();
  setClockForTests(() => 1_800_000_000_000); // one fixed minute for the whole test
  t.after(() => setClockForTests(null));
  let last;
  for (let i = 0; i < 61; i++) last = await call(react, env, 'POST', '/api/react', { id: Q, kind: 'expected' }, { 'CF-Connecting-IP': '203.0.113.9' });
  assert.equal(last.status, 429);
  assert.equal(last.headers.get('Retry-After'), '60');
  assert.equal((await call(react, env, 'POST', '/api/react', { id: Q, kind: 'expected' }, { 'CF-Connecting-IP': '203.0.113.10' })).status, 200, 'other clients unaffected');
});

test('database down: 503, never a 200', async () => {
  const { env } = fresh({ broken: true });
  assert.equal((await call(guess, env, 'POST', '/api/guess', { id: Q, value: 45 })).status, 503);
  assert.equal((await call(crowd, env, 'GET', '/api/crowd?id=' + Q)).status, 503);
  assert.equal((await call(health, env, 'GET', '/api/health')).status, 503);
});

test('index unavailable: 503', async () => {
  const { env } = fresh();
  env.ASSETS.fetch = async () => new Response('nope', { status: 500 });
  assert.equal((await call(guess, env, 'POST', '/api/guess', { id: Q, value: 45 })).status, 503);
});

test('health: 200 when the database answers', async () => {
  const { env } = fresh();
  const r = await call(health, env, 'GET', '/api/health');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true });
});

test('rate limit: the allowance resets each minute (the boundary that used to flake the test above)', async (t) => {
  const { env } = fresh();
  let clock = 1_800_000_000_000;
  setClockForTests(() => clock);
  t.after(() => setClockForTests(null));
  const hit = () => call(react, env, 'POST', '/api/react', { id: Q, kind: 'expected' }, { 'CF-Connecting-IP': '198.51.100.7' });
  for (let i = 0; i < 60; i++) await hit();
  assert.equal((await hit()).status, 429, '61st write in the same minute is refused');
  clock += 60_000;
  assert.equal((await hit()).status, 200, 'a new minute starts a fresh allowance');
});
