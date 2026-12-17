'use strict';
// Run: node --test scripts/dream-memory.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scanDir, gate, readStamp } = require('./dream-memory');
const { planIndex } = require('./dream-apply');

const FACT = (name, body) => `---\nname: ${name}\ndescription: about ${name}\n---\n\n${body}\n`;

function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dream-mem-'));
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
  return dir;
}
const kinds = (findings) => findings.map((f) => `${f.kind}:${f.file}`).sort();

test('a clean memory dir has no findings', () => {
  const dir = fixture({ 'MEMORY.md': '- [A](a.md) — hook\n', 'a.md': FACT('a', 'Use absolute paths in every call.') });
  assert.deepStrictEqual(scanDir(dir, 's'), []);
});

test('orphan file and dangling pointer become operations; judgement calls do not', () => {
  const dir = fixture({
    'MEMORY.md': '- [A](a.md) — hook\n- [Gone](gone.md) — hook\n',
    'a.md': FACT('a', 'the user said this last week about the build.'),
    'b.md': FACT('b', 'A fact nobody linked.'),
  });
  const f = scanDir(dir, 's');
  assert.deepStrictEqual(kinds(f), ['dangling-pointer:gone.md', 'orphan-file:b.md', 'relative-date:a.md']);
  assert.strictEqual(f.find((x) => x.kind === 'orphan-file').op.type, 'index-add');
  assert.strictEqual(f.find((x) => x.kind === 'dangling-pointer').op.line, '- [Gone](gone.md) — hook');
  const rel = f.find((x) => x.kind === 'relative-date');
  assert.strictEqual(rel.evidence, 'unverified');
  assert.strictEqual(rel.op, null);
});

test('a URL is not a dead path; a missing absolute path is; a path cut at a space is not', () => {
  const spaced = fixture({ 'two words.txt': 'x' });
  const cut = path.join(spaced, 'two').replace(/\\/g, '/');
  const dir = fixture({
    'MEMORY.md': '- [A](a.md) — hook\n',
    'a.md': FACT('a', `See https://example.com/x and C:/no-such-dir-for-dream-test/file.md and ${cut} words.txt and ${os.tmpdir().replace(/\\/g, '/')}`),
  });
  const dead = scanDir(dir, 's').filter((x) => x.kind === 'dead-path');
  assert.strictEqual(dead.length, 1);
  assert.match(dead[0].detail, /^not on disk: C:\/no-such-dir-for-dream-test\/file\.md$/);
});

test('index past the read limit and long lines are flagged', () => {
  const index = Array.from({ length: 201 }, (_, i) => `- line ${i}`).join('\n') + `\n- ${'x'.repeat(220)}\n`;
  const f = scanDir(fixture({ 'MEMORY.md': index }), 's');
  assert.deepStrictEqual(kinds(f), ['index-line-long:MEMORY.md', 'index-over-limit:MEMORY.md']);
});

test('near-duplicates are listed unverified with no operation', () => {
  const body = 'The deploy pipeline needs the Neon row inserted before the build because dynamicParams is false and missing rows break static generation entirely.';
  const dir = fixture({ 'MEMORY.md': '- [A](a.md)\n- [B](b.md)\n', 'a.md': FACT('a', body), 'b.md': FACT('b', body + ' Also true today.') });
  const dup = scanDir(dir, 's').filter((x) => x.kind === 'near-duplicate');
  assert.strictEqual(dup.length, 1);
  assert.strictEqual(dup[0].op, null);
});

test('gate needs both 24 h and 5 sessions', () => {
  const now = Date.parse('2026-11-14T12:00:00Z');
  assert.strictEqual(gate({ lastMs: now - 3 * 3600000, sessions: 9, nowMs: now }).due, false);
  assert.strictEqual(gate({ lastMs: now - 30 * 3600000, sessions: 4, nowMs: now }).due, false);
  assert.strictEqual(gate({ lastMs: now - 30 * 3600000, sessions: 5, nowMs: now }).due, true);
  assert.strictEqual(gate({ lastMs: 0, sessions: 5, nowMs: now }).due, true);
});

test('readStamp reads ISO and epoch-seconds stamps, 0 when missing', () => {
  const dir = fixture({ iso: '2026-11-10T14:55:59Z', epoch: '1794322559\n' });
  assert.strictEqual(readStamp(path.join(dir, 'iso')), Date.parse('2026-11-10T14:55:59Z'));
  assert.strictEqual(readStamp(path.join(dir, 'epoch')), 1794322559000);
  assert.strictEqual(readStamp(path.join(dir, 'none')), 0);
});

test('apply plan: adds and removes, keeps every other line and the line endings', () => {
  const dir = fixture({ 'MEMORY.md': '# Index\r\n\r\n- [A](a.md) — hook\r\n- [Gone](gone.md) — hook\r\n', 'a.md': FACT('a', 'x'), 'b.md': FACT('b', 'y') });
  const ops = scanDir(dir, 's').filter((f) => f.op).map((f) => ({ id: f.id, file: f.file, ...f.op }));
  const plan = planIndex(dir, ops);
  assert.strictEqual(plan.error, null);
  assert.strictEqual(plan.text, '# Index\r\n\r\n- [A](a.md) — hook\r\n- [b](b.md) — about b\r\n');
});

test('apply plan: stale operations are skipped, not applied', () => {
  const dir = fixture({ 'MEMORY.md': '- [A](a.md) — hook\n- [Gone](gone.md) — hook\n', 'a.md': FACT('a', 'x'), 'b.md': FACT('b', 'y') });
  const ops = scanDir(dir, 's').filter((f) => f.op).map((f) => ({ id: f.id, file: f.file, ...f.op }));
  fs.writeFileSync(path.join(dir, 'gone.md'), FACT('gone', 'back'));           // target reappeared
  fs.writeFileSync(path.join(dir, 'MEMORY.md'), '- [A](a.md) — hook\n- [Gone](gone.md) — hook\n- [B](b.md)\n'); // someone linked b
  const plan = planIndex(dir, ops);
  assert.strictEqual(plan.text, null);
  assert.deepStrictEqual(plan.results.map((r) => r.status), ['skipped', 'skipped']);
});

test('apply plan: a removal that would unlink a live fact is aborted by the route check', () => {
  const dir = fixture({ 'MEMORY.md': '- [A](a.md) and [Gone](gone.md)\n', 'a.md': FACT('a', 'x') });
  const plan = planIndex(dir, [{ id: 'x', type: 'index-remove', file: 'gone.md', line: '- [A](a.md) and [Gone](gone.md)' }]);
  assert.match(plan.error, /route check failed: a\.md/);
  assert.strictEqual(plan.text, null);
});

test('apply plan: an add that would pass the read limit is aborted', () => {
  const index = Array.from({ length: 199 }, (_, i) => `- line ${i}`).join('\n') + '\n';
  const dir = fixture({ 'MEMORY.md': index, 'b.md': FACT('b', 'y'), 'c.md': FACT('c', 'z') });
  const ops = scanDir(dir, 's').filter((f) => f.op).map((f) => ({ id: f.id, file: f.file, ...f.op }));
  assert.match(planIndex(dir, ops).error, /read limit/);
});
