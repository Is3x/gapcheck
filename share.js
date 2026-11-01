'use strict';
// Draws a check as a shareable image (1080×1350) or a short vertical video (1080×1920) on a canvas.
// Everything is drawn from the card the app passes in: no external images, nothing to license.
// Numbers only appear once their visual has finished filling, so no frame shows a figure that isn't the data.
var GapShare = (function(){
  var C = {bg:'#FAFAF7', fg:'#1B2823', muted:'#5C6B64', line:'#DCE1DB', truthText:'#1F6B47', truthSoft:'#E3EFE7', gapText:'#C04A33', gapSoft:'#F6E4DF',
           you:'#C2410C', truth:'#0B8A6B', crowd:'#8A968F', empty:'#E4E9E3', axis:'#9AA39D', gapBand:'#B9B3A8'};
  var DISPLAY = "Fraunces, Georgia, serif", BODY = "'Public Sans', -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
  var W = 1080, PAD = 72, VIDEO_H = 1920, IMAGE_H = 1350, COMPACT_H = 680, DUR = 8.5, FPS = 30;
  // Timeline (seconds): claim (already visible on frame 0, which platforms use as the thumbnail), question,
  // your guess fills, crowd + reality fill, verdict + source. A check without a claim leads with its question instead.
  var T = {claim:[-1, 0], question:[0.9, 1.5], you:[2.4, 3.6], crowd:[3.8, 4.2], truth:[4.2, 5.8], verdict:[6.0, 6.6], foot:[6.6, 7.2]};

  function fontsReady(){
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all(['600 64px Fraunces', '400 34px "Public Sans"', '700 24px "Public Sans"'].map(function(f){ return document.fonts.load(f); }))
      .catch(function(){});
  }
  function ease(t){ return t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(1 - t, 3); }
  function phase(t, span){ return ease((t - span[0]) / (span[1] - span[0])); }
  function spacing(ctx, px){ if ('letterSpacing' in ctx) ctx.letterSpacing = px; }

  function wrap(ctx, text, maxW){
    var words = String(text).split(/\s+/), lines = [], line = '';
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + ' ' + words[i] : words[i];
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = words[i]; }
      else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }
  // Largest font size (stepping down) at which the text fits in maxLines; truncates with … at the minimum.
  function fit(ctx, text, maxW, font, size, min, maxLines){
    for (var s = size; s >= min; s -= 2) {
      ctx.font = font.replace('{s}', s);
      var lines = wrap(ctx, text, maxW);
      if (lines.length <= maxLines) return {lines:lines, size:s};
    }
    ctx.font = font.replace('{s}', min);
    var cut = wrap(ctx, text, maxW).slice(0, maxLines);
    cut[maxLines - 1] = cut[maxLines - 1].replace(/\s*\S*$/, '') + '…';
    return {lines:cut, size:min};
  }

  function roundRect(ctx, x, y, w, h, r){
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  // Measure once per card and canvas height; draw() reuses it for every frame.
  // compact: the result only (no claim or question), used as the image in the feed under the claim it answers.
  function layout(ctx, card, H, compact){
    var tall = H > 1500, inner = W - 2 * PAD, gap = tall ? 56 : 30;
    var L = {card:card, H:H, tall:tall, compact:!!compact};
    var y = PAD;
    L.headY = y; y += 74; L.ruleY = y; y += tall ? 72 : 44;
    if (!compact) {
      L.pillY = y; y += 64;
      if (card.claim) {
        L.claim = fit(ctx, card.claim, inner, '600 {s}px ' + DISPLAY, tall ? 80 : 62, 40, tall ? 5 : 4);
        L.claimY = y; y += L.claim.lines.length * L.claim.size * 1.14 + gap * 0.6;
        L.qFont = '400 {s}px ' + BODY; L.qLead = 1.38;
        L.question = fit(ctx, card.question, inner, L.qFont, tall ? 40 : 32, 24, tall ? 5 : 4);
      } else {
        L.qFont = '600 {s}px ' + DISPLAY; L.qLead = 1.18;
        L.question = fit(ctx, card.question, inner, L.qFont, tall ? 64 : 48, 30, tall ? 7 : 6);
      }
      L.questionY = y; y += L.question.lines.length * L.question.size * L.qLead + gap;
    }

    // Reserve the bottom for verdict + source, give the visual what's left.
    L.foot = fit(ctx, 'Source: ' + card.source + ' · ' + card.kind, inner, '500 {s}px ' + BODY, tall ? 28 : 23, 18, 3);
    var footH = L.foot.lines.length * L.foot.size * 1.4 + (tall ? 64 : 46);
    L.verdictSize = tall ? 56 : 42;
    ctx.font = '600 ' + L.verdictSize + 'px ' + DISPLAY;
    L.verdictLines = wrap(ctx, card.verdict, inner).concat(wrap(ctx, card.diff, inner));
    L.diffFrom = wrap(ctx, card.verdict, inner).length;
    var verdictH = L.verdictLines.length * L.verdictSize * 1.2;
    L.footY = H - PAD - footH;
    L.verdictY = L.footY - verdictH - gap * 0.8;
    if (compact) { L.footY = H; L.verdictY = H - PAD + gap; } // the post's text carries verdict + source
    L.visY = y;
    L.visH = Math.max(160, L.verdictY - gap - y);
    return L;
  }

  // "Nice" tick spacing: roughly 5–10 ticks across the scale, at 1, 2 or 5 × 10^n.
  function tickStep(range){
    var raw = range / 8, mag = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / mag;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
  }
  function dashed(ctx, x, y1, y2, color, width){
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash([width * 2.5, width * 2.5]);
    ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y2); ctx.stroke(); ctx.restore();
  }

  // The gap line: the question's whole scale as a number line (never a cropped window), You and Reality
  // (and the crowd, where measured) as dots, and the band between You and Reality labelled "The gap".
  // Labels carry numbers, so each appears only once its dot has landed.
  function drawGap(ctx, L, t){
    var card = L.card, s = L.compact ? 1.3 : L.tall ? 1.5 : 1.3;
    var x0 = PAD + 24 * s, x1 = W - PAD - 24 * s, w = x1 - x0;
    var X = function(v){ return x0 + (Math.max(card.min, Math.min(card.max, v)) - card.min) / (card.max - card.min) * w; };
    var labelSize = Math.round(36 * s), tickSize = Math.round(22 * s), dotR = 15 * s, bandH = 24 * s, rowGap = labelSize * 1.45;
    var pct = card.unit === '%' ? '%' : '';
    var blockH = labelSize * 2 + rowGap + 70 * s + bandH / 2 + 26 * s + tickSize * (pct ? 1 : 2.7) + (card.crowd != null ? labelSize * 1.5 : 0);
    var top = L.visY + Math.max(0, (L.visH - blockH) / 2);
    var axisY = top + labelSize + rowGap + 70 * s;
    var pYou = phase(t, T.you), pCrowd = phase(t, T.crowd), pTruth = phase(t, T.truth);

    // axis, ticks and scale numbers
    ctx.globalAlpha = 1; ctx.strokeStyle = C.axis; ctx.lineWidth = 2 * s;
    ctx.beginPath(); ctx.moveTo(x0, axisY); ctx.lineTo(x1, axisY); ctx.stroke();
    var step = tickStep(card.max - card.min);
    ctx.font = '500 ' + tickSize + 'px ' + BODY; ctx.fillStyle = C.muted; ctx.textAlign = 'center';
    for (var v = Math.ceil(card.min / step) * step; v <= card.max + 1e-9; v += step) {
      var tx = X(v);
      ctx.beginPath(); ctx.moveTo(tx, axisY - 9 * s); ctx.lineTo(tx, axisY + 9 * s); ctx.stroke();
      ctx.fillText(String(Number(v.toFixed(6))), tx, axisY + 22 * s + tickSize);
    }
    var below = axisY + 22 * s + tickSize;
    if (!pct) { below += tickSize * 1.7; ctx.fillText(card.unit, (x0 + x1) / 2, below); }

    // the gap: grows from your guess towards reality
    if (pTruth > 0 && card.actual !== card.guess) {
      var end = card.guess + (card.actual - card.guess) * pTruth;
      var bx = Math.min(X(card.guess), X(end)), bw = Math.abs(X(end) - X(card.guess));
      ctx.fillStyle = C.gapBand; roundRect(ctx, bx, axisY - bandH / 2, Math.max(bw, bandH), bandH, bandH / 2); ctx.fill();
    }
    var dot = function(val, color, p, r){
      if (p <= 0) return;
      ctx.globalAlpha = p; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(X(val), axisY, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = C.bg; ctx.lineWidth = 3 * s; ctx.stroke(); ctx.globalAlpha = 1;
    };
    if (card.crowd != null) dot(card.crowd, C.crowd, pCrowd, dotR * 0.8);
    dot(card.guess, C.you, pYou, dotR);
    dot(card.actual, C.truth, pTruth, dotR);

    // "The gap", centred over the band when there's room
    if (pTruth >= 1 && card.actual !== card.guess) {
      ctx.font = 'italic 500 ' + Math.round(labelSize * 0.95) + 'px ' + DISPLAY; ctx.fillStyle = C.fg;
      var gw = Math.abs(X(card.actual) - X(card.guess));
      if (gw > ctx.measureText('The gap').width + 20 * s) ctx.fillText('The gap', (X(card.actual) + X(card.guess)) / 2, axisY - bandH / 2 - 14 * s);
    }

    // You / Reality labels with dashed leaders; when they'd overlap, Reality moves up a row.
    ctx.font = '700 ' + labelSize + 'px ' + BODY;
    var labels = [
      {text: 'You ' + card.guessTxt + pct, x: X(card.guess), color: C.gapText, p: pYou, row: 0},
      {text: 'Reality ' + card.actualTxt + pct, x: X(card.actual), color: C.truthText, p: pTruth, row: 0}
    ];
    labels.forEach(function(l){ l.w = ctx.measureText(l.text).width; l.cx = Math.max(PAD + l.w / 2, Math.min(W - PAD - l.w / 2, l.x)); });
    if (Math.abs(labels[0].cx - labels[1].cx) < (labels[0].w + labels[1].w) / 2 + 24 * s) labels[1].row = 1;
    var shown = labels.filter(function(l){ return l.p >= 1; });
    shown.forEach(function(l){ l.y = axisY - 70 * s - l.row * rowGap; dashed(ctx, l.x, l.y + 12 * s, axisY - dotR - 6 * s, C.axis, 2 * s); });
    // Labels go on top of every leader, on a background patch, so a stacked label's line passes behind the other.
    shown.forEach(function(l){
      ctx.fillStyle = C.bg; ctx.fillRect(l.cx - l.w / 2 - 6 * s, l.y - labelSize * 0.85, l.w + 12 * s, labelSize * 1.05);
      ctx.fillStyle = l.color; ctx.fillText(l.text, l.cx, l.y);
    });
    if (card.crowd != null && pCrowd >= 1) {
      ctx.font = '600 ' + Math.round(labelSize * 0.75) + 'px ' + BODY; ctx.fillStyle = C.muted;
      var ct = 'Crowd guess ' + card.crowdTxt + pct, cw = ctx.measureText(ct).width;
      ctx.fillText(ct, Math.max(PAD + cw / 2, Math.min(W - PAD - cw / 2, X(card.crowd))), below + labelSize * 1.3);
    }
    ctx.textAlign = 'left';
  }

  function draw(ctx, L, t){
    var card = L.card, H = L.H, inner = W - 2 * PAD, a, i;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.globalAlpha = 1;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);

    // masthead: name + mantra
    ctx.fillStyle = C.fg; ctx.font = '600 54px ' + DISPLAY; ctx.fillText('Gapcheck', PAD, L.headY + 48);
    ctx.font = '600 23px ' + BODY; spacing(ctx, '3px'); ctx.fillStyle = C.muted; ctx.textAlign = 'right';
    ctx.fillText('CHAT, IS THIS REAL?', W - PAD, L.headY + 44); ctx.textAlign = 'left'; spacing(ctx, '0px');
    ctx.fillStyle = C.fg; ctx.fillRect(PAD, L.ruleY, inner, 3);

    if (!L.compact) {
      // The Feed's claim, or for a check without one, its hashtag and place
      a = phase(t, T.claim); ctx.globalAlpha = a;
      ctx.font = '700 22px ' + BODY; spacing(ctx, '2px');
      var pill = card.claim ? 'THE FEED · VIRAL TAKE · NOT A REAL ACCOUNT' : card.tag.toUpperCase(), pw = ctx.measureText(pill).width + 32;
      ctx.fillStyle = card.claim ? C.gapSoft : C.truthSoft; roundRect(ctx, PAD, L.pillY - 30, pw, 42, 6); ctx.fill();
      ctx.fillStyle = card.claim ? C.gapText : C.truthText; ctx.fillText(pill, PAD + 16, L.pillY); spacing(ctx, '0px');
      if (L.claim) {
        ctx.fillStyle = C.fg; ctx.font = '600 ' + L.claim.size + 'px ' + DISPLAY;
        for (i = 0; i < L.claim.lines.length; i++) ctx.fillText(L.claim.lines[i], PAD, L.claimY + L.claim.size * (0.95 + i * 1.14));
      }

      // Gapcheck's question (the headline, on screen from the first frame, when there's no claim)
      ctx.globalAlpha = L.claim ? phase(t, T.question) : a;
      ctx.fillStyle = C.fg; ctx.font = L.qFont.replace('{s}', L.question.size);
      for (i = 0; i < L.question.lines.length; i++) ctx.fillText(L.question.lines[i], PAD, L.questionY + L.question.size * (1 + i * L.qLead));
      ctx.globalAlpha = 1;
    }

    drawGap(ctx, L, t);

    if (L.compact) return;

    // verdict
    ctx.globalAlpha = phase(t, T.verdict);
    ctx.font = '600 ' + L.verdictSize + 'px ' + DISPLAY;
    for (i = 0; i < L.verdictLines.length; i++) {
      ctx.fillStyle = i < L.diffFrom ? C.fg : (card.good ? C.truthText : C.gapText);
      ctx.fillText(L.verdictLines[i], PAD, L.verdictY + L.verdictSize * (0.95 + i * 1.2));
    }

    // source + sign-off
    ctx.globalAlpha = phase(t, T.foot);
    ctx.fillStyle = C.line; ctx.fillRect(PAD, L.footY, inner, 2);
    ctx.fillStyle = C.muted; ctx.font = '500 ' + L.foot.size + 'px ' + BODY;
    for (i = 0; i < L.foot.lines.length; i++) ctx.fillText(L.foot.lines[i], PAD, L.footY + 22 + L.foot.size * (1 + i * 1.4));
    ctx.fillStyle = C.fg; ctx.font = '600 ' + (L.tall ? 30 : 25) + 'px ' + DISPLAY;
    ctx.fillText('Guess first, then see the numbers.', PAD, H - PAD + 4);
    ctx.globalAlpha = 1;
  }

  function canvasFor(H){
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    return c;
  }

  function compactHeight(){ return COMPACT_H; }

  // Full shareable card (1080×1350), or with compact = true the result-only image (1080×900) shown in the feed.
  function image(card, compact){
    return fontsReady().then(function(){
      var H = compact ? compactHeight(card) : IMAGE_H, c = canvasFor(H), ctx = c.getContext('2d');
      draw(ctx, layout(ctx, card, H, compact), Infinity);
      return new Promise(function(resolve, reject){
        c.toBlob(function(b){ if (b) resolve(b); else reject(new Error('Couldn’t encode the image')); }, 'image/png');
      });
    });
  }

  function videoType(){
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return null;
    var types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (var i = 0; i < types.length; i++) if (MediaRecorder.isTypeSupported(types[i])) return types[i];
    return null;
  }

  // Records in real time (about DUR seconds); the tab has to stay visible or the browser pauses drawing.
  function video(card, onProgress){
    var type = videoType();
    if (!type) return Promise.reject(new Error('This browser can’t record video. Try Chrome, Edge or Safari.'));
    return fontsReady().then(function(){
      var c = canvasFor(VIDEO_H), ctx = c.getContext('2d'), L = layout(ctx, card, VIDEO_H);
      draw(ctx, L, 0);
      var rec = new MediaRecorder(c.captureStream(FPS), {mimeType: type, videoBitsPerSecond: 6000000});
      var chunks = [];
      rec.ondataavailable = function(e){ if (e.data && e.data.size) chunks.push(e.data); };
      return new Promise(function(resolve, reject){
        rec.onstop = function(){
          var mime = type.split(';')[0];
          resolve({blob: new Blob(chunks, {type: mime}), ext: mime === 'video/mp4' ? 'mp4' : 'webm'});
        };
        rec.onerror = function(e){ reject(e.error || new Error('Recording failed')); };
        rec.start(250);
        var t0 = performance.now();
        (function frame(){
          var t = (performance.now() - t0) / 1000;
          draw(ctx, L, Math.min(t, DUR));
          if (onProgress) onProgress(Math.min(1, t / DUR));
          if (t < DUR) requestAnimationFrame(frame);
          else setTimeout(function(){ rec.stop(); }, 200);
        })();
      });
    });
  }

  // For tests and previews: a PNG data URL of one frame (H = 1350 image or 1920 video, t in seconds).
  function frame(card, H, t){
    return fontsReady().then(function(){
      var c = canvasFor(H), ctx = c.getContext('2d');
      draw(ctx, layout(ctx, card, H), t);
      return c.toDataURL('image/png');
    });
  }

  return {image: image, compactHeight: compactHeight, video: video, videoSupported: function(){ return !!videoType(); }, frame: frame, DURATION: DUR};
})();
