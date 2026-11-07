'use strict';
var PACKS = []; // from data/packs.json; Featured has .questions, generated packs have .manifest and load country files lazily

var feed = document.getElementById('feed');
var checkEl = document.getElementById('check'); // a single check's own page (?c=<id>)
var tabsEl = document.getElementById('tabs');
var prog = document.getElementById('prog');
var progFill = document.getElementById('progFill');
var tally = document.getElementById('tally');
var foot = document.getElementById('foot');
var items = [];   // questions shown this session, by thread number
var answers = []; // by thread number: {guess, err}
var answeredById = {}; // question id -> {guess, err}: a check answered anywhere shows as answered everywhere
var seen = {};    // question ids already shown this session (across tabs)
var checked = 0, errSum = 0;
var tab = 'foryou', loading = false, exhausted = false;
var feedGen = 0; // bumped on every tab switch; a load that finishes for an older tab is discarded
var BATCH = 3, MILESTONE = 10;
var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
// The backend (live crowd, reactions, "Request this") exists only where the deployed page declares it with
// <meta name="gapcheck-api">; scripts/deploy.mjs adds that. Locally there's no backend and no calls are made.
var API = (function(){ var m = document.querySelector('meta[name="gapcheck-api"]'); return m ? m.getAttribute('content') : null; })();

function fmt(v, step){ return Number(v).toFixed(step < 1 ? Math.round(-Math.log10(step)) : 0); }
function pct(v, q){ return ((v - q.min) / (q.max - q.min)) * 100; }
function normErr(guess, q){ return Math.abs(guess - q.actual) / (q.max - q.min) * 100; }
function verdictFor(e){
  if (e <= 3)  return {t:"Dead on.", good:true};
  if (e <= 8)  return {t:"Sharp.", good:true};
  if (e <= 15) return {t:"In the zone.", good:false};
  if (e <= 25) return {t:"Swayed by the feed.", good:false};
  return {t:"Fully swayed by the feed.", good:false};
}
function esc(s){ return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
var KIND_LABELS = {survey: 'Survey data', estimate: 'Official estimate', record: 'Official records'};
function kindLabel(q){ return KIND_LABELS[q.dataKind] || 'Survey data'; }
function withUnit(v, q){ return fmt(v, q.step) + (q.unit === '%' ? '%' : ' ' + q.unit); }
function diffText(q, a){
  var diff = Math.abs(a.guess - q.actual);
  return diff === 0 ? 'Exactly right.' : (q.unit === '%' ? fmt(diff, q.step) + ' percentage points' : fmt(diff, q.step) + ' ' + q.unit) + ' off.';
}
// Scrolls el into view just below the sticky top bar. The bar's height changes (the tally appears with the first
// check and wraps on phones; the tabs hide on check pages), so it's measured at the moment of scrolling, and the
// position is worked out here rather than left to scroll-margin, which a smooth scroll reads once at its start.
// block 'nearest': scroll only as far as needed to show all of el, so the guess above a result stays in view.
var topbar = document.querySelector('.topbar');
function scrollToEl(el, block){
  var top = topbar.offsetHeight + 8, bottom = window.innerHeight - 12, r = el.getBoundingClientRect();
  var y = window.scrollY + r.top - top;
  if (block === 'nearest') {
    if (r.top >= top && r.bottom <= bottom) return; // already fully in view
    if (r.top >= top && r.height <= bottom - top) y = window.scrollY + r.bottom - bottom; // reveal its bottom edge
  }
  window.scrollTo({top: Math.max(0, y), behavior: reduceMotion ? 'auto' : 'smooth'});
}
// Data files are cached by browsers (see _headers), so every request carries the app version from this
// script's own ?v= tag: a deploy that changes data or the search index is picked up straight away.
var VERSION = (function(){
  var s = document.querySelector('script[src*="app.js"]');
  var m = s && /[?&]v=([^&]+)/.exec(s.getAttribute('src'));
  return m ? m[1] : '';
})();
function versioned(url){ return VERSION ? url + (url.indexOf('?') === -1 ? '?' : '&') + 'v=' + VERSION : url; }
function getJSON(url){
  return fetch(versioned(url)).then(function(res){
    if (!res.ok) throw new Error(url + ': HTTP ' + res.status);
    return res.json();
  });
}

// ---- generated visuals: "out of 100" dot grid, a row of 10 figures, or a plain bar ----
function isWaffle(q){ return q.min === 0 && q.max === 100; }
function isIcons(q){ return q.min === 0 && q.max === 10; }
function describe(q, v, who){ return who + ': ' + (isWaffle(q) ? fmt(v, q.step) + ' out of 100' : withUnit(v, q)); }

function waffle(value, cls, label, animate){
  var n = Math.round(value), dots = '';
  for (var i = 0; i < 100; i++) {
    var on = i < n;
    dots += '<circle class="dot' + (on ? ' ' + cls : '') + '" cx="' + (5 + (i % 10) * 10) + '" cy="' + (5 + Math.floor(i / 10) * 10) + '" r="4"' +
      (on && animate ? ' style="animation-delay:' + (i * 9) + 'ms"' : '') + '/>';
  }
  return '<svg class="waffle' + (animate ? ' anim' : '') + '" viewBox="0 0 100 100" role="img" aria-label="' + esc(label) + '"><title>' + esc(label) + '</title>' + dots + '</svg>';
}

var clipSeq = 0;
function iconRow(value, cls, label, animate){
  var id = 'gc-clip' + (++clipSeq), people = '';
  for (var i = 0; i < 10; i++) {
    var x = i * 10;
    people += '<circle cx="' + (x + 5) + '" cy="2.6" r="2.3"/><rect x="' + (x + 2.1) + '" y="5.7" width="5.8" height="7.3" rx="2.6"/>';
  }
  // Fill whole figures, then the fractional part across the next figure's own width (x+2.1 … x+7.9),
  // so 4.8 reads as four figures and most of a fifth rather than five.
  var v = Math.max(0, Math.min(10, value)), whole = Math.floor(v);
  var w = whole * 10 + (v > whole ? 2.1 + (v - whole) * 5.8 : 0);
  return '<svg class="icons' + (animate ? ' anim' : '') + '" viewBox="0 0 100 13" role="img" aria-label="' + esc(label) + '"><title>' + esc(label) + '</title>' +
    '<defs><clipPath id="' + id + '"><rect x="0" y="0" width="' + w + '" height="13"/></clipPath></defs>' +
    '<g class="ico">' + people + '</g><g class="ico ' + cls + '" clip-path="url(#' + id + ')">' + people + '</g></svg>';
}

function bar(value, q, cls, label, animate){
  return '<svg class="bar' + (animate ? ' anim' : '') + '" viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '"><title>' + esc(label) + '</title>' +
    '<rect class="track" x="0" y="0" width="100" height="10"/><rect class="fill ' + cls + '" x="0" y="0" width="' + pct(value, q) + '" height="10"/></svg>';
}

function figure(q, value, cls, label, animate){
  if (isWaffle(q)) return waffle(value, cls, label, animate);
  if (isIcons(q)) return iconRow(value, cls, label, animate);
  return bar(value, q, cls, label, animate);
}

// ---- posts ----
var FEED_AVATAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8c2.7-2 5.3-2 8 0s5.3 2 8 0M4 12c2.7-2 5.3-2 8 0s5.3 2 8 0M4 16c2.7-2 5.3-2 8 0s5.3 2 8 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

function post(o){
  var head = o.who === 'feed'
    ? '<span class="name">The Feed</span><span class="badge take">Viral take</span><span class="meta">· not a real account</span>'
    : o.who === 'you'
    ? '<span class="name">You</span><span class="meta">· just now</span>'
    : '<span class="name">Gapcheck</span>' + (o.badge ? '<span class="badge check">' + o.badge + '</span>' : '') + (o.meta ? '<span class="meta">· ' + o.meta + '</span>' : '');
  var avatar = o.who === 'feed' ? 'feed">' + FEED_AVATAR : o.who === 'you' ? 'you">You' : 'gc">G';
  return '<article class="post' + (o.cls ? ' ' + o.cls : '') + '"' + (o.id ? ' id="' + o.id + '"' : '') + (o.focusable ? ' tabindex="-1"' : '') + '>' +
    '<div class="rail"><div class="avatar ' + avatar + '</div></div>' +
    '<div class="body">' + (o.pinned ? '<div class="pinned">Pinned</div>' : '') + '<div class="head">' + head + '</div>' + o.content + '</div>' +
  '</article>';
}

function totalQuestions(){
  var n = 0;
  PACKS.forEach(function(p){ n += p.questions ? p.questions.length : p.manifest.count; });
  return n;
}

// ---- Ask Gapcheck: paste a viral take, get the closest verified checks (search runs in the browser) ----
function composeHtml(){
  return '<form class="post compose" id="askForm" autocomplete="off">' +
    '<div class="rail"><div class="avatar you" aria-hidden="true">You</div></div>' +
    '<div class="body">' +
      '<label class="compose-label" for="askInput">Ask Gapcheck</label>' +
      '<textarea id="askInput" maxlength="280" rows="2" placeholder="Saw a viral take? Paste it here. Chat, is this real?"></textarea>' +
      '<div class="compose-row"><span class="small muted">Searches ' + totalQuestions().toLocaleString('en-US') + ' verified checks in your browser. ' +
        (API ? 'What you type stays on your device unless you tap “Request this”.' : 'Nothing you type is sent anywhere.') + '</span>' +
      '<button type="submit" id="askBtn">Check it</button></div>' +
    '</div>' +
  '</form>';
}

function fetchQuestion(e){
  var pack = packById(e.pack);
  if (!pack) return Promise.resolve(null);
  var find = function(qs){ return qs.filter(function(q){ return q.id === e.id; })[0] || null; };
  return pack.questions ? Promise.resolve(find(pack.questions)) : loadFile(pack, {file: e.file}).then(find);
}

var ASK_REPLIES = {
  match: 'Here’s the closest verified data we have. Guess first, then see the numbers.',
  topic: 'Here’s what we have verified on that topic. Guess first, then see the numbers.',
  place: 'We couldn’t tell the topic, so here’s what we can check about {place}. Guess first.',
  none: 'We don’t have verified data on that yet. Gapcheck only answers with figures traced to a named survey, so nothing is guessed or generated.'
};

var askSeq = 0;
function ask(){
  var input = document.getElementById('askInput'), btn = document.getElementById('askBtn');
  var text = input.value.trim();
  if (!text) { input.focus(); return; }
  btn.disabled = true;
  btn.textContent = 'Checking…';
  var gen = feedGen, k = ++askSeq;
  GapSearch.load(versioned('data/search-index.json')).then(function(index){
    var r = GapSearch.match(index, text);
    return Promise.all(r.results.map(fetchQuestion)).then(function(qs){ return {r: r, qs: qs.filter(Boolean)}; });
  }).then(function(out){
    if (gen !== feedGen) return;
    renderAnswer(k, text, out.r, out.qs, null);
    input.value = '';
  }, function(err){
    if (gen !== feedGen) return;
    renderAnswer(k, text, null, [], err);
  }).then(function(){ btn.disabled = false; btn.textContent = 'Check it'; });
}

function renderAnswer(k, text, r, qs, err){
  var reply;
  if (err) reply = 'Search didn’t load: ' + esc(String(err.message || err)) + '. Try again in a moment.';
  else if (!qs.length) reply = ASK_REPLIES.none;
  else if (r.mode === 'topic-elsewhere') reply = 'We don’t have verified figures on that for ' + esc(r.places.map(function(p){ return p.region || p.country; }).join(', ')) + ' yet. Here’s the same topic where we do. Guess first.';
  else reply = esc(ASK_REPLIES[r.mode] || ASK_REPLIES.match).replace('{place}', esc(r.places.length ? (r.places[0].region ? r.places[0].region + ', ' + r.places[0].country : r.places[0].country) : ''));
  var html = post({who:'you', id:'you' + k, cls:'has-reply', content:'<p class="ask-text">' + esc(text) + '</p>'}) +
    post({who:'gc', id:'ans' + k, cls:'reply', meta:'replying to you', focusable:true, content:'<p class="ask-reply">' + reply + '</p>' +
      (API && !err && !qs.length ? '<div class="actions"><button class="act" data-action="request" data-k="' + k + '">Request this</button><span class="note" id="rq' + k + '" role="status"></span></div>' : '') +
      (!err && !qs.length && EXPLORE ? '<p class="small muted browse-label">Browse what we do have:</p><div class="chips">' +
        (r ? r.places : []).map(function(p){ return tagButton('place:' + p.country, 'chip'); }).join('') +
        exploreCategories().map(function(c){ return tagButton('cat:' + c.name, 'chip'); }).join('') + '</div>' : '')});
  asked[k] = text;
  qs.forEach(function(q){
    var n = items.length;
    items.push(q);
    seen[q.id] = true;
    html += threadHtml(q, n);
  });
  document.getElementById('askForm').insertAdjacentHTML('afterend', html);
  var you = document.getElementById('you' + k);
  document.getElementById('ans' + k).focus({preventScroll: true});
  scrollToEl(you);
}

function introPost(){
  var best = null;
  try { best = localStorage.getItem('gapcheck-best'); } catch(e){}
  return post({who:'gc', pinned:true, id:'intro', content:
    '<div class="eyebrow">A reality check in ' + totalQuestions().toLocaleString('en-US') + ' guesses</div>' +
    '<h2>“Chat, is this real?” — answered with actual numbers.</h2>' +
    '<p>Your feed shows you the loudest 5% and makes them feel like the majority. This shows you the other 95%.</p>' +
    '<p>On marriage, children, fertility and migration, what most people believe about “most people” is measurably wrong — the algorithm amplifies the exception until it feels like the rule.</p>' +
    '<p>So: commit to a guess first. Then see the published figure, your gap, and the source. Every number here traces to a named survey you can open.</p>' +
    (best !== null ? '<p class="small muted">Your best run on this device: ' + esc(best) + ' points off reality on average.</p>' : '') +
    '<div class="row"><button data-action="start">Start guessing</button></div>'
  });
}

// Every check leads with a picture: a card coloured by topic. Each colour passes 7:1 contrast with the card text
// (#FAFAF7); tests/release.test.mjs checks every category in the data has one.
var CARD_COLOURS = {Marriage:'#1F5F45', Children:'#8A3B24', Fertility:'#1B2823', Perception:'#33415C', Gender:'#5E3A6E', 'Family planning':'#6A4A12', Education:'#22577A', Nigeria:'#1B2823',
  Migration:'#33415C', Work:'#5C3D1E', Politics:'#6B2D45', Safety:'#3A3D44', Wealth:'#28503A', Health:'#1C5560', Technology:'#363C78', Cities:'#4A4E33'};
// A hand-picked check shows the take The Feed posts, as a quote. A generated check has no take (a template can't
// know anyone makes it), so its card asks the question. In the feed the card links to the check's own page.
function leadCard(q, link){
  var place = q.provenance && q.provenance.country, text = esc(q.claim || q.question);
  // The link's text is the card's own text; CSS stretches its hit area over the whole card, under the hashtags.
  if (link) text = '<a class="cc-link" href="' + checkUrl(q.id) + '" data-action="open" data-id="' + esc(q.id) + '">' + text + '</a>';
  return '<div class="claimcard' + (link ? ' linked' : '') + '" style="--cc:' + (CARD_COLOURS[q.category] || '#1B2823') + '">' +
    (q.claim ? '<span class="cc-mark" aria-hidden="true">“</span>' : '') +
    '<p class="cc-q' + (q.claim ? '' : ' cc-ask') + '">' + text + '</p>' +
    '<div class="cc-foot"><span class="cc-tags">' + tagButton('cat:' + q.category, 'cc-tag') + (place ? tagButton('place:' + place, 'cc-tag') : '') + '</span><span>Chat, is this real?</span></div>' +
  '</div>';
}

// ---- hashtags and Explore: browse by topic or country instead of typing an exact phrase ----
var EXPLORE = null; // data/explore.json: categories and countries with check counts
var tagPools = {};  // hashtag -> remaining index entries for that feed
// '#FamilyPlanning', '#CoteDIvoire': each word capitalised, spaces and punctuation dropped, as hashtags are written.
function tagLabel(tag){ return '#' + tag.slice(tag.indexOf(':') + 1).split(/[^A-Za-z0-9]+/).map(function(w){ return w.charAt(0).toUpperCase() + w.slice(1); }).join(''); }
function tagButton(tag, cls){ return '<button class="' + cls + '" data-action="tag" data-tag="' + esc(tag) + '">' + esc(tagLabel(tag)) + '</button>'; }
function exploreCategories(){ return EXPLORE ? EXPLORE.categories.filter(function(c){ return c.n >= 5; }) : []; }

function exploreHtml(){
  if (!EXPLORE) return '';
  return '<section class="explore" aria-label="Explore by topic or country">' +
    '<div class="explore-head"><span class="explore-title">Explore</span>' +
      '<label class="sr-only" for="placePick">Pick a country</label>' +
      '<input id="placePick" list="placeList" placeholder="Pick a country…" autocomplete="off">' +
      '<datalist id="placeList">' + EXPLORE.countries.map(function(c){ return '<option value="' + esc(c.name) + '">'; }).join('') + '</datalist>' +
    '</div>' +
    '<div class="chips">' + exploreCategories().map(function(c){ return tagButton('cat:' + c.name, 'chip'); }).join('') + '</div>' +
  '</section>';
}

function tagHeader(){
  var key = tab.slice(4), kind = key.slice(0, key.indexOf(':')), name = key.slice(key.indexOf(':') + 1);
  var list = EXPLORE ? (kind === 'cat' ? EXPLORE.categories : EXPLORE.countries) : [];
  var found = list.filter(function(c){ return c.name === name; })[0];
  return post({who:'gc', id:'taghead', content:
    '<h2 class="tag-title">' + esc(tagLabel(key)) + '</h2>' +
    '<p class="muted" style="margin:0">' + (found ? found.n.toLocaleString('en-US') + ' verified checks ' : 'Verified checks ') +
      (kind === 'cat' ? 'about ' + esc(name.toLowerCase()) + ', from every pack.' : 'about ' + esc(name) + (kind === 'place' ? ', national figures first.' : '.')) + '</p>'
  });
}

// ---- Saved (bookmarks): kept on this device only, newest first ----
var BOOKMARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h12a.5.5 0 0 1 .5.5v16.2a.3.3 0 0 1-.48.24L12 16.3l-6.02 4.14a.3.3 0 0 1-.48-.24V4a.5.5 0 0 1 .5-.5z"/></svg>';
var savedQueue = [];
function savedIds(){ try { var v = JSON.parse(localStorage.getItem('gapcheck-saved') || '[]'); return Array.isArray(v) ? v : []; } catch(e){ return []; } }
function isSaved(id){ return savedIds().indexOf(id) !== -1; }

function saveBar(q){
  var on = isSaved(q.id);
  return '<div class="actions savebar"><button class="act save" data-action="save" data-id="' + esc(q.id) + '" aria-pressed="' + on + '">' +
    BOOKMARK + '<span>' + (on ? 'Saved' : 'Save') + '</span></button></div>';
}

function toggleSave(id){
  var list = savedIds(), i = list.indexOf(id), on = i === -1;
  if (on) list.unshift(id); else list.splice(i, 1);
  try { localStorage.setItem('gapcheck-saved', JSON.stringify(list.slice(0, 1000))); } catch(e){}
  document.querySelectorAll('[data-action="save"]').forEach(function(b){
    if (b.getAttribute('data-id') !== id) return;
    b.setAttribute('aria-pressed', String(on));
    b.querySelector('span').textContent = on ? 'Saved' : 'Save';
  });
  var savedTab = tabsEl.querySelector('[data-tab="saved"]');
  if (savedTab) savedTab.textContent = 'Saved' + (list.length ? ' · ' + list.length : '');
}

// Saved items ignore "already seen": seeing them again is the point. One that's no longer in the bank is skipped.
function nextFromSaved(){
  if (!savedQueue.length) return Promise.resolve(null);
  return findQuestion(savedQueue.shift()).then(function(q){ return q || nextFromSaved(); });
}

// Any question by id: already shown, Featured, or through the search index (which knows each one's pack and file).
function findQuestion(id){
  for (var i = items.length - 1; i >= 0; i--) if (items[i].id === id) return Promise.resolve(items[i]);
  var f = featured(), hit = f && f.questions.filter(function(q){ return q.id === id; })[0];
  if (hit) return Promise.resolve(hit);
  return GapSearch.load(versioned('data/search-index.json')).then(function(index){
    for (var i = 0; i < index.entries.length; i++) {
      var e = index.entries[i];
      if (e[0] === id) return fetchQuestion({id: id, pack: index.packs[e[1]].id, file: e[2]});
    }
    return null;
  });
}

function nextFromTag(){
  var key = tab.slice(4);
  return GapSearch.load(versioned('data/search-index.json')).then(function(index){
    if (!tagPools[key]) tagPools[key] = GapSearch.entriesFor(index, key);
    var pool = tagPools[key];
    function take(){
      while (pool.length && seen[pool[0].id]) pool.shift();
      if (!pool.length) return Promise.resolve(null);
      return fetchQuestion(pool.shift()).then(function(q){ return q || take(); });
    }
    return take();
  });
}

// A thread in the feed is compact: the card, the question and a slider; once locked in, a one-line result.
// full = the check's own page: the guess with its picture, and the whole breakdown after locking in.
function threadHtml(q, n, full){
  if (answeredById[q.id]) answers[n] = answeredById[q.id];
  var done = !!answers[n], result = done ? (full ? revealHtml(q, n) : compactResultHtml(q, n)) : '';
  if (q.claim) {
    return post({who:'feed', id:'q' + n, cls:'has-reply', content: leadCard(q, !full) + saveBar(q)}) +
      post({who:'gc', id:'ask' + n, cls:'reply' + (done ? ' has-reply' : ''), meta:'replying to The Feed', content:
        '<p class="ask">' + esc(q.question) + '</p>' + guessHtml(q, n, full)}) + result;
  }
  return post({who:'gc', id:'q' + n, cls: done ? 'has-reply' : '', meta: esc(kindLabel(q)), content: leadCard(q, !full) + guessHtml(q, n, full) + saveBar(q)}) + result;
}

function guessHtml(q, n, full){
  var a = answers[n], v = a ? a.guess : q.min + Math.round((q.max - q.min) / 2 / q.step) * q.step, off = a ? ' disabled' : '';
  var slider = '<input type="range" id="slider' + n + '" data-n="' + n + '" min="' + q.min + '" max="' + q.max + '" step="' + q.step + '" value="' + v + '" aria-label="Your guess"' + off + '>' +
    '<div class="rangeends"><span>' + q.min + '</span><span>' + q.max + '</span></div>';
  var lockBtn = '<button id="lock' + n + '" data-action="lock" data-n="' + n + '"' + off + '>' + (a ? 'Locked in' : 'Lock in my guess') + '</button>';
  if (!full) {
    return '<div class="media guess">' + slider +
      '<div class="grow"><div class="gval"><span id="val' + n + '">' + fmt(v, q.step) + '</span><small>' + esc(q.unit) + '</small></div>' + lockBtn + '</div></div>';
  }
  return '<div class="media">' +
    '<div class="gtop' + (isWaffle(q) ? '' : ' wide') + '">' +
      '<div class="bigval"><span id="val' + n + '">' + fmt(v, q.step) + '</span><small>' + esc(q.unit) + '</small></div>' +
      '<div class="preview" id="prev' + n + '">' + figure(q, v, 'you', describe(q, v, 'Your guess')) + '</div>' +
    '</div>' +
    '<div class="small muted">Drag to your gut answer, then lock it in.</div>' + slider + lockBtn +
  '</div>';
}

// The feed's result: verdict, the gap on the question's whole scale, and the source. The rest is on the check's page.
function compactResultHtml(q, n){
  var a = answers[n], v = verdictFor(a.err);
  return post({who:'gc', id:'r' + n, cls:'reply', badge:'✓ Checked', meta: esc(kindLabel(q)), focusable:true, content:
    '<div class="verdict' + (v.good ? ' good' : '') + '">' + v.t + ' <em>' + diffText(q, a) + '</em></div>' +
    gapStrip(q, a.guess) +
    (q.actualExact !== undefined ? '<p class="small muted">Shown to one decimal; the exact published value is ' + esc(String(q.actualExact)) + '.</p>' : '') +
    '<p class="src">Source: <a href="' + esc(q.sourceUrl) + '" target="_blank" rel="noopener">' + esc(q.sourceName) + '</a></p>' +
    '<div class="actions"><a class="act more" href="' + checkUrl(q.id) + '" data-action="open" data-id="' + esc(q.id) + '">Full breakdown →</a></div>'
  });
}

// You and Reality as dots on the question's full scale (never a cropped window), with the gap between them.
function gapStrip(q, guess){
  var x = function(v){ return Math.max(0, Math.min(100, pct(v, q))).toFixed(2); };
  var g = Number(x(guess)), t = Number(x(q.actual));
  var label = describe(q, guess, 'Your guess') + '. ' + describe(q, q.actual, 'Reality') + '.';
  return '<div class="gapstrip">' +
    '<div class="gs-legend"><span><i class="sw you"></i>You ' + esc(withUnit(guess, q)) + '</span><span><i class="sw truth"></i>Reality ' + esc(withUnit(q.actual, q)) + '</span></div>' +
    '<div class="gs-line" role="img" aria-label="' + esc(label) + '">' +
      '<span class="gs-band" style="left:' + Math.min(g, t) + '%;width:' + Math.abs(g - t).toFixed(2) + '%"></span>' +
      '<span class="gs-dot you" style="left:' + g + '%"></span><span class="gs-dot truth" style="left:' + t + '%"></span>' +
    '</div>' +
    '<div class="rangeends"><span>' + q.min + '</span><span>' + q.max + '</span></div>' +
  '</div>';
}

function revealHtml(q, n){
  var a = answers[n];
  var v = verdictFor(a.err);
  var series = [{name:'You', v:a.guess, cls:'you'}];
  if (q.crowd != null) series.push({name:'Crowd', v:q.crowd, cls:'crowd'});
  series.push({name:'Reality', v:q.actual, cls:'truth', anim:!reduceMotion});

  var compare;
  if (isWaffle(q)) {
    compare = '<div class="compare" style="--n:' + series.length + '">' + series.map(function(s){
      return '<figure class="cell"><div class="lbl"><i class="sw ' + s.cls + '"></i>' + s.name + '</div>' +
        figure(q, s.v, s.cls, describe(q, s.v, s.name), s.anim) +
        '<div class="num">' + fmt(s.v, q.step) + '<small>' + esc(q.unit) + '</small></div></figure>';
    }).join('') + '</div>';
  } else {
    compare = '<div class="compare rows">' + series.map(function(s){
      return '<div class="lbl"><i class="sw ' + s.cls + '"></i>' + s.name + '</div>' +
        figure(q, s.v, s.cls, describe(q, s.v, s.name), s.anim) +
        '<div class="num">' + fmt(s.v, q.step) + '</div>';
    }).join('') + '</div><p class="small muted unitcap">' + esc(q.unit) + (isIcons(q) ? '' : ' · scale ' + q.min + '–' + q.max) + '</p>';
  }

  var extras = '';
  if (q.extraSources) {
    extras = ' · Also: ' + q.extraSources.map(function(s){
      return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a>';
    }).join(' · ');
  }

  return post({who:'gc', id:'r' + n, cls:'reply', badge:'✓ Checked',
    meta:'#' + esc(q.category) + ' · ' + kindLabel(q), focusable:true, content:
    '<div class="verdict' + (v.good ? ' good' : '') + '">' + v.t + ' <em>' + diffText(q, a) + '</em></div>' +
    // The drawn chart shows first; prepareImages() swaps in the result image once it's rendered.
    '<div class="media resultimg" id="res' + n + '">' + compare + '</div>' +
    (q.crowd != null ? '<p class="small muted crowdnote">' + esc(q.crowdNote) + '</p>' : '') +
    '<div class="why"><p>' + esc(q.why) + '</p></div>' +
    '<p class="src">Source: <a href="' + esc(q.sourceUrl) + '" target="_blank" rel="noopener">' + esc(q.sourceName) + '</a>' + extras + '</p>' +
    '<div class="actions">' +
      '<button class="act" data-action="img" data-n="' + n + '">Share as image</button>' +
      (GapShare.videoSupported() ? '<button class="act" data-action="vid" data-n="' + n + '">Share as video</button>' : '') +
      '<button class="act" data-action="share" data-n="' + n + '">Share text</button>' +
      '<a class="act" href="' + esc(q.sourceUrl) + '" target="_blank" rel="noopener">Open source ↗</a>' +
      '<span class="note" id="note' + n + '" role="status"></span>' +
    '</div>' +
    (API ? '<p class="small muted gcrowd" id="gc' + n + '" role="status"></p>' +
      '<div class="reacts" id="re' + n + '" role="group" aria-label="React to this check">' + REACTS.map(function(r){
        return '<button class="react" data-action="react" data-n="' + n + '" data-kind="' + r.kind + '"><span aria-hidden="true">' + r.icon + '</span> ' + r.label + ' <span class="rc"></span></button>';
      }).join('') + '</div>' : '') +
    '<div class="mediaout" id="mo' + n + '"></div>'
  });
}

// ---- backend: anonymous guesses, live crowd, reactions, requests (only when API is set) ----
var REACTS = [{kind:'surprised', icon:'😮', label:'Surprised'}, {kind:'expected', icon:'🤷', label:'Expected'}, {kind:'doubt', icon:'🤨', label:'Doubt it'}];
var asked = {}; // Ask Gapcheck takes by number, kept only in memory until someone taps "Request this"

function api(path, body){
  return fetch(API + path, body === undefined ? {} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})
    .then(function(res){
      return res.json().catch(function(){ return {}; }).then(function(data){
        if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
        return data;
      });
    });
}

// Remember per device what was already sent, so reloading doesn't count the same person twice.
function sentBefore(key, id){
  try {
    var list = JSON.parse(localStorage.getItem(key) || '[]');
    if (list.indexOf(id) !== -1) return true;
    list.push(id);
    localStorage.setItem(key, JSON.stringify(list.slice(-3000)));
  } catch(e){}
  return false;
}

function crowdLine(q, c){
  if (!c.n) return 'You’re the first Gapcheck player to check this.';
  if (c.avg == null) return c.n.toLocaleString('en-US') + ' Gapcheck player' + (c.n === 1 ? ' has' : 's have') + ' checked this. Their average guess shows from ' + c.minForAverage + '.';
  // Our own players' mean, shown one decimal finer than the slider; it's never presented as survey data.
  return 'Gapcheck players guessed ' + withUnit(c.avg, {unit: q.unit, step: q.step < 1 ? q.step / 10 : 0.1}) + ' on average, from ' + c.n.toLocaleString('en-US') + ' guesses. Players, not a survey.';
}

var guessSent = {}; // question id -> promise, so the crowd count is read after this device's guess is in
function sendGuess(q, value){
  if (!API) return;
  guessSent[q.id] = sentBefore('gapcheck-guessed', q.id) ? Promise.resolve() : api('/guess', {id: q.id, value: value}).catch(function(){});
}

function syncCrowd(n){
  if (!API) return;
  var q = items[n];
  showReactions(n);
  (guessSent[q.id] || Promise.resolve()).then(function(){ return api('/crowd?id=' + encodeURIComponent(q.id)); }).then(function(c){
    var line = document.getElementById('gc' + n);
    if (line) line.textContent = crowdLine(q, c);
    // Server counts already include this device's saved reaction; showReactions adjusts for unsaved changes.
    reactionBase[n] = c.reactions;
    showReactions(n);
  }).catch(function(){}); // the check itself never depends on the backend
}

// Reactions toggle like a like button: tap to react, tap again to undo, tap another to switch.
// The device remembers its saved reaction per question; changes are sent once, a moment after the last tap.
var reactionBase = {};   // thread number -> counts from the server (includes this device's saved reaction)
var reactionNow = {};    // thread number -> this device's current choice (kind or null)
var reactionTimers = {};
function savedReactions(){ try { return JSON.parse(localStorage.getItem('gapcheck-reactions') || '{}'); } catch(e){ return {}; } }
function saveReaction(id, kind){
  try {
    var all = savedReactions();
    if (kind) all[id] = kind; else delete all[id];
    var keys = Object.keys(all);
    if (keys.length > 3000) keys.slice(0, keys.length - 3000).forEach(function(k){ delete all[k]; });
    localStorage.setItem('gapcheck-reactions', JSON.stringify(all));
  } catch(e){}
}

function showReactions(n){
  var q = items[n], saved = savedReactions()[q.id] || null;
  if (!(n in reactionNow)) reactionNow[n] = saved;
  var now = reactionNow[n], base = reactionBase[n] || {};
  REACTS.forEach(function(r){
    var btn = document.querySelector('[data-action="react"][data-n="' + n + '"][data-kind="' + r.kind + '"]');
    if (!btn) return;
    var count = (base[r.kind] || 0) - (saved === r.kind && reactionBase[n] ? 1 : 0) + (now === r.kind ? 1 : 0);
    btn.setAttribute('aria-pressed', String(now === r.kind));
    btn.querySelector('.rc').textContent = count > 0 ? String(count) : '';
  });
}

function reactTo(n, kind){
  var q = items[n];
  if (!(n in reactionNow)) reactionNow[n] = savedReactions()[q.id] || null;
  reactionNow[n] = reactionNow[n] === kind ? null : kind;
  showReactions(n);
  clearTimeout(reactionTimers[n]);
  reactionTimers[n] = setTimeout(function(){
    var saved = savedReactions()[q.id] || null, now = reactionNow[n];
    if (saved === now) return;
    api('/react', {id: q.id, kind: now, previous: saved}).then(function(){
      saveReaction(q.id, now);
      // the server now holds the new reaction, so the base counts move with it
      if (reactionBase[n]) {
        if (saved) reactionBase[n][saved] = Math.max(0, (reactionBase[n][saved] || 0) - 1);
        if (now) reactionBase[n][now] = (reactionBase[n][now] || 0) + 1;
      }
      showReactions(n);
    }, function(){}); // unsaved: the next tap will try again
  }, 1000);
}

function requestTake(k, btn){
  var note = document.getElementById('rq' + k);
  btn.disabled = true;
  api('/request', {text: asked[k]}).then(function(){
    note.textContent = 'Requested. Thanks — we’ll look for a named survey that measures this.';
    btn.remove();
  }, function(err){
    btn.disabled = false;
    note.textContent = 'Couldn’t send the request: ' + err.message;
  });
}

// Everything share.js needs to draw a check, already formatted the way the feed shows it.
function cardFor(n){
  var q = items[n], a = answers[n], v = verdictFor(a.err), place = q.provenance && q.provenance.country;
  return {
    claim: q.claim || null, question: q.question, tag: tagLabel('cat:' + q.category) + (place ? ' · ' + place : ''), unit: q.unit, min: q.min, max: q.max,
    shape: isWaffle(q) ? 'waffle' : isIcons(q) ? 'icons' : 'bar',
    guess: a.guess, actual: q.actual, crowd: q.crowd,
    guessTxt: fmt(a.guess, q.step), actualTxt: fmt(q.actual, q.step), crowdTxt: q.crowd != null ? fmt(q.crowd, q.step) : '',
    verdict: v.t, diff: diffText(q, a), good: v.good,
    source: q.sourceName, kind: kindLabel(q)
  };
}

function checkText(n){
  var q = items[n], a = answers[n];
  return 'Chat, is this real? ' + (q.claim ? '“' + q.claim + '”' : q.question) + ' I guessed ' + withUnit(a.guess, q) + '; the data says ' + withUnit(q.actual, q) + ' (' + q.sourceName + '). Guess first, then see the numbers: ' + checkLink(q.id);
}

function resultAlt(n){
  var q = items[n], a = answers[n], v = verdictFor(a.err);
  return 'Result image. You: ' + withUnit(a.guess, q) + (q.crowd != null ? '. Crowd: ' + withUnit(q.crowd, q) : '') +
    '. Reality: ' + withUnit(q.actual, q) + '. ' + v.t + ' Source: ' + q.sourceName + '.';
}

// On lock: render the result image for the feed, and the full shareable card ahead of time so that
// "Share as image" can open the share sheet inside the tap (Safari refuses if the share follows async work).
var images = {}; // thread number -> {ready: Promise<File>, file: File once ready}
function prepareImages(n){
  var card = cardFor(n), q = items[n];
  GapShare.image(card, true).then(function(blob){
    var box = document.getElementById('res' + n);
    if (!box) return;
    box.innerHTML = '<img src="' + URL.createObjectURL(blob) + '" width="1080" height="' + GapShare.compactHeight(card) + '" alt="' + esc(resultAlt(n)) + '">';
    box.classList.add('isimg');
  }).catch(function(){}); // the drawn chart stays if the canvas can't render
  var entry = images[n] = {file: null};
  entry.ready = GapShare.image(card).then(function(blob){
    entry.file = new File([blob], 'gapcheck-' + q.id + '.png', {type: 'image/png'});
    return entry.file;
  });
}

function downloadFile(file, note){
  var url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(url); }, 10000);
  note.textContent = 'Saved ' + file.name;
}

function shareImage(n){
  var entry = images[n], note = document.getElementById('note' + n);
  if (!entry) return;
  if (!entry.file) {
    note.textContent = 'Preparing image…';
    entry.ready.then(function(){ note.textContent = 'Image ready — tap “Share as image” again.'; },
      function(err){ note.textContent = 'Couldn’t make the image: ' + (err && err.message || err); });
    return;
  }
  if (navigator.canShare && navigator.canShare({files: [entry.file]})) {
    navigator.share({files: [entry.file], text: checkText(n)}).catch(function(err){
      if (err && err.name === 'NotAllowedError') downloadFile(entry.file, note);
    });
  } else {
    downloadFile(entry.file, note);
  }
}

var mediaFiles = {}; // thread number -> {url, file} for recorded videos
function makeMedia(n){
  var btn = document.querySelector('[data-action="vid"][data-n="' + n + '"]'), note = document.getElementById('note' + n);
  if (btn.disabled) return;
  btn.disabled = true;
  var card = cardFor(n);
  GapShare.video(card, function(p){ note.textContent = 'Recording video… ' + Math.round(p * 100) + '% (keep this tab open)'; }).then(function(out){
    // The video's poster is its finished last frame, so the preview isn't a half-drawn first frame.
    return GapShare.frame(card, 1920, GapShare.DURATION).then(function(poster){
      note.textContent = '';
      showMedia(n, out.blob, 'gapcheck-' + items[n].id + '.' + out.ext, poster);
    });
  }, function(err){
    note.textContent = 'Couldn’t make the video: ' + (err && err.message || err);
  }).then(function(){ btn.disabled = false; });
}

function showMedia(n, blob, filename, poster){
  if (mediaFiles[n]) URL.revokeObjectURL(mediaFiles[n].url);
  var url = URL.createObjectURL(blob);
  var file = typeof File === 'function' ? new File([blob], filename, {type: blob.type}) : null;
  mediaFiles[n] = {url: url, file: file};
  var canShare = !!(file && navigator.canShare && navigator.canShare({files: [file]}));
  document.getElementById('mo' + n).innerHTML =
    '<video src="' + url + '"' + (poster ? ' poster="' + poster + '"' : '') + ' controls muted loop playsinline aria-label="Short video of this check: ' + esc(items[n].claim || items[n].question) + '"></video>' +
    '<div class="row">' +
      (canShare ? '<button data-action="sharefile" data-n="' + n + '">Share</button>' : '') +
      '<a class="btnlink" href="' + url + '" download="' + esc(filename) + '">Download</a>' +
    '</div>';
}

function shareFile(n){
  var m = mediaFiles[n];
  if (m && m.file) navigator.share({files: [m.file], text: checkText(n)}).catch(function(){});
}

function scoreLine(avg){
  if (avg <= 5) return "You read the world almost exactly as it is. Rare.";
  if (avg <= 10) return "Better calibrated than most — the feed hasn’t got you yet.";
  if (avg <= 18) return "Decently calibrated, with a few beliefs running ahead of the data.";
  return "The loud minority has been doing your estimating for you. Good news: it’s fixable — you just did.";
}

function shareText(avgTxt, count){
  return 'Chat, is this real? I averaged ' + avgTxt + ' points off reality on Gapcheck — ' + count + ' guesses about marriage, children, fertility and migration vs. the actual survey data. Guess first, then see the numbers: ' + location.origin + location.pathname;
}

// A score card every MILESTONE checks; also records the device best.
function milestoneHtml(){
  var avgTxt = (errSum / checked).toFixed(1);
  var bestLine = '';
  try {
    var prev = localStorage.getItem('gapcheck-best');
    if (prev === null || Number(avgTxt) < Number(prev)) {
      localStorage.setItem('gapcheck-best', avgTxt);
      if (prev !== null) bestLine = '<p class="small muted">New best on this device (was ' + esc(prev) + ').</p>';
    }
  } catch(e){}
  return post({who:'gc', id:'m' + checked, badge:'Your score', focusable:true, content:
    '<div class="eyebrow">Your perception score · ' + checked + ' checked</div>' +
    '<div class="score"><span class="n">' + avgTxt + '</span><span class="muted">points off reality,<br>averaged across ' + checked + ' guesses</span></div>' +
    '<p>' + scoreLine(errSum / checked) + '</p>' + bestLine +
    '<div class="copybox"><strong>Pass it on.</strong> The whole point is that other people’s guesses are off too.' +
      '<p class="small muted" style="margin:8px 0" id="shareTxt' + checked + '">' + esc(shareText(avgTxt, checked)) + '</p>' +
      '<button class="ghost" data-action="copy" data-k="' + checked + '">Copy this</button> <span class="small muted" id="copied' + checked + '" role="status"></span>' +
    '</div>' +
    '<p class="small muted" style="margin-top:12px">Keep scrolling — there’s more.</p>'
  });
}

function updateProgress(){
  tally.hidden = false;
  tally.textContent = checked + ' checked' + (checked ? ' · avg ' + (errSum / checked).toFixed(1) + ' off' : '');
  prog.hidden = false;
  progFill.style.width = ((checked % MILESTONE) / MILESTONE * 100) + '%';
}

// ---- where the next question comes from ----
function featured(){ return PACKS.filter(function(p){ return p.questions; })[0]; }
function generated(){ return PACKS.filter(function(p){ return p.manifest; }); }
function packById(id){ return PACKS.filter(function(p){ return p.id === id; })[0]; }

function nextFeatured(){
  var f = featured();
  if (!f) return null;
  for (var i = 0; i < f.questions.length; i++) if (!seen[f.questions[i].id]) return f.questions[i];
  return null;
}

function loadFile(pack, file){
  if (!pack.cache[file.file]) {
    pack.cache[file.file] = getJSON(pack.dir + file.file).catch(function(err){ delete pack.cache[file.file]; throw err; });
  }
  return pack.cache[file.file];
}

// Pick a country file uniformly (so big countries don't crowd out small ones), then an unseen question in it.
function randomFrom(pack){
  var open = pack.manifest.files.filter(function(f){ return !f.done; });
  if (!open.length) return Promise.resolve(null);
  var file = open[Math.floor(Math.random() * open.length)];
  return loadFile(pack, file).then(function(qs){
    var pool = qs.filter(function(q){ return !seen[q.id]; });
    if (!pool.length) { file.done = true; return randomFrom(pack); }
    return pool[Math.floor(Math.random() * pool.length)];
  });
}

function nextQuestion(){
  if (tab.indexOf('tag:') === 0) return nextFromTag();
  if (tab === 'saved') return nextFromSaved();
  if (tab === 'foryou' || tab === 'featured') {
    var f = nextFeatured();
    if (f || tab === 'featured') return Promise.resolve(f);
    var packs = generated().filter(function(p){ return p.manifest.files.some(function(x){ return !x.done; }); });
    if (!packs.length) return Promise.resolve(null);
    return randomFrom(packs[Math.floor(Math.random() * packs.length)]);
  }
  return randomFrom(packById(tab));
}

function setStatus(html){ document.getElementById('feedEnd').innerHTML = html; }

function loadMore(){
  if (loading || exhausted) return;
  loading = true;
  var gen = feedGen;
  setStatus('<p class="status muted">Loading more checks…</p>');
  var got = [];
  function step(k){
    if (k === 0 || gen !== feedGen) return Promise.resolve();
    return nextQuestion().then(function(q){
      if (!q) { if (gen === feedGen) exhausted = true; return; }
      seen[q.id] = true;
      got.push(q);
      return step(k - 1);
    });
  }
  step(BATCH).then(function(){
    if (gen !== feedGen) { got.forEach(function(q){ delete seen[q.id]; }); return; } // user switched tabs mid-load
    var end = document.getElementById('feedEnd');
    got.forEach(function(q){
      var n = items.length;
      items.push(q);
      end.insertAdjacentHTML('beforebegin', threadHtml(q, n));
    });
    loading = false;
    if (exhausted) setStatus(endHtml()); else setStatus('');
    if (!exhausted && nearBottom()) loadMore();
  }).catch(function(err){
    if (gen !== feedGen) return;
    loading = false;
    setStatus(post({who:'gc', content:
      '<p class="status">Couldn’t load more checks.</p><p class="small muted">' + esc(String(err && err.message || err)) + '</p>' +
      '<div class="row" style="margin-top:4px"><button class="ghost" data-action="retry">Try again</button></div>'}));
  });
}

function endHtml(){
  var other = generated()[0];
  if (tab === 'saved') return post({who:'gc', content: '<p class="status">' +
    (savedIds().length ? 'That’s everything you’ve saved.' : 'Nothing saved yet. Tap <strong>Save</strong> on any check to keep it here.') + '</p>'});
  return post({who:'gc', content:
    '<p class="status">You’ve checked every post in this tab.</p>' +
    (tab === 'featured' && other ? '<div class="row" style="margin-top:4px"><button class="ghost" data-action="tab" data-tab="' + esc(other.id) + '">Keep going: ' + esc(other.title) + '</button></div>' : '')
  });
}

function nearBottom(){
  if (view !== 'feed') return false; // the feed is hidden behind a check page
  var s = document.getElementById('sentinel');
  return s && s.getBoundingClientRect().top < window.innerHeight + 900;
}

function renderTabs(){
  var tabs = [{id:'foryou', title:'For you'}].concat(PACKS.map(function(p){ return {id:p.id, title:p.title}; }));
  var nSaved = savedIds().length;
  tabs.push({id: 'saved', title: 'Saved' + (nSaved ? ' · ' + nSaved : '')});
  if (tab.indexOf('tag:') === 0) tabs.push({id: tab, title: tagLabel(tab.slice(4))}); // the hashtag being viewed
  tabsEl.innerHTML = tabs.map(function(t){
    return '<button class="tab" role="tab" aria-selected="' + (t.id === tab) + '" data-action="tab" data-tab="' + esc(t.id) + '">' + esc(t.title) + '</button>';
  }).join('');
  tabsEl.hidden = false;
  var current = tabsEl.querySelector('[aria-selected="true"]');
  if (current && current.scrollIntoView) current.scrollIntoView({block: 'nearest', inline: 'nearest'});
}

function showTab(id){
  tab = id;
  exhausted = false;
  feedGen++;
  loading = false; // any in-flight load belongs to the previous tab and will discard itself
  renderTabs();
  if (tab === 'saved') savedQueue = savedIds().slice();
  feed.innerHTML = (tab === 'foryou' ? exploreHtml() + composeHtml() + introPost() : tab.indexOf('tag:') === 0 ? tagHeader() :
      tab === 'saved' ? post({who:'gc', id:'taghead', content:'<h2 class="tag-title">Saved</h2><p class="muted" style="margin:0">Checks you saved, newest first. They’re kept on this device only.</p>'}) : '') +
    '<div id="feedEnd"></div><div id="sentinel" aria-hidden="true"></div>';
  window.scrollTo(0, 0);
  loadMore();
}

// ---- actions ----
function lock(n){
  if (answers[n]) return;
  var q = items[n], guess = Number(document.getElementById('slider' + n).value);
  var a = answers[n] = answeredById[q.id] = {guess: guess, err: normErr(guess, q)};
  checked++;
  errSum += a.err;
  sendGuess(q, guess);
  showResult(n);
  if (checked % MILESTONE === 0) document.getElementById('r' + n).insertAdjacentHTML('afterend', milestoneHtml());
  updateProgress();
  syncAnswers();
  var r = document.getElementById('r' + n);
  r.focus({preventScroll: true});
  scrollToEl(r, 'nearest');
}

function isFull(n){ return checkEl.contains(document.getElementById('q' + n)); }

// Lock a thread's slider at the answer and add its result: compact in the feed, the whole breakdown on a check page.
function showResult(n){
  var q = items[n], a = answers[n], full = isFull(n);
  var slider = document.getElementById('slider' + n), btn = document.getElementById('lock' + n), prev = document.getElementById('prev' + n);
  slider.value = a.guess;
  slider.disabled = true;
  document.getElementById('val' + n).textContent = fmt(a.guess, q.step);
  if (prev) prev.innerHTML = figure(q, a.guess, 'you', describe(q, a.guess, 'Your guess'));
  btn.disabled = true;
  btn.textContent = 'Locked in';
  var last = document.getElementById('ask' + n) || document.getElementById('q' + n);
  last.classList.add('has-reply');
  last.insertAdjacentHTML('afterend', full ? revealHtml(q, n) : compactResultHtml(q, n));
  if (full) afterReveal(n);
}
function afterReveal(n){ prepareImages(n); syncCrowd(n); }

// A check answered on its own page (or twice in one feed) shows as answered in every thread still on screen.
function syncAnswers(){
  for (var n = 0; n < items.length; n++) {
    if (answers[n] || !answeredById[items[n].id] || !document.getElementById('lock' + n)) continue;
    answers[n] = answeredById[items[n].id];
    showResult(n);
  }
}

// ---- check pages: every check has its own address (?c=<id>) to open, share and come back to ----
var view = 'feed', feedScroll = 0, checkGen = 0;
function checkUrl(id){ return '?c=' + encodeURIComponent(id); }
function checkLink(id){ return location.origin + location.pathname + checkUrl(id); }
function checkBar(){ return '<div class="checkbar"><a class="back" href="' + esc(location.pathname) + '" data-action="back">← Back to the feed</a></div>'; }

// how: 'push' (opened from the feed), 'replace' (arrived on the link), or null (browser back/forward).
function openCheck(id, how){
  if (how === 'push') history.pushState({c: id, fromFeed: true}, '', checkUrl(id));
  else if (how === 'replace') history.replaceState({c: id}, '', checkUrl(id));
  if (view === 'feed') feedScroll = window.scrollY;
  view = 'check';
  var gen = ++checkGen;
  feed.hidden = true;
  tabsEl.hidden = true;
  checkEl.hidden = false;
  checkEl.innerHTML = checkBar() + '<p class="status muted center">Loading this check…</p>';
  window.scrollTo(0, 0);
  findQuestion(id).then(function(q){
    if (gen !== checkGen) return;
    if (!q) {
      checkEl.innerHTML = checkBar() + post({who:'gc', content:'<p class="status">This check isn’t in Gapcheck anymore.</p>' +
        '<p class="small muted">It may have been replaced when its source published new figures. Every other check is in the feed.</p>'});
      return;
    }
    var n = items.length;
    items.push(q);
    checkEl.innerHTML = checkBar() + threadHtml(q, n, true);
    document.title = (q.claim || q.question) + ' · Gapcheck';
    if (answers[n]) afterReveal(n);
  }, function(err){
    if (gen !== checkGen) return;
    checkEl.innerHTML = checkBar() + post({who:'gc', content:'<p class="status">Couldn’t load this check.</p>' +
      '<p class="small muted">' + esc(String(err && err.message || err)) + '</p>' +
      '<div class="row" style="margin-top:4px"><button class="ghost" data-action="open" data-id="' + esc(id) + '">Try again</button></div>'});
  });
}

function closeCheck(){
  view = 'feed';
  checkGen++;
  checkEl.hidden = true;
  checkEl.innerHTML = '';
  feed.hidden = false;
  tabsEl.hidden = false;
  document.title = 'Gapcheck';
  syncAnswers();
  window.scrollTo(0, feedScroll);
  if (nearBottom()) loadMore();
}

function backToFeed(){
  if (history.state && history.state.fromFeed) { history.back(); return; } // popstate closes the page
  history.replaceState(null, '', location.pathname);
  closeCheck();
}

// Swipe right anywhere on a check page to go back to the feed, as on a post on X. The page follows the finger.
// Left alone: vertical scrolls, drags that start on the slider or a video, and touches at the very left edge,
// where the browser's own back swipe lives (that one fires popstate below).
var swipe = null;
function endSwipe(go){
  swipe = null;
  checkEl.style.transition = '';
  checkEl.style.transform = '';
  if (go) backToFeed();
}
checkEl.addEventListener('touchstart', function(e){
  var t = e.touches[0];
  swipe = e.touches.length === 1 && t.clientX > 24 && !e.target.closest('input, textarea, video') ? {x: t.clientX, y: t.clientY, dx: 0, on: false} : null;
}, {passive: true});
checkEl.addEventListener('touchmove', function(e){
  if (!swipe) return;
  var t = e.touches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  if (!swipe.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { swipe = null; return; } // a scroll, not a swipe
    if (dx < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    swipe.on = true;
    checkEl.style.transition = 'none';
  }
  swipe.dx = dx;
  if (!reduceMotion) checkEl.style.transform = 'translateX(' + Math.max(0, dx) + 'px)';
}, {passive: true});
checkEl.addEventListener('touchend', function(){ if (swipe) endSwipe(swipe.on && swipe.dx > Math.min(110, window.innerWidth * 0.28)); });
checkEl.addEventListener('touchcancel', function(){ if (swipe) endSwipe(false); });

window.addEventListener('popstate', function(){
  var id = new URLSearchParams(location.search).get('c');
  if (id) openCheck(id, null);
  else if (view === 'check') closeCheck();
});

function nextUnchecked(){
  for (var n = 0; n < items.length; n++) {
    var el = document.getElementById('q' + n);
    if (!answers[n] && el) { scrollToEl(el); return; }
  }
  var end = document.getElementById('feedEnd');
  if (end) scrollToEl(end);
}

function selectText(el){
  var r = document.createRange(); r.selectNodeContents(el);
  var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
}

function copyText(text, note, onFail){
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function(){ note.textContent = 'Copied.'; }, onFail);
  } else { onFail(); }
}

function shareCard(n){
  var text = checkText(n);
  var note = document.getElementById('note' + n);
  if (navigator.share) {
    navigator.share({text: text}).catch(function(){});
    return;
  }
  copyText(text, note, function(){
    var r = document.getElementById('r' + n);
    var p = r.querySelector('.sharetxt');
    if (!p) {
      r.querySelector('.actions').insertAdjacentHTML('afterend', '<p class="small muted sharetxt"></p>');
      p = r.querySelector('.sharetxt');
    }
    p.textContent = text;
    selectText(p);
    note.textContent = 'Clipboard blocked — text selected, copy it manually.';
  });
}

function copyScore(k){
  var txt = document.getElementById('shareTxt' + k), note = document.getElementById('copied' + k);
  copyText(txt.textContent, note, function(){
    selectText(txt);
    note.textContent = 'Clipboard blocked — text selected, copy it manually.';
  });
}

function onSlide(e){
  var t = e.target;
  if (t.type !== 'range' || t.getAttribute('data-n') === null) return;
  var n = Number(t.getAttribute('data-n')), q = items[n], v = Number(t.value), prev = document.getElementById('prev' + n);
  document.getElementById('val' + n).textContent = fmt(v, q.step);
  if (prev) prev.innerHTML = figure(q, v, 'you', describe(q, v, 'Your guess'));
}
feed.addEventListener('input', onSlide);
checkEl.addEventListener('input', onSlide);

function onAction(e){
  var t = e.target.closest('[data-action]');
  if (!t) return;
  var action = t.getAttribute('data-action'), n = Number(t.getAttribute('data-n'));
  // Links still open in a new tab with a modifier key or middle click; a plain click stays in the app.
  if (t.tagName === 'A' && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button)) return;
  if (t.tagName === 'A') e.preventDefault();
  // A hashtag or tab on a check page goes back to the feed first.
  if (view === 'check' && (action === 'tag' || action === 'tab')) { history.pushState(null, '', location.pathname); closeCheck(); }
  if (action === 'lock') lock(n);
  else if (action === 'open') openCheck(t.getAttribute('data-id'), view === 'feed' ? 'push' : null);
  else if (action === 'back') backToFeed();
  else if (action === 'start') nextUnchecked();
  else if (action === 'share') shareCard(n);
  else if (action === 'img') shareImage(n);
  else if (action === 'vid') makeMedia(n);
  else if (action === 'sharefile') shareFile(n);
  else if (action === 'copy') copyScore(t.getAttribute('data-k'));
  else if (action === 'tab') showTab(t.getAttribute('data-tab'));
  else if (action === 'tag') showTab('tag:' + t.getAttribute('data-tag'));
  else if (action === 'save') toggleSave(t.getAttribute('data-id'));
  else if (action === 'retry') loadMore();
  else if (action === 'react') reactTo(n, t.getAttribute('data-kind'));
  else if (action === 'request') requestTake(Number(t.getAttribute('data-k')), t);
}
feed.addEventListener('click', onAction);
checkEl.addEventListener('click', onAction);
feed.addEventListener('change', function(e){
  if (e.target.id !== 'placePick' || !EXPLORE) return;
  var v = e.target.value.trim().toLowerCase();
  var c = EXPLORE.countries.filter(function(x){ return x.name.toLowerCase() === v; })[0];
  if (c) showTab('tag:place:' + c.name);
});
feed.addEventListener('submit', function(e){
  if (e.target.id !== 'askForm') return;
  e.preventDefault();
  ask();
});
tabsEl.addEventListener('click', onAction);
window.addEventListener('scroll', function(){ if (nearBottom()) loadMore(); }, {passive: true});

function renderFoot(){
  var cites = generated().map(function(p){ return '<li>' + esc(p.title) + ': ' + esc(p.manifest.citation) + ' Data fetched ' + esc(p.manifest.generated) + '.</li>'; }).join('');
  foot.innerHTML =
    'Gapcheck v0.12 · Every figure links to its primary source; nothing here is estimated or paraphrased from memory. Surveys are snapshots of their time and country — read the source before quoting a number in an argument. “The Feed” is not a real account: its posts paraphrase common online takes, and contain no data.' +
    '<ul class="srclist">' +
    '<li>Pew Research Center — young adults on marriage and parenthood (survey of U.S. adults 18–34 with at least one living parent they have contact with, fielded Oct–Nov 2023; published 2024); 12th-graders on marriage (2025, Monitoring the Future data)</li>' +
    '<li>Nigeria Demographic and Health Survey 2024 (fieldwork Dec 2023 – May 2024) — final report FR395 (NPC/ICF), September 2025</li>' +
    '<li>Ipsos — Perils of Perception (2023), 10,000 adults in 10 countries; immigrant-share actuals from the IOM World Migration Report 2022</li>' +
    '<li>UN DESA — World Population Prospects 2024 (world average fertility, 2.25)</li>' +
    '<li>Afrobarometer — Round 9 Zimbabwe survey (1,200 adults, fieldwork Mar–Apr 2022; MPOI), Dispatch No. 630, April 2023</li>' +
    cites +
    '</ul>';
}

function loadFailed(err){
  prog.hidden = true;
  tally.hidden = true;
  feed.innerHTML = post({who:'gc', content:
    '<div class="eyebrow">Something went wrong</div>' +
    '<h2>The question bank didn’t load.</h2>' +
    '<p>Gapcheck reads its questions from questions.json and data/. If you opened index.html straight from disk, serve the folder over HTTP instead (see the README).</p>' +
    '<p class="small muted">' + esc(String(err && err.message || err)) + '</p>'
  });
}

getJSON('data/packs.json').then(function(list){
  return Promise.all(list.map(function(p){
    if (p.file) return getJSON(p.file).then(function(qs){
      if (!Array.isArray(qs) || qs.length === 0) throw new Error(p.file + ': expected a non-empty array');
      p.questions = qs;
      return p;
    });
    var mpath = p.manifest;
    return getJSON(mpath).then(function(m){
      p.manifest = m;
      p.dir = mpath.slice(0, mpath.lastIndexOf('/') + 1);
      p.cache = {};
      return p;
    });
  }));
}).then(function(packs){
  PACKS = packs;
  // Explore is optional: if its list doesn't load, the feed still works without it.
  return getJSON('data/explore.json').then(function(e){ EXPLORE = e; }, function(){ EXPLORE = null; });
}).then(function(){
  renderFoot();
  showTab('foryou');
  updateProgress();
  // Arrived on a check's link: show that check; the feed is ready behind it.
  var id = new URLSearchParams(location.search).get('c');
  if (id) openCheck(id, 'replace');
}).catch(loadFailed);
