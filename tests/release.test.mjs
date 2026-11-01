import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const version = JSON.parse(read('package.json')).version;

test('index.html asset links carry the package version (cache-busting)', () => {
  const html = read('index.html');
  for (const asset of ['styles.css', 'share.js', 'search.js', 'app.js']) {
    assert.ok(html.includes(asset + '?v=' + version), asset + ' should be linked as ' + asset + '?v=' + version);
  }
});

test('footer shows the same major.minor version as package.json', () => {
  const [major, minor] = version.split('.');
  assert.ok(read('app.js').includes("'Gapcheck v" + major + '.' + minor + ' ·'), 'footer version should be v' + major + '.' + minor);
});

test('every category in the question bank has a claim-card colour', () => {
  const colours = read('app.js').match(/var CARD_COLOURS = (\{[^}]*\})/)[1];
  const keys = new Set([...colours.matchAll(/(?:'([^']+)'|(\w+)):'#/g)].map(m => m[1] || m[2]));
  const categories = new Set();
  for (const pack of JSON.parse(read('data/packs.json'))) {
    if (pack.file) { JSON.parse(read(pack.file)).forEach(q => categories.add(q.category)); continue; }
    const m = JSON.parse(read(pack.manifest));
    for (const f of m.files) JSON.parse(read(path.join(path.dirname(pack.manifest), f.file))).forEach(q => categories.add(q.category));
  }
  const missing = [...categories].filter(c => !keys.has(c));
  assert.deepEqual(missing, [], 'categories without a CARD_COLOURS entry');
});
