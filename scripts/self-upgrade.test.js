// node --test scripts/self-upgrade.test.js
// Runs the real CLI against a throwaway vault, failure log, ledger and proposal folder.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'self-upgrade-test-'));
const vault = path.join(tmp, 'engineering');
fs.mkdirSync(vault);
const ENTRY = (id, type) => `## ${id}: Seed ${type}\n**Date**: 2026-11-01 | **Type**: ${type} | **Tags**: #t\n\nBody text.\n\n**Related**: None\n\n---\n\n`;
const FILES = { 'errors.md': 'error', 'failures.md': 'failure', 'solutions.md': 'solution', 'patterns.md': 'pattern', 'preferences.md': 'preference' };
Object.entries(FILES).forEach(([f, type], i) => fs.writeFileSync(path.join(vault, f), `# ${type}\n\n${ENTRY(`KNOWLEDGE-90${i}`, type)}`));

const today = new Date().toISOString();
const row = (tool, error, session) => JSON.stringify({ ts: today, tool, error, session });
const failures = path.join(tmp, 'tool-failures.jsonl');
fs.writeFileSync(failures, [
  row('Bash', 'Exit code 1\nModuleNotFoundError: No module named PIL in the active interpreter', 's1'),
  row('Bash', 'Exit code 1\nModuleNotFoundError: No module named PIL in the active interpreter', 's2'),
  row('Bash', 'Exit code 1\nModuleNotFoundError: No module named PIL in the active interpreter', 's3'),
  row('Bash', 'Exit code 1\nModuleNotFoundError: No module named PIL in the active interpreter', 's3'),
  row('Bash', 'Exit code 1\nModuleNotFoundError: No module named requests in the active interpreter', 's4'),
  row('Read', 'File does not exist. Note: your current working directory is elsewhere', 's5'),
].join('\n') + '\n');

const env = { ...process.env, KNOWLEDGE_VAULT_DIR: vault, LESSON_FAILURES: failures, LESSON_INDEX: path.join(tmp, 'index.json'), LESSON_HITS: path.join(tmp, 'hits.jsonl'),
  SELF_UPGRADE_STATE: path.join(tmp, 'run.json'), SELF_UPGRADE_SKIPS: path.join(tmp, 'skips.json'), SELF_UPGRADE_LEDGER: path.join(tmp, 'ledger.jsonl'),
  SELF_UPGRADE_BACKUPS: path.join(tmp, 'backups'), SELF_UPGRADE_REPORT_DIR: path.join(tmp, 'reports'), SELF_UPGRADE_DOCTOR: 'green',
  RELIABILITY_TREND: path.join(tmp, 'trend.jsonl'), PROPOSALS_DIR: path.join(tmp, 'proposals'), PROPOSAL_STATS: path.join(tmp, 'proposal-stats.json') };
const run = (args, extra = {}) => spawnSync(process.execPath, [path.join(__dirname, 'self-upgrade.js'), ...args], { env: { ...env, ...extra }, encoding: 'utf8' });
const errors = () => fs.readFileSync(path.join(vault, 'errors.md'), 'utf8');
const ledger = () => fs.readFileSync(env.SELF_UPGRADE_LEDGER, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const BODY = 'Pillow is not installed in the interpreter that python3 resolves to. Install it with python3 -m pip install pillow before the script runs.';
const lesson = (trigger, more = []) => ['add-lesson', '--candidate', '1', '--title', 'Pillow missing in the default interpreter', '--tags', '#python', '--body', BODY, '--trigger', trigger, ...more];

test('replay counts what a trigger matches and how much of it is the candidate', () => {
  const { replay } = require('./self-upgrade');
  const { failureKey } = require('./lessons');
  const rows = fs.readFileSync(failures, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const key = failureKey(rows[0]);
  assert.deepStrictEqual(replay({ tool: null, source: 'No module named PIL', flags: '' }, rows, [key]), { matched: 4, inGroup: 4, precision: 1 });
  assert.deepStrictEqual(replay({ tool: null, source: 'No module named', flags: '' }, rows, [key]), { matched: 5, inGroup: 4, precision: 0.8 });
  assert.strictEqual(replay({ tool: null, source: 'i', flags: '' }, rows, [key]).precision < 0.8, true);
});

test('canary flags a drop against the row before and stays quiet on a first row or an improvement', () => {
  const { flags } = require('./reliability-trend');
  const row = (over = {}) => ({ doctor: { failures: 0, warnings: 0, validators: 17 }, tests: { node_pass: 140, node_fail: 0, gate_pass: 497, gate_fail: 0, py_ok: true },
    recall: { hit3: 29, n: 30, canary_rate: 0.94 }, hooks: { 'pre-tool-router': { p50: 24, p95: 57, n: 100 } }, session_start: { median_tokens: 117000, n: 60 }, ...over });
  assert.deepStrictEqual(flags(row(), null), []);
  assert.deepStrictEqual(flags(row({ tests: { node_pass: 150, node_fail: 0, gate_pass: 497, gate_fail: 0, py_ok: true } }), row()), []);
  const bad = flags(row({ doctor: { failures: 2 }, tests: { node_pass: 138, node_fail: 1, gate_pass: 497, gate_fail: 0, py_ok: true }, recall: { hit3: 27, n: 30, canary_rate: 0.88 },
    hooks: { 'pre-tool-router': { p50: 30, p95: 400, n: 100 } }, session_start: { median_tokens: 131000, n: 60 } }), row());
  assert.strictEqual(bad.length, 7, bad.join(' | '));
  assert.match(bad.join(' | '), /doctor: 2 failure.*tests failing.*fewer tests pass.*hit@3 fell: 29\/30 -> 27\/30.*canary fell: 94% -> 88%.*p95 rose: 57 ms -> 400 ms.*session start grew/);
  // a slower router inside the noise band, or a changed case count, is not a flag
  assert.deepStrictEqual(flags(row({ hooks: { 'pre-tool-router': { p50: 30, p95: 120, n: 100 } }, recall: { hit3: 30, n: 34, canary_rate: 0.94 } }), row()), []);
});

test('scan lists the repeat; a broad, a weak and a command trigger are refused and change nothing', () => {
  const s = run(['scan']);
  assert.strictEqual(s.status, 0, s.stderr);
  assert.match(s.stdout, /1\.\s+4x in 3 session\(s\)\s+Bash: ModuleNotFoundError/);
  assert.match(run(['show', '1']).stdout, /4 row\(s\) on record, 3 session\(s\)/);
  const before = errors();
  assert.match(run(lesson('error=/i/ :: too broad')).stdout, /too broad/);
  assert.match(run(lesson('error=/No module named requests/ :: wrong one')).stdout, /matches 0 of this candidate/);
  assert.match(run(lesson('command=/python3/ :: before the run')).stdout, /only error= triggers/);
  assert.match(run(lesson('error=/No module named PIL/ :: Run python3 -m pip install pillow first.', ['--dry-run'])).stdout, /would be applied/);
  assert.strictEqual(errors(), before);
});

test('a red doctor at scan disables auto-apply', () => {
  run(['scan'], { SELF_UPGRADE_DOCTOR: 'red' });
  assert.match(run(lesson('error=/No module named PIL/ :: Run python3 -m pip install pillow first.')).stdout, /doctor was red at scan/);
  assert.doesNotMatch(errors(), /Trigger/);
});

test('a good lesson is applied with a ledger row; finish on a red doctor takes its trigger out and keeps the entry', () => {
  run(['scan']);
  const a = run(lesson('error=/No module named PIL/ :: Run python3 -m pip install pillow first.'));
  assert.strictEqual(a.status, 0, a.stdout + a.stderr);
  assert.match(a.stdout, /applied .*KNOWLEDGE-905/);
  assert.match(errors(), /\*\*Trigger\*\*: error=\/No module named PIL\//);
  const row = ledger().find((r) => r.outcome === 'applied');
  assert.strictEqual(row.matched, 4);
  assert.notStrictEqual(row.sha_before, row.sha_after);
  assert.strictEqual(fs.existsSync(row.backup), true);
  const f = run(['finish'], { SELF_UPGRADE_DOCTOR: 'red' });
  assert.strictEqual(f.status, 1);
  assert.match(f.stdout, /0 applied, 1 rolled back/);
  assert.doesNotMatch(errors(), /\*\*Trigger\*\*/);
  assert.match(errors(), /## KNOWLEDGE-905: Pillow missing/);
});

test('undo takes back an applied lesson; skip moves a candidate to "Waiting on you"', () => {
  run(['scan']);
  assert.match(run(['skip', '1', 'short']).stderr, /usage/);
  run(['skip', '1', 'Not a lesson: the interpreter choice is a decision for the user.']);
  const f = run(['finish']);
  assert.strictEqual(f.status, 0, f.stderr);
  assert.match(f.stdout, /## Waiting on you\n- 4x in 3 session\(s\): Bash: ModuleNotFoundError.*decision for the user/);
  assert.match(run(['scan']).stdout, /set aside: Not a lesson/);
  // apply, then undo by id
  fs.writeFileSync(env.SELF_UPGRADE_SKIPS, '{}');
  run(['scan']);
  const a = run(['add-lesson', '--candidate', '1', '--title', 'Pillow missing, second wording', '--body', BODY, '--trigger', 'error=/No module named PIL/ :: Install pillow first.']);
  const id = /applied (\S+):/.exec(a.stdout)[1];
  assert.match(errors(), /\*\*Trigger\*\*/);
  assert.strictEqual(run(['undo', id]).status, 0);
  assert.doesNotMatch(errors(), /\*\*Trigger\*\*/);
  assert.match(run(['undo', id]).stdout, /already taken back/);
  assert.strictEqual(run(['undo', 'nope']).status, 1);
  // attach a trigger to a lesson the vault already holds; a second one on the same entry is refused
  run(['scan']);
  const ex = ['add-lesson', '--candidate', '1', '--existing', 'KNOWLEDGE-900', '--trigger', 'error=/No module named PIL/ :: Install pillow first.'];
  const e = run(ex);
  assert.match(e.stdout, /applied .*KNOWLEDGE-900 "Seed error"/, e.stdout + e.stderr);
  assert.match(run(ex).stdout, /already has a Trigger line/);
  assert.match(run([...ex.slice(0, 4), 'KNOWLEDGE-999', ...ex.slice(5)]).stdout, /is not an entry/);
  const report = fs.readdirSync(env.SELF_UPGRADE_REPORT_DIR);
  assert.strictEqual(report.length, 1);
});
