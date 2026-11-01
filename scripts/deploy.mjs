#!/usr/bin/env node
// Packages the site into dist/ and publishes it to Cloudflare Pages (project "gapcheck", served at
// https://gapcheck-a63.pages.dev; the plain gapcheck.pages.dev belongs to someone else) with its backend:
// the Pages Functions in functions/ and the D1 database in wrangler.toml. There is no build step: site files
// are copied as-is; the only change is a <meta name="gapcheck-api"> tag in dist/index.html that tells the app
// a backend exists. Tests, scripts and docs are never uploaded.
//
//   node scripts/deploy.mjs            run npm test, set up the database if needed, deploy
//   node scripts/deploy.mjs --dry      package dist/ only
//   node scripts/deploy.mjs --local    package dist/ and run the whole stack locally (no Cloudflare login needed)
//   --skip-tests                       skip the npm test pre-flight
//
// Exit codes: 0 ok, 1 pre-flight/packaging failed, 2 wrangler/network failure.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PROJECT = 'gapcheck';
const DB_NAME = 'gapcheck';
const SITE = ['index.html', 'styles.css', 'app.js', 'share.js', 'search.js', 'questions.json', '_headers', 'data'];
const args = process.argv.slice(2);
const DRY = args.includes('--dry'), LOCAL = args.includes('--local');
const WRANGLER = ['--yes', 'wrangler@4'];
const fail = (code, msg) => { console.error('deploy: ' + msg); process.exit(code); };
const wrangler = (a, opts = {}) => spawnSync('npx', WRANGLER.concat(a), { cwd: ROOT, encoding: 'utf8', env: { ...process.env, CI: 'true' }, ...opts });

if (!args.includes('--skip-tests') && !DRY && !LOCAL) {
  console.log('deploy: running npm test first');
  if (spawnSync('npm', ['test', '--silent'], { cwd: ROOT, stdio: 'inherit' }).status !== 0) fail(1, 'tests failed; nothing deployed');
}

// Package
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST);
for (const entry of SITE) {
  const src = path.join(ROOT, entry);
  if (!fs.existsSync(src)) fail(1, 'missing ' + entry);
  fs.cpSync(src, path.join(DIST, entry), { recursive: true });
}
const indexPath = path.join(DIST, 'index.html');
const html = fs.readFileSync(indexPath, 'utf8');
const marker = '<meta name="viewport"';
if (!html.includes(marker)) fail(1, 'index.html has no viewport meta to anchor the API tag');
fs.writeFileSync(indexPath, html.replace(marker, '<meta name="gapcheck-api" content="/api">\n' + marker));
let files = 0, bytes = 0;
(function walk(d){ for (const f of fs.readdirSync(d)) { const p = path.join(d, f), st = fs.statSync(p); if (st.isDirectory()) walk(p); else { files++; bytes += st.size; } } })(DIST);
console.log('deploy: packaged ' + files + ' files, ' + (bytes / 1048576).toFixed(1) + ' MB into dist/');
if (DRY) process.exit(0);

if (LOCAL) {
  const m = wrangler(['d1', 'migrations', 'apply', DB_NAME, '--local']);
  if (m.status !== 0) fail(2, 'local migrations failed:\n' + (m.stderr || m.stdout));
  console.log('deploy: starting local stack on http://127.0.0.1:8788 (Ctrl+C to stop)');
  const dev = spawn('npx', WRANGLER.concat(['pages', 'dev', 'dist', '--port', '8788', '--ip', '127.0.0.1']), { cwd: ROOT, stdio: 'inherit' });
  dev.on('exit', code => process.exit(code === 0 ? 0 : 2));
} else {
  const who = wrangler(['whoami']);
  if (who.status !== 0 || /not authenticated/i.test(who.stdout + who.stderr)) fail(2, 'not logged in to Cloudflare. Run `npx wrangler login` first.');

  // Database: create once, record its id in wrangler.toml, apply any new migrations.
  const tomlPath = path.join(ROOT, 'wrangler.toml');
  let toml = fs.readFileSync(tomlPath, 'utf8');
  if (/database_id = "0{8}-0{4}-0{4}-0{4}-0{12}"/.test(toml)) {
    const list = wrangler(['d1', 'list', '--json']);
    if (list.status !== 0) fail(2, 'could not list D1 databases:\n' + (list.stderr || list.stdout));
    let dbs = []; try { dbs = JSON.parse(list.stdout); } catch { fail(2, 'unexpected output from wrangler d1 list'); }
    let id = (dbs.find(d => d.name === DB_NAME) || {}).uuid;
    if (!id) {
      console.log('deploy: creating D1 database "' + DB_NAME + '"');
      const created = wrangler(['d1', 'create', DB_NAME]);
      if (created.status !== 0) fail(2, 'could not create the database:\n' + (created.stderr || created.stdout));
      id = (/database_id"?\s*[=:]\s*"([0-9a-f-]{36})"/.exec(created.stdout) || [])[1];
      if (!id) fail(2, 'database created but its id was not found in the output:\n' + created.stdout);
    }
    toml = toml.replace(/database_id = "0{8}-0{4}-0{4}-0{4}-0{12}"/, 'database_id = "' + id + '"');
    fs.writeFileSync(tomlPath, toml);
    console.log('deploy: recorded database id ' + id + ' in wrangler.toml (commit this change)');
  }
  const mig = wrangler(['d1', 'migrations', 'apply', DB_NAME, '--remote']);
  if (mig.status !== 0) fail(2, 'migrations failed:\n' + (mig.stderr || mig.stdout));

  const projectDomain = () => {
    const l = wrangler(['pages', 'project', 'list']);
    if (l.status !== 0) fail(2, 'could not list Pages projects:\n' + (l.stderr || l.stdout));
    const row = l.stdout.split('\n').find(line => new RegExp('[│|]\\s*' + PROJECT + '\\s*[│|]').test(line));
    return row ? (/([a-z0-9-]+\.pages\.dev)/.exec(row) || [])[1] || '' : null;
  };
  // Cloudflare may assign a suffixed subdomain (gapcheck.pages.dev belonged to someone else), so always read it.
  if (projectDomain() === null) {
    console.log('deploy: creating Pages project "' + PROJECT + '"');
    const create = wrangler(['pages', 'project', 'create', PROJECT, '--production-branch', 'main']);
    if (create.status !== 0) fail(2, 'could not create the Pages project:\n' + (create.stderr || create.stdout));
  }
  const dep = spawnSync('npx', WRANGLER.concat(['pages', 'deploy', 'dist', '--project-name', PROJECT, '--branch', 'main', '--commit-dirty=true']), { cwd: ROOT, stdio: 'inherit' });
  if (dep.status !== 0) fail(2, 'wrangler pages deploy failed');
  const domain = projectDomain();
  console.log('deploy: done. Production URL: ' + (domain ? 'https://' + domain : '(see the Cloudflare dashboard)'));
}
