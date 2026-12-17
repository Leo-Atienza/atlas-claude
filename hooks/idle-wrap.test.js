// idle-wrap.test.js — node --test (v10.61.0). Temp projects root and temp handoff root: nothing outside os.tmpdir() is
// touched, and findIdle never spawns the handoff writer.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// smoke-test.sh exports ATLAS_HOOK_FIXTURE=1, which marks every session a fixture, and idle-wrap skips
// fixtures. These tests build their own temp sessions, so the flag would hide them (WP0.4, 2026-12-14).
delete process.env.ATLAS_HOOK_FIXTURE;
const iw = require('./lib/idle-wrap.js');
const { cwdSlug } = require('./lib/slug');

const MIN = 60000;
const CWD = 'C:\\work\\my-project';

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'idle-wrap-test-'));
  const projectsRoot = path.join(base, 'projects');
  const handoffRoot = path.join(base, 'handoffs');
  fs.mkdirSync(path.join(projectsRoot, 'C--work-my-project'), { recursive: true });
  return { projectsRoot, handoffRoot, now: Date.now() };
}

function transcript(t, id, ageMin, line = { cwd: CWD, sessionId: id }) {
  const f = path.join(t.projectsRoot, 'C--work-my-project', `${id}.jsonl`);
  fs.writeFileSync(f, JSON.stringify({ type: 'user' }) + '\n' + JSON.stringify(line) + '\n');
  const when = new Date(t.now - ageMin * MIN);
  fs.utimesSync(f, when, when);
  return f;
}

function handoff(t, id, ageMin) {
  const dir = path.join(t.handoffRoot, cwdSlug(CWD));
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `h-${id}.md`);
  fs.writeFileSync(f, `# Session handoff\n\n- cwd: \`${CWD}\`\n- session_id: ${id}\n`);
  const when = new Date(t.now - ageMin * MIN);
  fs.utimesSync(f, when, when);
}

const ids = (t, extra = {}) => iw.findIdle({ ...t, ...extra }).map((s) => s.sessionId);

test('idle past the threshold is found; active, ancient and sidechain transcripts are not', () => {
  const t = setup();
  transcript(t, 'aaaa-idle', iw.IDLE_MIN + 5);
  transcript(t, 'bbbb-active', iw.IDLE_MIN - 5);
  transcript(t, 'cccc-ancient', iw.MAX_AGE_H * 60 + 5);
  transcript(t, 'dddd-sidechain', iw.IDLE_MIN + 5, { cwd: CWD, isSidechain: true });
  assert.deepEqual(ids(t), ['aaaa-idle']);
  assert.equal(iw.findIdle(t)[0].cwd, CWD);
});

test('a handoff naming the session and newer than its transcript means already wrapped', () => {
  const t = setup();
  transcript(t, 'aaaa-ended', 90);
  handoff(t, 'aaaa-ended', 80);
  assert.deepEqual(ids(t), []);
});

test('a session picked up again after its handoff, then idle again, is found again', () => {
  const t = setup();
  transcript(t, 'aaaa-resumed', 70);
  handoff(t, 'aaaa-resumed', 200);
  assert.deepEqual(ids(t), ['aaaa-resumed']);
});

test("another session's handoff in the same project does not count", () => {
  const t = setup();
  transcript(t, 'aaaa-mine', 90);
  handoff(t, 'zzzz-other', 10);
  assert.deepEqual(ids(t), ['aaaa-mine']);
});

test('the session that triggered the sweep is skipped; results come newest first', () => {
  const t = setup();
  transcript(t, 'aaaa-older', 300);
  transcript(t, 'bbbb-newer', 90);
  transcript(t, 'cccc-self', 90);
  assert.deepEqual(ids(t, { skipSession: 'cccc-self' }), ['bbbb-newer', 'aaaa-older']);
});

test('a final line larger than the tail window does not hide the session: cwd comes from the head', () => {
  const t = setup();
  const f = transcript(t, 'aaaa-bigtail', 90);
  fs.appendFileSync(f, JSON.stringify({ type: 'tool_result', blob: 'x'.repeat(200000) }) + '\n');
  const when = new Date(t.now - 90 * MIN);
  fs.utimesSync(f, when, when);
  assert.deepEqual(ids(t), ['aaaa-bigtail']);
});

test('a wrap that writes no handoff is logged ok:false and not retried, so older sessions get their turn', () => {
  const t = setup();
  const noop = path.join(t.projectsRoot, 'noop-hook.js');
  fs.writeFileSync(noop, '// stands in for a handoff writer that fails open: exit 0, no file\n');
  const o = { ...t, logFile: path.join(t.projectsRoot, 'idle-wrap.jsonl'), handoffHook: noop };
  for (const id of ['aaaa-1', 'aaaa-2', 'aaaa-3']) transcript(t, id, 70);
  transcript(t, 'bbbb-older', 300);
  assert.equal(iw.sweep(o).length, iw.MAX_PER_SWEEP);
  const rows = fs.readFileSync(o.logFile, 'utf8').trim().split('\n').map((r) => JSON.parse(r));
  assert.deepEqual(rows.map((r) => r.ok), [false, false, false]);
  assert.deepEqual(iw.sweep(o).map((s) => s.sessionId), ['bbbb-older']);
  assert.deepEqual(iw.sweep(o), []);
});

test('an empty transcript is not a candidate', () => {
  const t = setup();
  const f = path.join(t.projectsRoot, 'C--work-my-project', 'aaaa-empty.jsonl');
  fs.writeFileSync(f, '');
  const when = new Date(t.now - 90 * MIN);
  fs.utimesSync(f, when, when);
  assert.deepEqual(ids(t), []);
});

test('a transcript with no cwd line is not a candidate', () => {
  const t = setup();
  transcript(t, 'aaaa-nocwd', 90, { type: 'summary' });
  assert.deepEqual(ids(t), []);
});
