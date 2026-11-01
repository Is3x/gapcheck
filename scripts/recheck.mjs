#!/usr/bin/env node
// Re-fetches a random sample of generated questions (every generated pack) from the API each value came from,
// and compares. World Bank values are compared at full precision (actualExact), not the rounded display.
// Exit codes: 0 all match, 1 any mismatch or missing record, 2 network/HTTP failure.
// Usage: node scripts/recheck.mjs [sampleSize=50]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const N = Number(process.argv[2]) || 50;
const read = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

const all = [];
for (const pack of read('data/packs.json')) {
  if (!pack.manifest) continue;
  const dir = path.dirname(pack.manifest);
  for (const f of read(pack.manifest).files) all.push(...read(path.join(dir, f.file)));
}
const pool = all.slice(), sample = [];
while (sample.length < Math.min(N, pool.length)) sample.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);

// How to read the live value for each source, from the exact API query stored with the question.
const LIVE = {
  'DHS Program Indicator Data API': (json, q) => {
    const row = (json.Data || []).find(r => r.CharacteristicId === q.provenance.characteristicId && r.IsPreferred === 1);
    return { live: row ? row.Value : undefined, stored: q.actual };
  },
  'World Bank WDI API': json => {
    const row = Array.isArray(json) && (json[1] || [])[0];
    return { live: row ? row.value : undefined };
  },
};

let mismatches = 0;
const bySource = {};
for (const q of sample) {
  const reader = LIVE[q.provenance.source];
  if (!reader) { console.error('no recheck reader for source ' + q.provenance.source + ' (' + q.id + ')'); mismatches++; continue; }
  const url = q.extraSources[0].url;
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(60000) }); }
  catch (e) { console.error('network failure: ' + url + ' ' + e.message); process.exit(2); }
  if (!res.ok) { console.error('HTTP ' + res.status + ': ' + url); process.exit(2); }
  const { live } = reader(await res.json(), q);
  const stored = q.actualExact !== undefined ? q.actualExact : q.actual;
  bySource[q.provenance.source] = (bySource[q.provenance.source] || 0) + 1;
  if (live !== stored) { mismatches++; console.error('MISMATCH ' + q.id + ': stored ' + stored + ', live ' + live); }
}
console.log('recheck: ' + sample.length + ' sampled of ' + all.length + ' (' + Object.entries(bySource).map(([s, n]) => n + ' ' + s).join(', ') + '), ' + mismatches + ' mismatch(es)');
process.exit(mismatches ? 1 : 0);
