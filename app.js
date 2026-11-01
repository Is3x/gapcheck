'use strict';
var QUESTIONS = []; // loaded from questions.json

var feed = document.getElementById('feed');
var prog = document.getElementById('prog');
var progFill = document.getElementById('progFill');
var tally = document.getElementById('tally');
var foot = document.getElementById('foot');
var answers = []; // by question index: {guess, err}
var scored = null; // {avgTxt, bestLine} once every question in the run is answered
var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

function fmt(v, step){ return step < 1 ? Number(v).toFixed(1) : String(Math.round(v)); }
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
function withUnit(v, q){ return fmt(v, q.step) + (q.unit === '%' ? '%' : ' ' + q.unit); }
function answeredCount(){
  var n = 0;
  for (var i = 0; i < QUESTIONS.length; i++) if (answers[i]) n++;
  return n;
}
function scrollToEl(el){ el.scrollIntoView({behavior: reduceMotion ? 'auto' : 'smooth', block: 'start'}); }

// ---- generated visuals: "out of 100" dot grid, a row of 10 figures, or a plain bar ----
function isWaffle(q){ return q.min === 0 && q.max === 100 && q.step >= 1; }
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

function bar(value, q, cls, label){
  return '<svg class="bar" viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '"><title>' + esc(label) + '</title>' +
    '<rect class="track" x="0" y="0" width="100" height="8" rx="4"/><rect class="' + cls + '" x="0" y="0" width="' + pct(value, q) + '" height="8" rx="4"/></svg>';
}

function figure(q, value, cls, label, animate){
  if (isWaffle(q)) return waffle(value, cls, label, animate);
  if (isIcons(q)) return iconRow(value, cls, label, animate);
  return bar(value, q, cls, label);
}

// ---- posts ----
var FEED_AVATAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8c2.7-2 5.3-2 8 0s5.3 2 8 0M4 12c2.7-2 5.3-2 8 0s5.3 2 8 0M4 16c2.7-2 5.3-2 8 0s5.3 2 8 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

function post(o){
  var head = o.who === 'feed'
    ? '<span class="name">The Feed</span><span class="badge take">Viral take</span><span class="meta">· not a real account</span>'
    : '<span class="name">Gapcheck</span>' + (o.badge ? '<span class="badge check">' + o.badge + '</span>' : '') + (o.meta ? '<span class="meta">· ' + o.meta + '</span>' : '');
  return '<article class="post' + (o.cls ? ' ' + o.cls : '') + '"' + (o.id ? ' id="' + o.id + '"' : '') + (o.focusable ? ' tabindex="-1"' : '') + '>' +
    '<div class="rail"><div class="avatar ' + (o.who === 'feed' ? 'feed">' + FEED_AVATAR : 'gc">G') + '</div></div>' +
    '<div class="body">' + (o.pinned ? '<div class="pinned">Pinned</div>' : '') + '<div class="head">' + head + '</div>' + o.content + '</div>' +
  '</article>';
}

function introPost(){
  var best = null;
  try { best = localStorage.getItem('gapcheck-best'); } catch(e){}
  return post({who:'gc', pinned:true, id:'intro', content:
    '<div class="eyebrow">A reality check in ' + QUESTIONS.length + ' guesses</div>' +
    '<h2>“Chat, is this real?” — answered with actual numbers.</h2>' +
    '<p>Your feed shows you the loudest 5% and makes them feel like the majority. This shows you the other 95%.</p>' +
    '<p>On marriage, children, fertility and migration, what most people believe about “most people” is measurably wrong — the algorithm amplifies the exception until it feels like the rule.</p>' +
    '<p>So: commit to a guess first. Then see the published figure, your gap, and the source. Every number here traces to a named survey you can open.</p>' +
    (best !== null ? '<p class="small muted">Your best run on this device: ' + esc(best) + ' points off reality on average.</p>' : '') +
    '<div class="row"><button data-action="start">Start guessing</button></div>'
  });
}

function threadHtml(q, i){
  var start = (q.min + q.max) / 2;
  var claim = post({who:'feed', id:'q' + i, cls:'has-reply', content:
    '<p class="claim">' + esc(q.claim) + '</p><p class="hashtag">#' + esc(q.category) + '</p>'
  });
  var ask = post({who:'gc', id:'ask' + i, cls:'reply', meta:'replying to The Feed', content:
    '<p class="ask">' + esc(q.question) + '</p>' +
    '<div class="media">' +
      '<div class="gtop' + (isWaffle(q) ? '' : ' wide') + '">' +
        '<div class="bigval"><span id="val' + i + '">' + fmt(start, q.step) + '</span><small>' + esc(q.unit) + '</small></div>' +
        '<div class="preview" id="prev' + i + '">' + figure(q, start, 'you', describe(q, start, 'Your guess')) + '</div>' +
      '</div>' +
      '<div class="small muted">Drag to your gut answer, then lock it in.</div>' +
      '<input type="range" id="slider' + i + '" data-i="' + i + '" min="' + q.min + '" max="' + q.max + '" step="' + q.step + '" value="' + start + '" aria-label="Your guess">' +
      '<div class="rangeends"><span>' + q.min + '</span><span>' + q.max + '</span></div>' +
      '<button id="lock' + i + '" data-action="lock" data-i="' + i + '">Lock in my guess</button>' +
    '</div>'
  });
  return claim + ask;
}

function revealHtml(q, i){
  var a = answers[i];
  var v = verdictFor(a.err);
  var diff = Math.abs(a.guess - q.actual);
  var diffTxt = (q.unit === '%') ? fmt(diff, q.step) + ' percentage points' : fmt(diff, q.step) + ' ' + q.unit;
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
    }).join('') + '</div><p class="small muted unitcap">' + esc(q.unit) + '</p>';
  }

  var extras = '';
  if (q.extraSources) {
    extras = ' · Also: ' + q.extraSources.map(function(s){
      return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a>';
    }).join(' · ');
  }

  return post({who:'gc', id:'r' + i, cls:'reply', badge:'✓ Checked', meta:'#' + esc(q.category), focusable:true, content:
    '<div class="verdict' + (v.good ? ' good' : '') + '">' + v.t + ' <em>' + (diff === 0 ? 'Exactly right.' : diffTxt + ' off.') + '</em></div>' +
    '<div class="media">' + compare + '</div>' +
    (q.crowd != null ? '<p class="small muted crowdnote">' + esc(q.crowdNote) + '</p>' : '') +
    '<div class="why"><p>' + esc(q.why) + '</p></div>' +
    '<p class="src">Source: <a href="' + esc(q.sourceUrl) + '" target="_blank" rel="noopener">' + esc(q.sourceName) + '</a>' + extras + '</p>' +
    '<div class="actions">' +
      '<button class="act" data-action="share" data-i="' + i + '">Share this check</button>' +
      '<a class="act" href="' + esc(q.sourceUrl) + '" target="_blank" rel="noopener">Open source ↗</a>' +
      '<span class="note" id="note' + i + '" role="status"></span>' +
    '</div>'
  });
}

function resultsPost(){
  var n = QUESTIONS.length, done = answeredCount();
  if (done < n) {
    return post({who:'gc', id:'results', badge:'Your score', content:
      '<p class="muted" style="margin-top:6px">Check all ' + n + ' posts to get your perception score. <strong>' + (n - done) + ' to go.</strong></p>' +
      (done > 0 ? '<div class="row" style="margin-top:4px"><button class="ghost" data-action="start">Next unchecked post</button></div>' : '')
    });
  }
  if (!scored) scored = scoreRun();
  var total = 0;
  for (var i = 0; i < n; i++) total += answers[i].err;
  var avg = total / n;
  var v;
  if (avg <= 5) v = "You read the world almost exactly as it is. Rare.";
  else if (avg <= 10) v = "Better calibrated than most — the feed hasn’t got you yet.";
  else if (avg <= 18) v = "Decently calibrated, with a few beliefs running ahead of the data.";
  else v = "The loud minority has been doing your estimating for you. Good news: it’s fixable — you just did.";
  var rows = '';
  for (var j = 0; j < n; j++) {
    var e = answers[j].err;
    rows += '<li><span class="d ' + (e <= 8 ? 'good' : 'bad') + '">' + e.toFixed(1) + ' off</span><span class="q">' + esc(QUESTIONS[j].question) + '</span></li>';
  }
  return post({who:'gc', id:'results', badge:'Your score', focusable:true, content:
    '<div class="eyebrow">Your perception score</div>' +
    '<div class="score"><span class="n">' + scored.avgTxt + '</span><span class="muted">points off reality,<br>averaged across ' + n + ' guesses</span></div>' +
    '<p>' + v + '</p>' + scored.bestLine +
    '<ul class="recap">' + rows + '</ul>' +
    '<div class="copybox"><strong>Pass it on.</strong> The whole point is that other people’s guesses are off too.' +
      '<p class="small muted" style="margin:8px 0" id="shareTxt">' + esc(shareText()) + '</p>' +
      '<button class="ghost" data-action="copy">Copy this</button> <span class="small muted" id="copied" role="status"></span>' +
    '</div>' +
    '<div class="row"><button class="ghost" data-action="again">Run it again</button></div>'
  });
}

function scoreRun(){
  var total = 0;
  for (var i = 0; i < QUESTIONS.length; i++) total += answers[i].err;
  var avgTxt = (total / QUESTIONS.length).toFixed(1);
  var bestLine = '';
  try {
    var prev = localStorage.getItem('gapcheck-best');
    if (prev === null || Number(avgTxt) < Number(prev)) {
      localStorage.setItem('gapcheck-best', avgTxt);
      if (prev !== null) bestLine = '<p class="small muted">New best on this device (was ' + esc(prev) + ').</p>';
    }
  } catch(e){}
  return {avgTxt: avgTxt, bestLine: bestLine};
}

function shareText(){
  return 'Chat, is this real? I averaged ' + scored.avgTxt + ' points off reality on Gapcheck — ' + QUESTIONS.length + ' guesses about marriage, children, fertility and migration vs. the actual survey data. Guess first, then see the numbers.';
}

function updateProgress(){
  var n = QUESTIONS.length, done = answeredCount();
  tally.hidden = false;
  tally.textContent = done + '/' + n + ' checked';
  prog.hidden = false;
  progFill.style.width = (done / n * 100) + '%';
}

function render(){
  feed.innerHTML = introPost() + QUESTIONS.map(threadHtml).join('') + '<div id="resultsWrap">' + resultsPost() + '</div>';
  updateProgress();
  renderFoot();
}

// ---- actions ----
function lock(i){
  if (answers[i]) return;
  var q = QUESTIONS[i];
  var slider = document.getElementById('slider' + i);
  var guess = Number(slider.value);
  answers[i] = {guess: guess, err: normErr(guess, q)};
  slider.disabled = true;
  var btn = document.getElementById('lock' + i);
  btn.disabled = true;
  btn.textContent = 'Locked in';
  var ask = document.getElementById('ask' + i);
  ask.classList.add('has-reply');
  ask.insertAdjacentHTML('afterend', revealHtml(q, i));
  updateProgress();
  document.getElementById('resultsWrap').innerHTML = resultsPost();
  var r = document.getElementById('r' + i);
  r.focus({preventScroll: true});
  scrollToEl(r);
}

function nextUnchecked(){
  for (var i = 0; i < QUESTIONS.length; i++) {
    if (!answers[i]) { scrollToEl(document.getElementById('q' + i)); return; }
  }
  scrollToEl(document.getElementById('results'));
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

function shareCard(i){
  var q = QUESTIONS[i], a = answers[i];
  var text = 'Chat, is this real? “' + q.claim + '” I guessed ' + withUnit(a.guess, q) + '; the data says ' + withUnit(q.actual, q) + ' (' + q.sourceName + '). Guess first, then see the numbers — Gapcheck.';
  var note = document.getElementById('note' + i);
  if (navigator.share) {
    navigator.share({text: text}).catch(function(){});
    return;
  }
  copyText(text, note, function(){
    var r = document.getElementById('r' + i);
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

function copyScore(){
  var note = document.getElementById('copied');
  copyText(shareText(), note, function(){
    selectText(document.getElementById('shareTxt'));
    note.textContent = 'Clipboard blocked — text selected, copy it manually.';
  });
}

function again(){
  answers = [];
  scored = null;
  render();
  window.scrollTo(0, 0);
}

feed.addEventListener('input', function(e){
  var t = e.target;
  if (t.type !== 'range' || t.getAttribute('data-i') === null) return;
  var i = Number(t.getAttribute('data-i')), q = QUESTIONS[i], v = Number(t.value);
  document.getElementById('val' + i).textContent = fmt(v, q.step);
  document.getElementById('prev' + i).innerHTML = figure(q, v, 'you', describe(q, v, 'Your guess'));
});

feed.addEventListener('click', function(e){
  var t = e.target.closest('[data-action]');
  if (!t) return;
  var action = t.getAttribute('data-action'), i = Number(t.getAttribute('data-i'));
  if (action === 'lock') lock(i);
  else if (action === 'start') nextUnchecked();
  else if (action === 'share') shareCard(i);
  else if (action === 'copy') copyScore();
  else if (action === 'again') again();
});

function renderFoot(){
  foot.innerHTML =
    'Gapcheck v0.3 · Every figure links to its primary source; nothing here is estimated or paraphrased from memory. Surveys are snapshots of their time and country — read the source before quoting a number in an argument. “The Feed” is not a real account: its posts paraphrase common online takes, and contain no data.' +
    '<ul class="srclist">' +
    '<li>Pew Research Center — young adults on marriage and parenthood (survey of U.S. adults 18–34 with at least one living parent they have contact with, fielded Oct–Nov 2023; published 2024); 12th-graders on marriage (2025, Monitoring the Future data)</li>' +
    '<li>Nigeria Demographic and Health Survey 2024 (fieldwork Dec 2023 – May 2024) — final report FR395 (NPC/ICF), September 2025</li>' +
    '<li>Ipsos — Perils of Perception (2023), 10,000 adults in 10 countries; immigrant-share actuals from the IOM World Migration Report 2022</li>' +
    '<li>UN DESA — World Population Prospects 2024 (world average fertility, 2.25)</li>' +
    '</ul>';
}

function loadFailed(err){
  prog.hidden = true;
  tally.hidden = true;
  feed.innerHTML = post({who:'gc', content:
    '<div class="eyebrow">Something went wrong</div>' +
    '<h2>The question bank didn’t load.</h2>' +
    '<p>Gapcheck reads its questions from questions.json. If you opened index.html straight from disk, serve the folder over HTTP instead (see the README).</p>' +
    '<p class="small muted">' + esc(String(err && err.message || err)) + '</p>'
  });
  renderFoot();
}

fetch('questions.json').then(function(res){
  if (!res.ok) throw new Error('questions.json: HTTP ' + res.status);
  return res.json();
}).then(function(data){
  if (!Array.isArray(data) || data.length === 0) throw new Error('questions.json: expected a non-empty array');
  QUESTIONS = data;
  render();
}).catch(loadFailed);
