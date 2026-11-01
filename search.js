'use strict';
// Ask Gapcheck: match a pasted viral take to verified questions using data/search-index.json.
// Runs entirely in the browser (nothing is sent anywhere). It only picks questions; every figure
// shown afterwards comes from the question bank. Works in Node too (for tests) via module.exports.
var GapSearch = (function(){
  var MAX_RESULTS = 3;

  function norm(s){
    return String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function has(text, phrase){ return (' ' + text + ' ').indexOf(' ' + phrase + ' ') !== -1; }

  // Places first, longest name first, each match removed so "papua new guinean" isn't also "guinean".
  function findPlaces(index, text){
    var rest = ' ' + text + ' ', hits = [];
    for (var i = 0; i < index.places.length; i++) {
      var p = index.places[i], needle = ' ' + p[0] + ' ';
      if (rest.indexOf(needle) !== -1) {
        hits.push({country: p[1], region: p[2]});
        rest = rest.split(needle).join(' ');
      }
    }
    if (!hits.length) hits = fuzzyCountries(index, rest);
    return {hits: hits, rest: rest.trim()};
  }

  // Typo tolerance, only when nothing matched exactly: a word one edit away from a country name or alias of
  // 5+ letters ("nigria" -> Nigeria). Regions are excluded to avoid false matches.
  function editDistance(a, b){
    if (Math.abs(a.length - b.length) > 1) return 2;
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  function fuzzyCountries(index, text){
    var words = text.split(' ').filter(function(w){ return w.length >= 5; }), hits = [], seenC = {};
    index.places.forEach(function(p){
      if (p[2] || p[0].indexOf(' ') !== -1 || p[0].length < 5 || seenC[p[1]]) return;
      for (var i = 0; i < words.length; i++) if (editDistance(words[i], p[0]) === 1) { hits.push({country: p[1], region: '', fuzzy: true}); seenC[p[1]] = 1; return; }
    });
    return hits;
  }

  function scoreTopics(index, text){
    var scores = [];
    Object.keys(index.topics).forEach(function(key){
      var words = index.topics[key], score = 0;
      Object.keys(words).forEach(function(w){ if (has(text, w)) score += words[w]; });
      if (score > 0) scores.push({key: key, score: score});
    });
    scores.sort(function(a, b){ return b.score - a.score || (a.key < b.key ? -1 : 1); });
    if (!scores.length) return [];
    var top = scores[0].score;
    return scores.filter(function(s){ return s.score >= top * 0.6; }).slice(0, 4);
  }

  function entryObj(index, e){
    return {id: e[0], pack: index.packs[e[1]].id, packIndex: e[1], file: e[2], topic: e[3], country: e[4], region: e[5], sameAs: e[6]};
  }

  // Deterministic pick so the same take always gets the same answer.
  function hash(s){ var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

  // Returns {mode, topics, places, results:[entry]} where mode is one of:
  // 'match' (topic + place), 'topic' (topic only), 'place' (place only), 'none'.
  function match(index, query){
    var text = norm(query);
    var placed = findPlaces(index, text);
    var topics = scoreTopics(index, placed.rest);
    var places = placed.hits;
    var all = index.entries.map(function(e){ return entryObj(index, e); });
    var topicKeys = topics.map(function(t){ return t.key; });
    var results = [];
    var add = function(e){ if (e && results.indexOf(e) === -1 && results.length < MAX_RESULTS) results.push(e); };
    var rank = function(e){ return topicKeys.indexOf(e.topic); };

    if (!topics.length && !places.length) return {mode: 'none', topics: [], places: [], results: []};

    if (topics.length && places.length) {
      places.forEach(function(p){
        var here = all.filter(function(e){ return rank(e) !== -1 && e.country === p.country && (p.region ? e.region === p.region : !e.region); });
        here.sort(function(a, b){ return rank(a) - rank(b) || (a.topic.indexOf('featured:') === 0 ? -1 : 1); });
        here.forEach(add);
        if (p.region) { // add the country-level figure for context
          all.filter(function(e){ return rank(e) !== -1 && e.country === p.country && !e.region; })
            .sort(function(a, b){ return rank(a) - rank(b); }).forEach(add);
        }
      });
      results = dropDuplicates(results);
      if (results.length) return {mode: 'match', topics: topicKeys, places: places, results: results};
    }

    if (topics.length) {
      // No usable place: featured questions first, then the topic's national figure in a few countries.
      var pool = all.filter(function(e){ return rank(e) !== -1 && !e.region; });
      pool.filter(function(e){ return e.topic.indexOf('featured:') === 0; }).sort(function(a, b){ return rank(a) - rank(b); }).forEach(add);
      var national = pool.filter(function(e){ return e.topic.indexOf('featured:') !== 0 && rank(e) === Math.min.apply(null, pool.filter(function(x){ return x.topic.indexOf('featured:') !== 0; }).map(rank)); });
      var start = national.length ? hash(text) % national.length : 0;
      for (var i = 0; i < national.length && results.length < MAX_RESULTS; i++) add(national[(start + i * 7) % national.length]);
      return {mode: places.length ? 'topic-elsewhere' : 'topic', topics: topicKeys, places: places, results: dropDuplicates(results)};
    }

    // Place but no recognisable topic: a few different checks about that place.
    var p0 = places[0], seenTopic = {};
    all.filter(function(e){ return e.country === p0.country && (p0.region ? e.region === p0.region : !e.region); })
      .sort(function(a, b){ return hash(text + a.topic) - hash(text + b.topic); })
      .forEach(function(e){ if (!seenTopic[e.topic]) { seenTopic[e.topic] = 1; add(e); } });
    return {mode: 'place', topics: [], places: places, results: results};
  }

  // Duplicates of the same measure for the same place: a featured question beats a generated one, and a
  // survey figure beats a modelled estimate of the same thing (e.g. DHS fertility over the UN estimate).
  function dropDuplicates(list){
    return list.filter(function(e){
      if (e.topic.indexOf('featured:') === 0) return true;
      if (list.some(function(f){ return f.topic.indexOf('featured:') === 0 && f.sameAs === e.topic && f.country === e.country && f.region === e.region; })) return false;
      if (e.sameAs && list.some(function(f){ return f.topic === e.sameAs && f.country === e.country && f.region === e.region; })) return false;
      return true;
    });
  }

  var cache = null;
  function load(url){
    if (!cache) {
      cache = fetch(url).then(function(res){
        if (!res.ok) throw new Error(url + ': HTTP ' + res.status);
        return res.json();
      }).catch(function(err){ cache = null; throw err; });
    }
    return cache;
  }

  // Every check for a hashtag: 'cat:<category>' or 'place:<country>'. Shuffled; for a place, national figures
  // come before regional ones.
  function entriesFor(index, tag){
    var colon = tag.indexOf(':'), kind = tag.slice(0, colon), value = tag.slice(colon + 1);
    var list = index.entries.map(function(e){ return entryObj(index, e); }).filter(function(e){
      return kind === 'cat' ? index.categories[e.topic] === value : kind === 'place' ? e.country === value : false;
    });
    for (var i = list.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = list[i]; list[i] = list[j]; list[j] = t; }
    if (kind === 'place') list.sort(function(a, b){ return (a.region ? 1 : 0) - (b.region ? 1 : 0); });
    return list;
  }

  return {norm: norm, match: match, load: load, entriesFor: entriesFor};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = GapSearch;
