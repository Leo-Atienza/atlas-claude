#!/usr/bin/env node
// gate-replay.js — real-world impact of a bash-safety-gate semantics change.
//
// Replays the MULTI-LINE Bash commands found in recent session transcripts through
// the reference implementation (cctools bash_hook.py — the pre-v10.15.2 semantics,
// proven byte-for-byte equal to the gate before the newline rule) and the current
// Node gate, then reports every command whose verdict changed. Single-line commands
// are counted only: the one declared divergence is the newline rule, so they are
// identical by construction. Written for [10.15.2]; reuse it before any future
// semantics change to the gate (a quote-aware split, a new check) — swap the
// `AFFECTED` predicate below for the shape the change affects.
//
// Usage: node scripts/gate-replay.js [--days N] [--shape newline|rm-resolve]   (defaults 30, newline)
//
// Safety: scratch homes and a scratch dirty git repo, so no real counter file or
// log is touched; commands are never printed in full — a redacted 140-char excerpt,
// only for the commands whose verdict changed. Exit code is always 0: a report.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');

const CLAUDE = path.resolve(__dirname, '..');
const HOOK = path.join(CLAUDE, 'hooks', 'bash-safety-gate.js');
const PY = path.join(CLAUDE, 'hooks', 'cctools-safety-hooks', 'bash_hook.py');
const argv = process.argv.slice(2);
const daysIdx = argv.indexOf('--days');
const DAYS = daysIdx >= 0 ? Number(argv[daysIdx + 1]) : 30;
if (!Number.isFinite(DAYS) || DAYS <= 0) { console.error('usage: node scripts/gate-replay.js [--days N]'); process.exit(2); }
const since = Date.now() - DAYS * 86400e3;

const pyProbe = spawnSync('python', ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' });
if (pyProbe.error || !/^3/.test((pyProbe.stdout || '').trim())) { console.error('python 3 not available — the reference cannot run'); process.exit(2); }
if (!fs.existsSync(PY)) { console.error(`reference missing: ${PY}`); process.exit(2); }

// ── 1. collect commands from transcripts ─────────────────────────────
const files = [];
const projects = path.join(CLAUDE, 'projects');
for (const dir of fs.readdirSync(projects)) {
  const full = path.join(projects, dir);
  let entries = [];
  try { entries = fs.readdirSync(full); } catch (_) { continue; }
  for (const f of entries) {
    if (!f.endsWith('.jsonl')) continue;
    const p = path.join(full, f);
    try { if (fs.statSync(p).mtimeMs >= since) files.push(p); } catch (_) { /* skip */ }
  }
}
const seen = new Map();   // command → uses
function walk(v) {
  if (!v || typeof v !== 'object') return;
  if (Array.isArray(v)) { for (const x of v) walk(x); return; }
  if (v.type === 'tool_use' && v.name === 'Bash' && v.input && typeof v.input.command === 'string') {
    seen.set(v.input.command, (seen.get(v.input.command) || 0) + 1);
    return;
  }
  for (const k of Object.keys(v)) walk(v[k]);
}
async function collect() {
  for (const p of files) {
    const rl = readline.createInterface({ input: fs.createReadStream(p, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line.includes('"Bash"')) continue;
      try { walk(JSON.parse(line)); } catch (_) { /* partial line */ }
    }
  }
}
// --shape picks the commands a semantics change can touch: `newline` (v10.15.2, default) or
// `rm-resolve` (v10.19 program resolution: wrappers, VAR=x prefixes, quoted rm, sh -c / eval,
// find -delete / -exec). Multi-line commands stay out of rm-resolve: the newline rule already
// separates them from the reference.
const shapeIdx = argv.indexOf('--shape');
const SHAPE = shapeIdx >= 0 ? argv[shapeIdx + 1] : 'newline';
const SHAPES = {
  newline: (command) => command.includes('\n'),
  'rm-resolve': (command) => !command.includes('\n')
    && /\b(?:sudo|doas|env|command|builtin|exec|nice|nohup|timeout|time|stdbuf|setsid|chroot|busybox|toybox|strace|xargs|find|eval|sh|bash|zsh|dash|ksh)\b|["'\\]rm\b|(?:^|[;&|]\s*)[A-Za-z_][A-Za-z0-9_]*=\S*\s+\S/u.test(command),
};
if (!SHAPES[SHAPE]) { console.error(`unknown --shape ${SHAPE}; use ${Object.keys(SHAPES).join(' | ')}`); process.exit(2); }
const AFFECTED = SHAPES[SHAPE];

// ── 2. sandbox: two scratch homes + a dirty scratch repo ─────────────
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-replay-'));
const mkHome = (n) => {
  const h = path.join(SANDBOX, n);
  fs.mkdirSync(path.join(h, '.claude', 'logs'), { recursive: true });
  fs.writeFileSync(path.join(h, '.bashrc'), '# inert\n');
  return h;
};
const HOMES = { node: mkHome('node'), py: mkHome('py') };
const REPO = path.join(SANDBOX, 'repo');
fs.mkdirSync(REPO);
const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8' });
git('init', '-q'); git('config', 'user.email', 'x@y'); git('config', 'user.name', 'x');
fs.writeFileSync(path.join(REPO, 'tracked.txt'), 'a\n'); git('add', 'tracked.txt'); git('commit', '-q', '-m', 'init');
fs.writeFileSync(path.join(REPO, 'tracked.txt'), 'b\n');   // dirty, like a working session

function run(kind, command) {
  const home = HOMES[kind];
  const env = Object.assign({}, process.env, {
    USERPROFILE: home, HOME: home.replace(/\\/g, '/'), CLAUDE_PLUGIN_ROOT: path.join(CLAUDE, 'hooks', 'cctools-safety-hooks'),
    CLAUDE_SESSION_ID: 'gate-replay', ATLAS_HOOK_PROFILE: 'standard',
  });
  delete env.BYPASS_SAFETY_HOOKS; delete env.ATLAS_DISABLE_GIT_ALLOWLIST;
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'gate-replay', tool_name: 'Bash', tool_input: { command } });
  const r = kind === 'node'
    ? spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env, cwd: REPO, timeout: 20000 })
    : spawnSync('python', [PY], { input, encoding: 'utf8', env, cwd: REPO, timeout: 20000 });
  let p = null;
  try { p = JSON.parse(r.stdout); } catch (_) { p = null; }
  if (!p) return { verdict: `exit=${r.status}`, reason: '' };
  const h = p.hookSpecificOutput;
  return h ? { verdict: h.permissionDecision, reason: String(h.permissionDecisionReason).split('\n')[0].slice(0, 60) } : { verdict: p.decision, reason: '' };
}

// ── 3. report ────────────────────────────────────────────────────────
const REDACT = [/AKIA[0-9A-Z]{12,}/g, /gh[pousr]_[A-Za-z0-9]{20,}/g, /sk-[A-Za-z0-9_-]{20,}/g, /xox[abp]-[A-Za-z0-9-]{10,}/g,
  /Bearer\s+\S+/gi, /(password|passwd|token|secret|api[_-]?key)(\s*[=:]\s*)\S+/gi, /-----BEGIN[^-]*-----/g];
const excerpt = (c) => {
  let s = c.replace(/\r?\n/g, '⏎');
  for (const re of REDACT) s = s.replace(re, (m, a, b) => (a ? `${a}${b || '='}<redacted>` : '<redacted>'));
  return s.length > 140 ? s.slice(0, 140) + '…' : s;
};
const uses = (arr) => arr.reduce((n, [, k]) => n + k, 0);

(async () => {
  await collect();
  const all = [...seen.entries()];
  const affected = all.filter(([c]) => AFFECTED(c));
  console.log(`transcripts scanned: ${files.length} (mtime within ${DAYS} days)`);
  console.log(`unique Bash commands: ${all.length} (${uses(all)} uses); affected shape (${SHAPE}): ${affected.length} (${uses(affected)} uses)`);
  const t0 = Date.now();
  const changed = [];
  const tally = {};
  for (const [c, k] of affected) {
    const before = run('py', c);
    const after = run('node', c);
    const key = `${before.verdict} → ${after.verdict}`;
    tally[key] = (tally[key] || 0) + k;
    if (before.verdict !== after.verdict) changed.push({ c, k, before, after });
  }
  console.log(`replayed ${affected.length} commands through both gates in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log('verdict transitions (weighted by uses):', JSON.stringify(tally));
  console.log(`\nverdict CHANGED on ${changed.length} unique commands (${uses(changed.map((x) => [x.c, x.k]))} uses):`);
  changed.sort((a, b) => b.k - a.k);
  for (const x of changed) {
    console.log(`  ×${x.k}  ${x.before.verdict} → ${x.after.verdict}${x.after.reason ? ` (${x.after.reason})` : ''}\n       ${excerpt(x.c)}`);
  }
  fs.rmSync(SANDBOX, { recursive: true, force: true });   // scratch only — created above
})();
