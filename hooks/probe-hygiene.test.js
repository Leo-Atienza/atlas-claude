// probe-hygiene.test.js — node --test (WP0.5). A probe session (the fixture flag, a fixture session id, or a cwd under
// ~/atlas-runs) leaves no row in the covered logs; the same payload from any other folder does.
//
// Every process below runs with a temporary home, so the live ~/.claude/logs and the vault are never written.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REAL_ID = '11111111-2222-4333-8444-555555555555';

/** A temp home with a run folder, a near-miss folder, an ordinary project, one lesson trigger and a tripped Ollama breaker. */
function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-hygiene-'));
  const dirs = { probe: path.join(home, 'atlas-runs', 'spikes', 'x'), near: path.join(home, 'atlas-runs2'), real: path.join(home, 'work') };
  for (const d of [...Object.values(dirs), path.join(home, '.claude', 'logs'), path.join(home, '.claude', 'cache')]) fs.mkdirSync(d, { recursive: true });
  const eng = path.join(home, 'Documents', 'Wiki', 'wiki', 'engineering');
  fs.mkdirSync(eng, { recursive: true });
  fs.writeFileSync(path.join(eng, 'errors.md'), '## KNOWLEDGE-900: Planted\n**Date**: 2026-11-01 | **Type**: error | **Tags**: #t\n\nBody.\n**Trigger**: error=/PLANTED_PROBE_ERROR/ :: Fix it.\n\n---\n');
  // No local-LLM call: both session-end writers skip a model whose breaker is open.
  const models = {};
  for (const m of ['qwen2.5:7b', require('./lib/ollama').MODELS.deep]) models[m] = { failures: [], opened_at: Date.now() };
  fs.writeFileSync(path.join(home, '.claude', 'cache', 'ollama-breaker.json'), JSON.stringify({ models }));
  return { home, ...dirs };
}

function run(h, script, { payload, args = [], cwd, flag = false, env = {} }) {
  const e = { ...process.env, HOME: h.home, USERPROFILE: h.home, ...env };
  for (const k of ['ATLAS_HOOK_FIXTURE', 'CLAUDE_SESSION_ID', 'CLAUDE_CODE_SESSION_ID', 'KNOWLEDGE_VAULT_DIR', 'ATLAS_VAULT', 'ATLAS_WIKI_ROOT', 'WIKI_LINT_VAULT', 'LESSON_HITS', 'LESSON_INDEX']) delete e[k];
  if (flag) e.ATLAS_HOOK_FIXTURE = '1';
  const r = spawnSync(process.execPath, script ? [path.join(ROOT, script), ...args] : args, { input: payload ? JSON.stringify(payload) : '', cwd: cwd || h.real, env: e, encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, `${script || args[0]} exited ${r.status}: ${r.stderr}`);
  return r;
}
const rows = (h, name) => { try { return fs.readFileSync(path.join(h.home, '.claude', 'logs', name), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
const exists = (h, name) => fs.existsSync(path.join(h.home, '.claude', 'logs', name));
const walk = (dir) => { try { return fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.md')); } catch { return []; } };

// One entry per writer: how a session reaches it, and the logs it must fill (from a real folder) or leave alone (from a probe).
const big = path.join(os.tmpdir(), 'probe-hygiene-big.txt');
const DENIED = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'rm planted.txt' } };
const WRITERS = {
  'harness-event-log.js': { logs: ['harness-events.jsonl'], script: 'hooks/harness-event-log.js', payload: { hook_event_name: 'ConfigChange', source: 'user_settings', file_path: 'x' } },
  'tool-failure-handler.js': { logs: ['tool-failures.jsonl', 'lesson-hits.jsonl', 'error-patterns.json', 'tool-health.json', 'hook-health.jsonl'], script: 'hooks/tool-failure-handler.js', payload: { hook_event_name: 'PostToolUseFailure', tool_name: 'Grep', tool_input: { pattern: 'x' }, error: 'PLANTED_PROBE_ERROR' } },
  'user-rejection-log.js': { logs: ['user-rejections.jsonl'], script: 'hooks/user-rejection-log.js', payload: { hook_event_name: 'PermissionDenied', tool_name: 'Bash', tool_input: { command: 'x' }, reason: 'planted' } },
  'post-tool-router.js, Agent': { logs: ['subagent-stats.jsonl', 'tool-call-counts.json'], script: 'hooks/post-tool-router.js', payload: { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: { prompt: 'x', description: 'x' }, tool_response: { content: 'ok' } } },
  'post-tool-router.js, Read': { logs: ['local-llm-candidates.jsonl'], script: 'hooks/post-tool-router.js', payload: { hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: big }, tool_response: { content: 'ok' } } },
  'skill-usage-log.js, Skill': { logs: ['skill-usage.jsonl'], script: 'hooks/pre-tool-router.js', payload: { hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'planted' } } },
  'skill-usage-log.js, slash': { logs: ['skill-usage.jsonl'], script: 'hooks/skill-usage-log.js', payload: { hook_event_name: 'UserPromptSubmit', prompt: '/done' } },
  'bash-safety-gate.js, router': { logs: ['safety-hook-counts.json', 'user-rejections.jsonl'], script: 'hooks/pre-tool-router.js', payload: DENIED },
  'bash-safety-gate.js, alone': { logs: ['safety-hook-counts.json', 'user-rejections.jsonl'], script: 'hooks/bash-safety-gate.js', payload: DENIED },
  'session-end.js': { logs: ['session-end.jsonl'], vault: true, script: 'scripts/session-end.js', payload: { hook_event_name: 'SessionEnd', reason: 'other' } },
  // These three never see a hook payload: the folder they run in decides.
  'task-outcome.js': { logs: ['scheduled-outcomes.jsonl'], script: 'scripts/task-outcome.js', args: ['planted-task', 'OK', 'x'] },
  'local-llm-task.js': { logs: ['delegations.jsonl'], args: ['-e', `require(${JSON.stringify(path.join(ROOT, 'scripts/lib/local-llm-task.js'))}).logDelegation({ task: 'planted' })`] },
  'atlas-action-graph.js stop': { logs: ['action-graph-stats.jsonl'], script: 'hooks/atlas-action-graph.js', args: ['stop', REAL_ID] },
};

function fire(h, w, cwd, { flag = false, sessionId = REAL_ID } = {}) {
  const transcript = path.join(h.home, `${sessionId}.jsonl`);
  const line = (type, text) => JSON.stringify({ type, cwd, timestamp: new Date().toISOString(), message: { role: type, content: text } });
  if (w.vault) {
    fs.writeFileSync(transcript, [line('user', 'one'), line('assistant', 'a'), line('user', 'two'), line('assistant', 'b')].join('\n') + '\n');
    // wiki-session-log.js skips an idle session; a commit in the per-folder handoff makes this one worth an entry.
    const dir = path.join(h.home, '.claude', 'handoffs');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${require('./lib/slug').cwdSlug(cwd)}.md`), 'recent_commits:\n  abc planted\n\nbranch: main\nuncommitted_changes: 1\n');
  }
  run(h, w.script, { payload: w.payload && { session_id: sessionId, cwd, transcript_path: transcript, ...w.payload }, args: w.args, cwd: w.payload ? h.real : cwd, flag });
}

fs.writeFileSync(big, 'x'.repeat(20000));

for (const [name, w] of Object.entries(WRITERS)) {
  test(`${name}: a real folder leaves rows, a probe leaves none`, () => {
    const vaultPages = (h) => walk(path.join(h.home, 'Documents', 'Wiki', 'wiki', 'session-log')).length;

    const real = makeHome();
    fire(real, w, real.real);
    for (const log of w.logs) assert.ok(rows(real, log) > 0, `${log} must get a row from an ordinary session`);
    if (w.vault) assert.equal(vaultPages(real), 2, 'the vault gets the daily entry and the transcript');

    const byFolder = makeHome();
    fire(byFolder, w, byFolder.probe);
    for (const log of w.logs) assert.equal(exists(byFolder, log), false, `${log} written by a session in ~/atlas-runs`);
    if (w.vault) assert.equal(vaultPages(byFolder), 0);

    const byFlag = makeHome();
    fire(byFlag, w, byFlag.real, { flag: true });
    for (const log of w.logs) assert.equal(exists(byFlag, log), false, `${log} written under ATLAS_HOOK_FIXTURE=1`);
    if (w.vault) assert.equal(vaultPages(byFlag), 0);
  });
}

test('the run folder is matched as a folder, in every spelling Windows and Git Bash use', { skip: process.platform !== 'win32' }, () => {
  const h = makeHome();
  const script = `const l = require(${JSON.stringify(path.join(ROOT, 'hooks/lib.js'))});
    const p = ${JSON.stringify(h.home)}.replace(/\\\\/g, '/');
    const gitBash = p.replace(/^([A-Za-z]):/, (_, d) => '/' + d.toLowerCase());
    console.log(JSON.stringify([p + '/atlas-runs', p + '/atlas-runs/', p + '/ATLAS-runs/spikes/x', p.replace(/\\//g, '\\\\') + '\\\\atlas-runs\\\\x', gitBash + '/atlas-runs/x',
      p + '/atlas-runs2', p + '/work', p + '/work/atlas-runs', '', null, undefined].map((c) => l.inRunFolder(c))));`;
  const out = JSON.parse(run(h, null, { args: ['-e', script] }).stdout);
  assert.deepEqual(out, [true, true, true, true, true, false, false, false, false, false, false]);
});

test('a session in ~/atlas-runs2 or with no cwd in its payload still leaves rows', () => {
  const w = WRITERS['harness-event-log.js'];
  for (const cwd of ['near', null]) {
    const h = makeHome();
    run(h, w.script, { payload: { session_id: REAL_ID, ...(cwd ? { cwd: h[cwd] } : {}), ...w.payload } });
    assert.equal(rows(h, 'harness-events.jsonl'), 1);
  }
});

test('records of what was blocked, broken or moved are kept in a probe too', () => {
  const h = makeHome();
  const script = `const l = require(${JSON.stringify(path.join(ROOT, 'hooks/lib.js'))}); const path = require('path');
    for (const f of ['security-bypass.jsonl', 'project-trash.jsonl', 'idle-wrap.jsonl']) l.appendLine(path.join(l.paths.logs, f), '{}');
    l.logModuleError('router', 'mod', new Error('boom'));
    l.appendLine(path.join(l.paths.logs, 'tool-failures.jsonl'), '{}');
    l.appendLine(path.join(${JSON.stringify(h.home)}, 'tool-failures.jsonl'), '{}');`;
  run(h, null, { args: ['-e', script], cwd: h.probe, flag: true });
  for (const f of ['security-bypass.jsonl', 'project-trash.jsonl', 'idle-wrap.jsonl', 'hook-errors.log']) assert.equal(rows(h, f), 1, f);
  assert.equal(exists(h, 'tool-failures.jsonl'), false);
  assert.ok(fs.existsSync(path.join(h.home, 'tool-failures.jsonl')), 'the same name outside the live log folder is not guarded');
});

test('a probe folder keeps live behaviour: the failure hook still answers, and only once per lesson', () => {
  const h = makeHome();
  const w = WRITERS['tool-failure-handler.js'];
  const call = () => run(h, w.script, { payload: { session_id: REAL_ID, cwd: h.probe, ...w.payload } }).stdout;
  assert.match(call(), /KNOWN ERROR \(KNOWLEDGE-900/);
  assert.doesNotMatch(call(), /KNOWN ERROR/);
});

test('a probe compaction leaves no pending row for a later session to write', () => {
  for (const [folder, pending] of [['real', true], ['probe', false]]) {
    const h = makeHome();
    const transcript = path.join(h.home, 't.jsonl');
    fs.writeFileSync(transcript, JSON.stringify({ type: 'user', message: { role: 'user', content: 'hello' } }) + '\n');
    run(h, 'hooks/compact-checkpoint.js', { args: ['save'], payload: { session_id: REAL_ID, cwd: h[folder], transcript_path: transcript, hook_event_name: 'PreCompact' } });
    const cp = JSON.parse(fs.readFileSync(path.join(h.home, '.claude', 'cache', `compact-checkpoint-${REAL_ID}.json`), 'utf8'));
    assert.equal(Boolean(cp.log_pending), pending, folder);
    assert.equal(cp.compactions, 1);
  }
});

test('the session-start token median skips sessions that ran in ~/atlas-runs', () => {
  const h = makeHome();
  const session = (slug, cwd, tokens) => {
    const dir = path.join(h.home, '.claude', 'projects', slug);
    fs.mkdirSync(dir, { recursive: true });
    const ts = new Date().toISOString();
    fs.writeFileSync(path.join(dir, `${slug}.jsonl`), [{ type: 'user', cwd, timestamp: ts }, { type: 'assistant', cwd, timestamp: ts, message: { usage: { input_tokens: tokens } } }].map((o) => JSON.stringify(o)).join('\n') + '\n');
  };
  session('work', h.real, 1000);
  session('runs', h.probe, 9000);
  const out = JSON.parse(run(h, null, { args: ['-e', `console.log(JSON.stringify(require(${JSON.stringify(path.join(ROOT, 'scripts/reliability-trend.js'))}).sessionStartTokens(7)))`] }).stdout);
  assert.deepEqual(out, { median_tokens: 1000, p90_tokens: 1000, n: 1 });
});

/** A two-turn transcript that starts in one folder and ends in another. */
function movedSession(h, from, to, id) {
  const dir = path.join(h.home, '.claude', 'projects', id);
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `${id}.jsonl`);
  const old = new Date(Date.now() - 90 * 60000);
  const line = (type, cwd, text) => JSON.stringify({ type, cwd, timestamp: old.toISOString(), message: { role: type, content: text } });
  fs.writeFileSync(f, [line('user', from, 'one'), line('assistant', from, 'a'), line('user', to, 'two'), line('assistant', to, 'b')].join('\n') + '\n');
  fs.utimesSync(f, old, old);
  return f;
}

test('a session belongs to the folder it started in: ending inside ~/atlas-runs does not make it a probe', () => {
  for (const [from, to, kept] of [['real', 'probe', true], ['probe', 'real', false]]) {
    const h = makeHome();
    const transcript = movedSession(h, h[from], h[to], REAL_ID);
    const idle = run(h, 'hooks/lib/idle-wrap.js', { args: ['--dry-run'] }).stdout;
    assert.equal(idle.includes(REAL_ID), kept, `idle sweep, ${from} to ${to}`);
    run(h, 'scripts/session-end.js', { payload: { session_id: REAL_ID, cwd: h[to], transcript_path: transcript, hook_event_name: 'SessionEnd', reason: 'other' } });
    assert.equal(rows(h, 'session-end.jsonl'), kept ? 1 : 0, `session-end row, ${from} to ${to}`);
    const steps = kept ? JSON.parse(fs.readFileSync(path.join(h.home, '.claude', 'logs', 'session-end.jsonl'), 'utf8')).ran.map((s) => s.name) : [];
    assert.deepEqual(steps, kept ? ['handoff', 'wiki-log', 'transcript'] : []);
    // A real session's handoff goes where it ended, as before; a probe's never lands in a real project's folder.
    const handoffs = (folder) => fs.existsSync(path.join(h.home, '.claude', 'handoffs', require('./lib/slug').cwdSlug(h[folder])));
    assert.deepEqual([handoffs('real'), handoffs('probe')], [false, true], `handoff folder, ${from} to ${to}`);
  }
});

test('task-outcome fails loudly when its row cannot be written', () => {
  const h = makeHome();
  fs.mkdirSync(path.join(h.home, '.claude', 'logs', 'scheduled-outcomes.jsonl')); // a folder in the way: the append throws
  const env = { ...process.env, HOME: h.home, USERPROFILE: h.home };
  delete env.ATLAS_HOOK_FIXTURE;
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/task-outcome.js'), 'planted-task', 'OK', 'x'], { cwd: h.real, env, encoding: 'utf8', timeout: 60000 });
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /TASK_OK/);
});

test('idle-wrap: a live sweep never sees a probe session; the canary override sees only those', async () => {
  const h = makeHome();
  const old = new Date(Date.now() - 90 * 60000);
  for (const [id, cwd] of [['aaaa-real', h.real], ['bbbb-probe', h.probe]]) {
    const dir = path.join(h.home, '.claude', 'projects', id);
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `${id}.jsonl`);
    fs.writeFileSync(f, JSON.stringify({ type: 'user', cwd, timestamp: old.toISOString(), message: { role: 'user', content: 'hi' } }) + '\n');
    fs.utimesSync(f, old, old);
  }
  const list = (opts) => run(h, 'hooks/lib/idle-wrap.js', { args: ['--dry-run'], ...opts }).stdout;
  const CANARY = { ATLAS_IDLE_WRAP_CANARY: '1' };
  assert.match(list(), /aaaa-real[\s\S]*\n1 idle session/);
  assert.match(list({ flag: true }), /^0 idle session/);
  assert.match(list({ flag: true, env: CANARY }), /bbbb-probe[\s\S]*\n1 idle session/);

  // The module itself, as session-start-router calls it: live throttle stamp untouched, sweep detached.
  run(h, null, { args: ['-e', `require(${JSON.stringify(path.join(ROOT, 'hooks/lib/idle-wrap.js'))}).run({ session_id: 'fixture-x' })`], flag: true, env: CANARY });
  const log = path.join(h.home, 'atlas-runs', 'idle-wrap-canary.jsonl');
  for (let i = 0; i < 100 && !fs.existsSync(log); i++) await new Promise((r) => setTimeout(r, 200));
  const row = JSON.parse(fs.readFileSync(log, 'utf8'));
  assert.deepEqual([row.session, row.ok], ['bbbb-probe', true]);
  assert.equal(fs.existsSync(path.join(h.home, '.claude', 'cache', 'idle-wrap-last-sweep')), false);
  assert.equal(exists(h, 'idle-wrap.jsonl'), false);
});
