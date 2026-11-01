'use strict';
var QUESTIONS = [
  {
    cat:"Marriage", unit:"%", min:0, max:100, step:1, actual:69,
    q:"Out of 100 never-married Americans aged 18–34, how many say they want to get married someday?",
    why:"The “nobody wants marriage anymore” narrative runs far ahead of what young people report. Only 8% say they don’t want to marry; the rest are unsure. Men and women answer this one about equally.",
    src:"Pew Research Center, 2024", url:"https://www.pewresearch.org/short-reads/2024/02/15/among-young-adults-without-children-men-are-more-likely-than-women-to-say-they-want-to-be-parents-someday/"
  },
  {
    cat:"Marriage", unit:"%", min:0, max:100, step:1, actual:8,
    q:"And how many of those same never-married young Americans say they do NOT want to get married — ever?",
    why:"Eight in a hundred. The viral “I’m never marrying” take is loud online, but as a settled position it describes a small minority. 23% say they’re not sure, which is a different thing.",
    src:"Pew Research Center, 2024", url:"https://www.pewresearch.org/short-reads/2024/02/15/among-young-adults-without-children-men-are-more-likely-than-women-to-say-they-want-to-be-parents-someday/"
  },
  {
    cat:"Children", unit:"%", min:0, max:100, step:1, actual:51,
    q:"Out of 100 American young adults (18–34) who don’t have children, how many say they want children someday?",
    why:"A real shift is here: a slim majority still want kids, 30% are unsure, and 18% say no. Softer than marriage — but “want someday” still beats “don’t want” by almost three to one.",
    src:"Pew Research Center, 2024", url:"https://www.pewresearch.org/short-reads/2024/02/15/among-young-adults-without-children-men-are-more-likely-than-women-to-say-they-want-to-be-parents-someday/"
  },
  {
    cat:"Children", unit:"%", min:0, max:100, step:1, actual:45,
    q:"Among young American women (18–34) without children, how many say they want to be mothers someday?",
    why:"45% of young women say yes, against 57% of young men — a 12-point gender gap, and the clearest data point behind the online discourse. Note what it isn’t: most of the rest are unsure, not opposed.",
    src:"Pew Research Center, 2024", url:"https://www.pewresearch.org/short-reads/2024/02/15/among-young-adults-without-children-men-are-more-likely-than-women-to-say-they-want-to-be-parents-someday/"
  },
  {
    cat:"Nigeria", unit:"children per woman", min:0, max:10, step:0.1, actual:4.8,
    q:"How many children does the average Nigerian woman have over her lifetime (total fertility rate)?",
    why:"4.8 — down from 5.3 in 2018 and about 6 in 1990, yet still among the highest in the world. Both popular stories are wrong: Nigerians are not “done with children”, and the “seven kids each” stereotype is a generation out of date.",
    src:"Nigeria DHS 2023–24 (NPC / The DHS Program)", url:"https://dhsprogram.com/"
  },
  {
    cat:"Nigeria", unit:"children per woman", min:0, max:10, step:0.1, actual:7.5,
    q:"Yobe has Nigeria’s highest fertility rate. How many children per woman?",
    why:"7.5 in Yobe against 2.9 in Rivers and 3.2 in Abuja — the spread inside Nigeria alone is wider than the gap between most continents. Any single national story about “what Nigerians do” hides more than it shows.",
    src:"Nigeria DHS 2023–24 (NPC / The DHS Program)", url:"https://dhsprogram.com/"
  },
  {
    cat:"Perception", unit:"%", min:0, max:100, step:1, actual:12, crowd:24, crowdNote:"Average guess across the 10 countries surveyed: 24%",
    q:"Across 10 major countries surveyed, what share of the population are actually immigrants (born abroad)?",
    why:"Reality: 12%. The public’s average guess: 24% — double. This is the pattern this whole app exists for: on emotionally charged topics, perception reliably overshoots the data, everywhere.",
    src:"Ipsos, Perils of Perception, 2023", url:"https://www.ipsos.com/en/perils/perils-perception-prejudice-and-conspiracy-theories"
  },
  {
    cat:"Wealth", unit:"%", min:0, max:100, step:1, actual:13, crowd:38, crowdNote:"Average guess across the 10 countries surveyed: 38%",
    q:"What share of total household wealth is held by the richest 1% (10-country figure, World Inequality Database)?",
    why:"Inequality is real — and still overestimated by nearly three times. People guessed 38%; the data says 13%. Strong feelings and accurate numbers are different instruments.",
    src:"Ipsos / World Inequality Database, 2023", url:"https://www.ipsos.com/en/perils/perils-perception-prejudice-and-conspiracy-theories"
  },
  {
    cat:"Marriage", unit:"%", min:0, max:100, step:1, actual:61,
    q:"Out of 100 American 12th-grade girls, how many say they want to get married someday?",
    why:"61% — and this is where the real change lives: in 1993 it was 83%, and today’s boys (74%) now out-want the girls. A genuine 22-point generational shift, which is still a majority saying yes.",
    src:"Pew Research Center / Monitoring the Future, 2025", url:"https://www.pewresearch.org/short-reads/2025/11/14/12th-grade-girls-are-less-likely-than-boys-to-say-they-want-to-get-married-someday/"
  },
  {
    cat:"Marriage", unit:"%", min:0, max:100, step:1, actual:73,
    q:"How many never-married US young adults say they feel little or no pressure from their parents to get married?",
    why:"73% feel essentially no parental pressure. The image of a generation fleeing forced expectations is mostly backwards: for most, the choice is genuinely their own — which makes the choices they do report more meaningful, not less.",
    src:"Pew Research Center, 2024", url:"https://www.pewresearch.org/short-reads/2024/02/15/among-young-adults-without-children-men-are-more-likely-than-women-to-say-they-want-to-be-parents-someday/"
  }
];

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
    '<p>On marriage, children, wealth and migration, what most people believe about “most people” is measurably wrong — the algorithm amplifies the exception until it feels like the rule.</p>' +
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
    '<div class="eyebrow">Question ' + (idx+1) + ' of ' + QUESTIONS.length + ' · <span class="tag">' + esc(q.cat) + '</span></div>' +
    '<h2>' + esc(q.q) + '</h2>' +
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
  app.innerHTML =
    '<div class="eyebrow">Question ' + (idx+1) + ' of ' + QUESTIONS.length + ' · <span class="tag">' + esc(q.cat) + '</span></div>' +
    '<h2>' + esc(q.q) + '</h2>' +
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
      '<p class="src">Source: <a href="' + q.url + '" target="_blank" rel="noopener">' + esc(q.src) + '</a></p>' +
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
    rows += '<li><span class="d ' + (e <= 8 ? 'good' : 'bad') + '">' + e.toFixed(1) + ' off</span><span class="q">' + esc(QUESTIONS[j].q) + '</span></li>';
  }
  var share = 'Chat, is this real? I averaged ' + avgTxt + ' points off reality on Gapcheck — ' + QUESTIONS.length + ' guesses about marriage, children, wealth and migration vs. the actual survey data. Guess first, then see the numbers.';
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
    'Gapcheck v0.1 · Every figure links to its primary source; nothing here is estimated or paraphrased from memory. Surveys are snapshots of their time and country — read the source before quoting a number in an argument.' +
    '<ul class="srclist">' +
    '<li>Pew Research Center — young adults on marriage and parenthood (2024); 12th-graders on marriage (2025, Monitoring the Future data)</li>' +
    '<li>Nigeria Demographic and Health Survey 2023–24 — National Population Commission / The DHS Program</li>' +
    '<li>Ipsos — Perils of Perception (2023), with wealth figures from the World Inequality Database</li>' +
    '</ul>';
}

intro();
