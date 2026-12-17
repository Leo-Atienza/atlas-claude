'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { ungrounded, groundedIn, degenerate } = require('./grounded');

const LOG = 'FAIL src/config.test.ts\n  at Object.<anonymous> (src/config.test.ts:42:38)\nTests: 1 failed, 11 passed, 12 total\nTime: 7.9 s';

test('a digest that only repeats the input is grounded', () => {
  const reply = JSON.stringify({ status: 'fail', counts: { failed: 1, passed: 11 }, failures: [{ file: 'src/config.test.ts', line: 42 }] });
  assert.deepStrictEqual(ungrounded(reply, LOG), []);
});

test('an invented path, line or count is caught; confidence numbers are not claims', () => {
  const reply = JSON.stringify({ counts: { passed: 13 }, failures: [{ file: 'src/loader.ts', line: 77 }], confidence: 0.95 });
  assert.deepStrictEqual(ungrounded(reply, LOG).sort(), ['13', '77', 'src/loader.ts'].sort());
});

test('free text: backticks, file:line and Windows paths are checked against the input', () => {
  const input = 'function `loadConfig` in C:\\app\\src\\config.ts reads 2048 bytes';
  assert.deepStrictEqual(ungrounded('`loadConfig` reads 2048 bytes from C:\\app\\src\\config.ts', input), []);
  assert.deepStrictEqual(ungrounded('`parseConfig` fails at config.ts:88', input).sort(), ['`parseConfig`'.slice(1, -1), 'config.ts:88'].sort());
});

test('regressions from the golden replay: advice fields and prose between backticks', () => {
  const reply = JSON.stringify({ failures: [{ file: 'src/config.test.ts', line: '42' }], next_step: 'Fix src/config.ts so loadConfig throws.' });
  assert.deepStrictEqual(ungrounded(reply, LOG), []);
  const code = 'async function retry(fn, n) { for (let i = 0; i < n; i++) { try { return await fn(); } catch (e) { if (i === n - 1) throw e; } } }';
  assert.deepStrictEqual(ungrounded('Attempts to execute `fn` up to `n` times. Throws the last error if `fn` fails every attempt.', code), []);
});

test('a source_quote must be a substring of the input', () => {
  const doc = 'The cache expires after 30 days unless pinned.';
  assert.deepStrictEqual(ungrounded(JSON.stringify({ found: true, source_quote: 'expires after 30 days' }), doc), []);
  assert.deepStrictEqual(ungrounded(JSON.stringify({ found: true, source_quote: 'expires after a month' }), doc), ['expires after a month']);
  assert.ok(groundedIn('1234', 'saved 1,234 rows'));
});

test('degenerate: fallback openers and looping text; normal prose passes', () => {
  assert.strictEqual(degenerate("I'm sorry, but I can't summarize that."), 'fallback opener');
  assert.match(degenerate('the build failed again. '.repeat(12)), /3-grams repeat/);
  assert.strictEqual(degenerate('The script reads the config file, validates each field against the schema, and writes a report with one line per failing field, so a reviewer sees every problem at once.'), null);
});

test('a backticked call form `name()` is grounded by the bare name; a made-up call is not (10.71.2)', () => {
  const src = 'function line(r) { return r; }\nmodule.exports = { line };';
  assert.deepStrictEqual(ungrounded('Exports `line()`.', src), []);
  assert.deepStrictEqual(ungrounded('Calls `render()` first.', src), ['render()']);
  assert.deepStrictEqual(ungrounded('Calls `ret()` first.', src), ['ret()']); // "return" holds "ret" but not "ret("
  assert.deepStrictEqual(ungrounded('Calls `line(r)` once.', src), []);
});
