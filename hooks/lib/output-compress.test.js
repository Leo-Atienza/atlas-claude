'use strict';
// node --test hooks/lib/output-compress.test.js
const test = require('node:test');
const assert = require('node:assert');
const { scrub, compress, logCompress, jsonCompress, testCounts } = require('./output-compress');

test('scrub removes ANSI codes and collapses 4+ identical lines', () => {
  const out = scrub('\x1b[31mred\x1b[0m\n' + 'same\n'.repeat(6) + 'end');
  assert.ok(!out.includes('\x1b['));
  assert.match(out, /same\n\.\.\. \[line repeated 6x\] \.\.\./);
});

test('compress keeps head, tail and error lines from the middle', () => {
  const lines = Array.from({ length: 300 }, (_, i) => `line ${i}`);
  lines[150] = 'Error: boom at x.js:3';
  const out = compress(lines.join('\n'), { headLines: 10, tailLines: 10 }, 'C:/tmp/full.log');
  assert.match(out, /elided 280 lines/);
  assert.match(out, /Error: boom/);
  assert.match(out, /Full output: C:\/tmp\/full\.log/);
  assert.ok(out.startsWith('line 0\n') && out.endsWith('line 299'));
});

test('compress cuts one giant line by characters and never splits a surrogate pair', () => {
  const out = compress('😀'.repeat(10000), { maxChars: 1000 });
  assert.match(out, /elided [\d,]+ chars/);
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(out));
});

test('logCompress keeps errors and stack frames, elides the rest', () => {
  const log = ['start', 'a', ...Array(50).fill('info ok'), 'ERROR db down', '    at run (x.js:1:1)', ...Array(50).fill('info ok'), 'y', 'end'].join('\n');
  const out = logCompress(log);
  assert.match(out, /ERROR db down/);
  assert.match(out, /at run/);
  assert.match(out, /lines elided/);
});

test('jsonCompress keeps keys and error items, stays valid JSON', () => {
  const arr = Array.from({ length: 40 }, (_, i) => ({ id: i, status: i === 20 ? 'error' : 'ok' }));
  const out = jsonCompress(JSON.stringify({ items: arr, error: { stack: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] } }));
  const v = JSON.parse(out);
  assert.ok(v.items.some((x) => x.id === 20));
  assert.ok(v.items.some((x) => x._elided));
  assert.strictEqual(v.error.stack.length, 10); // error subtree kept whole
});

test('testCounts reads the runner summary line', () => {
  assert.deepStrictEqual(testCounts(' Tests  2 failed | 55 passed (57)'), { failed: 2, passed: 55 });
  assert.deepStrictEqual(testCounts('Tests:       1 failed, 9 passed, 10 total'), { failed: 1, passed: 9 });
  assert.deepStrictEqual(testCounts('ℹ tests 5\nℹ pass 4\nℹ fail 1'), { passed: 4, failed: 1 });
  assert.deepStrictEqual(testCounts('===== 3 failed, 12 passed in 1.2s ====='), { failed: 3, passed: 12 });
  assert.deepStrictEqual(testCounts('333 passed, 0 failed'), { passed: 333, failed: 0 });
  assert.strictEqual(testCounts('no summary here'), null);
});
