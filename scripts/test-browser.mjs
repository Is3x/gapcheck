#!/usr/bin/env node
// End-to-end test in headless Chrome over the DevTools protocol (no dependencies): serves the site,
// plays through the feed, checks images, video, tabs, score cards and the load-failure screen.
// Exit codes: 0 pass, 1 a check failed, 2 couldn't run (no Chrome found, or Chrome didn't start).
// Usage: node scripts/test-browser.mjs [--shots <dir>] [--base <url>]    (CHROME_PATH overrides the browser)
//   --base http://127.0.0.1:8788/  tests an already-running site instead (e.g. `npm run dev:api` or production);
//   when that page declares a backend, the live crowd, reactions and "Request this" are tested too.
//   --no-writes  never send backend writes (use with production).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shotsArg = process.argv.indexOf('--shots');
const SHOTS = shotsArg > -1 ? process.argv[shotsArg + 1] : null;
const baseArg = process.argv.indexOf('--base');
const EXTERNAL_BASE = baseArg > -1 ? process.argv[baseArg + 1].replace(/\/?$/, '/') : null;
// --no-writes: answer POSTs to /api/ in the browser instead of sending them, so testing production never
// puts test guesses, reactions or requests into the real database. Reads still hit the real backend.
const NO_WRITES = process.argv.includes('--no-writes');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  const candidates = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser'].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  for (const name of ['google-chrome', 'chromium', 'chromium-browser']) {
    try { return execFileSync('which', [name], { encoding: 'utf8' }).trim(); } catch {}
  }
  return null;
}

// Minimal static server for the repo.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
// Serve the same headers Cloudflare Pages applies from _headers, so a too-strict CSP fails here, not in production.
const HEADER_RULES = [];
if (fs.existsSync(path.join(ROOT, '_headers'))) {
  let rule = null;
  for (const line of fs.readFileSync(path.join(ROOT, '_headers'), 'utf8').split('\n')) {
    if (/^\S/.test(line)) {
      const pattern = line.trim().split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      rule = { re: new RegExp('^' + pattern + '$'), headers: {} };
      HEADER_RULES.push(rule);
    } else if (rule && line.includes(':')) {
      const i = line.indexOf(':');
      rule.headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
}
const headersFor = p => Object.assign({}, ...HEADER_RULES.filter(r => r.re.test(p)).map(r => r.headers));
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { ...headersFor(p), 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
if (!EXTERNAL_BASE) await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = EXTERNAL_BASE || 'http://127.0.0.1:' + server.address().port + '/';

const chromePath = findChrome();
if (!chromePath) { console.error('test-browser: no Chrome/Chromium found (set CHROME_PATH)'); server.close(); process.exit(2); }
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gapcheck-chrome-'));
const port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  ...(process.env.CI ? ['--no-sandbox'] : []), `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });

let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'ok    ' : 'FAIL  ') + msg); if (!ok) failures++; };
function cleanup() { try { chrome.kill(); } catch {} if (server.listening) server.close(); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }

let targets;
for (let i = 0; i < 75 && !(targets && targets.some(t => t.type === 'page')); i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch {}
  await sleep(200);
}
if (!targets || !targets.some(t => t.type === 'page')) { console.error('test-browser: Chrome did not start'); cleanup(); process.exit(2); }

const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let seq = 0; const pending = new Map(); let errors = []; let failNext = null;
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !(failNext && (m.params.entry.url || '').includes(failNext))) errors.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
  if (m.method === 'Fetch.requestPaused') {
    const { requestId, request } = m.params;
    if (failNext && request.url.includes(failNext)) send('Fetch.fulfillRequest', { requestId, responseCode: 500, body: Buffer.from('boom').toString('base64') });
    else if (NO_WRITES && request.method === 'POST' && /\/api\//.test(request.url)) send('Fetch.fulfillRequest', { requestId, responseCode: 201, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from('{"ok":true}').toString('base64') });
    else send('Fetch.continueRequest', { requestId });
  }
});
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, m => m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result)); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
// A condition that throws (say, the page is still loading after a navigation) counts as not yet true.
const waitFor = async (cond, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await evaluate(`(() => { try { return !!(${cond}); } catch (e) { return false; } })()`)) return true; await sleep(100); } return false; };
async function shot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(data, 'base64'));
}
async function answer(n) {
  for (let i = 0; i < 40 && !(await evaluate(`!!document.getElementById('lock${n}')`)); i++) { await evaluate('window.scrollTo(0, document.body.scrollHeight)'); await sleep(250); }
  return evaluate(`(() => { const s = document.getElementById('slider${n}'); if (!s) return false; s.value = String(Number(s.min) + (Number(s.max) - Number(s.min)) * 0.41); s.dispatchEvent(new Event('input', {bubbles:true})); document.getElementById('lock${n}').click(); return true; })()`);
}

try {
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  // Keep test downloads (Share as image) inside the temporary profile, never the user's Downloads folder.
  const downloads = path.join(profile, 'downloads');
  fs.mkdirSync(downloads, { recursive: true });
  try { await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }); }
  catch { await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }); }
  globalThis.DOWNLOADS = downloads;

  for (const [width, scheme] of [[390, 'light'], [1280, 'dark']]) {
    console.log(`\n== ${width}px ${scheme}`);
    errors = [];
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
    await send('Page.navigate', { url: BASE });
    check(await waitFor(`document.getElementById('lock0')`), 'feed loads its first thread');
    await evaluate(`window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI))`);
    await evaluate('localStorage.clear()');
    check(await evaluate(`document.querySelectorAll('.tab').length >= 3`), 'pack tabs render');
    check(await evaluate(`/A reality check in [\\d,]+ guesses/.test(document.getElementById('intro').textContent)`), 'intro counts the question bank');
    check(await evaluate(`document.querySelector('.brand span').textContent === 'Chat, is this real?'`), 'masthead mantra intact');
    check(await evaluate(`document.querySelectorAll('.claimcard .cc-q').length > 0`), 'every check leads with a card');
    check(await evaluate(`!document.querySelector('#feed .preview, #feed .resultimg')`), 'the feed is compact: no big guess picture or full breakdown');
    // The whole card opens the check's page, but its hashtags (drawn above the link) stay their own buttons.
    check(await evaluate(`(() => { const t = document.querySelector('#q0 .cc-tag'); t.scrollIntoView({block: 'center'}); const b = t.getBoundingClientRect();
      const c = document.querySelector('#q0 .claimcard').getBoundingClientRect();
      return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === t && !!document.elementFromPoint(c.left + 12, b.top - 24).closest('.cc-link'); })()`), 'card hashtags stay clickable above the card link');
    await shot(`feed-${width}-${scheme}`);

    // Ask Gapcheck: a pasted take gets the matching verified check, and pasted HTML stays text.
    await evaluate(`(() => { const i = document.getElementById('askInput'); i.value = 'Polygamy is everywhere in Kenya'; document.getElementById('askForm').requestSubmit(); return true; })()`);
    check(await waitFor(`document.getElementById('you1') && document.querySelector('#ans1') && items.some(q => /^dhs-polygyny-ke/.test(q.id) && document.getElementById('q' + items.indexOf(q)))`), 'Ask Gapcheck answers a take with the matching verified check');
    await evaluate(`(() => { const i = document.getElementById('askInput'); i.value = '<img src=x onerror="window.__xss=1"> aliens built the pyramids'; document.getElementById('askForm').requestSubmit(); return true; })()`);
    check(await waitFor(`document.getElementById('ans2')`), 'Ask Gapcheck answers a take it has no data for');
    check(await evaluate(`!document.querySelector('#you2 img') && !window.__xss && /No verified data|don’t have verified data/i.test(document.getElementById('ans2').textContent)`), 'pasted HTML is shown as text, and no-match says so');
    check(await evaluate(`!!document.querySelector('#ans2 .chips .chip')`), 'a no-match take offers topics to browse instead of a dead end');
    const hasApi = await evaluate('!!API');
    if (hasApi) {
      await evaluate(`document.querySelector('[data-action="request"][data-k="2"]').click()`);
      check(await waitFor(`/^Requested/.test(document.getElementById('rq2').textContent)`, 8000), 'backend: "Request this" sends the unanswered take');
    } else {
      check(await evaluate(`!document.querySelector('[data-action="request"]') && !document.querySelector('.reacts')`), 'no backend declared: no backend buttons, no API calls');
    }
    await evaluate('window.scrollTo(0, 0)');
    for (let n = 0; n < 12; n++) check(await answer(n), `answered thread ${n}`);
    // After locking in, the result scrolls fully into view, never under the sticky top bar.
    check(await evaluate(`(() => { const bar = document.querySelector('.topbar').getBoundingClientRect(), r = document.getElementById('r11').getBoundingClientRect();
      return r.top >= bar.bottom - 1 && (r.bottom <= innerHeight + 1 || r.height > innerHeight - bar.bottom); })()`), 'a result lands in view, clear of the top bar');
    check(await evaluate(`/^12 checked · avg [\\d.]+ off$/.test(document.getElementById('tally').textContent)`), 'tally shows 12 checked with a running average');
    check(await evaluate(`!!document.getElementById('m10') && /^Chat, is this real\\? I averaged/.test(document.getElementById('shareTxt10').textContent)`), 'score card at 10 with mantra-first share text');
    check(await evaluate(`localStorage.getItem('gapcheck-best') !== null`), 'best score saved');
    check(await evaluate(`[0, 4, 6].every(n => { const r = document.getElementById('r' + n), a = r && r.querySelector('a[data-action="open"]');
      return r.querySelector('.gapstrip [role="img"]') && a && a.getAttribute('href') === '?c=' + encodeURIComponent(items[n].id); })`), 'answered checks show a compact result linking to their own page');
    // Open thread 0's own page from its card: the full breakdown, with nothing counted twice.
    const feedY = await evaluate(`document.getElementById('q0').scrollIntoView(); Math.round(scrollY)`);
    await evaluate(`document.querySelector('#q0 .cc-link').click()`);
    check(await waitFor(`location.search === '?c=' + encodeURIComponent(items[0].id) && !document.getElementById('check').hidden && document.getElementById('feed').hidden && document.getElementById('tabs').hidden && document.querySelector('#check [data-action="lock"]')`), 'tapping a card opens that check on its own page, with its own link');
    const m = await evaluate(`Number(document.querySelector('#check article[id^="q"]').id.slice(1))`);
    check(await evaluate(`items[${m}].id === items[0].id && !!document.getElementById('r${m}') && document.getElementById('slider${m}').disabled`), 'a check answered in the feed shows as answered on its page');
    check(await waitFor(`(() => { const i = document.querySelector('#res${m}.isimg img'); return i && i.complete && i.naturalWidth === 1080; })()`), 'the check page shows the result image');
    check(await evaluate(`/^12 checked/.test(document.getElementById('tally').textContent)`), 'opening an answered check doesn’t count it again');
    check(await waitFor(`images[${m}] && images[${m}].file && images[${m}].file.size > 10000`), 'shareable card prepared on the check page');
    check(await evaluate(`(() => { const t = checkText(${m}); return /^Chat, is this real\\? “/.test(t) && t.endsWith('?c=' + encodeURIComponent(items[${m}].id)); })()`), 'share text starts with the mantra and ends with the check’s link');
    if (hasApi) {
      check(await waitFor(`/Gapcheck player|first Gapcheck player/.test((document.getElementById('gc${m}') || {}).textContent || '')`, 8000), 'backend: the crowd line appears under a check');
      check(await evaluate(`!/guessed .+ on average/.test(document.getElementById('gc${m}').textContent) || /Players, not a survey/.test(document.getElementById('gc${m}').textContent)`), 'backend: a crowd average is always labelled as players, not a survey');
      // Reactions toggle like a like button: tap, tap again to undo, tap another to switch.
      const btn = k => `document.querySelector('[data-action="react"][data-n="${m}"][data-kind="${k}"]')`;
      const pressed = k => evaluate(btn(k) + ".getAttribute('aria-pressed') === 'true'");
      const count = k => evaluate('Number(' + btn(k) + ".querySelector('.rc').textContent || 0)");
      const before = await count('surprised');
      await evaluate(btn('surprised') + '.click()');
      check(await pressed('surprised') && await count('surprised') === before + 1, 'backend: a reaction can be added');
      await evaluate(btn('surprised') + '.click()');
      check(!(await pressed('surprised')) && await count('surprised') === before, 'backend: tapping it again undoes it');
      await evaluate(btn('surprised') + '.click()'); await evaluate(btn('doubt') + '.click()');
      check(!(await pressed('surprised')) && await pressed('doubt'), 'backend: tapping another switches the reaction');
      await sleep(1500);
      check(await evaluate(`JSON.parse(localStorage.getItem('gapcheck-reactions') || '{}')[items[${m}].id] === 'doubt'`), 'backend: the final choice is saved once, after the taps settle');
    }
    await evaluate(`document.querySelector('[data-action="img"][data-n="${m}"]').click()`);
    check(await waitFor(`/^Saved gapcheck-.+\\.png$/.test(document.getElementById('note${m}').textContent)`, 3000), 'Share as image saves a PNG when there is no share sheet');
    let landed = false;
    for (let i = 0; i < 30 && !landed; i++) { landed = fs.readdirSync(globalThis.DOWNLOADS).some(f => /^gapcheck-.+\.png$/.test(f)); if (!landed) await sleep(100); }
    check(landed, 'the PNG lands in the test’s own download folder');
    if (width === 390) {
      if (await evaluate('GapShare.videoSupported()')) {
        await evaluate(`document.querySelector('[data-action="vid"][data-n="${m}"]').click()`);
        check(await waitFor(`document.querySelector('#mo${m} video')`, 30000), 'video records and previews');
        check(await evaluate(`fetch(document.querySelector('#mo${m} video').src).then(r => r.blob()).then(b => b.size > 20000 && /^video\\//.test(b.type))`), 'video file is a real video');
      } else console.log('skip  video (MediaRecorder unavailable here)');
    }
    await evaluate(`document.querySelector('[data-action="back"]').click()`);
    check(await waitFor(`location.search === '' && !document.getElementById('feed').hidden && document.getElementById('check').hidden && !document.getElementById('tabs').hidden`), 'Back returns to the feed');
    check(Math.abs(await evaluate('Math.round(scrollY)') - feedY) <= 2, 'the feed is where it was left');
    // Answer an unanswered check on its own page: the feed shows it answered on return, counted once.
    const u = await evaluate(`items.findIndex((q, i) => !answers[i] && document.querySelector('#feed #q' + i + ' .cc-link'))`);
    await evaluate(`document.querySelector('#q${u} .cc-link').click()`);
    await waitFor(`!document.getElementById('check').hidden && document.querySelector('#check [data-action="lock"]')`);
    const m2 = await evaluate(`Number(document.querySelector('#check article[id^="q"]').id.slice(1))`);
    check(await answer(m2) && await waitFor(`document.getElementById('res${m2}')`), 'a check can be answered on its own page');
    await evaluate('history.back()');
    check(await waitFor(`!document.getElementById('feed').hidden && document.getElementById('r${u}') && document.getElementById('slider${u}').disabled`), 'answering on the page marks it answered in the feed');
    check(await evaluate(`/^13 checked/.test(document.getElementById('tally').textContent)`), 'and counts it once');
    // Switch tabs while the For you feed is still loading (scrolling to the bottom triggers a load):
    // nothing from the old tab may leak into the new one.
    const n = await evaluate('items.length');
    await evaluate(`window.scrollTo(0, document.body.scrollHeight); document.querySelector('[data-tab="dhs-marriage-fertility"]').click()`);
    check(await waitFor(`[...document.querySelectorAll('#feed article[id^="q"]')].length > 0`), 'generated pack tab loads threads');
    await sleep(1500);
    check(await evaluate(`[...document.querySelectorAll('#feed article[id^="q"]')].every(a => items[Number(a.id.slice(1))].id.startsWith('dhs-'))`), 'no threads from the previous tab leak in after a mid-load tab switch');
    const firstNew = await evaluate(`Number(document.querySelector('#feed article[id^="q"]').id.slice(1))`);
    check(firstNew >= n, 'generated pack tab starts with its own threads');
    check(await answer(firstNew) && await waitFor(`document.getElementById('r${firstNew}')`), 'a DHS question can be answered');
    check(await evaluate(`/Survey data/.test(document.getElementById('r${firstNew}').textContent)`), 'checks are labelled with their data kind');
    // World Bank pack: loads, answers, labels, and discloses the exact value when it's shown rounded.
    const wbFirst = await evaluate('items.length');
    await evaluate(`window.scrollTo(0, 0); document.querySelector('[data-tab="wb-global"]').click()`);
    check(await waitFor(`document.getElementById('lock${wbFirst}') && items[${wbFirst}].id.startsWith('wb-')`), 'World tab loads World Bank threads');
    check(await answer(wbFirst) && await waitFor(`document.getElementById('r${wbFirst}')`), 'a World Bank question can be answered');
    check(await evaluate(`(() => { const q = items[${wbFirst}], t = document.getElementById('r${wbFirst}').textContent;
      return /Official (estimate|records)|Survey data/.test(t) && (q.actualExact === undefined || t.includes('exact published value is ' + q.actualExact)); })()`), 'World checks carry their label and disclose the exact value');
    // Explore: topic chips and hashtags open feeds of matching checks; the country picker opens a country feed.
    await evaluate(`window.scrollTo(0, 0); document.querySelector('[data-tab="foryou"]').click()`);
    check(await waitFor(`document.querySelectorAll('.explore .chip').length >= 5`), 'Explore row shows topic chips');
    // Let the For you batch land first, or its checks would be counted as part of the next feed.
    await waitFor('!loading');
    let mark = await evaluate('items.length');
    await evaluate(`[...document.querySelectorAll('.explore .chip')].find(c => c.textContent === '#Migration').click()`);
    check(await waitFor(`/#Migration/.test(document.getElementById('taghead').textContent) && items.length > ${mark} && document.getElementById('q' + (items.length - 1))`), 'a topic chip opens that hashtag feed');
    check(await evaluate(`items.slice(${mark}).every(q => q.category === 'Migration')`), 'every check in a topic feed has that topic');
    await waitFor('!loading');
    mark = await evaluate('items.length');
    await evaluate(`document.querySelector('#q' + (items.length - 1) + ' .cc-tag[data-tag^="place:"]').click()`);
    check(await waitFor(`/^tag:place:/.test(tab) && items.length > ${mark} && document.getElementById('q' + (items.length - 1))`), "a claim card's country hashtag opens that country's feed");
    check(await evaluate(`(() => { const c = tab.slice(10); return items.slice(${mark}).every(q => (q.provenance || {}).country === c); })()`), 'every check in a country feed is about that country');
    await evaluate(`document.querySelector('[data-tab="foryou"]').click()`);
    await waitFor(`document.getElementById('placePick')`);
    await evaluate(`(() => { const i = document.getElementById('placePick'); i.value = 'kenya'; i.dispatchEvent(new Event('change', {bubbles: true})); return true; })()`);
    check(await waitFor(`tab === 'tag:place:Kenya'`), 'the country picker opens a country feed (case-insensitive)');
    // Saved (bookmarks): save from the feed, find it in the Saved tab, unsave, see the empty state.
    await evaluate(`document.querySelector('[data-tab="foryou"]').click()`);
    await waitFor(`document.querySelector('#feed [data-action="save"]')`);
    const savedId = await evaluate(`(() => { const b = document.querySelector('#feed [data-action="save"]'); b.click(); return b.getAttribute('data-id'); })()`);
    check(await evaluate(`document.querySelector('[data-action="save"][data-id="${savedId}"]').getAttribute('aria-pressed') === 'true' && document.querySelector('[data-tab="saved"]').textContent === 'Saved · 1'`), 'Save marks the post and counts it on the Saved tab');
    await evaluate(`document.querySelector('[data-tab="saved"]').click()`);
    check(await waitFor(`tab === 'saved' && items.some((q, i) => q.id === '${savedId}' && document.getElementById('q' + i))`), 'the Saved tab shows the saved check');
    await evaluate(`[...document.querySelectorAll('#feed [data-action="save"]')].find(b => b.getAttribute('data-id') === '${savedId}').click()`);
    check(await evaluate(`document.querySelector('[data-tab="saved"]').textContent === 'Saved'`), 'unsaving updates the count');
    await evaluate(`document.querySelector('[data-tab="foryou"]').click()`); await waitFor(`document.getElementById('intro')`);
    await evaluate(`document.querySelector('[data-tab="saved"]').click()`);
    check(await waitFor(`/Nothing saved yet/.test(document.getElementById('feedEnd').textContent)`), 'an empty Saved tab explains how to save');
    check(!(await evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth')), 'no horizontal overflow');
    await evaluate(`document.querySelector('[data-tab="foryou"]').click()`); await waitFor(`document.getElementById('placePick')`);
    check(await evaluate(`[...document.querySelectorAll('input:not([type=range]), textarea, select')].every(el => parseFloat(getComputedStyle(el).fontSize) >= 16)`), 'text fields use 16px or more, so iOS doesn’t zoom in on them');
    await shot(`end-${width}-${scheme}`);
    const csp = await evaluate('window.__csp || []');
    check(csp.length === 0, 'no Content-Security-Policy violations' + (csp.length ? ': ' + csp.join(' | ') : ''));
    check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  }

  // A shared link opens straight onto that check; Back from there lands on the feed.
  console.log('\n== check links');
  errors = [];
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const linkId = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'dhs-marriage-fertility', 'KE.json'), 'utf8'))[0].id;
  await send('Page.navigate', { url: BASE + '?c=' + encodeURIComponent(linkId) });
  check(await waitFor(`!document.getElementById('check').hidden && document.querySelector('#check [data-action="lock"]') && items[Number(document.querySelector('#check article[id^="q"]').id.slice(1))].id === '${linkId}'`), 'a check’s link opens that check');
  check(await evaluate(`!items[Number(document.querySelector('#check article[id^="q"]').id.slice(1))].claim && !document.querySelector('#check .cc-mark') && /Out of|How many/.test(document.querySelector('#check .cc-q').textContent) && !/The Feed/.test(document.getElementById('check').textContent)`), 'a generated check leads with its question, not a made-up take');
  const lm = await evaluate(`Number(document.querySelector('#check article[id^="q"]').id.slice(1))`);
  check(await answer(lm) && await waitFor(`document.getElementById('res${lm}')`), 'it can be answered there, with the full breakdown');
  // The first check of a visit makes the tally appear, so the top bar grows just as the result scrolls into view.
  check(await waitFor(`(() => { const bar = document.querySelector('.topbar').getBoundingClientRect(), r = document.getElementById('r${lm}').getBoundingClientRect(); return r.top >= bar.bottom - 1; })()`, 3000), 'its result lands clear of the top bar, which grew with the first check');
  await evaluate(`document.querySelector('[data-action="back"]').click()`);
  check(await waitFor(`location.search === '' && !document.getElementById('feed').hidden && document.getElementById('intro')`), 'Back from a shared link lands on the feed');
  // Swipe right on a check page goes back to the feed, as on X; a vertical scroll or a drag on the slider doesn't.
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const swipeOn = async (x0, y0, x1, y1) => {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (let i = 1; i <= 8; i++) await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / 8, y: y0 + (y1 - y0) * i / 8 }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(400);
  };
  await evaluate(`document.querySelector('#feed .cc-link').click()`);
  await waitFor(`!document.getElementById('check').hidden && document.querySelector('#check [data-action="lock"]')`);
  await swipeOn(200, 600, 210, 300);
  check(await evaluate(`!document.getElementById('check').hidden`), 'a vertical scroll on a check page stays on it');
  const sl = await evaluate(`(() => { const s = document.querySelector('#check input[type=range]'); s.scrollIntoView({block: 'center'}); const r = s.getBoundingClientRect(); return {x: r.left + 20, y: r.top + r.height / 2}; })()`);
  await swipeOn(sl.x, sl.y, sl.x + 200, sl.y);
  check(await evaluate(`!document.getElementById('check').hidden`), 'dragging the slider on a check page stays on it');
  await evaluate('window.scrollTo(0, 0)');
  await swipeOn(80, 300, 330, 310);
  check(await waitFor(`location.search === '' && !document.getElementById('feed').hidden && document.getElementById('check').hidden`, 3000), 'swiping right on a check page goes back to the feed');
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });

  await send('Page.navigate', { url: BASE + '?c=no-such-check' });
  check(await waitFor(`/isn’t in Gapcheck anymore/.test(document.getElementById('check').textContent)`), 'a link to a check that no longer exists says so');
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

  console.log('\n== load failure');
  failNext = 'data/packs.json';
  await send('Page.navigate', { url: BASE });
  check(await waitFor(`/didn’t load/.test(document.body.textContent) && /HTTP 500/.test(document.body.textContent)`), 'a failed fetch shows the error screen with the HTTP status');
  failNext = null;
} catch (e) {
  console.error('test-browser crashed: ' + e.message);
  failures++;
}

ws.close();
cleanup();
console.log('\n' + (failures ? failures + ' check(s) failed' : 'all browser checks passed'));
process.exit(failures ? 1 : 0);
