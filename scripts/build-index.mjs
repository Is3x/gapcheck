#!/usr/bin/env node
// Builds data/search-index.json for Ask Gapcheck from every pack plus scripts/search-synonyms.json.
// The index only says which verified question matches which words and place, plus each question's slider
// range (min, max) so the backend can reject impossible guesses. No survey figures are in it.
// Exit codes: 0 ok, 1 problem (missing synonyms, or --check found a stale index), 2 couldn't read inputs.
// Usage: node scripts/build-index.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'search-index.json');
const CHECK = process.argv.includes('--check');

const read = p => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8')); }
  catch (e) { console.error('build-index: cannot read ' + p + ': ' + e.message); process.exit(2); }
};
// Same normalisation as search.js: lowercase, no accents or apostrophes, words separated by single spaces.
export const norm = s => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const syn = read('scripts/search-synonyms.json');
// Every pack's templates (scripts/ingest/*-templates.json), so each generated topic gets its search words.
const templates = fs.readdirSync(path.join(ROOT, 'scripts', 'ingest')).filter(f => f.endsWith('-templates.json')).sort()
  .flatMap(f => read('scripts/ingest/' + f).templates);
const problems = [];

// Topics: the hand-written synonyms plus the category name only. Words lifted from claims were too noisy:
// "Young people are done with having kids" made the lone word "people" match "are all people originally
// from Africa". Generic words below can still appear inside phrases ("young people") but never alone.
const STOP = new Set(('a an and are as at be been but by can do does for from has have how in is it its just like many most much no not now of on or our out so than that the their them they this to too up very was were what when who why will with you your all any some there here into over get got ' +
  'people person everyone everybody everywhere anyone someone nobody somebody things thing really actually originally basically literally always never still anymore around here').split(' '));
const topicWords = {};
const categories = {}; // topic key -> category, for hashtag feeds
const addWords = (key, words) => { (topicWords[key] = topicWords[key] || new Set()); words.map(norm).filter(w => w && !STOP.has(w)).forEach(w => topicWords[key].add(w)); };
for (const t of templates) {
  if (!syn.topics[t.key]) problems.push('no search synonyms for template ' + t.key);
  addWords(t.key, (syn.topics[t.key] || []).concat(norm(t.category)));
  categories[t.key] = t.category;
}

const entries = [];
const countries = new Set(), regionsByCountry = {};
const packs = read('data/packs.json');
packs.forEach((pack, packIndex) => {
  if (pack.file) {
    for (const q of read(pack.file)) {
      const key = 'featured:' + q.id;
      if (!syn.topics[key]) problems.push('no search synonyms for featured question ' + q.id);
      addWords(key, (syn.topics[key] || []).concat(norm(q.category)));
      categories[key] = q.category;
      const country = syn.featuredPlaces[q.id] || '';
      const region = (syn.featuredRegions || {})[q.id] || '';
      if (country) countries.add(country);
      entries.push([q.id, packIndex, pack.file, key, country, region, syn.featuredSameAs[q.id] || '', q.min, q.max]);
    }
    return;
  }
  const dir = path.dirname(pack.manifest);
  for (const f of read(pack.manifest).files) {
    for (const q of read(path.join(dir, f.file))) {
      const p = q.provenance || {};
      if (!p.template || !p.country) { problems.push(q.id + ': provenance lacks template/country (re-run ingest)'); continue; }
      countries.add(p.country);
      if (p.region) (regionsByCountry[p.country] = regionsByCountry[p.country] || new Set()).add(p.region);
      entries.push([q.id, packIndex, f.file, p.template, p.country, p.region || '', (syn.templateSameAs || {})[p.template] || '', q.min, q.max]);
    }
  }
});

// Every question must be reachable: its topic needs search words.
for (const e of entries) if (!topicWords[e[3]] || topicWords[e[3]].size === 0) { problems.push(e[0] + ': topic ' + e[3] + ' has no search words'); break; }

// Rarer words weigh more: weight = ln(1 + topics / topics containing the word); multi-word phrases
// ("babies die") are more specific than single words ("babies"), so each extra word adds half again.
const topicKeys = Object.keys(topicWords).sort();
const df = {};
for (const k of topicKeys) for (const w of topicWords[k]) df[w] = (df[w] || 0) + 1;
const topics = {};
for (const k of topicKeys) {
  topics[k] = {};
  for (const w of [...topicWords[k]].sort()) topics[k][w] = Number((Math.log(1 + topicKeys.length / df[w]) * (1 + 0.5 * (w.split(' ').length - 1))).toFixed(3));
}

// Places: country names + aliases, and region names that aren't generic words.
const stop = new Set(syn.regionStopwords.map(norm));
const places = []; // [alias, country, region]
for (const c of [...countries].sort()) {
  const aliases = new Set([norm(c)].concat((syn.placeAliases[c] || []).map(norm)));
  for (const a of aliases) places.push([a, c, '']);
  for (const r of [...(regionsByCountry[c] || [])].sort()) {
    const a = norm(r);
    if (a.length < 4 || stop.has(a) || a.split(' ').every(w => stop.has(w))) continue;
    places.push([a, c, r]);
  }
}
places.sort((x, y) => y[0].length - x[0].length || (x[0] < y[0] ? -1 : 1)); // longest alias first

if (problems.length) {
  console.error('build-index: ' + problems.length + ' problem(s); nothing written');
  problems.slice(0, 30).forEach(p => console.error('  ' + p));
  process.exit(1);
}

const index = { version: 1, packs: packs.map(p => ({ id: p.id, file: p.file || null, dir: p.manifest ? path.dirname(p.manifest) + '/' : null })), topics, categories, places, entries };

// explore.json: the small list behind the Explore row (topics and countries, with how many checks each has),
// so it can render before the full index is needed.
const count = (key) => { const m = new Map(); for (const e of entries) { const k = key(e); if (k) m.set(k, (m.get(k) || 0) + 1); } return [...m].map(([name, n]) => ({ name, n })); };
const explore = {
  version: 1,
  categories: count(e => categories[e[3]]).sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1)),
  countries: count(e => e[4]).sort((a, b) => (a.name < b.name ? -1 : 1)),
};
const outputs = [[OUT, JSON.stringify(index) + '\n'], [path.join(ROOT, 'data', 'explore.json'), JSON.stringify(explore) + '\n']];
if (CHECK) {
  for (const [file, json] of outputs) {
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (current !== json) { console.error('build-index: ' + path.relative(ROOT, file) + ' is stale; run npm run build:index'); process.exit(1); }
  }
  console.log('build-index: index and explore list are up to date (' + entries.length + ' questions)');
} else {
  for (const [file, json] of outputs) fs.writeFileSync(file, json);
  console.log('build-index: ' + entries.length + ' questions, ' + topicKeys.length + ' topics, ' + places.length + ' place names, ' + explore.categories.length + ' categories, ' + explore.countries.length + ' countries -> data/search-index.json (' + Math.round(outputs[0][1].length / 1024) + ' KB), data/explore.json (' + Math.round(outputs[1][1].length / 1024) + ' KB)');
}
