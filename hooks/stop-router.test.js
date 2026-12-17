'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { route } = require('./stop-router');

const mod = (id, result) => ({ id, mod: { run: () => result } });

test('every module that blocks is reported in one block, in order', () => {
  const r = route({}, [mod('turn-end-check', { block: 'A failed' }), mod('self-check-gate', { block: 'B missing' }), mod('tsc-check', { context: 'tsc ok' })]);
  assert.match(r.block, /A failed[\s\S]*B missing/);
  assert.match(r.block, /tsc ok/);
  assert.deepStrictEqual(r.fired, ['turn-end-check', 'self-check-gate', 'tsc-check']);
});

test('contexts are joined when nothing blocks; a throwing module is skipped', () => {
  const boom = { id: 'boom', mod: { run: () => { throw new Error('x'); } } };
  const logged = [];
  const r = route({}, [boom, mod('tsc-check', { context: 'one' }), mod('other', { context: 'two' })], (...a) => logged.push(a[1]));
  assert.deepStrictEqual(logged, ['boom']); // tests never write the live hook-errors.log
  assert.strictEqual(r.block, undefined);
  assert.strictEqual(r.context, 'one\n\ntwo');
});

test('a context from a later module rides along with a block instead of being lost (tsc-check consumes its marks)', () => {
  const r = route({}, [mod('turn-end-check', { block: 'A failed' }), mod('tsc-check', { context: 'TS2322 in a.ts' })]);
  assert.match(r.block, /A failed[\s\S]*TS2322 in a\.ts/);
});
