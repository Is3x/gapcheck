#!/usr/bin/env node
// Checks the question bank against the schema the app relies on: questions.json (Featured) plus
// every generated pack listed in data/packs.json. Pass file paths to check only those files.
// Exits 0 when clean, 1 on any validation failure, 2 if a file can't be read or parsed.
'use strict';
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var REQUIRED_STRINGS = ['id', 'category', 'question', 'unit', 'why', 'sourceName', 'sourceUrl', 'surveyYear', 'population', 'dataKind'];
var REQUIRED_NUMBERS = ['min', 'max', 'step', 'actual'];
var KNOWN = REQUIRED_STRINGS.concat(REQUIRED_NUMBERS, ['claim', 'crowd', 'crowdNote', 'extraSources', 'provenance', 'actualExact']);
var DATA_KINDS = ['survey', 'estimate', 'record'];
var TEXT_FIELDS = ['category', 'claim', 'question', 'unit', 'why', 'sourceName', 'population', 'crowdNote'];
var THIS_YEAR = new Date().getFullYear();

var errors = [];
function fail(where, msg){ errors.push(where + ': ' + msg); }
function isNum(v){ return typeof v === 'number' && isFinite(v); }
function readJSON(file){
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { console.error('validate: cannot read ' + file + ': ' + e.message); process.exit(2); }
}
function checkUrl(where, label, value){
  var u = null;
  try { u = new URL(value); } catch (e) { fail(where, label + ' is not a valid URL'); return; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') fail(where, label + ' must be http(s)');
  else if (!/\.[a-z]{2,}$/i.test(u.hostname)) fail(where, label + ' hostname looks wrong: ' + u.hostname);
}

// Which files to check: explicit arguments, or questions.json + every pack in data/packs.json.
var files = process.argv.slice(2);
var generatedFiles = []; // files written by an ingest script: their questions must carry provenance
if (files.length === 0) {
  var packs = readJSON(path.join(ROOT, 'data', 'packs.json'));
  packs.forEach(function(p){
    var where = 'data/packs.json (' + p.id + ')';
    if (p.file) { files.push(path.join(ROOT, p.file)); return; }
    if (!p.manifest) { fail(where, 'needs "file" or "manifest"'); return; }
    var mpath = path.join(ROOT, p.manifest), m = readJSON(mpath);
    var sum = 0;
    (m.files || []).forEach(function(f){
      var fpath = path.join(path.dirname(mpath), f.file), n = readJSON(fpath).length;
      if (n !== f.count) fail(p.manifest, f.file + ' has ' + n + ' questions, manifest says ' + f.count);
      sum += n;
      files.push(fpath);
    });
    if (sum !== m.count) fail(p.manifest, 'files hold ' + sum + ' questions, manifest count says ' + m.count);
    generatedFiles = generatedFiles.concat((m.files || []).map(function(f){ return path.join(path.dirname(mpath), f.file); }));
    if (typeof m.citation !== 'string' || !m.citation.trim()) fail(p.manifest, 'missing source citation');
  });
}

var seen = {}, total = 0;
files.forEach(function(file){
  var rel = path.relative(ROOT, file);
  var data = readJSON(file);
  if (!Array.isArray(data) || data.length === 0) { fail(rel, 'must contain a non-empty JSON array'); return; }
  var generated = generatedFiles.indexOf(file) !== -1;
  data.forEach(function(q, i){ checkQuestion(q, rel + ' #' + i + (q && typeof q.id === 'string' ? ' (' + q.id + ')' : ''), rel + ' #' + i, generated); });
  total += data.length;
});

function checkQuestion(q, where, at, generated){
  if (q === null || typeof q !== 'object' || Array.isArray(q)) { fail(where, 'not an object'); return; }

  REQUIRED_STRINGS.forEach(function(k){
    if (typeof q[k] !== 'string' || q[k].trim() === '') fail(where, 'missing or empty string field "' + k + '"');
  });
  REQUIRED_NUMBERS.forEach(function(k){
    if (!isNum(q[k])) fail(where, 'missing or non-numeric field "' + k + '"');
  });
  Object.keys(q).forEach(function(k){
    if (KNOWN.indexOf(k) === -1) fail(where, 'unknown field "' + k + '"');
  });

  if (typeof q.id === 'string') {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(q.id)) fail(where, 'id must be lowercase kebab-case');
    if (seen[q.id] !== undefined) fail(where, 'duplicate id (also at ' + seen[q.id] + ')');
    else seen[q.id] = at;
  }

  // A claim is a take people actually make, posted by the fictional "The Feed". A person writes it for a
  // hand-picked question; a script can't know anyone says it, so generated questions (with provenance) carry none.
  if (q.provenance === undefined && (typeof q.claim !== 'string' || q.claim.trim() === '')) fail(where, 'hand-written questions need a claim: the take people actually make');
  if (q.provenance !== undefined && q.claim !== undefined) fail(where, 'generated questions must not carry a claim: a template can’t know anyone makes that take');
  // Claims carry no figures, so no number can appear without a source.
  if (typeof q.claim === 'string' && /\d/.test(q.claim)) fail(where, 'claim must not contain digits; figures belong in sourced fields');
  if (typeof q.dataKind === 'string' && DATA_KINDS.indexOf(q.dataKind) === -1) fail(where, 'dataKind must be one of ' + DATA_KINDS.join(', '));
  if (q.provenance !== undefined && (q.provenance === null || typeof q.provenance !== 'object' || Array.isArray(q.provenance))) fail(where, 'provenance must be an object');
  if (generated && (!q.provenance || typeof q.provenance.source !== 'string')) fail(where, 'generated questions must record provenance.source');

  // Template and encoding bugs that would otherwise ship as visible text.
  TEXT_FIELDS.forEach(function(k){
    var v = q[k];
    if (typeof v !== 'string') return;
    if (/\{\w+\}/.test(v)) fail(where, k + ' has an unfilled placeholder: ' + v.match(/\{\w+\}/)[0]);
    if (/\b(undefined|NaN|null)\b|\[object Object\]/.test(v)) fail(where, k + ' contains "' + v.match(/\b(undefined|NaN|null)\b|\[object Object\]/)[0] + '"');
    if (/Ã.|â€|\uFFFD/.test(v)) fail(where, k + ' looks mis-encoded (mojibake)');
    if (v !== v.trim() || /  /.test(v)) fail(where, k + ' has stray whitespace');
  });
  if (typeof q.claim === 'string' && q.claim.length > 160) fail(where, 'claim is ' + q.claim.length + ' characters; keep it under 160 so it reads as a post');

  if (isNum(q.min) && isNum(q.max) && q.min >= q.max) fail(where, 'min must be less than max');
  if (isNum(q.step) && q.step <= 0) fail(where, 'step must be positive');
  if (isNum(q.actual) && isNum(q.min) && isNum(q.max) && (q.actual < q.min || q.actual > q.max)) {
    fail(where, 'actual ' + q.actual + ' is outside [' + q.min + ', ' + q.max + ']');
  }
  // The app shows values with as many decimals as the step has; the actual must not need more.
  if (isNum(q.actual) && isNum(q.step) && q.step > 0) {
    var decimals = q.step < 1 ? Math.round(-Math.log10(q.step)) : 0;
    if (Number(q.actual.toFixed(decimals)) !== q.actual) fail(where, 'actual ' + q.actual + ' has more decimals than step ' + q.step + ' can display');
  }

  // actualExact: the full published value when actual is shown rounded. The rounding must be the standard one
  // at the step's precision (never nudged), and the exact value must also be inside the range.
  if (q.actualExact !== undefined) {
    if (!isNum(q.actualExact)) fail(where, 'actualExact must be a number');
    else if (isNum(q.actual) && isNum(q.step) && q.step > 0) {
      var d = q.step < 1 ? Math.round(-Math.log10(q.step)) : 0;
      if (Number(q.actualExact.toFixed(d)) !== q.actual) fail(where, 'actual ' + q.actual + ' is not actualExact ' + q.actualExact + ' rounded to ' + d + ' decimal(s)');
      if (q.actualExact === q.actual) fail(where, 'actualExact equals actual; omit it');
      if (isNum(q.min) && isNum(q.max) && (q.actualExact < q.min || q.actualExact > q.max)) fail(where, 'actualExact outside [' + q.min + ', ' + q.max + ']');
    }
  }

  var hasCrowd = q.crowd !== undefined, hasNote = q.crowdNote !== undefined;
  if (hasCrowd !== hasNote) fail(where, 'crowd and crowdNote must be given together');
  if (hasCrowd) {
    if (!isNum(q.crowd)) fail(where, 'crowd must be a number');
    else if (isNum(q.min) && isNum(q.max) && (q.crowd < q.min || q.crowd > q.max)) {
      fail(where, 'crowd ' + q.crowd + ' is outside [' + q.min + ', ' + q.max + ']');
    }
  }
  if (hasNote && (typeof q.crowdNote !== 'string' || q.crowdNote.trim() === '')) fail(where, 'crowdNote must be a non-empty string');

  if (typeof q.sourceUrl === 'string') checkUrl(where, 'sourceUrl', q.sourceUrl);

  if (q.extraSources !== undefined) {
    if (!Array.isArray(q.extraSources) || q.extraSources.length === 0) {
      fail(where, 'extraSources must be a non-empty array when present');
    } else {
      q.extraSources.forEach(function(s, j){
        var label = 'extraSources[' + j + ']';
        if (s === null || typeof s !== 'object' || Array.isArray(s)) { fail(where, label + ' is not an object'); return; }
        if (typeof s.name !== 'string' || s.name.trim() === '') fail(where, label + ' missing or empty "name"');
        if (typeof s.url !== 'string') fail(where, label + ' missing "url"');
        else checkUrl(where, label + '.url', s.url);
        Object.keys(s).forEach(function(k){
          if (k !== 'name' && k !== 'url') fail(where, label + ' has unknown field "' + k + '"');
        });
      });
    }
  }

  if (typeof q.surveyYear === 'string' && !/^\d{4}(-\d{2})?$/.test(q.surveyYear)) {
    fail(where, 'surveyYear must look like "2023" or "2023-24"');
  } else if (typeof q.surveyYear === 'string') {
    var y = Number(q.surveyYear.slice(0, 4));
    if (y < 1950 || y > THIS_YEAR) fail(where, 'surveyYear ' + q.surveyYear + ' is implausible');
  }
}

if (errors.length) {
  console.error('validate: ' + errors.length + ' problem(s) across ' + files.length + ' file(s)');
  errors.slice(0, 200).forEach(function(e){ console.error('  ' + e); });
  if (errors.length > 200) console.error('  … and ' + (errors.length - 200) + ' more');
  process.exit(1);
}
console.log('validate: ' + total + ' questions OK across ' + files.length + ' file(s)');
