#!/usr/bin/env node
// Checks questions.json against the schema the app relies on.
// Exits 0 when clean, 1 on any validation failure, 2 if the file can't be read or parsed.
'use strict';
var fs = require('fs');
var path = require('path');

var file = process.argv[2] || path.join(__dirname, '..', 'questions.json');
var REQUIRED_STRINGS = ['id', 'category', 'claim', 'question', 'unit', 'why', 'sourceName', 'sourceUrl', 'surveyYear', 'population'];
var REQUIRED_NUMBERS = ['min', 'max', 'step', 'actual'];
var KNOWN = REQUIRED_STRINGS.concat(REQUIRED_NUMBERS, ['crowd', 'crowdNote', 'extraSources']);

var data;
try {
  data = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (e) {
  console.error('validate: cannot read ' + file + ': ' + e.message);
  process.exit(2);
}

var errors = [];
function fail(where, msg){ errors.push(where + ': ' + msg); }
function isNum(v){ return typeof v === 'number' && isFinite(v); }
function checkUrl(where, label, value){
  var u = null;
  try { u = new URL(value); } catch (e) { fail(where, label + ' is not a valid URL'); return; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') fail(where, label + ' must be http(s)');
  else if (!/\.[a-z]{2,}$/i.test(u.hostname)) fail(where, label + ' hostname looks wrong: ' + u.hostname);
}

if (!Array.isArray(data) || data.length === 0) {
  console.error('validate: ' + file + ' must contain a non-empty JSON array');
  process.exit(1);
}

var seen = {};
data.forEach(function(q, i){
  var where = '#' + i + (q && typeof q.id === 'string' ? ' (' + q.id + ')' : '');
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
    if (seen[q.id] !== undefined) fail(where, 'duplicate id (also at #' + seen[q.id] + ')');
    else seen[q.id] = i;
  }

  // Claims are the fictional "The Feed" voice: no figures, so no number can appear without a source.
  if (typeof q.claim === 'string' && /\d/.test(q.claim)) fail(where, 'claim must not contain digits; figures belong in sourced fields');

  if (isNum(q.min) && isNum(q.max) && q.min >= q.max) fail(where, 'min must be less than max');
  if (isNum(q.step) && q.step <= 0) fail(where, 'step must be positive');
  if (isNum(q.actual) && isNum(q.min) && isNum(q.max) && (q.actual < q.min || q.actual > q.max)) {
    fail(where, 'actual ' + q.actual + ' is outside [' + q.min + ', ' + q.max + ']');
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
  }
});

if (errors.length) {
  console.error('validate: ' + errors.length + ' problem(s) in ' + file);
  errors.forEach(function(e){ console.error('  ' + e); });
  process.exit(1);
}
console.log('validate: ' + data.length + ' questions OK');
