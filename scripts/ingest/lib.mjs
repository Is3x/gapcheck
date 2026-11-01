// Shared helpers for ingest scripts. Pure functions are unit-tested in tests/ingest-lib.test.mjs.

export class NetError extends Error {}

// GET JSON with retries on network errors, 429 and 5xx. Throws NetError on failure.
export async function getJSON(url, { attempts = 3, timeoutMs = 120000 } = {}) {
  let last;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return await res.json();
      last = new NetError(url + ' -> HTTP ' + res.status);
      if (res.status < 500 && res.status !== 429) break;
    } catch (e) {
      last = e instanceof NetError ? e : new NetError(url + ' -> ' + e.message);
    }
    if (attempt < attempts) await new Promise(r => setTimeout(r, 1500 * attempt));
  }
  throw last;
}

// Page through a DHS-style endpoint ({Data, TotalPages}) until every page is read.
export async function getAll(base, endpoint, params) {
  const out = [];
  for (let page = 1; ; page++) {
    const q = new URLSearchParams({ ...params, f: 'json', perpage: '5000', page: String(page) });
    const j = await getJSON(base + endpoint + '?' + q);
    if (!j || !Array.isArray(j.Data)) throw new NetError(base + endpoint + ': response has no Data array');
    out.push(...j.Data);
    if (!j.TotalPages || page >= j.TotalPages) return out;
  }
}

// Accents are dropped (Petén -> peten), not turned into hyphens.
export const slug = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// DHS marks region hierarchy with leading dots ("..Yobe"); some labels also carry doubled spaces ("Western  Cape").
export const cleanRegion = label => label.replace(/^[.\s]+/, '').replace(/\s+/g, ' ').trim();

// "2023-24" stays, "1999-2000" becomes "1999-00", "2024" stays.
export const normYear = label => {
  const m = /^(\d{4})-(\d{2})(\d{2})?$/.exec(label);
  return m ? m[1] + '-' + (m[3] || m[2]) : label;
};

// Fill {placeholders}; an unknown placeholder is a template bug, so it throws.
export const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => {
  if (!(k in vars) || vars[k] == null) throw new Error('template placeholder {' + k + '} has no value');
  return vars[k];
});

export const stepFor = precision => (precision > 0 ? Number((10 ** -precision).toFixed(precision)) : 1);

export const fmtVal = (row, unit) => row.Value.toFixed(row.Precision) + (unit === '%' ? '%' : '');

// "Total 15-49" -> "15–49"; anything else -> null.
export const agesFromLabel = label => {
  const m = /(\d{2})\s*-\s*(\d{2})/.exec(label || '');
  return m ? m[1] + '–' + m[2] : null;
};

// The DHS API can return the same survey/characteristic twice under different DataIds. Identical values
// collapse to the lowest DataId; differing values are reported, never guessed between.
export function dedupe(rows, onProblem) {
  const seen = new Map();
  for (const r of rows) {
    const k = r.SurveyId + '|' + r.CharacteristicId;
    const other = seen.get(k);
    if (!other) { seen.set(k, r); continue; }
    if (other.Value !== r.Value) onProblem(r.IndicatorId + ' ' + r.SurveyId + ' ' + r.CharacteristicLabel + ': duplicate rows disagree (' + other.Value + ' vs ' + r.Value + ')');
    if (r.DataId < other.DataId) seen.set(k, r);
  }
  return [...seen.values()];
}

// Definitions are copied verbatim into templates; compare ignoring whitespace and a trailing full stop.
export const sameDefinition = (a, b) => {
  const norm = s => String(s || '').replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  return norm(a) === norm(b);
};

// What changed between two builds of a pack, by question id.
export function diffQuestions(oldQs, newQs) {
  const before = new Map(oldQs.map(q => [q.id, q]));
  const after = new Map(newQs.map(q => [q.id, q]));
  const added = [], removed = [], changed = [];
  for (const [id, q] of after) {
    const o = before.get(id);
    if (!o) added.push(id);
    else if (o.actual !== q.actual) changed.push({ id, from: o.actual, to: q.actual });
  }
  for (const id of before.keys()) if (!after.has(id)) removed.push(id);
  return { added, removed, changed };
}
