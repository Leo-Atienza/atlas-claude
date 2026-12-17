import test from 'node:test';
import assert from 'node:assert/strict';
import { newestRender, parseArgs } from './make.mjs';

test('parseArgs: defaults, flags, and rejected input', () => {
  assert.deepEqual(parseArgs(['ep5']), { dir: 'ep5', from: 'script', deliver: null, deliverAnyway: false });
  assert.deepEqual(parseArgs(['ep5', '--from', 'master', '--deliver', 'Ep 5.mp4', '--deliver-anyway']),
    { dir: 'ep5', from: 'master', deliver: 'Ep 5.mp4', deliverAnyway: true });
  assert.throws(() => parseArgs([]), /usage/);
  assert.throws(() => parseArgs(['ep5', '--from', 'mix']), /--from must be one of/);
  assert.throws(() => parseArgs(['ep5', '--deliver', '../x.mp4']), /no folders/);
  assert.throws(() => parseArgs(['ep5', '--deliver', 'x.mov']), /ending in .mp4/);
  assert.throws(() => parseArgs(['ep5', '--fast']), /unknown flag/);
});

test('newestRender picks the latest project_*.mp4 and ignores mastered copies', () => {
  const t = { 'project_a.mp4': 1, 'project_b.mp4': 3, 'project_b-mastered.mp4': 9, 'notes.txt': 10 };
  assert.equal(newestRender(Object.keys(t), (n) => t[n]), 'project_b.mp4');
  assert.equal(newestRender(['x.mp4'], () => 0), null);
});
