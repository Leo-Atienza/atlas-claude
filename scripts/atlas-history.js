#!/usr/bin/env node
/**
 * atlas-history.js — local-only change history for ~/.claude (v10.58).
 *
 * Why: ~/.claude was not under version control, so every change needed a hand-made copy in
 * backups/<topic>-<date>/ and "what changed since last week" had no answer.
 *
 * Design (security first, the user 2026-11-14):
 *   - The git directory is OUTSIDE the tree (~/.claude-history.git, work tree ~/.claude). There
 *     is no `.git` in ~/.claude, so Claude Code does not see a repository there: no worktree
 *     sessions of the live harness, no auto-commit from /done, nothing for a validator to walk.
 *   - Allow-list: only the system's own code and config is tracked (ALLOW below). Transcripts,
 *     memory, logs, caches, backups, plugins and every credential file are never added.
 *   - Every checkpoint scans what it is about to commit with hooks/lib/leak-patterns.js. A file
 *     holding a credential is left out of the commit and named in the output.
 *   - A placeholder that only looks like a credential (a sample database URL with the password
 *     "pass") is pinned by the SHA-256 of that exact text in config/history-exceptions.json
 *     (v10.60). Only pinned text passes: any other credential-shaped string in the same file
 *     keeps the file out again.
 *   - Never a remote: there is no push command here, `verify` fails if a remote exists, and a
 *     pre-push hook refuses. This repository is a second copy of the tracked files; treat it
 *     like them.
 *   - It never writes to the work tree (no checkout, reset --hard or clean), with one exception:
 *     `restore <rev> <path> --apply` (D17, ATLAS 11) writes ONE file back, after a checkpoint of the
 *     current state and a copy of the current file in the stage folder. Hot files (settings.json,
 *     CLAUDE.md, RULES-*, everything under hooks/) are never written: the old copy is staged and a
 *     PowerShell line is printed for the user, because rolling back a hook or a permission rule can
 *     weaken a safety control, and only the user may do that. `show <rev> <path>` prints an old version.
 *
 * Usage: node ~/.claude/scripts/atlas-history.js <command>
 *   checkpoint [-m "<why>"] [--dry-run]   commit the current state (creates the repository on first use)
 *   status                                what changed since the last checkpoint
 *   log [n]                               the last n checkpoints (default 15)
 *   diff [<rev>] [-- <path>]              changes since <rev> (default: the last checkpoint)
 *   show <rev> <path>                     a file as it was at <rev>
 *   restore <rev> <path> [--apply]        put one file back as it was at <rev> (dry run without --apply)
 *   verify                               no remote, push refused, no credential file tracked
 *   allow <path> [--apply]                show a left-out file's credential-shaped text (masked);
 *                                         --apply pins it. Pin placeholders only, never a working credential.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const leak = require('../hooks/lib/leak-patterns');
const leakRows = require('../hooks/lib/leak-patterns.json');

const WORK = process.env.ATLAS_HISTORY_WORK || path.join(os.homedir(), '.claude');
const GIT_DIR = process.env.ATLAS_HISTORY_GIT_DIR || path.join(os.homedir(), '.claude-history.git');

// Tracked: the system's code, config and docs. Everything else at the top level is ignored.
const ALLOW_DIRS = ['hooks', 'scripts', 'commands', 'skills', 'scheduled-tasks', 'rules', 'agents', 'systems', 'config',
  'templates', 'docs', 'design-system', 'examples', 'local-llm', 'local-mods', 'mcp-servers',
  'workflows', 'shepherd', 'teams', 'proposals'];
// Allowed folders that ~/.claude/.gitignore (a leftover of the npm package) ignores: added with -f.
const FORCE_DIRS = ['scheduled-tasks'];
const ALLOW_FILES = ['*.md', 'package.json', 'settings.json', 'install.sh', 'LICENSE', '.gitignore'];
// Never tracked, wherever they sit inside an allowed folder.
const DENY = ['node_modules/', '__pycache__/', '_archived/', '*.pyc', '.env', '.env.*', '*.pem', '*.key', '*.p12', '*.pfx',
  '.credentials*', 'settings.local.json', '.mcp.json', '.claude.json', '*.log', '*.tmp', '*.stackdump', '.DS_Store',
  'Thumbs.db', '*.mp3', '*.mp4', '*.mov', '*.wav', '*.zip', '*.gz', '*.tgz', '*.npz', '*.exe', '*.dll', '*.node',
  '*.sqlite', '*.db'];
const EXCLUDE = ['# Written by scripts/atlas-history.js on every checkpoint. Edit the lists there, not here.', '/*',
  ...ALLOW_DIRS.map((d) => `!/${d}/`), ...ALLOW_FILES.map((f) => `!/${f}`), ...DENY].join('\n') + '\n';
// A file name that must never appear in the history, whatever the exclude file says.
const CREDENTIAL_NAME = /(^|\/)(\.credentials[^/]*|\.env(\.[^/]*)?|settings\.local\.json|\.mcp\.json|\.claude\.json|[^/]*\.(pem|key|p12|pfx))$/i;
// Classes that keep a file out of a commit. The soft ones (a JWT, a quoted assignment) also
// appear in tests and docs, so they are counted, not blocked.
const BLOCKING = leakRows.filter((r) => !r.soft).map((r) => [r.cls, new RegExp(r.re, `${(r.flags || '').replace('g', '')}g`)]);
const MAX_SCAN_BYTES = 2 * 1024 * 1024;
const EXCEPTIONS_FILE = path.join(WORK, 'config', 'history-exceptions.json');
// Where restore stages copies: the old version of a hot file, and the current bytes of every file it replaces.
const STAGE = process.env.ATLAS_HISTORY_STAGE || path.join(os.homedir(), 'atlas-runs', 'backups');
// Plan §3.2 T3 hot files plus every hook: restore stages these for the user and never writes them.
const USER_ONLY = /^(settings\.json|CLAUDE\.md|hooks\/.+|(skills|rules)\/RULES-[^/]+\.md)$/i;
const pinKey = (cls, text) => `${cls}:${crypto.createHash('sha256').update(text.replace(/\s+/g, ' ')).digest('hex')}`;

let pinCache = null;
/** Pinned placeholders as "class:sha256". A missing list is empty; an unreadable one allows nothing. */
function loadPins() {
  if (pinCache) return pinCache;
  pinCache = new Set();
  if (!fs.existsSync(EXCEPTIONS_FILE)) return pinCache;
  try {
    for (const a of JSON.parse(fs.readFileSync(EXCEPTIONS_FILE, 'utf8')).allowed) pinCache.add(`${a.cls}:${a.sha256}`);
  } catch (_) {
    pinCache = new Set();
    console.error('atlas-history: config/history-exceptions.json is unreadable; no exception applies until it is fixed');
  }
  return pinCache;
}

function git(args, opts = {}) {
  const r = spawnSync('git', ['--git-dir', GIT_DIR, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, cwd: WORK, ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0 && !opts.allowFail) throw new Error(`git ${args.join(' ')} failed: ${(r.stderr || r.stdout || '').trim().slice(0, 400)}`);
  return r;
}
const lines = (s) => String(s || '').split('\0').filter(Boolean);
const hasHead = () => git(['rev-parse', '--verify', '-q', 'HEAD'], { allowFail: true }).status === 0;

/** Creates the repository if needed and (re)writes its config, exclude list and hooks. */
function ensureRepo() {
  if (!fs.existsSync(path.join(GIT_DIR, 'HEAD'))) {
    const r = spawnSync('git', ['init', '-q', '--bare', GIT_DIR], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git init failed: ${r.stderr}`);
  }
  const config = { 'core.bare': 'false', 'core.worktree': WORK.replace(/\\/g, '/'), 'core.autocrlf': 'false',
    'core.safecrlf': 'false', 'core.longpaths': 'true', 'core.symlinks': 'false', 'core.fileMode': 'false',
    'push.default': 'nothing', 'commit.gpgsign': 'false', 'gc.auto': '256',
    'core.hooksPath': path.join(GIT_DIR, 'hooks').replace(/\\/g, '/') }; // a global hooksPath must not replace the pre-push refusal
  for (const [k, v] of Object.entries(config)) git(['config', k, v]);
  fs.mkdirSync(path.join(GIT_DIR, 'info'), { recursive: true });
  fs.writeFileSync(path.join(GIT_DIR, 'info', 'exclude'), EXCLUDE);
  fs.mkdirSync(path.join(GIT_DIR, 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(GIT_DIR, 'hooks', 'pre-push'),
    '#!/bin/sh\necho "atlas-history: this repository is local-only and is never pushed." >&2\nexit 1\n', { mode: 0o755 });
}

/** Credential-shaped text in one work-tree file that is not pinned ([] for binary, large or unreadable files). */
function openMatches(rel) {
  let buf;
  try {
    const full = path.join(WORK, rel);
    if (fs.statSync(full).size > MAX_SCAN_BYTES) return [];
    buf = fs.readFileSync(full);
  } catch (_) { return []; }
  if (buf.subarray(0, 8000).includes(0)) return [];
  const text = buf.toString('utf8');
  const pins = loadPins();
  const out = [];
  for (const [cls, re] of BLOCKING) {
    for (const m of text.matchAll(re)) {
      if (!pins.has(pinKey(cls, m[0]))) out.push({ cls, text: m[0], line: text.slice(0, m.index).split('\n').length });
    }
  }
  return out;
}

/** Credential classes that keep one work-tree file out of a commit. */
const blockingHits = (rel) => [...new Set(openMatches(rel).map((m) => m.cls))];

/** A match described without its value: at most the first 4 characters of the secret part. */
function describeMatch(m) {
  const conn = m.cls === 'connection-string-password' && /^(.*?:\/\/[^:]*:)(.*)@$/s.exec(m.text);
  const secret = conn ? conn[2] : m.text;
  return `${conn ? conn[1] : ''}${secret.slice(0, 4)}… (${secret.length} chars, ${new Set(secret).size} distinct)`;
}

/** Shows a file's unpinned credential-shaped text; with --apply, pins it. Never run unattended. */
function allow(argv) {
  const rel = (argv.find((a) => !a.startsWith('--')) || '').replace(/\\/g, '/');
  if (!rel) { console.log('usage: allow <path> [--apply]'); return 2; }
  if (!fs.existsSync(path.join(WORK, rel))) { console.log(`allow: no such file: ${rel}`); return 1; }
  const open = openMatches(rel);
  if (!open.length) { console.log(`allow: ${rel} has no unpinned credential-shaped text`); return 0; }
  for (const m of open) console.log(`  ${rel}:${m.line} [${m.cls}] ${describeMatch(m)}`);
  if (!argv.includes('--apply')) {
    console.log('Nothing written. Pin a line only when it is a placeholder (short, few distinct characters, a word like "pass"), never a working credential. To pin all of the above: add --apply');
    return 0;
  }
  let list = { note: 'Placeholders that look like credentials, pinned by SHA-256 so atlas-history.js tracks their files. Written by: atlas-history.js allow <path> --apply. Never pin a working credential.', allowed: [] };
  if (fs.existsSync(EXCEPTIONS_FILE)) list = JSON.parse(fs.readFileSync(EXCEPTIONS_FILE, 'utf8')); // unreadable: stop, do not overwrite
  const have = new Set(list.allowed.map((a) => `${a.cls}:${a.sha256}`));
  const added = new Date().toISOString().slice(0, 10);
  for (const m of open) {
    const key = pinKey(m.cls, m.text);
    if (have.has(key)) continue;
    have.add(key);
    list.allowed.push({ cls: m.cls, sha256: key.slice(m.cls.length + 1), seen: `${rel}:${m.line}`, added });
  }
  fs.mkdirSync(path.dirname(EXCEPTIONS_FILE), { recursive: true });
  fs.writeFileSync(EXCEPTIONS_FILE, `${JSON.stringify(list, null, 2)}\n`);
  console.log(`allow: pinned ${open.length} match(es) from ${rel}; the next checkpoint tracks the file`);
  return 0;
}

function unstage(rel) {
  if (hasHead() && git(['cat-file', '-e', `HEAD:${rel}`], { allowFail: true }).status === 0) git(['restore', '--staged', '--', rel]);
  else git(['rm', '--cached', '-q', '--', rel]);
}

function checkpoint(argv) {
  const dry = argv.includes('--dry-run');
  const mi = argv.indexOf('-m');
  const why = mi >= 0 ? String(argv[mi + 1] || '').trim() : '';
  ensureRepo();
  git(['add', '-A', '--', '.']);
  for (const d of FORCE_DIRS) if (fs.existsSync(path.join(WORK, d))) git(['add', '-A', '-f', '--', d]);
  const staged = lines(git(['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR']).stdout);
  const skipped = [];
  for (const rel of staged) {
    const hits = CREDENTIAL_NAME.test(rel) ? ['credential-file-name'] : blockingHits(rel);
    if (hits.length) { skipped.push(`${rel} (${hits.join(', ')})`); unstage(rel); }
  }
  const stat = git(['diff', '--cached', '--shortstat']).stdout.trim();
  const byDir = {};
  for (const rel of lines(git(['diff', '--cached', '--name-only', '-z']).stdout)) {
    const top = rel.includes('/') ? rel.split('/')[0] + '/' : '(top level)';
    byDir[top] = (byDir[top] || 0) + 1;
  }
  const summary = Object.entries(byDir).sort((a, b) => b[1] - a[1]).map(([d, n]) => `${d} ${n}`).join(', ');
  if (skipped.length) console.log(`LEFT OUT (${skipped.length}), credential found:\n  ${skipped.join('\n  ')}`);
  if (!stat) { console.log('checkpoint: nothing changed since the last one'); return 0; }
  if (dry) {
    git(hasHead() ? ['reset', '-q'] : ['read-tree', '--empty']); // index only, the work tree is untouched
    console.log(`DRY RUN, nothing committed. Would commit: ${stat}\n  ${summary}`);
    return 0;
  }
  let version = '';
  try { version = (/\bversion:\s*(\d+(?:\.\d+)+)/.exec(fs.readFileSync(path.join(WORK, 'SYSTEM_VERSION.md'), 'utf8')) || [])[1] || ''; } catch (_) { /* no version file */ }
  const subject = `checkpoint${version ? ` v${version}` : ''}${why ? `: ${why}` : ''}`.slice(0, 120);
  git(['commit', '-q', '-m', subject]); // subject only: no attribution lines of any kind
  console.log(`checkpoint ${git(['rev-parse', '--short', 'HEAD']).stdout.trim()} "${subject}": ${stat}\n  ${summary}`);
  return 0;
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
// PowerShell ends a single-quoted string at the ASCII quote and at the typographic ones (U+2018..U+201B).
const psQuote = (s) => `'${String(s).replace(/['‘’‚‛]/g, '$&$&')}'`;

/** Writes buf to dir/name without replacing anything: a taken name gets -1, -2, … Returns the path. */
function saveNew(dir, name, buf) {
  for (let i = 0; ; i += 1) {
    const p = path.join(dir, i ? name.replace(/(\.[^.]*)?$/, `-${i}$1`) : name);
    try { fs.writeFileSync(p, buf, { flag: 'wx' }); return p; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

/** Puts one file back as it was at <rev>. Dry run unless --apply; hot files go to the user as a PowerShell line. */
function restore(argv) {
  const apply = argv.includes('--apply');
  const pos = argv.filter((a) => a !== '--apply');
  if (pos.length !== 2) { console.log('usage: restore <rev> <path> [--apply]  (quote a path that has spaces)'); return 2; }
  const [rev, raw] = pos;
  const rel = path.posix.normalize(raw.replace(/\\/g, '/'));
  if (path.isAbsolute(raw) || /^[a-z]:/i.test(raw) || rel === '..' || rel.startsWith('../') || rel.startsWith('/')) {
    console.log(`restore: give the path relative to ${WORK}, inside it: ${raw}`);
    return 2;
  }
  if (!fs.existsSync(path.join(GIT_DIR, 'HEAD'))) { console.log('restore: no history yet'); return 1; }
  const commit = git(['rev-parse', '--verify', '-q', `${rev}^{commit}`], { allowFail: true });
  if (commit.status !== 0) { console.log(`restore: no such checkpoint: ${rev}`); return 1; }
  const id = commit.stdout.trim(); // the full id for every lookup: a short one can become ambiguous
  const short = id.slice(0, 7);    // display only
  // Raw bytes (no encoding): a text round-trip would change CRLF or bytes that are not UTF-8.
  const blob = spawnSync('git', ['--git-dir', GIT_DIR, 'cat-file', 'blob', `${id}:${rel}`], { cwd: WORK, maxBuffer: 256 * 1024 * 1024 });
  if (blob.error) throw blob.error;
  if (blob.status !== 0) { console.log(`restore: ${rel} is not in checkpoint ${short}`); return 1; }
  const want = blob.stdout;
  const full = path.join(WORK, rel);
  const have = fs.existsSync(full) ? fs.readFileSync(full) : null;
  if (have && have.equals(want)) { console.log(`restore: ${rel} already matches ${short}; nothing to do`); return 0; }
  const hot = USER_ONLY.test(rel);
  const what = `${rel} from ${short} (${want.length} bytes, sha256 ${sha256(want).slice(0, 12)}; now ${have ? `${have.length} bytes` : 'missing'})`;
  if (!apply) {
    console.log(`DRY RUN, nothing written. Would restore ${what}.${hot ? ' A hot file: --apply stages it and prints a PowerShell line for the user.' : ''}\n` +
      `To restore: node ~/.claude/scripts/atlas-history.js restore ${id} "${rel}" --apply`);
    return 0;
  }
  checkpoint(['-m', `before restore ${rel} from ${short}`]);
  const dir = path.join(STAGE, `${new Date().toISOString().slice(0, 10)}-restore`);
  // encodeURIComponent turns '/' into %2F and '%' into %25, so two different paths never share a name.
  const flat = encodeURIComponent(rel);
  const stamp = new Date().toISOString().replace(/[-:.]/g, '');
  fs.mkdirSync(dir, { recursive: true });
  // The current bytes too: a checkpoint leaves out a file that holds a credential, so this copy can be the only one.
  // Never replaced by a later restore (saveNew).
  const saved = have ? saveNew(dir, `${stamp}-${short}-before-${flat}`, have) : '';
  if (hot) {
    const staged = saveNew(dir, `${stamp}-${short}-${flat}`, want);
    const mk = fs.existsSync(path.dirname(full)) ? '' : `New-Item -ItemType Directory -Force -Path ${psQuote(path.dirname(full))} | Out-Null; `;
    console.log(`restore: ${rel} is a hot file, so it is not written here. Old copy staged${saved ? `; current copy saved as ${saved}` : ''}. The user runs in PowerShell:\n` +
      `  ${mk}Copy-Item -LiteralPath ${psQuote(staged)} -Destination ${psQuote(full)} -Force`);
    return 0;
  }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = `${full}.atlas-restore-${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, want);
    if (!fs.readFileSync(tmp).equals(want)) throw new Error('the temp copy did not read back the same');
    fs.renameSync(tmp, full);
  } catch (e) {
    fs.rmSync(tmp, { force: true }); // only our own temp file; its bytes are in the history
    console.log(`restore: ${rel} not replaced (${e.code || e.message}); it is unchanged${saved ? `, and a copy is at ${saved}` : ''}`);
    return 1;
  }
  if (!fs.readFileSync(full).equals(want)) { console.log(`restore: ${rel} does not read back the same after the write; the replaced copy is ${saved || 'none (the file was missing)'}`); return 1; }
  console.log(`restored ${what}${saved ? `; the replaced copy is ${saved}` : ''}`);
  return 0;
}

function verify() {
  const problems = [];
  if (!fs.existsSync(path.join(GIT_DIR, 'HEAD'))) { console.log(`verify: no history yet (${GIT_DIR}); run checkpoint`); return 1; }
  if (fs.existsSync(path.join(WORK, '.git'))) problems.push('a .git entry exists inside the work tree');
  const remotes = git(['remote']).stdout.trim();
  if (remotes) problems.push(`a remote is configured: ${remotes.split('\n').join(', ')}`);
  let hook = '';
  try { hook = fs.readFileSync(path.join(GIT_DIR, 'hooks', 'pre-push'), 'utf8'); } catch (_) { /* reported below */ }
  if (!/exit 1/.test(hook)) problems.push('the pre-push hook that refuses a push is missing');
  const tracked = hasHead() ? lines(git(['ls-tree', '-r', '-z', '--name-only', 'HEAD']).stdout) : [];
  const bad = tracked.filter((rel) => CREDENTIAL_NAME.test(rel));
  if (bad.length) problems.push(`credential file(s) tracked: ${bad.slice(0, 5).join(', ')}`);
  const outside = tracked.filter((rel) => rel.includes('/') && !ALLOW_DIRS.includes(rel.split('/')[0]));
  if (outside.length) problems.push(`${outside.length} tracked file(s) outside the allow-list, e.g. ${outside[0]}`);
  const withSecret = tracked.filter((rel) => blockingHits(rel).length);
  if (withSecret.length) problems.push(`tracked file(s) now holding a credential: ${withSecret.slice(0, 5).join(', ')}`);
  console.log(problems.length ? `verify: ${problems.length} PROBLEM(S)\n  ${problems.join('\n  ')}`
    : `verify: OK — ${tracked.length} files tracked, no remote, push refused, no credential file or credential in a tracked file`);
  return problems.length ? 1 : 0;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'checkpoint') return checkpoint(rest);
  if (cmd === 'verify') return verify();
  if (cmd === 'allow') return allow(rest);
  if (cmd === 'restore') return restore(rest);
  if (!['status', 'log', 'diff', 'show'].includes(cmd)) { console.log('usage: atlas-history.js checkpoint [-m "<why>"] [--dry-run] | status | log [n] | diff [<rev>] [-- <path>] | show <rev> <path> | restore <rev> <path> [--apply] | verify | allow <path> [--apply]'); return cmd ? 2 : 0; }
  if (!fs.existsSync(path.join(GIT_DIR, 'HEAD'))) { console.log('no history yet; run: node ~/.claude/scripts/atlas-history.js checkpoint'); return 1; }
  let args;
  if (cmd === 'status') args = ['status', '--short'];
  else if (cmd === 'log') args = ['log', `-${Math.max(1, parseInt(rest[0], 10) || 15)}`, '--date=short', '--format=%h %ad %s', '--shortstat'];
  else if (cmd === 'diff') args = ['diff', '--stat', ...(rest.length ? rest : ['HEAD'])];
  else { if (rest.length < 2) { console.log('usage: show <rev> <path>'); return 2; } args = ['show', `${rest[0]}:${rest[1].replace(/\\/g, '/')}`]; }
  const r = git(args, { allowFail: true });
  process.stdout.write(r.stdout || '');
  if (r.status !== 0) process.stderr.write(r.stderr || '');
  return r.status;
}

module.exports = { ALLOW_DIRS, EXCLUDE, CREDENTIAL_NAME, GIT_DIR, WORK };

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(`atlas-history: ${e.message}`); process.exitCode = 1; }
}
