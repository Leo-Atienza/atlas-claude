'use strict';
// Checks for scripts/context-search.js and the ref/first-message pin in hooks/compact-checkpoint.js,
// on a synthetic transcript shaped like Claude Code's JSONL (one compaction in the middle).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// smoke-test.sh exports ATLAS_HOOK_FIXTURE=1, and a fixture session's compaction is never logged (WP0.5). The compaction
// tests below write their own log in a temp folder, so the flag would hide the row they check.
delete process.env.ATLAS_HOOK_FIXTURE;
const { parseTranscript, search, show, parseRef } = require('./context-search');

const human = (text) => ({ type: 'user', origin: { kind: 'human' }, message: { content: text } });
const LINES = [
  human('Build the login page with Better Auth'),                                                   // m1
  { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test' } }] } }, // m2
  { type: 'user', message: { content: [{ type: 'tool_result', is_error: true, content: 'Error: ECONNREFUSED 127.0.0.1:5432' }] } }, // m3
  { type: 'user', isMeta: true, message: { content: 'skill body, not conversation' } },             // m4 (skipped)
  { type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'auto', preTokens: 400, postTokens: 40 } }, // m5
  { type: 'user', isCompactSummary: true, message: { content: 'Summary: login page in progress' } }, // m6
  human('now add the signup page'),                                                                 // m7
];
const RAW = LINES.map((o) => JSON.stringify(o)).join('\n') + '\nnot json\n';

test('parse: roles, refs, boundary; meta messages skipped', () => {
  const p = parseTranscript(RAW);
  assert.deepStrictEqual(p.messages.map((m) => `${m.ref}:${m.role}`),
    ['m1:user', 'm2:assistant', 'm3:tool', 'm6:summary', 'm7:user']);
  assert.deepStrictEqual(p.boundaries.map((b) => [b.ref, b.preTokens, b.postTokens]), [['m5', 400, 40]]);
});

test('search: all terms must match, pre-compact flagged, role filter, limit keeps newest', () => {
  const p = parseTranscript(RAW);
  const r = search(p, ['econnrefused', '5432']);
  assert.strictEqual(r.total, 1);
  assert.deepStrictEqual([r.hits[0].ref, r.hits[0].role, r.hits[0].preCompact], ['m3', 'tool', true]);
  assert.strictEqual(search(p, ['econnrefused', 'nope']).total, 0);
  assert.deepStrictEqual(search(p, ['page'], { role: 'user' }).hits.map((h) => h.ref), ['m1', 'm7']);
  assert.deepStrictEqual(search(p, ['page'], { limit: 1 }).hits.map((h) => h.ref), ['m7']);
  assert.strictEqual(search(p, ['signup']).hits[0].preCompact, false);
});

test('show: single refs and ranges return exact text; long text is capped', () => {
  const p = parseTranscript(RAW);
  assert.deepStrictEqual(show(p, ['m1-m3']).map((m) => m.ref), ['m1', 'm2', 'm3']);
  assert.match(show(p, ['m2'])[0].text, /\[tool_use Bash\] \{"command":"npm test"\}/);
  assert.match(show(p, ['m7'], { max: 5 })[0].text, /^now a\n… \[18 more chars/);
  assert.deepStrictEqual(parseRef('m30-m20'), [20, 30]);
  assert.throws(() => parseRef('x1'), /bad ref/);
});

test('compact-checkpoint: pins the first message with its ref and points at the transcript', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-search-'));
  const transcript = path.join(dir, 't.jsonl');
  // 12 human messages: the first falls outside the last-8 window, so it must be pinned separately.
  const many = [human('TASK: migrate the API to v2'), ...Array.from({ length: 11 }, (_, i) => human(`step ${i}`))];
  fs.writeFileSync(transcript, many.map((o) => JSON.stringify(o)).join('\n'));
  const lib = require('../hooks/lib');
  const realCache = lib.paths.cache;
  lib.paths.cache = dir;
  let injected = '';
  const realInject = lib.injectContext;
  lib.injectContext = (t) => { injected = t; };
  try {
    delete require.cache[require.resolve('../hooks/compact-checkpoint')];
    const cp = require('../hooks/compact-checkpoint');
    cp.save({ session_id: 'testsid', transcript_path: transcript });
    cp.restore({ session_id: 'testsid' });
  } finally {
    lib.paths.cache = realCache;
    lib.injectContext = realInject;
    delete require.cache[require.resolve('../hooks/compact-checkpoint')];
  }
  assert.match(injected, /FIRST message of this session \(m1\)[^\n]*TASK: migrate the API to v2/);
  assert.match(injected, /1\. \(m5\) "step 3"/);
  assert.match(injected, /context-search\.js search <terms> --file ".*t\.jsonl"/);
});

test('search: --any, --regex, --rank', () => {
  const p = parseTranscript(RAW);
  assert.deepStrictEqual(search(p, ['signup', 'econnrefused'], { any: true }).hits.map((h) => h.ref), ['m3', 'm7']);
  assert.deepStrictEqual(search(p, ['5432|signup'], { regex: true }).hits.map((h) => h.ref), ['m3', 'm7']);
  // m1 and m6 each hold "login" and "page" once: equal scores, so the newer one ranks first
  assert.deepStrictEqual(search(p, ['login', 'page'], { rank: true }).hits.map((h) => h.ref), ['m6', 'm1']);
  const twice = parseTranscript([human('page'), human('page page'), human('other')].map((o) => JSON.stringify(o)).join('\n'));
  assert.deepStrictEqual(search(twice, ['page'], { rank: true }).hits.map((h) => h.ref), ['m2', 'm1']);
});

test('show --around counts messages, not lines', () => {
  const p = parseTranscript(RAW);
  // m6's neighbours are m3 (m4 is meta, m5 a boundary: neither is a message) and m7
  assert.deepStrictEqual(show(p, ['m6'], { around: 1 }).map((m) => m.ref), ['m3', 'm6', 'm7']);
});

test('report: doctrine hit rates and searches in compacted sessions', () => {
  const { report } = require('./context-search');
  const r = report([
    { event: 'compaction', session: 'a', has_open_objectives: true, has_task_as_of: false, at: 'x', n: 1 },
    { event: 'compaction', session: 'b', has_open_objectives: false, has_task_as_of: false, at: 'x', n: 1 },
    { event: 'context-search', session: 'a' },
    { event: 'context-search', session: 'z' },
  ]);
  assert.deepStrictEqual([r.compactions, r.open_objectives_line, r.task_as_of_label, r.searches, r.searches_in_compacted_sessions],
    [2, '50%', '0%', 2, 1]);
});

test('task list replay: update_plan items/advance/done/start and TodoWrite', () => {
  const { applyTaskCall } = require('../hooks/compact-checkpoint');
  const UP = 'mcp__ccd_turn__update_plan';
  let l = applyTaskCall([], UP, { items: [{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'pending' }, { content: 'c', status: 'pending' }] });
  l = applyTaskCall(l, UP, { advance: true });
  assert.deepStrictEqual(l.map((t) => t.status), ['completed', 'in_progress', 'pending']);
  l = applyTaskCall(l, UP, { done: [2], start: 3 });
  assert.deepStrictEqual(l.map((t) => t.status), ['completed', 'completed', 'in_progress']);
  l = applyTaskCall(l, 'TodoWrite', { todos: [{ content: 'x', status: 'pending' }] });
  assert.deepStrictEqual(l, [{ content: 'x', status: 'pending' }]);
  assert.strictEqual(applyTaskCall(l, 'Bash', { command: 'ls' }), l);
});

test('compact-checkpoint: carries unfinished tasks and logs the compaction outcome', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-cp2-'));
  const transcript = path.join(dir, 't.jsonl');
  const plan = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__ccd_turn__update_plan',
    input: { items: [{ content: 'write tests', status: 'completed' }, { content: 'ship it', status: 'in_progress' }] } }] } };
  const before = [human('do the thing'), plan];
  fs.writeFileSync(transcript, before.map((o) => JSON.stringify(o)).join('\n'));
  const lib = require('../hooks/lib');
  const realCache = lib.paths.cache, realInject = lib.injectContext;
  lib.paths.cache = dir;
  let injected = '';
  lib.injectContext = (t) => { injected = t; };
  try {
    delete require.cache[require.resolve('../hooks/compact-checkpoint')];
    const cp = require('../hooks/compact-checkpoint');
    cp.save({ session_id: 's2', transcript_path: transcript });
    // the compaction happens: boundary + summary get appended, then SessionStart "compact" restores
    fs.appendFileSync(transcript, '\n' + [
      { type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'manual', preTokens: 900, postTokens: 90 } },
      { type: 'user', isCompactSummary: true, message: { content: 'Goal: x\nOpen objectives: ship it (m1)\nTASK AS OF THIS SUMMARY: y' } },
    ].map((o) => JSON.stringify(o)).join('\n'));
    cp.restore({ session_id: 's2', transcript_path: transcript });
  } finally {
    lib.paths.cache = realCache;
    lib.injectContext = realInject;
    delete require.cache[require.resolve('../hooks/compact-checkpoint')];
  }
  assert.match(injected, /- \[in_progress\] ship it/);
  assert.doesNotMatch(injected, /write tests/);
  const log = fs.readFileSync(path.join(dir, 'compaction-log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.strictEqual(log.length, 1);
  assert.deepStrictEqual([log[0].trigger, log[0].pre_tokens, log[0].post_tokens, log[0].has_open_objectives, log[0].has_task_as_of],
    ['manual', 900, 90, true, true]);
});

test('compact-checkpoint: boundary not yet written at restore → no row then, backfilled later, never the stale boundary', () => {
  // Claude Code appends the compact_boundary record only after the SessionStart "compact" hooks finish
  // (seen in desktop and headless sessions), so restore cannot see its own boundary.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-cp3-'));
  const transcript = path.join(dir, 't.jsonl');
  const logFile = path.join(dir, 'compaction-log.jsonl');
  const rows = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
  const compaction = (pre, post, summary) => '\n' + [
    { type: 'system', subtype: 'compact_boundary', timestamp: '2026-11-10T04:10:37.988Z', compactMetadata: { trigger: 'auto', preTokens: pre, postTokens: post } },
    { type: 'user', isCompactSummary: true, message: { content: summary } },
  ].map((o) => JSON.stringify(o)).join('\n');
  fs.writeFileSync(transcript, JSON.stringify(human('do the thing')));
  const lib = require('../hooks/lib');
  const realCache = lib.paths.cache, realInject = lib.injectContext;
  lib.paths.cache = dir;
  let injected = '';
  lib.injectContext = (t) => { injected = t; };
  try {
    delete require.cache[require.resolve('../hooks/compact-checkpoint')];
    const cp = require('../hooks/compact-checkpoint');
    const ckpt = () => JSON.parse(fs.readFileSync(path.join(dir, 'compact-checkpoint-s3.json'), 'utf8'));
    cp.save({ session_id: 's3', transcript_path: transcript });
    cp.restore({ session_id: 's3', transcript_path: transcript }); // compaction #1: boundary not in the file yet
    assert.match(injected, /do the thing/, 'restore still injects the checkpoint');
    assert.strictEqual(rows().length, 0);
    assert.deepStrictEqual(ckpt().log_pending, { n: 1, boundary_index: 0 });

    fs.appendFileSync(transcript, compaction(900, 90, 'Open objectives: x\nTASK AS OF THIS SUMMARY: y'));
    cp.save({ session_id: 's3', transcript_path: transcript }); // compaction #2 starts: #1 is settled first
    assert.deepStrictEqual(rows().map((r) => [r.n, r.ref, r.pre_tokens, r.post_tokens, r.at]), [[1, 'm2', 900, 90, '2026-11-10T04:10:37.988Z']]);
    cp.restore({ session_id: 's3', transcript_path: transcript }); // only #1's boundary is there: must not be logged as #2
    assert.strictEqual(rows().length, 1);

    fs.appendFileSync(transcript, compaction(800, 80, 'no doctrine lines'));
    cp.settleAll(); // what context-search.js report runs before reading the log
    cp.settleAll();
    assert.deepStrictEqual(rows().map((r) => [r.n, r.ref, r.pre_tokens, r.post_tokens, r.has_open_objectives]),
      [[1, 'm2', 900, 90, true], [2, 'm4', 800, 80, false]]);
    assert.strictEqual(ckpt().log_pending, undefined);

    // a compaction that never wrote a boundary (failed after PreCompact) stops being retried after an hour, with no row
    fs.writeFileSync(path.join(dir, 'compact-checkpoint-s4.json'), JSON.stringify({
      saved_at: new Date(Date.now() - 2 * 3600e3).toISOString(), compactions: 1, transcript_path: transcript, log_pending: { n: 1, boundary_index: 9 } }));
    cp.settleAll();
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'compact-checkpoint-s4.json'), 'utf8')).log_pending, undefined);
    assert.strictEqual(rows().length, 2);
  } finally {
    lib.paths.cache = realCache;
    lib.injectContext = realInject;
    delete require.cache[require.resolve('../hooks/compact-checkpoint')];
  }
});

test('isHuman: origin when stamped (desktop), plain user text when not (headless -p)', () => {
  const { isHuman } = require('../hooks/compact-checkpoint');
  assert.strictEqual(isHuman(human('hi')), true);
  assert.strictEqual(isHuman({ type: 'user', origin: { kind: 'task-notification' }, message: { content: 'x' } }), false);
  assert.strictEqual(isHuman({ type: 'user', origin: { kind: 'peer' }, message: { content: 'x' } }), false);
  assert.strictEqual(isHuman({ type: 'user', message: { content: 'plan the refactor' } }), true);
  assert.strictEqual(isHuman({ type: 'user', message: { content: '<command-name>/compact</command-name>' } }), false);
  assert.strictEqual(isHuman({ type: 'user', isCompactSummary: true, message: { content: 'Summary' } }), false);
  assert.strictEqual(isHuman({ type: 'user', message: { content: [{ type: 'tool_result', content: 'ok' }] } }), false);
});
