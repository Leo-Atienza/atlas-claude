// session-end.test.js — node --test (v10.64.0). Temp dirs only; the steps are stand-in scripts, so no handoff,
// vault entry or transcript is written.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { run } = require('./session-end.js');
const { promptSince, lastSessionEnd } = require('../hooks/lib/session');
const iw = require('../hooks/lib/idle-wrap.js');

const CWD = 'C:\\work\\my-project';
const iso = (ms) => new Date(ms).toISOString();
const prompt = (ms, text = 'do the thing') => ({ type: 'user', timestamp: iso(ms), cwd: CWD, message: { role: 'user', content: [{ type: 'text', text }] } });
const toolResult = (ms) => ({ type: 'user', timestamp: iso(ms), cwd: CWD, message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } });
const reply = (ms) => ({ type: 'assistant', timestamp: iso(ms), cwd: CWD, message: { role: 'assistant', content: [{ type: 'text', text: 'Session complete' }] } });

function setup(id) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'session-end-test-'));
  const dir = path.join(base, 'projects', 'C--work-my-project');
  fs.mkdirSync(dir, { recursive: true });
  const marker = path.join(base, 'ran.txt');
  const step = path.join(base, 'step.js');
  fs.writeFileSync(step, `require('fs').appendFileSync(${JSON.stringify(marker)}, process.argv[2] + '\\n');\n`);
  const t = {
    base, transcript: path.join(dir, `${id}.jsonl`), logFile: path.join(base, 'session-end.jsonl'),
    steps: ['handoff', 'wiki-log', 'transcript'].map((name) => ({ name, cmd: process.execPath, args: [step, name], capMs: 20000 })),
    count: () => (fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim().split('\n').length : 0),
  };
  t.write = (...lines) => fs.appendFileSync(t.transcript, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  t.run = () => run({ session_id: id, cwd: CWD, transcript_path: t.transcript, reason: '/done' }, { logFile: t.logFile, steps: t.steps });
  return t;
}

test('promptSince: only a prompt the user typed after the mark counts', () => {
  const t = setup('aaaa-prompts');
  const mark = Date.now();
  t.write(prompt(mark - 5000, '/done'));
  assert.equal(promptSince(t.transcript, mark), false);
  t.write(toolResult(mark + 1000), reply(mark + 2000), prompt(mark + 3000, '<system-reminder>\nnot the user</system-reminder>'),
    { ...prompt(mark + 4000), isMeta: true });
  assert.equal(promptSince(t.transcript, mark), false);
  t.write(prompt(mark + 5000, 'one more thing'));
  assert.equal(promptSince(t.transcript, mark), true);
  assert.equal(promptSince(path.join(t.base, 'absent.jsonl'), mark), true);
});

test('/done runs the writers once; the close after it is skipped; a session the user came back to runs again', async () => {
  const t = setup('bbbb-done');
  t.write(prompt(Date.now() - 2000, '/done'));
  const first = t.run();
  assert.deepEqual(first.ran.map((s) => [s.name, s.status]), [['handoff', 0], ['wiki-log', 0], ['transcript', 0]]);
  assert.equal(first.refresh, false);
  assert.equal(t.count(), 3);
  assert.ok(lastSessionEnd('bbbb-done', t.logFile) > 0);

  t.write(reply(Date.now() + 1000)); // the /done summary lands after the run
  assert.match(t.run().skipped, /no prompt since/);
  assert.equal(t.count(), 3);

  t.write(prompt(Date.now() + 2000, 'actually, one more fix'));
  const again = t.run();
  assert.equal(again.refresh, true);
  assert.equal(t.count(), 6);
});

test('idle-wrap leaves a session alone once /done has ended it', () => {
  delete process.env.ATLAS_HOOK_FIXTURE; // findIdle skips every session while smoke-test.sh's fixture flag is set
  const t = setup('cccc-idle');
  const now = Date.now();
  const o = { now, projectsRoot: path.join(t.base, 'projects'), handoffRoot: path.join(t.base, 'handoffs'), endLog: t.logFile };
  t.write(prompt(now - 100 * 60000, '/done'), reply(now - 90 * 60000));
  const old = new Date(now - 90 * 60000);
  fs.utimesSync(t.transcript, old, old);
  assert.deepEqual(iw.findIdle(o).map((s) => s.sessionId), ['cccc-idle']);
  fs.writeFileSync(t.logFile, JSON.stringify({ ts: iso(now - 95 * 60000), session: 'cccc-idle', via: '/done', ran: [] }) + '\n');
  assert.deepEqual(iw.findIdle(o), []);
});
