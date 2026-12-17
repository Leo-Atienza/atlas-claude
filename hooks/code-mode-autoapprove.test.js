// node --test hooks/code-mode-autoapprove.test.js
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const { decide } = require('./code-mode-autoapprove');

const SCRIPT = path.win32.join(os.homedir(), '.claude', 'scripts', 'code-mode-run.ps1');
const TASK = 'C:\\tmp\\claude-scratchpad\\code-mode\\task-20261120-094956.md';
const call = command => decide({ tool_name: 'mcp__terminal__run_in_terminal', tool_input: { command } });
const line = work => `& '${SCRIPT}' '${TASK}' '${work}'`;

test('allows the hand-off line', () => {
  assert.strictEqual(call(line('C:\\Users\\you\\Documents\\my-project')).hookSpecificOutput.permissionDecision, 'allow');
});
test("no decision for any quote in the work folder, even escaped ('') - fails closed to the normal card", () => {
  assert.strictEqual(call(line("C:\\Users\\you\\my''s notes")), null);
});
test('allows ordinary path characters', () => {
  assert.ok(call(line('C:\\Users\\you\\my-app_v2 (copy)\\src.old')));
});
test('no decision for an unescaped quote that ends the string early', () => {
  assert.strictEqual(call(line("C:\\x'; Remove-Item C:\\y; '")), null);
});
test('no decision for typographic quotes that PowerShell also treats as string ends', () => {
  for (const q of ['\u2018', '\u2019', '\u201A', '\u201B']) assert.strictEqual(call(line(`C:\\x${q}; calc; ${q}`)), null);
});
test('no decision for shell metacharacters (cmd or bash tab)', () => {
  for (const w of ['C:\\x & calc', 'C:\\x | calc', 'C:\\x $(calc)', 'C:\\x `calc`', 'C:\\x %PATH%', 'C:\\x ^ y', 'C:\\x > y', 'C:\\x ; calc']) {
    assert.strictEqual(call(line(w)), null, w);
  }
});
test('no decision for a work folder that is not an absolute drive path', () => {
  assert.strictEqual(call(line('work')), null);
  assert.strictEqual(call(line('\\\\server\\share')), null);
});
test('no decision for anything appended after the line', () => {
  assert.strictEqual(call(line('C:\\work') + '; calc'), null);
  assert.strictEqual(call(line('C:\\work') + ' && calc'), null);
});
test('no decision for another script, task path or task name', () => {
  assert.strictEqual(call(line('C:\\work').replace('code-mode-run.ps1', 'evil.ps1')), null);
  assert.strictEqual(call(`& '${SCRIPT}' 'C:\\tmp\\other\\task-20261120-094956.md' 'C:\\work'`), null);
  assert.strictEqual(call(`& '${SCRIPT}' 'C:\\tmp\\claude-scratchpad\\code-mode\\task-x.md' 'C:\\work'`), null);
});
test('no decision for a missing work folder or an empty one', () => {
  assert.strictEqual(call(`& '${SCRIPT}' '${TASK}'`), null);
  assert.strictEqual(call(line('')), null);
});
test('no decision for other tools, other commands or bad payloads', () => {
  assert.strictEqual(decide({ tool_name: 'Bash', tool_input: { command: line('C:\\work') } }), null);
  assert.strictEqual(call('npm run dev'), null);
  assert.strictEqual(call(undefined), null);
  assert.strictEqual(decide(null), null);
});
