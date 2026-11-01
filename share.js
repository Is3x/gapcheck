'use strict';
// Draws a check as a shareable image (1080×1350) or a short vertical video (1080×1920) on a canvas.
// Everything is drawn from the card the app passes in: no external images, nothing to license.
// Numbers only appear once their visual has finished filling, so no frame shows a figure that isn't the data.
var GapShare = (function(){
  var C = {bg:'#FAFAF7', fg:'#1B2823', muted:'#5C6B64', line:'#DCE1DB', truthText:'#1F6B47', gapText:'#C04A33', gapSoft:'#F6E4DF',
           you:'#C2410C', truth:'#0B8A6B', crowd:'#8A968F', empty:'#E4E9E3'};
  var DISPLAY = "Fraunces, Georgia, serif", BODY = "'Public Sans', -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
  var W = 1080, PAD = 72, VIDEO_H = 1920, IMAGE_H = 1350, COMPACT_H = 900, DUR = 8.5, FPS = 30;
  // Timeline (seconds): claim (already visible on frame 0, which platforms use as the thumbnail), question,
  // your guess fills, crowd + reality fill, verdict + source.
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
      L.claim = fit(ctx, card.claim, inner, '600 {s}px ' + DISPLAY, tall ? 80 : 62, 40, tall ? 5 : 4);
      L.claimY = y; y += L.claim.lines.length * L.claim.size * 1.14 + gap * 0.6;
      L.question = fit(ctx, card.question, inner, '400 {s}px ' + BODY, tall ? 40 : 32, 24, tall ? 5 : 4);
      L.questionY = y; y += L.question.lines.length * L.question.size * 1.38 + gap;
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

  function drawWaffle(ctx, x, y, size, value, color, shown){
    var n = Math.round(value), on = Math.round(n * shown), cell = size / 10, r = cell * 0.38;
    for (var i = 0; i < 100; i++) {
      ctx.fillStyle = i < on ? color : C.empty;
      ctx.beginPath(); ctx.arc(x + (i % 10 + 0.5) * cell, y + (Math.floor(i / 10) + 0.5) * cell, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  function person(ctx, x, w, y, h){
    var u = w / 10; // one figure fits in a 10-unit slot: head + rounded body
    ctx.beginPath(); ctx.arc(x + 5 * u, y + 2.6 * u, 2.3 * u, 0, Math.PI * 2); ctx.fill();
    roundRect(ctx, x + 2.1 * u, y + 5.7 * u, 5.8 * u, 7.3 * u, 2.6 * u); ctx.fill();
  }
  function drawIcons(ctx, x, y, w, value, color, shown){
    var slot = w / 10, h = slot * 1.3, v = Math.max(0, Math.min(10, value)) * shown, whole = Math.floor(v);
    var fillW = (whole * 10 + (v > whole ? 2.1 + (v - whole) * 5.8 : 0)) * slot / 10;
    ctx.fillStyle = C.empty;
    for (var i = 0; i < 10; i++) person(ctx, x + i * slot, slot, y, h);
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, fillW, h); ctx.clip();
    ctx.fillStyle = color;
    for (var j = 0; j < 10; j++) person(ctx, x + j * slot, slot, y, h);
    ctx.restore();
    return h;
  }
  function drawBar(ctx, x, y, w, h, frac, color, shown){
    ctx.fillStyle = C.empty; roundRect(ctx, x, y, w, h, h / 2); ctx.fill();
    var fw = Math.max(0, Math.min(1, frac)) * w * shown;
    if (fw > 0) { ctx.save(); roundRect(ctx, x, y, w, h, h / 2); ctx.clip(); ctx.fillStyle = color; ctx.fillRect(x, y, fw, h); ctx.restore(); }
  }
  function label(ctx, x, y, text, color, size){
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x + size * 0.45, y - size * 0.36, size * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.font = '700 ' + size + 'px ' + BODY; spacing(ctx, '2px'); ctx.fillStyle = C.muted;
    ctx.fillText(text.toUpperCase(), x + size * 1.3, y); spacing(ctx, '0px');
  }
  function number(ctx, x, y, text, unit, size, alpha, align){
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha;
    ctx.font = '600 ' + size + 'px ' + DISPLAY; ctx.fillStyle = C.fg;
    var w = ctx.measureText(text).width, uw = 0;
    if (unit) { ctx.font = '500 ' + Math.round(size * 0.36) + 'px ' + BODY; uw = ctx.measureText(unit).width + 6; }
    var x0 = align === 'right' ? x - w - uw : x;
    ctx.font = '600 ' + size + 'px ' + DISPLAY; ctx.fillText(text, x0, y);
    if (unit) { ctx.font = '500 ' + Math.round(size * 0.36) + 'px ' + BODY; ctx.fillStyle = C.muted; ctx.fillText(unit, x0 + w + 6, y); }
    ctx.globalAlpha = 1;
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
      // The Feed's claim
      a = phase(t, T.claim); ctx.globalAlpha = a;
      ctx.font = '700 22px ' + BODY; spacing(ctx, '2px');
      var pill = 'THE FEED · VIRAL TAKE · NOT A REAL ACCOUNT', pw = ctx.measureText(pill).width + 32;
      ctx.fillStyle = C.gapSoft; roundRect(ctx, PAD, L.pillY - 30, pw, 42, 6); ctx.fill();
      ctx.fillStyle = C.gapText; ctx.fillText(pill, PAD + 16, L.pillY); spacing(ctx, '0px');
      ctx.fillStyle = C.fg; ctx.font = '600 ' + L.claim.size + 'px ' + DISPLAY;
      for (i = 0; i < L.claim.lines.length; i++) ctx.fillText(L.claim.lines[i], PAD, L.claimY + L.claim.size * (0.95 + i * 1.14));

      // Gapcheck's question
      ctx.globalAlpha = phase(t, T.question);
      ctx.fillStyle = C.fg; ctx.font = '400 ' + L.question.size + 'px ' + BODY;
      for (i = 0; i < L.question.lines.length; i++) ctx.fillText(L.question.lines[i], PAD, L.questionY + L.question.size * (1 + i * 1.38));
      ctx.globalAlpha = 1;
    }

    // You / Crowd / Reality
    var series = [{name:'You', v:card.guess, txt:card.guessTxt, color:C.you, p:phase(t, T.you)}];
    if (card.crowd != null) series.push({name:'Crowd', v:card.crowd, txt:card.crowdTxt, color:C.crowd, p:phase(t, T.crowd)});
    series.push({name:'Reality', v:card.actual, txt:card.actualTxt, color:C.truth, p:phase(t, T.truth)});
    var labelSize = L.compact ? 38 : L.tall ? 26 : 22;
    if (card.shape === 'waffle') {
      var n = series.length, colGap = 40, numSize = L.compact ? 104 : L.tall ? 76 : 60;
      var size = Math.min((inner - (n - 1) * colGap) / n, L.visH - labelSize - 30 - numSize - 24, L.compact ? 360 : L.tall ? 300 : 270);
      var total = n * size + (n - 1) * colGap, x0 = PAD + (inner - total) / 2;
      var top = L.visY + Math.max(0, (L.visH - (labelSize + 22 + size + numSize + 14)) / 2); // centre the block in its space
      var gy = top + labelSize + 22;
      series.forEach(function(s, k){
        var x = x0 + k * (size + colGap);
        if (s.p > 0 || k === 0) label(ctx, x, top + labelSize, s.name, s.color, labelSize);
        drawWaffle(ctx, x, gy, size, s.v, s.color, s.p);
        number(ctx, x, gy + size + numSize + 10, s.txt, card.unit, numSize, s.p >= 1 ? 1 : 0, 'left');
      });
    } else {
      var rows = series.length, numW = L.compact ? 170 : L.tall ? 190 : 170, lblW = L.compact ? 250 : L.tall ? 230 : 200;
      var trackW = inner - lblW - numW - 24, rowH = Math.min(L.visH / rows, L.compact ? 200 : L.tall ? 170 : 130);
      var rtop = L.visY + Math.max(0, (L.visH - rows * rowH - 40) / 2);
      series.forEach(function(s, k){
        var cy = rtop + k * rowH + rowH / 2;
        label(ctx, PAD, cy + labelSize * 0.35, s.name, s.color, labelSize);
        if (card.shape === 'icons') {
          var ih = trackW / 10 * 1.3;
          drawIcons(ctx, PAD + lblW, cy - ih / 2, trackW, s.v, s.color, s.p);
        } else {
          drawBar(ctx, PAD + lblW, cy - 14, trackW, 28, (s.v - card.min) / (card.max - card.min), s.color, s.p);
        }
        number(ctx, W - PAD, cy + (L.compact ? 32 : L.tall ? 24 : 20), s.txt, '', L.compact ? 88 : L.tall ? 64 : 52, s.p >= 1 ? 1 : 0, 'right');
      });
      ctx.font = '500 ' + (L.compact ? 32 : L.tall ? 26 : 22) + 'px ' + BODY; ctx.fillStyle = C.muted;
      ctx.fillText(card.unit + (card.shape === 'bar' ? ' · scale ' + card.min + '–' + card.max : ''), PAD + lblW, rtop + rows * rowH + (L.tall ? 10 : 4));
    }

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

  // Rows of figures or bars need less height than dot grids.
  function compactHeight(card){ return card.shape === 'waffle' ? COMPACT_H : 640; }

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
