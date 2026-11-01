'use strict';
var QUESTIONS = []; // loaded from questions.json

var app = document.getElementById('app');
var prog = document.getElementById('prog');
var progFill = document.getElementById('progFill');
var foot = document.getElementById('foot');
var idx = 0;
var answers = []; // {guess, err}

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

function setProgress(){
  prog.hidden = false;
  progFill.style.width = ((idx) / QUESTIONS.length * 100) + '%';
}

function intro(){
  prog.hidden = true;
  var best = null;
  try { best = localStorage.getItem('gapcheck-best'); } catch(e){}
  app.innerHTML =
    '<div class="eyebrow">A reality check in ' + QUESTIONS.length + ' guesses</div>' +
    '<h2>“Chat, is this real?” — answered with actual numbers.</h2>' +
    '<p>Your feed shows you the loudest 5% and makes them feel like the majority. This shows you the other 95%.</p>' +
    '<p>On marriage, children, fertility and migration, what most people believe about “most people” is measurably wrong — the algorithm amplifies the exception until it feels like the rule.</p>' +
    '<p>So: commit to a guess first. Then see the published figure, your gap, and the source. Every number here traces to a named survey you can open.</p>' +
    (best !== null ? '<p class="small muted">Your best run on this device: ' + esc(best) + ' points off reality on average.</p>' : '') +
    '<div class="row"><button id="start">Start guessing</button></div>';
  document.getElementById('start').addEventListener('click', function(){ idx = 0; answers = []; question(); });
  renderFoot();
}

function question(){
  var q = QUESTIONS[idx];
  setProgress();
  var start = (q.min + q.max) / 2;
  app.innerHTML =
    '<div class="eyebrow">Question ' + (idx+1) + ' of ' + QUESTIONS.length + ' · <span class="tag">' + esc(q.category) + '</span></div>' +
    '<h2>' + esc(q.question) + '</h2>' +
    '<div class="guessbox">' +
      '<div class="bigval"><span id="val">' + fmt(start, q.step) + '</span><small>' + esc(q.unit) + '</small></div>' +
      '<div class="small muted">Drag to your gut answer, then lock it in.</div>' +
      '<input type="range" id="slider" min="' + q.min + '" max="' + q.max + '" step="' + q.step + '" value="' + start + '" aria-label="Your guess">' +
      '<div class="rangeends"><span>' + q.min + '</span><span>' + q.max + '</span></div>' +
      '<button id="lock">Lock in my guess</button>' +
    '</div>';
  var slider = document.getElementById('slider');
  var val = document.getElementById('val');
  slider.addEventListener('input', function(){ val.textContent = fmt(slider.value, q.step); });
  document.getElementById('lock').addEventListener('click', function(){
    reveal(Number(slider.value));
  });
}

function reveal(guess){
  var q = QUESTIONS[idx];
  var err = normErr(guess, q);
  answers.push({guess: guess, err: err});
  var v = verdictFor(err);
  var gp = pct(guess, q), ap = pct(q.actual, q);
  var left = Math.min(gp, ap), width = Math.abs(gp - ap);
  var diff = Math.abs(guess - q.actual);
  var diffTxt = (q.unit === '%') ? fmt(diff, q.step) + ' percentage points' : fmt(diff, q.step) + ' ' + q.unit;
  var crowdMark = (q.crowd != null) ? '<div class="mark crowd" style="left:' + pct(q.crowd, q) + '%"></div>' : '';
  var crowdNote = (q.crowd != null) ? '<p class="small muted" style="margin-top:8px">▪ ' + esc(q.crowdNote) + ' (dotted mark)</p>' : '';
  var extras = '';
  if (q.extraSources) {
    extras = ' · Also: ' + q.extraSources.map(function(s){
      return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a>';
    }).join(' · ');
  }
  app.innerHTML =
    '<div class="eyebrow">Question ' + (idx+1) + ' of ' + QUESTIONS.length + ' · <span class="tag">' + esc(q.category) + '</span></div>' +
    '<h2>' + esc(q.question) + '</h2>' +
    '<div class="guessbox">' +
      '<div class="scale">' +
        '<div class="lane"><span class="lbl you" style="left:' + gp + '%">You: ' + fmt(guess, q.step) + '</span></div>' +
        '<div class="track"><div class="band" style="left:' + left + '%;width:' + width + '%"></div>' +
          crowdMark +
          '<div class="mark you" style="left:' + gp + '%"></div>' +
          '<div class="mark truth" style="left:' + ap + '%"></div>' +
        '</div>' +
        '<div class="lane" style="height:28px"><span class="lbl truth" style="left:' + ap + '%;top:8px">Reality: ' + fmt(q.actual, q.step) + '</span></div>' +
      '</div>' +
      '<div class="verdict' + (v.good ? ' good' : '') + '">' + v.t + ' <em>' + (diff === 0 ? 'Exactly right.' : diffTxt + ' off.') + '</em></div>' +
      crowdNote +
      '<div class="why"><p style="margin:0">' + esc(q.why) + '</p></div>' +
      '<p class="src">Source: <a href="' + esc(q.sourceUrl) + '" target="_blank" rel="noopener">' + esc(q.sourceName) + '</a>' + extras + '</p>' +
      '<div class="row"><button id="next">' + (idx + 1 < QUESTIONS.length ? 'Next question' : 'See my perception score') + '</button></div>' +
    '</div>';
  document.getElementById('next').addEventListener('click', function(){
    idx++;
    if (idx < QUESTIONS.length) question(); else results();
  });
}

function results(){
  progFill.style.width = '100%';
  var total = 0;
  for (var i = 0; i < answers.length; i++) total += answers[i].err;
  var avg = total / answers.length;
  var avgTxt = avg.toFixed(1);
  var v;
  if (avg <= 5) v = "You read the world almost exactly as it is. Rare.";
  else if (avg <= 10) v = "Better calibrated than most — the feed hasn’t got you yet.";
  else if (avg <= 18) v = "Decently calibrated, with a few beliefs running ahead of the data.";
  else v = "The loud minority has been doing your estimating for you. Good news: it’s fixable — you just did.";
  var bestLine = '';
  try {
    var prev = localStorage.getItem('gapcheck-best');
    if (prev === null || Number(avgTxt) < Number(prev)) {
      localStorage.setItem('gapcheck-best', avgTxt);
      if (prev !== null) bestLine = '<p class="small muted">New best on this device (was ' + esc(prev) + ').</p>';
    }
  } catch(e){}
  var rows = '';
  for (var j = 0; j < QUESTIONS.length; j++) {
    var e = answers[j].err;
    rows += '<li><span class="d ' + (e <= 8 ? 'good' : 'bad') + '">' + e.toFixed(1) + ' off</span><span class="q">' + esc(QUESTIONS[j].question) + '</span></li>';
  }
  var share = 'Chat, is this real? I averaged ' + avgTxt + ' points off reality on Gapcheck — ' + QUESTIONS.length + ' guesses about marriage, children, fertility and migration vs. the actual survey data. Guess first, then see the numbers.';
  app.innerHTML =
    '<div class="eyebrow">Your perception score</div>' +
    '<div class="score"><span class="n">' + avgTxt + '</span><span class="muted">points off reality,<br>averaged across ' + QUESTIONS.length + ' guesses</span></div>' +
    '<p>' + v + '</p>' + bestLine +
    '<ul class="recap">' + rows + '</ul>' +
    '<div class="copybox"><strong>Pass it on.</strong> The whole point is that other people’s guesses are off too.' +
      '<p class="small muted" style="margin:8px 0" id="shareTxt">' + esc(share) + '</p>' +
      '<button class="ghost" id="copy">Copy this</button> <span class="small muted" id="copied"></span>' +
    '</div>' +
    '<div class="row"><button id="again" class="ghost">Run it again</button></div>';
  document.getElementById('again').addEventListener('click', intro);
  document.getElementById('copy').addEventListener('click', function(){
    var note = document.getElementById('copied');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(share).then(function(){ note.textContent = 'Copied.'; },
        function(){ selectShare(note); });
    } else { selectShare(note); }
  });
  function selectShare(note){
    var el = document.getElementById('shareTxt');
    var r = document.createRange(); r.selectNodeContents(el);
    var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    note.textContent = 'Clipboard blocked — text selected, copy it manually.';
  }
}

function renderFoot(){
  foot.innerHTML =
    'Gapcheck v0.2 · Every figure links to its primary source; nothing here is estimated or paraphrased from memory. Surveys are snapshots of their time and country — read the source before quoting a number in an argument.' +
    '<ul class="srclist">' +
    '<li>Pew Research Center — young adults on marriage and parenthood (survey of U.S. adults 18–34 with at least one living parent they have contact with, fielded Oct–Nov 2023; published 2024); 12th-graders on marriage (2025, Monitoring the Future data)</li>' +
    '<li>Nigeria Demographic and Health Survey 2024 (fieldwork Dec 2023 – May 2024) — final report FR395 (NPC/ICF), September 2025</li>' +
    '<li>Ipsos — Perils of Perception (2023), 10,000 adults in 10 countries; immigrant-share actuals from the IOM World Migration Report 2022</li>' +
    '<li>UN DESA — World Population Prospects 2024 (world average fertility, 2.25)</li>' +
    '</ul>';
}

function loadFailed(err){
  prog.hidden = true;
  app.innerHTML =
    '<div class="eyebrow">Something went wrong</div>' +
    '<h2>The question bank didn’t load.</h2>' +
    '<p>Gapcheck reads its questions from questions.json. If you opened index.html straight from disk, serve the folder over HTTP instead (see the README).</p>' +
    '<p class="small muted">' + esc(String(err && err.message || err)) + '</p>';
  renderFoot();
}

fetch('questions.json').then(function(res){
  if (!res.ok) throw new Error('questions.json: HTTP ' + res.status);
  return res.json();
}).then(function(data){
  if (!Array.isArray(data) || data.length === 0) throw new Error('questions.json: expected a non-empty array');
  QUESTIONS = data;
  intro();
}).catch(loadFailed);
