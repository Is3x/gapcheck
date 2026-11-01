import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VALIDATE = path.join(ROOT, 'scripts', 'validate.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gapcheck-validate-'));

const good = {
  id: 'test-good', category: 'Marriage', claim: 'Nobody wants to get married anymore.',
  question: 'Out of 100 never-married Americans aged 18–34, how many say they want to get married someday?',
  unit: '%', min: 0, max: 100, step: 1, actual: 69,
  why: 'Context from the same source.', sourceName: 'Pew Research Center, 2024',
  sourceUrl: 'https://www.pewresearch.org/short-reads/2024/02/15/example/',
  surveyYear: '2023', population: 'U.S. adults 18-34', dataKind: 'survey',
};

function run(questions) {
  const f = path.join(tmp, Math.random().toString(36).slice(2) + '.json');
  fs.writeFileSync(f, typeof questions === 'string' ? questions : JSON.stringify(questions));
  const r = spawnSync(process.execPath, [VALIDATE, f], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}
const withChange = change => [{ ...good, ...change }];

test('a well-formed question passes', () => {
  const r = run([good]);
  assert.equal(r.code, 0, r.out);
});

test('the real question bank passes', () => {
  const r = spawnSync(process.execPath, [VALIDATE], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

const failures = [
  ['missing required field', q => { const c = { ...q }; delete c.population; return [c]; }, /missing or empty string field "population"/],
  ['actual outside range', () => withChange({ actual: 140 }), /outside \[0, 100\]/],
  ['digit in claim', () => withChange({ claim: 'Only 3 in 10 want marriage' }), /claim must not contain digits/],
  ['hand-written question without a claim', q => { const c = { ...q }; delete c.claim; return [c]; }, /hand-written questions need a claim/],
  ['generated question with a claim', () => withChange({ provenance: { source: 'DHS Program Indicator Data API' } }), /generated questions must not carry a claim/],
  ['bad dataKind', () => withChange({ dataKind: 'vibes' }), /dataKind must be one of/],
  ['non-http source', () => withChange({ sourceUrl: 'javascript:alert(1)' }), /must be http\(s\)/],
  ['unfilled placeholder', () => withChange({ question: 'How many in {place}?' }), /unfilled placeholder: \{place\}/],
  ['undefined in text', () => withChange({ why: 'The value is undefined.' }), /contains "undefined"/],
  ['mojibake', () => withChange({ why: 'Itâ€™s broken.' }), /mis-encoded/],
  ['double space', () => withChange({ question: 'Western  Cape?' }), /stray whitespace/],
  ['too many decimals for step', () => withChange({ step: 1, actual: 33.4 }), /more decimals than step/],
  ['implausible year', () => withChange({ surveyYear: '2099' }), /implausible/],
  ['crowd without note', () => withChange({ crowd: 24 }), /crowd and crowdNote must be given together/],
  ['unknown field', () => withChange({ extra: 1 }), /unknown field "extra"/],
  ['duplicate id', () => [good, { ...good }], /duplicate id/],
  ['empty extraSources', () => withChange({ extraSources: [] }), /non-empty array/],
];
for (const [name, make, expected] of failures) {
  test('fails on ' + name, () => {
    const r = run(make(good));
    assert.equal(r.code, 1, 'expected exit 1, got ' + r.code + ':\n' + r.out);
    assert.match(r.out, expected);
  });
}

test('unreadable file exits 2, not 0 or 1', () => {
  const r = spawnSync(process.execPath, [VALIDATE, path.join(tmp, 'does-not-exist.json')], { encoding: 'utf8' });
  assert.equal(r.status, 2);
});

test('malformed JSON exits 2', () => {
  assert.equal(run('{not json').code, 2);
});
