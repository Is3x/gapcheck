#!/usr/bin/env node
// Re-fetches a random sample of generated DHS questions from the live API and compares values.
// Exit codes: 0 all match, 1 any mismatch or missing record, 2 network/HTTP failure.
// Usage: node scripts/recheck-dhs.mjs [sampleSize=50]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'data', 'dhs-marriage-fertility');
const N = Number(process.argv[2]) || 50;

const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const all = manifest.files.flatMap(f => JSON.parse(fs.readFileSync(path.join(DIR, f.file), 'utf8')));
const sample = [];
const pool = all.slice();
while (sample.length < Math.min(N, pool.length)) sample.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);

let mismatches = 0;
for (const q of sample) {
  const url = q.extraSources[0].url; // the exact API query the value came from
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(60000) }); }
  catch (e) { console.error('network failure: ' + url + ' ' + e.message); process.exit(2); }
  if (!res.ok) { console.error('HTTP ' + res.status + ': ' + url); process.exit(2); }
  const rows = (await res.json()).Data.filter(r => r.CharacteristicId === q.provenance.characteristicId && r.IsPreferred === 1);
  const live = rows.length ? rows[0].Value : undefined;
  if (live !== q.actual) {
    mismatches++;
    console.error('MISMATCH ' + q.id + ': stored ' + q.actual + ', live ' + live);
  }
}
console.log('recheck: ' + sample.length + ' sampled of ' + all.length + ', ' + mismatches + ' mismatch(es)');
process.exit(mismatches ? 1 : 0);
