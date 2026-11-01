#!/usr/bin/env node
// Builds a question pack from the DHS Program Indicator Data API using the hand-reviewed
// templates in dhs-templates.json. Every number in the output comes from the API.
// Exit codes: 0 ok, 1 data problem (nothing written), 2 network/HTTP failure (nothing written).
// Usage: node scripts/ingest/dhs.mjs [--dry] [--allow-shrink]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NetError, getAll, slug, cleanRegion, normYear, fill, stepFor, fmtVal, agesFromLabel, dedupe, sameDefinition, diffQuestions } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const API = 'https://api.dhsprogram.com/rest/dhs/';
const DRY = process.argv.includes('--dry');
const ALLOW_SHRINK = process.argv.includes('--allow-shrink');
const T = JSON.parse(fs.readFileSync(path.join(HERE, 'dhs-templates.json'), 'utf8'));
const OUT = path.join(ROOT, 'data', T.pack);
const MIN_YEAR = T.minSurveyYear || 2010;
const MAX_SHRINK = 0.10; // refuse to replace a pack that lost more than 10% of its questions
const today = new Date().toISOString().slice(0, 10);

const problems = [];
const problem = msg => problems.push(msg);

async function main() {
  const citation = (await getAll(API, 'info/citation', {}))[0].Value;
  const apiVersion = (await getAll(API, 'info/version', {}))[0].Value;

  const surveys = new Map();
  for (const s of await getAll(API, 'surveys', {})) if (s.SurveyType === 'DHS') surveys.set(s.SurveyId, s);

  const reports = new Map();
  for (const p of await getAll(API, 'publications', {})) {
    if (!surveys.has(p.SurveyId) || !p.PublicationURL) continue;
    if (p.PublicationTitle === 'Final Report' || !reports.has(p.SurveyId)) reports.set(p.SurveyId, p.PublicationURL);
  }

  const indicatorIds = [...new Set(T.templates.flatMap(t => [t.indicatorId, t.pair && t.pair.indicatorId].filter(Boolean)))];

  // Templates quote the official definition; if DHS changes it, the wording needs a human re-review.
  const defs = new Map((await getAll(API, 'indicators', { indicatorIds: indicatorIds.join(',') })).map(i => [i.IndicatorId, i.Definition]));
  for (const t of T.templates) {
    if (!defs.has(t.indicatorId)) problem(t.key + ': indicator ' + t.indicatorId + ' not found in the API');
    else if (!sameDefinition(t.definition, defs.get(t.indicatorId))) problem(t.key + ': DHS definition changed; re-review the template.\n    template: ' + t.definition + '\n    API:      ' + defs.get(t.indicatorId));
  }

  const data = new Map(); // indicatorId -> { national: rows, sub: rows }
  for (const id of indicatorIds) {
    const keep = r => r.IsPreferred === 1 && surveys.has(r.SurveyId) && Number.isFinite(r.Value);
    const national = dedupe((await getAll(API, 'data', { indicatorIds: id, breakdown: 'national' })).filter(keep), problem);
    // Regions without a LevelRank are alternate boundary schemes (e.g. "Dhaka before 2015"); skip them.
    const sub = dedupe((await getAll(API, 'data', { indicatorIds: id, breakdown: 'subnational' })).filter(r => keep(r) && Number(r.LevelRank) > 0), problem);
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
      const deepest = Math.max(0, ...regions.map(r => Number(r.LevelRank) || 0));
      const leaf = regions.filter(r => (Number(r.LevelRank) || 0) === deepest);
      const lo = leaf.length > 1 ? leaf.reduce((a, b) => (b.Value < a.Value ? b : a)) : null;
      const hi = leaf.length > 1 ? leaf.reduce((a, b) => (b.Value > a.Value ? b : a)) : null;
      const pairRows = t.pair ? data.get(t.pair.indicatorId) : null;
      const womenAges = survey.MinAgeWomen && survey.MaxAgeWomen ? survey.MinAgeWomen + '–' + survey.MaxAgeWomen : null;
      const menAges = survey.MinAgeMen && survey.MaxAgeMen ? survey.MinAgeMen + '–' + survey.MaxAgeMen : null;
      // {ages}: the age range DHS states on the national row ("Total 15-49"), else the survey's interview range.
      const ages = agesFromLabel(nat.CharacteristicLabel) || (t.sex === 'M' ? menAges : womenAges);

      for (const row of [nat, ...regions]) {
        const isNat = row === nat;
        const country = row.CountryName;
        const region = isNat ? null : cleanRegion(row.CharacteristicLabel);
        const place = region ? region + ', ' + country : country;
        const vars = { place, year: normYear(survey.SurveyYearLabel), womenAges, menAges, ages };
        const question = isNat ? t.question : (t.questionRegional || t.question);
        const population = isNat ? t.population : (t.populationRegional || t.population);
        if (row.Precision > 2) { problem(t.key + ' ' + row.SurveyId + ': precision ' + row.Precision + ' not supported'); continue; }
        if (row.Value < t.min || row.Value > t.max) { problem(t.key + ' ' + place + ' ' + row.SurveyId + ': value ' + row.Value + ' outside [' + t.min + ', ' + t.max + ']'); continue; }

        const unitWord = t.unit === '%' ? '' : ' ' + t.unit;
        const why = [fmtVal(row, t.unit) + unitWord + ' in ' + place + ', according to the ' + vars.year + ' DHS.'];
        if (isNat && prev) why.push('The previous DHS (' + normYear(surveys.get(prev.SurveyId)?.SurveyYearLabel || String(prev.SurveyYear)) + ') found ' + fmtVal(prev, t.unit) + '.');
        // When national and regional figures cover different periods (e.g. under-five mortality), never compare across them.
        if (!isNat && !t.regionalPeriodDiffers) why.push(country + ' overall: ' + fmtVal(nat, t.unit) + '.');
        if (lo && hi && lo !== hi && (!isNat || !t.regionalPeriodDiffers)) {
          why.push('Across ' + leaf.length + ' regions in this survey it ranges from ' + fmtVal(lo, t.unit) + ' (' + cleanRegion(lo.CharacteristicLabel) + ') to ' + fmtVal(hi, t.unit) + ' (' + cleanRegion(hi.CharacteristicLabel) + ').');
        }
        if (pairRows) {
          const pool = isNat ? pairRows.national : pairRows.sub;
          const p = pool.find(r => r.SurveyId === row.SurveyId && (isNat || r.CharacteristicId === row.CharacteristicId));
          if (p) why.push(t.pair.label + ': ' + fmtVal(p, t.unit) + '.');
        }
        if (t.note) why.push(t.note);
        why.push('DHS definition: “' + t.definition.replace(/\.$/, '') + '.”');

        let claim, q;
        try {
          const apiUrl = API + 'data?' + new URLSearchParams({ indicatorIds: t.indicatorId, surveyIds: row.SurveyId, breakdown: isNat ? 'national' : 'subnational', f: 'json' });
          claim = fill(t.claim, { ...vars, place: region && /\d/.test(region) ? country : place });
          q = {
            id: ['dhs', slug(t.key), row.SurveyId.toLowerCase(), isNat ? 'national' : slug(region) + '-' + row.CharacteristicId].join('-'),
            category: t.category,
            claim,
            question: fill(question, vars),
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
            population: fill(population, vars) + '; fieldwork ' + (survey.FieldworkStart || '?').slice(0, 7) + ' to ' + (survey.FieldworkEnd || '?').slice(0, 7),
            dataKind: 'survey',
            provenance: { source: 'DHS Program Indicator Data API', indicatorId: t.indicatorId, template: t.key, surveyId: row.SurveyId, dataId: row.DataId, characteristicId: row.CharacteristicId, country, region, fetched: today },
          };
        } catch (e) { problem(t.key + ' ' + row.SurveyId + ': ' + e.message); continue; }
        if (/\d/.test(claim)) { problem(q.id + ': claim contains a digit: ' + claim); continue; }
        questions.push(q);
      }
    }
  }

  if (problems.length) {
    console.error(problems.length + ' problem(s); nothing written:');
    problems.slice(0, 50).forEach(p => console.error('  ' + p));
    process.exit(1);
  }

  questions.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)); // stable files, readable diffs
  const byCode = new Map();
  for (const q of questions) {
    const code = q.provenance.surveyId.slice(0, 2);
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(q);
  }
  const files = [...byCode.entries()].sort().map(([code, qs]) => ({ code, country: qs[0].sourceName.split(' DHS ')[0], file: code + '.json', count: qs.length }));
  const manifest = {
    pack: T.pack, title: T.title, subtitle: T.subtitle, dataKind: 'survey',
    generated: today, minSurveyYear: MIN_YEAR, count: questions.length, templates: T.templates.length,
    citation, apiVersion, source: 'https://api.dhsprogram.com/', files,
  };
  console.error('built', questions.length, 'questions across', files.length, 'countries from', T.templates.length, 'templates');

  // Compare with what's on disk: report every change, and refuse a large unexplained shrink
  // (a partial API outage can return 200 with fewer rows).
  const oldManifestPath = path.join(OUT, 'manifest.json');
  if (fs.existsSync(oldManifestPath)) {
    const old = JSON.parse(fs.readFileSync(oldManifestPath, 'utf8'));
    const oldQs = old.files.flatMap(f => { try { return JSON.parse(fs.readFileSync(path.join(OUT, f.file), 'utf8')); } catch { return []; } });
    const d = diffQuestions(oldQs, questions);
    console.error('changes vs current pack: +' + d.added.length + ' added, -' + d.removed.length + ' removed, ' + d.changed.length + ' value(s) changed');
    d.changed.slice(0, 20).forEach(c => console.error('  changed ' + c.id + ': ' + c.from + ' -> ' + c.to));
    if (d.changed.length > 20) console.error('  … and ' + (d.changed.length - 20) + ' more changed');
    const lostCountries = old.files.map(f => f.code).filter(c => !byCode.has(c));
    if (lostCountries.length) console.error('  countries no longer present: ' + lostCountries.join(', '));
    if (old.count && questions.length < old.count * (1 - MAX_SHRINK) && !ALLOW_SHRINK) {
      console.error('refusing to write: pack shrank from ' + old.count + ' to ' + questions.length + ' questions (>' + MAX_SHRINK * 100 + '%). Re-run later, or pass --allow-shrink if this is expected.');
      process.exit(1);
    }
  }
  if (DRY) return;

  fs.mkdirSync(OUT, { recursive: true });
  const keepFiles = new Set(['manifest.json', ...files.map(f => f.file)]);
  for (const f of fs.readdirSync(OUT)) if (f.endsWith('.json') && !keepFiles.has(f)) fs.unlinkSync(path.join(OUT, f));
  for (const [code, qs] of byCode) fs.writeFileSync(path.join(OUT, code + '.json'), JSON.stringify(qs, null, 1) + '\n');
  fs.writeFileSync(oldManifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.error('wrote', path.relative(ROOT, OUT));
}

main().catch(e => {
  console.error('ingest failed: ' + e.message);
  process.exit(e instanceof NetError ? 2 : 1);
});
