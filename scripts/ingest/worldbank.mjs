#!/usr/bin/env node
// Builds the "World" pack from the World Bank World Development Indicators API (CC BY 4.0) using the
// hand-reviewed templates in worldbank-templates.json. Every number comes from the API; values are shown to
// one decimal with the exact published value kept in actualExact and disclosed in the explanation.
// Exit codes: 0 ok, 1 data problem (nothing written), 2 network/HTTP failure (nothing written).
// Usage: node scripts/ingest/worldbank.mjs [--dry] [--allow-shrink]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NetError, getJSON, fill, diffQuestions } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const API = 'https://api.worldbank.org/v2/';
const DRY = process.argv.includes('--dry');
const ALLOW_SHRINK = process.argv.includes('--allow-shrink');
const T = JSON.parse(fs.readFileSync(path.join(HERE, 'worldbank-templates.json'), 'utf8'));
const OUT = path.join(ROOT, 'data', T.pack);
const MIN_YEAR = T.minYear || 2015;
const MAX_SHRINK = 0.10;
const THIS_YEAR = new Date().getFullYear();
const today = new Date().toISOString().slice(0, 10);
const KIND_PHRASE = { estimate: 'official estimate', survey: 'from household surveys', record: 'official records' };

const problems = [];
const problem = msg => problems.push(msg);
const one = v => Number(v.toFixed(1));                 // display value: one decimal
const show = (v, unit) => one(v).toFixed(1) + (unit === '%' ? '%' : '');
const hasMoreDecimals = v => Number(v.toFixed(1)) !== v;

// The WDI API returns [meta, rows]; page through until every row is read.
async function wdi(pathAndQuery) {
  const rows = [];
  for (let page = 1; ; page++) {
    const j = await getJSON(API + pathAndQuery + (pathAndQuery.includes('?') ? '&' : '?') + 'format=json&per_page=20000&page=' + page);
    if (!Array.isArray(j) || !j[0]) throw new NetError(pathAndQuery + ': unexpected response');
    if (j[0].message) throw new NetError(pathAndQuery + ': ' + JSON.stringify(j[0].message));
    rows.push(...(j[1] || []));
    if (!j[0].pages || page >= j[0].pages) return rows;
  }
}

async function main() {
  // Economies only (not regional or income-group aggregates), with plain display names.
  const economies = new Map();
  for (const c of await wdi('country')) {
    if (c.region && c.region.value === 'Aggregates') continue;
    const name = T.names[c.id] || c.name;
    if (/,/.test(name)) problem('economy ' + c.id + ' "' + c.name + '" needs a display name in worldbank-templates.json');
    economies.set(c.id, { iso3: c.id, iso2: c.iso2Code, name });
  }

  const questions = [];
  for (const t of T.templates) {
    const meta = (await wdi('indicator/' + t.code))[0];
    if (!meta) { problem(t.key + ': indicator ' + t.code + ' not found'); continue; }
    const firstSentence = String(meta.sourceNote || '').split(/(?<=\.)\s/)[0];
    if (firstSentence.trim() !== t.definition.trim()) problem(t.key + ': World Bank definition changed; re-review the template.\n    template: ' + t.definition + '\n    API:      ' + firstSentence);
    if (!new RegExp(t.originMatch).test(meta.sourceOrganization || '')) problem(t.key + ': original source changed; expected /' + t.originMatch + '/ in "' + String(meta.sourceOrganization).slice(0, 120) + '"');

    const rows = (await wdi('country/all/indicator/' + t.code + '?date=2000:' + THIS_YEAR)).filter(r => r.value != null && Number.isFinite(r.value));
    const byCountry = new Map();
    for (const r of rows) {
      if (!byCountry.has(r.countryiso3code)) byCountry.set(r.countryiso3code, new Map());
      byCountry.get(r.countryiso3code).set(Number(r.date), r.value);
    }
    const world = byCountry.get('WLD') || new Map();
    let made = 0;
    for (const [iso3, series] of byCountry) {
      const econ = economies.get(iso3);
      if (!econ) continue;                                   // aggregates
      const year = Math.max(...series.keys());
      if (year < MIN_YEAR) continue;
      const exact = series.get(year);
      if (exact < t.min || exact > t.max) { problem(t.key + ' ' + econ.name + ' ' + year + ': value ' + exact + ' outside [' + t.min + ', ' + t.max + ']'); continue; }
      const place = econ.name;
      const vars = { place, year: String(year) };
      const prevYear = year - 10, prev = series.get(prevYear), wld = world.get(year);
      const unitWord = t.unit === '%' ? '' : ' ' + t.unit;
      const why = [show(exact, t.unit) + unitWord + ' in ' + place + ' in ' + year + ' (' + KIND_PHRASE[t.dataKind] + ', ' + t.origin + ').'];
      if (prev != null) why.push('In ' + prevYear + ': ' + show(prev, t.unit) + '.');
      if (wld != null) why.push('World in ' + year + ': ' + show(wld, t.unit) + '.');
      if (hasMoreDecimals(exact)) why.push('Figures shown to one decimal; the exact published value is ' + exact + '.');
      if (t.dataKind === 'estimate') why.push('This is a modelled estimate; national surveys can give different figures.');
      why.push('World Bank definition: “' + t.definition.replace(/\.$/, '') + '.”');

      const apiUrl = API + 'country/' + iso3 + '/indicator/' + t.code + '?format=json&date=' + year;
      let q;
      try {
        q = {
          id: [t.key, iso3.toLowerCase()].join('-'),
          category: t.category,
          claim: fill(t.claim, vars),
          question: fill(t.question, vars),
          unit: t.unit,
          min: t.min,
          max: t.max,
          step: 0.1,
          actual: one(exact),
          why: why.join(' '),
          sourceName: 'World Bank, World Development Indicators (' + t.origin + ')',
          sourceUrl: 'https://data.worldbank.org/indicator/' + t.code + '?locations=' + econ.iso2,
          extraSources: [{ name: 'World Bank API (exact value)', url: apiUrl }],
          surveyYear: String(year),
          population: fill(t.population, vars),
          dataKind: t.dataKind,
          provenance: { source: 'World Bank WDI API', indicatorId: t.code, template: t.key, country: place, iso3, year, fetched: today },
        };
        if (hasMoreDecimals(exact)) q.actualExact = exact;
      } catch (e) { problem(t.key + ' ' + iso3 + ': ' + e.message); continue; }
      if (/\d/.test(q.claim)) { problem(q.id + ': claim contains a digit: ' + q.claim); continue; }
      questions.push(q);
      made++;
    }
    console.error('fetched', t.code, rows.length, 'rows ->', made, 'questions');
  }

  if (problems.length) {
    console.error(problems.length + ' problem(s); nothing written:');
    problems.slice(0, 50).forEach(p => console.error('  ' + p));
    process.exit(1);
  }

  questions.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const byCode = new Map();
  for (const q of questions) {
    const code = q.provenance.iso3;
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(q);
  }
  const files = [...byCode.entries()].sort().map(([code, qs]) => ({ code, country: qs[0].provenance.country, file: code + '.json', count: qs.length }));
  const manifest = {
    pack: T.pack, title: T.title, subtitle: T.subtitle, dataKind: 'mixed',
    generated: today, minYear: MIN_YEAR, count: questions.length, templates: T.templates.length,
    citation: 'World Bank, World Development Indicators, licensed CC BY 4.0. Data originally from the UN Population Division, International Labour Organization, Inter-Parliamentary Union, UN Office on Drugs and Crime, International Telecommunication Union and the World Bank Poverty and Inequality Platform. Accessed ' + today + '.',
    source: 'https://api.worldbank.org/v2/', license: 'CC BY 4.0', files,
  };
  console.error('built', questions.length, 'questions across', files.length, 'economies from', T.templates.length, 'templates');

  const oldManifestPath = path.join(OUT, 'manifest.json');
  if (fs.existsSync(oldManifestPath)) {
    const old = JSON.parse(fs.readFileSync(oldManifestPath, 'utf8'));
    const oldQs = old.files.flatMap(f => { try { return JSON.parse(fs.readFileSync(path.join(OUT, f.file), 'utf8')); } catch { return []; } });
    const d = diffQuestions(oldQs, questions);
    console.error('changes vs current pack: +' + d.added.length + ' added, -' + d.removed.length + ' removed, ' + d.changed.length + ' value(s) changed');
    d.changed.slice(0, 20).forEach(c => console.error('  changed ' + c.id + ': ' + c.from + ' -> ' + c.to));
    if (old.count && questions.length < old.count * (1 - MAX_SHRINK) && !ALLOW_SHRINK) {
      console.error('refusing to write: pack shrank from ' + old.count + ' to ' + questions.length + ' questions (>' + MAX_SHRINK * 100 + '%). Re-run later, or pass --allow-shrink if this is expected.');
      process.exit(1);
    }
  }
  if (DRY) return;

  fs.mkdirSync(OUT, { recursive: true });
  const keep = new Set(['manifest.json', ...files.map(f => f.file)]);
  for (const f of fs.readdirSync(OUT)) if (f.endsWith('.json') && !keep.has(f)) fs.unlinkSync(path.join(OUT, f));
  for (const [code, qs] of byCode) fs.writeFileSync(path.join(OUT, code + '.json'), JSON.stringify(qs, null, 1) + '\n');
  fs.writeFileSync(oldManifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.error('wrote', path.relative(ROOT, OUT));
}

main().catch(e => {
  console.error('ingest failed: ' + e.message);
  process.exit(e instanceof NetError ? 2 : 1);
});
