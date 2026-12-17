'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { analyzeTurn, verdict, isCheck } = require('./turn-end-check');

const bash = (id, command) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
const result = (id, content, isError) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] } });
const say = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });

test('a failing test the reply never mentions is flagged', () => {
  const turn = analyzeTurn([bash('a', 'npm test'), result('a', 'Exit code 1\n2 failing', true), say('All set, shipped.')]);
  assert.match(verdict(turn), /unreported failure: `npm test` exited 1/);
});

test('a later passing run of the same command clears it', () => {
  const turn = analyzeTurn([bash('a', 'cd app && npm test'), result('a', 'Exit code 1', true), bash('b', 'npm test 2>&1'), result('b', 'ok', false), say('Done.')]);
  assert.strictEqual(verdict(turn), null);
});

test('a reply that names the failure passes; non-check commands and rejections are ignored', () => {
  assert.strictEqual(verdict(analyzeTurn([bash('a', 'npx vitest'), result('a', 'Exit code 1', true), say('2 tests still fail.')])), null);
  assert.strictEqual(verdict(analyzeTurn([bash('a', 'ls nope'), result('a', 'Exit code 2', true), say('Done.')])), null);
  assert.strictEqual(verdict(analyzeTurn([bash('a', 'npm test'), result('a', 'The user doesn\'t want to proceed', true), say('Done.')])), null);
});

test('isCheck knows the config list and the ATLAS validators', () => {
  assert.ok(isCheck('npx tsc --noEmit'));
  assert.ok(isCheck('node scripts/validate-skill-counts.js'));
  assert.ok(!isCheck('git diff --stat'));
});

// WP3.5-early (2026-12-13): blind spots proven by the 12-13 atlas map probe.
const ps = (id, command) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'PowerShell', input: { command } }] } });

test('a failing PowerShell check the reply never mentions is flagged', () => {
  const turn = analyzeTurn([ps('a', 'npm test'), result('a', 'Exit code 1\r\n2 failing', true), say('All done.')]);
  assert.match(verdict(turn), /unreported failure: `npm test` exited 1/);
});

test('a reply that only uses the word "error" in passing does not count as reporting the failure', () => {
  const turn = analyzeTurn([bash('a', 'npm test'), result('a', 'Exit code 1', true), say('Added error handling.')]);
  assert.match(verdict(turn), /unreported failure/);
  for (const ok of ['The test run failed: 2 failures.', 'Not verified: npm test (exit 1).', 'npm test exited 1, still red.']) {
    assert.strictEqual(verdict(turn, ok), null, ok);
  }
});

test('"Not verified: none" and zero-failure counts do not count as reporting an open failure', () => {
  const turn = analyzeTurn([bash('a', 'node --test x.test.js'), result('a', 'Exit code 1', true), say('Done.')]);
  for (const reply of ['Done.\nSelf-check: Probe · ok · Not verified: none', 'Earlier run: 12 passed, 0 failed.', 'No failures left.']) {
    assert.match(verdict(turn, reply) || '', /unreported failure/, reply);
  }
  assert.strictEqual(verdict(turn, 'Self-check: ok · Not verified: node --test x.test.js (exit 1)'), null);
});
