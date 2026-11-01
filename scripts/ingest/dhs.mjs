#!/usr/bin/env node
// Builds a question pack from the DHS Program Indicator Data API using the hand-reviewed
// templates in dhs-templates.json. Every number in the output comes from the API.
// Exit codes: 0 ok, 1 data problem (nothing written), 2 network/HTTP failure (nothing written).
// Usage: node scripts/ingest/dhs.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const API = 'https://api.dhsprogram.com/rest/dhs/';
const DRY = process.argv.includes('--dry');
const T = JSON.parse(fs.readFileSync(path.join(HERE, 'dhs-templates.json'), 'utf8'));
const OUT = path.join(ROOT, 'data', T.pack);
const MIN_YEAR = T.minSurveyYear || 2010;
const today = new Date().toISOString().slice(0, 10);

class NetError extends Error {}

async function getJSON(url) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (res.ok) return await res.json();
      last = new NetError(url + ' -> HTTP ' + res.status);
      if (res.status < 500 && res.status !== 429) break;
    } catch (e) {
      last = e instanceof NetError ? e : new NetError(url + ' -> ' + e.message);
    }
    await new Promise(r => setTimeout(r, 1500 * attempt));
  }
  throw last;
}

async function getAll(endpoint, params) {
  const out = [];
  for (let page = 1; ; page++) {
    const q = new URLSearchParams({ ...params, f: 'json', perpage: '5000', page: String(page) });
    const j = await getJSON(API + endpoint + '?' + q);
    out.push(...j.Data);
    if (!j.TotalPages || page >= j.TotalPages) return out;
  }
}

const problems = [];
const problem = msg => problems.push(msg);
const slug = s => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const cleanRegion = label => label.replace(/^[.\s]+/, '').trim();
const normYear = label => {
  const m = /^(\d{4})-(\d{2})(\d{2})?$/.exec(label);
  return m ? m[1] + '-' + (m[3] || m[2]) : label;
};
const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => {
  if (!(k in vars)) throw new Error('template placeholder {' + k + '} has no value');
  return vars[k];
});
const stepFor = precision => (precision > 0 ? Number((10 ** -precision).toFixed(precision)) : 1);
const fmtVal = (row, unit) => row.Value.toFixed(row.Precision) + (unit === '%' ? '%' : '');

async function main() {
  const citation = (await getAll('info/citation', {}))[0].Value;

  const surveys = new Map();
  for (const s of await getAll('surveys', {})) if (s.SurveyType === 'DHS') surveys.set(s.SurveyId, s);

  const reports = new Map();
  for (const p of await getAll('publications', {})) {
    if (!surveys.has(p.SurveyId) || !p.PublicationURL) continue;
    if (p.PublicationTitle === 'Final Report' || !reports.has(p.SurveyId)) reports.set(p.SurveyId, p.PublicationURL);
  }

  const indicatorIds = [...new Set(T.templates.flatMap(t => [t.indicatorId, t.pair && t.pair.indicatorId].filter(Boolean)))];
  const data = new Map(); // indicatorId -> { national: rows, sub: rows }
  // The API can return the same survey/characteristic twice under different DataIds. Identical values are
  // collapsed to one row; differing values are a data problem we refuse to guess about.
  const dedupe = rows => {
    const seen = new Map();
    for (const r of rows) {
      const k = r.SurveyId + '|' + r.CharacteristicId;
      const other = seen.get(k);
      if (!other) { seen.set(k, r); continue; }
      if (other.Value !== r.Value) problem(r.IndicatorId + ' ' + r.SurveyId + ' ' + r.CharacteristicLabel + ': duplicate rows disagree (' + other.Value + ' vs ' + r.Value + ')');
      if (r.DataId < other.DataId) seen.set(k, r);
    }
    return [...seen.values()];
  };
  for (const id of indicatorIds) {
    const keep = r => r.IsPreferred === 1 && surveys.has(r.SurveyId) && Number.isFinite(r.Value);
    const national = dedupe((await getAll('data', { indicatorIds: id, breakdown: 'national' })).filter(keep));
    // Regions without a LevelRank are alternate boundary schemes (e.g. "Dhaka before 2015"); skip them.
    const sub = dedupe((await getAll('data', { indicatorIds: id, breakdown: 'subnational' })).filter(r => keep(r) && Number(r.LevelRank) > 0));
    data.set(id, { national, sub });
    console.error('fetched', id, national.length, 'national,', sub.length, 'subnational rows');
  }

  const questions = [];
  for (const t of T.templates) {
    const { national, sub } = data.get(t.indicatorId);
    const byCountry = new Map();
    for (const r of national) {
      if (!byCountry.has(r.DHS_CountryCode)) byCountry.set(r.DHS_CountryCode, []);
      byCountry.get(r.DHS_CountryCode).push(r);
    }
    for (const rows of byCountry.values()) {
      rows.sort((a, b) => a.SurveyYear - b.SurveyYear);
      const nat = rows[rows.length - 1];
      if (nat.SurveyYear < MIN_YEAR) continue;
      const prev = rows.length > 1 ? rows[rows.length - 2] : null;
      const survey = surveys.get(nat.SurveyId);
      const regions = sub.filter(r => r.SurveyId === nat.SurveyId);
      const deepest = Math.max(0, ...regions.map(r => r.LevelRank || 0));
      const leaf = regions.filter(r => (r.LevelRank || 0) === deepest);
      const lo = leaf.length > 1 ? leaf.reduce((a, b) => (b.Value < a.Value ? b : a)) : null;
      const hi = leaf.length > 1 ? leaf.reduce((a, b) => (b.Value > a.Value ? b : a)) : null;
      const pairRows = t.pair ? data.get(t.pair.indicatorId) : null;

      for (const row of [nat, ...regions]) {
        const isNat = row === nat;
        const country = row.CountryName;
        const region = isNat ? null : cleanRegion(row.CharacteristicLabel);
        const place = region ? region + ', ' + country : country;
        const vars = {
          place,
          year: normYear(survey.SurveyYearLabel),
          womenAges: survey.MinAgeWomen && survey.MaxAgeWomen ? survey.MinAgeWomen + '–' + survey.MaxAgeWomen : '15–49',
          menAges: survey.MinAgeMen && survey.MaxAgeMen ? survey.MinAgeMen + '–' + survey.MaxAgeMen : '15–49',
        };
        if (!(survey.MinAgeWomen && survey.MaxAgeWomen) && /\{womenAges\}/.test(t.question + t.population)) {
          problem(row.SurveyId + ': no women age range on survey record; template needs it'); continue;
        }
        if (row.Precision > 2) { problem(t.key + ' ' + row.SurveyId + ': precision ' + row.Precision + ' not supported'); continue; }
        if (row.Value < t.min || row.Value > t.max) { problem(t.key + ' ' + place + ' ' + row.SurveyId + ': value ' + row.Value + ' outside [' + t.min + ', ' + t.max + ']'); continue; }

        const why = [];
        why.push(fmtVal(row, t.unit) + (t.unit === '%' ? '' : ' ' + t.unit) + ' in ' + place + ', according to the ' + vars.year + ' DHS.');
        if (isNat && prev) why.push('The previous DHS (' + normYear(surveys.get(prev.SurveyId)?.SurveyYearLabel || String(prev.SurveyYear)) + ') found ' + fmtVal(prev, t.unit) + '.');
        if (!isNat) why.push(country + ' overall: ' + fmtVal(nat, t.unit) + '.');
        if (lo && hi && lo !== hi) why.push('Across ' + leaf.length + ' regions in this survey it ranges from ' + fmtVal(lo, t.unit) + ' (' + cleanRegion(lo.CharacteristicLabel) + ') to ' + fmtVal(hi, t.unit) + ' (' + cleanRegion(hi.CharacteristicLabel) + ').');
        if (pairRows) {
          const pool = isNat ? pairRows.national : pairRows.sub;
          const p = pool.find(r => r.SurveyId === row.SurveyId && (isNat || r.CharacteristicId === row.CharacteristicId));
          if (p) why.push(t.pair.label + ': ' + fmtVal(p, t.unit) + '.');
        }
        why.push('DHS definition: “' + t.definition + '.”');

        const apiUrl = API + 'data?' + new URLSearchParams({ indicatorIds: t.indicatorId, surveyIds: row.SurveyId, breakdown: isNat ? 'national' : 'subnational', f: 'json' });
        const claimPlace = region && /\d/.test(region) ? country : place;
        const q = {
          id: ['dhs', slug(t.key), row.SurveyId.toLowerCase(), isNat ? 'national' : slug(region) + '-' + row.CharacteristicId].join('-'),
          category: t.category,
          claim: fill(t.claim, { ...vars, place: claimPlace }),
          question: fill(t.question, vars),
          unit: t.unit,
          min: t.min,
          max: t.max,
          step: stepFor(row.Precision),
          actual: row.Value,
          why: why.join(' '),
          sourceName: country + ' DHS ' + vars.year + (reports.has(row.SurveyId) ? ' Final Report' : '') + ' (ICF / The DHS Program)',
          sourceUrl: reports.get(row.SurveyId) || apiUrl,
          extraSources: [{ name: 'DHS Program Indicator Data API (exact value)', url: apiUrl }],
          surveyYear: vars.year,
          population: fill(t.population, vars) + '; fieldwork ' + (survey.FieldworkStart || '?').slice(0, 7) + ' to ' + (survey.FieldworkEnd || '?').slice(0, 7),
          dataKind: 'survey',
          provenance: { source: 'DHS Program Indicator Data API', indicatorId: t.indicatorId, surveyId: row.SurveyId, dataId: row.DataId, characteristicId: row.CharacteristicId, fetched: today },
        };
        if (/\d/.test(q.claim)) { problem(q.id + ': claim contains a digit: ' + q.claim); continue; }
        questions.push(q);
      }
    }
  }

  if (problems.length) {
    console.error(problems.length + ' problem(s); nothing written:');
    problems.slice(0, 50).forEach(p => console.error('  ' + p));
    process.exit(1);
  }

  const byCode = new Map();
  for (const q of questions) {
    const code = q.provenance.surveyId.slice(0, 2);
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(q);
  }
  const files = [...byCode.entries()].sort().map(([code, qs]) => ({ code, country: qs[0].sourceName.split(' DHS ')[0], file: code + '.json', count: qs.length }));
  const manifest = {
    pack: T.pack, title: T.title, subtitle: T.subtitle, dataKind: 'survey',
    generated: today, minSurveyYear: MIN_YEAR, count: questions.length,
    citation, source: 'https://api.dhsprogram.com/', files,
  };
  console.error('built', questions.length, 'questions across', files.length, 'countries from', indicatorIds.length, 'indicators');
  if (DRY) return;

  fs.mkdirSync(OUT, { recursive: true });
  const keepFiles = new Set(['manifest.json', ...files.map(f => f.file)]);
  for (const f of fs.readdirSync(OUT)) if (f.endsWith('.json') && !keepFiles.has(f)) fs.unlinkSync(path.join(OUT, f));
  for (const [code, qs] of byCode) fs.writeFileSync(path.join(OUT, code + '.json'), JSON.stringify(qs, null, 1) + '\n');
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.error('wrote', path.relative(ROOT, OUT));
}

main().catch(e => {
  console.error('ingest failed: ' + e.message);
  process.exit(e instanceof NetError ? 2 : 1);
});
