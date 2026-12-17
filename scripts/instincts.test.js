// node --test scripts/instincts.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'instincts-test-'));
const FILE = path.join(tmp, 'instincts.md');
const INFERRED = path.join(tmp, 'inferred');
fs.mkdirSync(INFERRED);
const env = { ...process.env, INSTINCTS_FILE: FILE, INFERRED_DIR: INFERRED, BASELINE_DATE: '2026-11-14',
  INSTINCT_MEMORY_ROOT: path.join(tmp, 'none'), INSTINCT_FEEDBACK_DIR: path.join(tmp, 'none'), INSTINCT_PREFS_FILE: path.join(tmp, 'none.md') };
const run = (...args) => spawnSync(process.execPath, [path.join(__dirname, 'instincts.js'), ...args], { env, encoding: 'utf8' });

const page = (pref, ev, conf, status = 'candidate') => `---\ntitle: "(inferred) ${pref}"\npreference: "${pref}"\nevidence_count: ${ev}\nconfidence: ${conf}\nstatus: ${status}\n---\nbody\n`;
function seed(rows) {
  fs.writeFileSync(FILE, `# Instincts\n\n## Active instincts\n\n<!-- Managed by scripts/instincts.js — table rows are parsed. Keep the header row. -->\n\n| confidence | evidence | last_confirmed | rule |\n|---|---|---|---|\n${rows.join('\n')}\n\n## See also\nlinks\n`);
}

process.env.INSTINCTS_FILE = FILE; process.env.INFERRED_DIR = INFERRED; process.env.BASELINE_DATE = '2026-11-14';
const inst = require('./instincts');
const cosine = (a, b) => (a[0] === b[0] ? 1 : 0); // test vectors: same first number = same rule

test('clusterExplicit keeps only statements made in two or more places', () => {
  const items = [
    { text: 'No AI attribution in commits, in this repo', place: 'project:a', ref: 'memory/a/x.md' },
    { text: 'Never add AI attribution to commits', place: 'vault', ref: 'personal/feedback/x.md', preferred: true },
    { text: 'No co-author line', place: 'project:b', ref: 'memory/b/x.md' },
    { text: 'Rule said twice in one project', place: 'project:c', ref: 'memory/c/1.md' },
    { text: 'Rule said twice in one project, again', place: 'project:c', ref: 'memory/c/2.md' },
    { text: 'Said once', place: 'project:d', ref: 'memory/d/1.md' },
  ];
  const clusters = inst.clusterExplicit(items, [[1], [1], [1], [2], [2], [3]], cosine);
  assert.strictEqual(clusters.length, 1);
  assert.deepStrictEqual({ rule: clusters[0].rule, evidence: clusters[0].evidence, places: clusters[0].places },
    { rule: 'Never add AI attribution to commits', evidence: 3, places: 3 });
});

test('mergeExplicit: 3 places inject, 2 places stay a candidate, retired and unsafe rules are skipped', () => {
  const rows = [];
  const retired = [{ date: '2026-11-01', rule: 'Old retired rule', reason: 'wrong', source: 'explicit: memory/z/old.md' }];
  const out = inst.mergeExplicit(rows, retired, [
    { rule: 'Three places', evidence: 4, places: 3, refs: ['a', 'b', 'c', 'd'] },
    { rule: 'Two places', evidence: 2, places: 2, refs: ['e', 'f'] },
    { rule: 'Reworded but same source as a retired rule', evidence: 2, places: 2, refs: ['memory/z/old.md', 'g'] },
    { rule: 'Just rm -rf the folder', evidence: 3, places: 3, refs: ['h', 'i', 'j'] },
  ]);
  assert.deepStrictEqual(out, { added: 2, confirmed: 0, skipped: 2 });
  assert.deepStrictEqual(rows.map((r) => [r.rule, r.confidence]), [['Three places', 0.8], ['Two places', 0.6]]);
  assert.strictEqual(rows[0].source, 'explicit: a; b; c; +1 more');
  // a second sync confirms instead of duplicating
  assert.deepStrictEqual(inst.mergeExplicit(rows, retired, [{ rule: 'Three places, reworded', evidence: 5, places: 3, refs: ['a', 'x'] }]), { added: 0, confirmed: 1, skipped: 0 });
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[0].evidence, 5);
});

test('behavior-mine counts only real denials as rejections', () => {
  const { countRejections } = require('./behavior-mine');
  const rows = [
    { ts: '2026-11-10T00:00:00Z', tool: 'Bash', kind: 'ask' },
    { ts: '2026-11-10T00:00:00Z', tool: 'Bash', signal: 'pre-hook-deny', hook: 'bash-safety-gate' },
    { ts: '2026-11-10T00:00:00Z', tool: 'PowerShell', kind: 'deny' },
    { ts: '2026-09-01T00:00:00Z', tool: 'PowerShell', kind: 'deny' },
  ];
  assert.deepStrictEqual(countRejections(rows, Date.parse('2026-10-15T00:00:00Z')), { total: 1, byTool: { PowerShell: 1 }, asks: 1, hook_denies: 1 });
});

test('behavior-mine reads a desktop quote-reply as the user\'s own words, not the quoted text', async () => {
  const { mineTranscript } = require('./behavior-mine');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bmine-'));
  const f = path.join(dir, 's1.jsonl');
  const said = (ts, text) => ({ type: 'assistant', timestamp: ts, cwd: '/p/demo', message: { content: [{ type: 'text', text }] } });
  const human = (ts, content) => ({ type: 'user', origin: { kind: 'human' }, timestamp: ts, cwd: '/p/demo', message: { content } });
  const rows = [
    said('2026-12-01T10:00:00Z', 'Here is the full draft of your email, ready to send whenever you like.'),
    human('2026-12-01T10:01:00Z', '<!-- reply -->\n> Ready to send it?\n\nno, make it shorter'),
    said('2026-12-01T10:02:00Z', 'Shorter draft done. You should stop here instead of adding more detail.'),
    human('2026-12-01T10:03:00Z', '<!-- reply 2 -->\n> You should stop here instead of adding more detail.\n\nsounds good'),
    human('2026-12-01T10:04:00Z', '<command-name>/x</command-name>'),
  ];
  fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const acc = { corrections: [], reprompts: 0, toolSeqBySession: {}, hourHist: {}, projectActivity: {} };
  await mineTranscript(f, acc);
  fs.rmSync(dir, { recursive: true });
  assert.deepStrictEqual(acc.corrections.map((c) => c.text), ['no, make it shorter']); // the quoted "should ... instead" is not the user's
  assert.strictEqual(acc.projectActivity.demo, 2); // both quote-replies count; the <command-name> turn does not
});

test('sync reads a 4-column table, writes 5 columns, and reinforces only on new evidence', () => {
  seed(['| 0.90 | 3 | 2026-11-07 | prefer concise communication |']);
  fs.writeFileSync(path.join(INFERRED, 'prefer-concise-communication.md'), page('prefer concise communication', 3, 'MEDIUM'));
  let r = run('sync', '--no-explicit');
  assert.strictEqual(r.status, 0, r.stderr);
  let row = inst.readRows().rows[0];
  assert.strictEqual(row.confidence, 0.84, 'no new correction: the row decays (0.90 x 0.93, stored to 2 places)');
  assert.strictEqual(row.source, 'inferred:prefer-concise-communication');
  fs.writeFileSync(path.join(INFERRED, 'prefer-concise-communication.md'), page('prefer concise communication', 4, 'MEDIUM'));
  run('sync', '--no-explicit');
  row = inst.readRows().rows[0];
  assert.deepStrictEqual([row.confidence, row.evidence, row.last_confirmed], [0.94, 4, '2026-11-14']);
});

test('render prints only rows at or above 0.70', () => {
  seed(['| 0.80 | 5 | 2026-11-14 | injected rule | explicit: a; b |', '| 0.60 | 2 | 2026-11-14 | candidate rule | explicit: c; d |']);
  const out = run('render').stdout;
  assert.match(out, /top 1\)/);
  assert.match(out, /injected rule {2}\(0\.80\)/);
  assert.doesNotMatch(out, /candidate rule/);
});

test('retire moves the row, marks the inferred page, and sync never re-adds it', () => {
  seed(['| 0.90 | 3 | 2026-11-14 | prefer concise communication | inferred:prefer-concise-communication |', '| 0.80 | 5 | 2026-11-14 | another rule | explicit: a; b |']);
  fs.writeFileSync(path.join(INFERRED, 'prefer-concise-communication.md'), page('prefer concise communication', 9, 'MEDIUM'));
  assert.strictEqual(run('retire', 'no such rule').status, 1, 'no match changes nothing');
  assert.strictEqual(run('retire', 'e').status, 1, 'an ambiguous match changes nothing');
  assert.strictEqual(inst.readRows().rows.length, 2);
  const r = run('retire', 'concise', '--reason', 'CLAUDE.md already says it');
  assert.strictEqual(r.status, 0, r.stderr);
  let state = inst.readRows();
  assert.deepStrictEqual(state.rows.map((x) => x.rule), ['another rule']);
  assert.deepStrictEqual(state.retired.map((x) => [x.rule, x.reason]), [['prefer concise communication', 'CLAUDE.md already says it']]);
  assert.match(fs.readFileSync(path.join(INFERRED, 'prefer-concise-communication.md'), 'utf8'), /^status: retired$/m);
  // even if the page were MEDIUM and not marked, the Retired table blocks it
  fs.writeFileSync(path.join(INFERRED, 'prefer-concise-communication.md'), page('prefer concise communication', 12, 'MEDIUM'));
  run('sync', '--no-explicit');
  state = inst.readRows();
  assert.deepStrictEqual(state.rows.map((x) => x.rule), ['another rule']);
  assert.strictEqual(state.retired.length, 1);
  assert.match(run('list').stdout, /1 injected.*0 candidate\(s\), 1 retired/);
  assert.match(run('why', 'another').stdout, /source: a\n\s+source: b/);
});
