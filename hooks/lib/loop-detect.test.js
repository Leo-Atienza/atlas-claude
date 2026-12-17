'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { observe, findLoop, browserKind, run } = require('./loop-detect');

const sid = `test-${process.pid}-${Date.now()}`;

test('same call + same result 4 times nudges once', () => {
  run({ session_id: sid });
  const hits = [1, 2, 3, 4, 5].map(() => observe(sid, 'Bash', { command: 'git status' }, { stdout: 'clean' }, false));
  assert.deepStrictEqual(hits.map(Boolean), [false, false, false, true, false]);
  assert.match(hits[3], /4 times/);
});

test('same error 3 times nudges; a user prompt resets the window', () => {
  run({ session_id: sid });
  observe(sid, 'Bash', { command: 'npm test' }, 'Exit code 1\nboom', true);
  observe(sid, 'Bash', { command: 'npm test' }, 'Exit code 1\nboom', true);
  assert.match(observe(sid, 'Bash', { command: 'npm test' }, 'Exit code 1\nboom', true), /failed with the same error 3 times/);
  run({ session_id: sid });
  assert.strictEqual(observe(sid, 'Bash', { command: 'npm test' }, 'Exit code 1\nboom', true), null);
});

test('A-B-A-B-A-B ping-pong is found; varied work is not', () => {
  const a = { t: 'Edit', c: 'a', r: '1', e: '' };
  const b = { t: 'Edit', c: 'b', r: '2', e: '' };
  assert.ok(findLoop([a, b, a, b, a, b]));
  assert.strictEqual(findLoop([a, b, a, b, a, { ...b, r: '3' }]), null);
  assert.strictEqual(findLoop([a, b, { ...a, c: 'x' }, b, a, b]), null);
});

test('browser actions that leave the page unchanged nudge after 3', () => {
  run({ session_id: sid });
  const shot = (out) => observe(sid, 'mcp__Claude_Browser__computer', { action: 'screenshot' }, out, false);
  const click = (x) => observe(sid, 'mcp__Claude_Browser__computer', { action: 'left_click', coordinate: [x, 1] }, 'ok', false);
  shot('page-A');
  click(1); assert.strictEqual(shot('page-A'), null);
  click(2); assert.strictEqual(shot('page-A'), null);
  click(3); assert.match(shot('page-A'), /BROWSER STALLED: the last 3/);
  click(4); assert.strictEqual(shot('page-B'), null);
});

test('browserKind classifies observe / act / other', () => {
  assert.strictEqual(browserKind('mcp__Claude_Browser__read_page', {}), 'observe');
  assert.strictEqual(browserKind('mcp__claude-in-chrome__computer', { action: 'type' }), 'act');
  assert.strictEqual(browserKind('mcp__MCP_DOCKER__browser_click', {}), 'act');
  assert.strictEqual(browserKind('mcp__Claude_Browser__javascript_tool', {}), null);
  assert.strictEqual(browserKind('Bash', {}), null);
});
