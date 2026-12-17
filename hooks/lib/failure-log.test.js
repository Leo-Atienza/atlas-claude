'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { recordFailure, recurringNote, fingerprint } = require('./failure-log');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'failure-log-test-'));
const rows = () => fs.readFileSync(path.join(dir, 'tool-failures.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const patterns = () => JSON.parse(fs.readFileSync(path.join(dir, 'error-patterns.json'), 'utf8'));

test('one row shape and one fingerprint count, whichever hook calls', () => {
  const a = recordFailure({ sessionId: 'abcdef0123456789-extra', toolName: 'Grep', toolInput: { pattern: 'x(' }, errorText: 'rg: regex parse error' }, dir);
  const b = recordFailure({ sessionId: 'other', toolName: 'Grep', toolInput: { pattern: 'y(' }, errorText: 'rg: regex parse error' }, dir);
  assert.deepStrictEqual([a.count, b.count], [1, 2]);
  const all = rows();
  assert.strictEqual(all.length, 2);
  assert.deepStrictEqual(Object.keys(all[0]), ['ts', 'tool', 'error', 'input_summary', 'session']);
  assert.strictEqual(all[0].session, 'abcdef0123456789');
  const entry = patterns()[fingerprint('Grep', 'rg: regex parse error')];
  assert.strictEqual(entry.count, 2);
  assert.strictEqual(entry.tool, 'Grep');
  assert.ok(entry.first_seen <= entry.last_seen);
});

test('a different tool or a different error is a different pattern', () => {
  recordFailure({ sessionId: 's', toolName: 'Bash', toolInput: {}, errorText: 'rg: regex parse error' }, dir);
  recordFailure({ sessionId: 's', toolName: 'Grep', toolInput: {}, errorText: 'something else' }, dir);
  const counts = Object.values(patterns()).map((e) => e.count).sort();
  assert.deepStrictEqual(counts, [1, 1, 2]);
});

test('long error and input are capped; a missing error still records', () => {
  recordFailure({ sessionId: 's', toolName: 'Read', toolInput: { file_path: 'p'.repeat(900) }, errorText: 'E'.repeat(900) }, dir);
  const r = recordFailure({ sessionId: 's', toolName: 'Edit', toolInput: undefined, errorText: undefined }, dir);
  const all = rows();
  assert.strictEqual(all[all.length - 2].error.length, 500);
  assert.strictEqual(all[all.length - 2].input_summary.length, 300);
  assert.strictEqual(r.count, 1);
  assert.strictEqual(all[all.length - 1].input_summary, '{}');
});

test('the note fires at the 3rd occurrence, then every 5th', () => {
  const fired = [];
  for (let n = 1; n <= 16; n++) if (recurringNote(n, 'Bash', 'boom')) fired.push(n);
  assert.deepStrictEqual(fired, [3, 5, 10, 15]);
  assert.match(recurringNote(3, 'Bash', 'boom', 'check the path.'), /RECURRING FAILURE \(3x\): Bash — boom.*Recovery hint: check the path\./);
  assert.doesNotMatch(recurringNote(3, 'Bash', 'boom'), /Recovery hint/);
});
