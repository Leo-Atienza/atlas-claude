import test from 'node:test';
import assert from 'node:assert/strict';
import { pickBest, selfCheck } from './routing-pick.mjs';

for (const [name, ok] of selfCheck()) test(name, () => assert.equal(ok, true));

test('reason names the rule that decided', () => {
  const rows = [{ model: 'a', pass: 10, latency_ms: 9000 }, { model: 'b', pass: 11, latency_ms: 3000 }];
  assert.match(pickBest(rows, { prev: 'a' }).reason, /^kept/);
  assert.match(pickBest(rows, { prev: 'a', minLead: 1 }).reason, /^replaced: b leads a by 1/);
});
