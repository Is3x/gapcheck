#!/usr/bin/env node
// Rule 1 says every figure needs a *working* URL. This checks every distinct source link in every pack
// (reports, PDFs, pages) plus a random sample of the per-question API links, which recheck-dhs.mjs
// already exercises for values.
// Exit codes: 0 all reachable, 1 any broken link, 2 no network (every request failed to connect).
// Usage: node scripts/check-links.mjs [apiSample=25]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_SAMPLE = Number(process.argv[2]) || 25;
const UA = 'Mozilla/5.0 (compatible; GapcheckLinkCheck/1.0; +https://github.com/Is3x/gapcheck)';

const read = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const questions = [];
for (const pack of read('data/packs.json')) {
  if (pack.file) { questions.push(...read(pack.file)); continue; }
  const dir = path.dirname(pack.manifest);
  for (const f of read(pack.manifest).files) questions.push(...read(path.join(dir, f.file)));
}

const isApi = u => u.startsWith('https://api.dhsprogram.com/rest/');
const all = new Set();
for (const q of questions) {
  all.add(q.sourceUrl);
  (q.extraSources || []).forEach(s => all.add(s.url));
}
const pages = [...all].filter(u => !isApi(u));
const apis = [...all].filter(isApi).sort(() => Math.random() - 0.5).slice(0, API_SAMPLE);
const targets = pages.concat(apis);

async function check(url, retry = true) {
  try {
    // Ranged GET: some publishers reject HEAD, and PDFs can be tens of MB.
    const res = await fetch(url, { headers: { 'User-Agent': UA, Range: 'bytes=0-2047' }, redirect: 'follow', signal: AbortSignal.timeout(60000) });
    res.body?.cancel();
    return { url, ok: res.status === 200 || res.status === 206, status: res.status };
  } catch (e) {
    // One retry for connection-level failures: publisher servers time out now and then.
    if (retry) { await new Promise(r => setTimeout(r, 3000)); return check(url, false); }
    return { url, ok: false, network: true, status: 'network: ' + (e.cause?.code || e.message) };
  }
}

const results = [];
const queue = targets.slice();
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) results.push(await check(queue.shift()));
}));

const broken = results.filter(r => !r.ok);
for (const r of broken) console.error('BROKEN ' + r.status + '  ' + r.url);
console.log('check-links: ' + pages.length + ' source pages + ' + apis.length + ' sampled API links (of ' + (all.size - pages.length) + '), ' + broken.length + ' broken');
// Exit 2 only when nothing could be reached at all (we're offline); otherwise a broken link is a failure.
if (results.length && results.every(r => r.network)) process.exit(2);
process.exit(broken.length ? 1 : 0);
