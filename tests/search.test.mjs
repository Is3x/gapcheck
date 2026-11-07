import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GapSearch = createRequire(import.meta.url)(path.join(ROOT, 'search.js'));
const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'search-index.json'), 'utf8'));
const ask = q => GapSearch.match(index, q);
const ids = r => r.results.map(e => e.id);

const cases = [
  ['Nigerian women have like seven kids', 'match', id => id === 'ng-total-fertility-rate'],
  ['Polygamy is everywhere in Kenya', 'match', id => /^dhs-polygyny-ke\d{4}dhs-national$/.test(id)],
  ['Girls in Jigawa are married off before 18', 'match', id => /^dhs-child-marriage-ng\d{4}dhs-jigawa-/.test(id)],
  ['Most men in Ghana think beating your wife is fine', 'match', id => /^dhs-wife-beating-men-gh/.test(id)],
  ['babies die all the time in Papua New Guinea', 'match', id => /^dhs-under5-mortality-pg/.test(id)],
  ['Nobody in Zambia uses birth control', 'match', id => /^dhs-modern-contraception-zm/.test(id)],
  ['nobody wants to get married anymore', 'topic', id => id === 'us-young-adults-want-marriage'],
  ['Immigrants are taking over', 'topic', id => id === 'intl-immigrant-population-share'],
  ['Our parents are pressuring us to marry', 'topic', id => id === 'us-young-adults-no-parental-marriage-pressure'],
  ['How many people actually vote based on manifestos?', 'topic', id => id === 'zw-voters-policies'],
  ['Zimbabweans just vote for whoever gives them money', 'match', id => id === 'zw-voters-policies'],
];
// World Bank pack (official estimates and records)
cases.push(
  ['The murder rate in Jamaica is insane', 'match', id => id === 'wb-homicide-jam'],
  ['Koreans arent having babies anymore', 'match', id => id === 'wb-fertility-kor'],
  ['Britain is full of foreigners', 'match', id => id === 'wb-migrants-gbr'],
  ['Immigrants are taking over Germany', 'match', id => id === 'wb-migrants-deu'],
  ['Nobody in Spain can find a job', 'match', id => id === 'wb-unemployment-esp'],
  ['Nigeria parliament has no women', 'match', id => id === 'wb-women-parliament-nga'],
);
test('ask: a survey figure beats a modelled estimate of the same measure and place', () => {
  const r = ask('Women in Kenya have lots of kids');
  assert.ok(/^dhs-tfr-ke/.test(r.results[0].id), r.results.map(e => e.id).join(','));
  assert.ok(!r.results.some(e => e.id === 'wb-fertility-ken'), 'UN estimate should give way to the DHS survey');
});

for (const [q, mode, first] of cases) {
  test('ask: ' + q, () => {
    const r = ask(q);
    assert.equal(r.mode, mode, JSON.stringify(ids(r)));
    assert.ok(r.results.length >= 1 && first(r.results[0].id), 'first result was ' + ids(r)[0]);
  });
}

test('ask: no match returns nothing rather than a guess', () => {
  const r = ask('aliens built the pyramids');
  assert.equal(r.mode, 'none');
  assert.deepEqual(r.results, []);
});

// Regression: generic words lifted from a claim ("Young people are done with having kids") once made
// "are all people originally from africa" match a question about wanting children.
for (const q of ['are all people originally from africa', 'everybody comes from africa', 'people are people', 'everyone is like this now']) {
  test('ask: generic words alone never count as a topic: ' + q, () => {
    const r = ask(q);
    assert.deepEqual(r.topics, [], 'matched topics ' + r.topics.join(','));
    assert.equal(r.mode, 'none');
  });
}

test('ask: the featured claim still finds itself through its own phrases', () => {
  assert.deepEqual(ids(ask('Young people are done with having kids')), ['us-young-adults-want-children']);
});

test('ask: a region alone offers checks about that region', () => {
  const r = ask('Lagos');
  assert.equal(r.mode, 'place');
  assert.ok(r.results.length > 0 && r.results.every(e => e.region === 'Lagos'));
});

test('ask: featured questions replace duplicate generated ones', () => {
  const r = ask('Nigerian women have like seven kids');
  assert.ok(!r.results.some(e => /^dhs-tfr-ng\d{4}dhs-national$/.test(e.id)), ids(r).join(','));
});

test('ask: "us" is not read as the United States', () => {
  assert.ok(!ask('they keep telling us to have kids').places.some(p => p.country === 'United States'));
});

test('ask: the same take always gets the same answer', () => {
  assert.deepEqual(ids(ask('kids')), ids(ask('kids')));
});

test('ask: every result points at a real question', () => {
  const all = new Set(index.entries.map(e => e[0]));
  for (const q of ['kids in Kenya', 'literacy in Nepal', 'polygamy', 'Lagos']) ask(q).results.forEach(e => assert.ok(all.has(e.id)));
});

test('ask: a country name one letter off still matches (Nigria, Kenia)', () => {
  assert.equal(ask('Nigria women have like seven kids').results[0].id, 'ng-total-fertility-rate');
  assert.ok(/^dhs-polygyny-ke/.test(ask('kenia polygamy').results[0].id));
  assert.equal(ask('aliens built the pyramids').mode, 'none', 'no fuzzy false positives on ordinary words');
});

test('hashtag feeds: every check for a topic or a country, national figures first', () => {
  const mig = GapSearch.entriesFor(index, 'cat:Migration');
  assert.ok(mig.length > 100 && mig.every(e => index.categories[e.topic] === 'Migration'));
  const ng = GapSearch.entriesFor(index, 'place:Nigeria');
  assert.ok(ng.length > 100 && ng.every(e => e.country === 'Nigeria'));
  const firstRegional = ng.findIndex(e => e.region);
  assert.ok(firstRegional > 0 && ng.slice(firstRegional).every(e => e.region), 'national first, then regions');
  assert.deepEqual(GapSearch.entriesFor(index, 'cat:Nonsense'), []);
});
