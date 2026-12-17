'use strict';
// Probes for the 2026-12-07 change (vault -> ATLAS, ATLAS pointer in index). Throwaway vault and home.
const test = process.platform === 'win32' ? require('node:test') : require('node:test').skip;   // the script under test is Windows only
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-home-probe-'));
const home = path.join(root, 'home');
process.env.MEMORY_HOME_USERPROFILE = home;
process.env.MEMORY_HOME_VAULT = path.join(root, 'vault');
const mh = require('./memory-home');
const V = process.env.MEMORY_HOME_VAULT;
const D = path.join(home, 'Documents');
const A = path.join(V, 'ATLAS');

test('probe: vault paths in any spelling map to ATLAS', () => {
  assert.strictEqual(mh.where(V.replace(/\\/g, '/') + '/'), A);
  assert.strictEqual(mh.where(V.toUpperCase()), A);
  assert.strictEqual(mh.where(path.join(D, 'WIKI').toLowerCase()), A);
  assert.strictEqual(mh.where(path.join(D, 'Wiki2')), path.join(V, 'Projects', 'Wiki2'));
});

test('probe: a folder with no project memory says so, then gives the ATLAS pointer', () => {
  const lines = mh.index('C:\\tmp\\nowhere').split('\n');
  assert.deepStrictEqual(lines.length, 2);
  assert.match(lines[0], /no memory yet for this folder/);
  assert.match(lines[1], /^\[ATLAS\] skills: /);
});

test('probe: ATLAS index is not duplicated and has no pointer line when reading ATLAS itself', () => {
  fs.mkdirSync(A, { recursive: true });
  fs.writeFileSync(path.join(A, 'MEMORY.md'), '- [G](g.md) — global\n');
  const out = mh.index(path.join(home, '.claude', 'skills'));
  assert.strictEqual(out.split('\n').filter((l) => l.includes('[G]')).length, 1);
  assert.doesNotMatch(out, /\[ATLAS\] skills: /);
});

test('probe: the pointer line comes after a cap cut', () => {
  const leaf = mh.where(path.join(D, 'big'));
  fs.mkdirSync(leaf, { recursive: true });
  fs.writeFileSync(path.join(leaf, 'MEMORY.md'), Array.from({ length: 50 }, (_, i) => `- [N${i}](n${i}.md) — note ${i}`).join('\n'));
  const lines = mh.index(path.join(D, 'big'), { cap: 300 }).split('\n');
  assert.match(lines[lines.length - 1], /^\[ATLAS\] skills: /);
  assert.ok(lines.some((l) => /more lines in/.test(l)));
});
