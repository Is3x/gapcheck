#!/usr/bin/env node
// Publishes the site to Cloudflare Pages (project "gapcheck"). There is no build step: the site files are
// copied as-is into a temporary folder so tests, scripts and docs are never uploaded.
// Needs a one-time `npx wrangler login`. Runs the full test suite first.
// Exit codes: 0 deployed (or packaged with --dry), 1 pre-flight tests failed, 2 wrangler/network failure.
// Usage: node scripts/deploy.mjs [--dry] [--skip-tests]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'gapcheck';
const SITE = ['index.html', 'styles.css', 'app.js', 'share.js', 'search.js', 'questions.json', '_headers', 'data'];
const DRY = process.argv.includes('--dry');
const WRANGLER = ['--yes', 'wrangler@4'];

if (!process.argv.includes('--skip-tests')) {
  console.log('deploy: running npm test first');
  if (spawnSync('npm', ['test', '--silent'], { cwd: ROOT, stdio: 'inherit' }).status !== 0) {
    console.error('deploy: tests failed; nothing deployed');
    process.exit(1);
  }
}

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'gapcheck-site-'));
let files = 0, bytes = 0;
for (const entry of SITE) {
  const src = path.join(ROOT, entry);
  if (!fs.existsSync(src)) { console.error('deploy: missing ' + entry); process.exit(1); }
  fs.cpSync(src, path.join(out, entry), { recursive: true });
}
(function walk(d){ for (const f of fs.readdirSync(d)) { const p = path.join(d, f); const st = fs.statSync(p); if (st.isDirectory()) walk(p); else { files++; bytes += st.size; } } })(out);
console.log('deploy: packaged ' + files + ' files, ' + (bytes / 1048576).toFixed(1) + ' MB in ' + out);
if (DRY) process.exit(0);

const npx = args => spawnSync('npx', WRANGLER.concat(args), { cwd: ROOT, encoding: 'utf8' });

// Create the Pages project the first time.
const list = npx(['pages', 'project', 'list']);
if (list.status !== 0) {
  console.error(list.stderr || list.stdout);
  console.error('deploy: wrangler could not list projects. Have you run `npx wrangler login`?');
  process.exit(2);
}
if (!new RegExp('\\b' + PROJECT + '\\b').test(list.stdout)) {
  console.log('deploy: creating Pages project "' + PROJECT + '"');
  const create = npx(['pages', 'project', 'create', PROJECT, '--production-branch', 'main']);
  if (create.status !== 0) { console.error(create.stderr || create.stdout); process.exit(2); }
}

const dep = spawnSync('npx', WRANGLER.concat(['pages', 'deploy', out, '--project-name', PROJECT, '--branch', 'main', '--commit-dirty=true']), { cwd: ROOT, stdio: 'inherit' });
fs.rmSync(out, { recursive: true, force: true });
if (dep.status !== 0) { console.error('deploy: wrangler pages deploy failed'); process.exit(2); }
console.log('deploy: done. Production URL: https://' + PROJECT + '.pages.dev');
