'use strict';
// Runs usage-stalled.js against a scratch CLAUDE_HOME: stalled, resumed, capped, and non-limit failures.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SCRIPT = path.join(__dirname, 'usage-stalled.js');

function home(events, transcripts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-stalled-'));
  fs.mkdirSync(path.join(dir, 'logs'));
  fs.mkdirSync(path.join(dir, 'projects', 'C--work'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'logs', 'harness-events.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  for (const [id, mtime] of transcripts) {
    const f = path.join(dir, 'projects', 'C--work', `${id}-aaaa-bbbb.jsonl`);
    fs.writeFileSync(f, '{"type":"user","cwd":"C:\\\\work"}\n');
    fs.utimesSync(f, mtime, mtime);
  }
  return dir;
}
const run = (dir, ...args) => execFileSync('node', [SCRIPT, ...args], { env: { ...process.env, CLAUDE_HOME: dir }, encoding: 'utf8' });
const fail = (session, at, error = 'rate_limit') => ({ ts: at.toISOString(), event: 'StopFailure', session, error });

test('lists a session that has not moved since its limit failure, with its cwd', () => {
  const at = new Date(Date.now() - 3600e3);
  const out = JSON.parse(run(home([fail('aaaa1111-2222-33', at)], [['aaaa1111-2222-33', at]])));
  assert.deepStrictEqual(out.stalled.map((s) => [s.session, s.cwd]), [['aaaa1111-2222-33', 'C:\\work']]);
});

test('skips a session whose transcript moved after the failure, and failures that are not limits', () => {
  const at = new Date(Date.now() - 3600e3);
  const dir = home([fail('aaaa1111-2222-33', at), fail('bbbb1111-2222-33', at, 'server_error')],
    [['aaaa1111-2222-33', new Date(at.getTime() + 10 * 60e3)], ['bbbb1111-2222-33', at]]);
  assert.deepStrictEqual(JSON.parse(run(dir)).stalled, []);
});

test('--mark counts resumes and caps a session after the limit', () => {
  const at = new Date(Date.now() - 3600e3);
  const dir = home([fail('aaaa1111-2222-33', at)], [['aaaa1111-2222-33', at]]);
  for (let i = 0; i < 6; i++) run(dir, '--mark', 'aaaa1111-2222-33');
  const out = JSON.parse(run(dir));
  assert.strictEqual(out.stalled.length, 0);
  assert.strictEqual(out.capped[0].resumes_24h, 6);
});
