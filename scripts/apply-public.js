#!/usr/bin/env node
'use strict';
/**
 * apply-public.js: put a cleaned export into this repo.
 *
 *   node scripts/apply-public.js <staging> [--dry-run]
 *
 * Every tracked file that is neither in the staging folder nor hand-kept here (KEEP) is moved to a trash folder
 * outside the repo. Then the staging folder is copied in. Nothing is committed.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const staging = process.argv[2] && path.resolve(process.argv[2]);
const dry = process.argv.includes('--dry-run');
if (!staging || !fs.existsSync(path.join(staging, 'SYSTEM_VERSION.md'))) {
  console.error('usage: apply-public.js <staging made by export-public.js> [--dry-run]');
  process.exit(2);
}

// Files that exist only in this repo. A trailing slash means the whole folder.
const KEEP = [
  '.gitattributes', '.gitignore', '.impeccable.md', 'INSTALLED.md', 'LICENSE', 'PUBLIC-MIRROR.md', 'README.md',
  'RUNTIME-STATE.md', 'install.mjs', 'install.sh',
  'LICENSES/', 'local-llm/evals/golden/', 'assets/', 'examples/SYSTEM_CHANGELOG.md', 'examples/vault/',
  'atlas-kg/SCHEMA.md', 'proposals/TEMPLATE.md',
  'scripts/apply-public.js', 'scripts/export-public.js', 'scripts/sanitize-for-public.js', 'scripts/sanitize-identity.example.json',
  'skills/ARCHIVE-DIRECTORY.md', 'skills/SYMLINKS.md',
  'skills/demo-reel/assets/music/CREDITS.md', 'skills/fullstack-dev/LICENSE', 'skills/fullstack-dev/NOTICE.md',
  'skills/graphify/LICENSE', 'skills/graphify/NOTICE.md', 'skills/hyperframes/LICENSE', 'skills/hyperframes/NOTICE.md', 'skills/impeccable/LICENSE', 'skills/impeccable/reference/option-boards.md', 'skills/tactile/LICENSE',
  'skills/threejs/LICENSE-imperative', 'skills/threejs/NOTICE-imperative.md',
];
const kept = (f) => KEEP.some((k) => (k.endsWith('/') ? f.startsWith(k) : f === k));

const list = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? list(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).replace(/\\/g, '/')]));

const incoming = list(staging);
const clash = incoming.filter(kept);
if (clash.length) { console.error(`refusing: the export would overwrite hand-kept files:\n  ${clash.join('\n  ')}`); process.exit(1); }

const inStaging = new Set(incoming);
const tracked = execFileSync('git', ['-C', REPO, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean);
const leaving = tracked.filter((f) => !inStaging.has(f) && !kept(f) && fs.existsSync(path.join(REPO, f)));
const missing = KEEP.filter((k) => !fs.existsSync(path.join(REPO, k)));
if (missing.length) { console.error(`refusing: hand-kept files are missing:\n  ${missing.join('\n  ')}`); process.exit(1); }

console.log(`${incoming.length} files in, ${leaving.length} tracked files out${dry ? ' (dry run)' : ''}`);
if (dry) { for (const f of leaving) console.log(`  out ${f}`); process.exit(0); }

const trash = path.join(os.tmpdir(), `atlas-public-trash-${Date.now()}`);
for (const f of leaving) {
  const to = path.join(trash, f);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(REPO, f), to);
  fs.unlinkSync(path.join(REPO, f));
}
for (const f of incoming) {
  const to = path.join(REPO, f);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(staging, f), to);
}
console.log(`old files are in ${trash}`);
