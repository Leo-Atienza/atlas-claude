// proposals-autoapply.test.js — node --test (v10.36, audit 2026-11-06 #2/#3). Pure functions only, plus a read of the
// real command and system files: nothing is moved, written or applied.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const p = require('./proposals.js');

test('a row without a path is removed by its name cell (the better-auth SK-131 case)', () => {
  const doc = '| SK-130 | Drizzle + Neon | x | 2 |\n| SK-131 | Better Auth | desc | 1 |';
  const r = p.stripSkillFromDoc(doc, 'better-auth');
  assert.equal(r.removedRows, 1);
  assert.deepEqual([...r.ids], ['SK-131']);
  assert.equal(r.text, '| SK-130 | Drizzle + Neon | x | 2 |');
});

test('an id found on one page removes that id everywhere, and only that id', () => {
  const page = '| SK-131 | Something renamed | `skills/other/SKILL.md` | x |\n| SK-132 | Keep me | y | z |';
  const r = p.stripSkillFromDoc(page, 'better-auth', new Set(['SK-131']));
  assert.equal(r.removedRows, 1);
  assert.match(r.text, /SK-132/);
  assert.doesNotMatch(r.text, /SK-131/);
});

test('a path match still works, and a different skill sharing a word is left alone', () => {
  const doc = '| SK-131 | Better Auth | `skills/better-auth/SKILL.md` | x |\n| SK-140 | Better Auth Extras | `skills/better-auth-extras/SKILL.md` | y |';
  const r = p.stripSkillFromDoc(doc, 'better-auth');
  assert.equal(r.removedRows, 1);
  assert.match(r.text, /better-auth-extras/);
});

test('skills named by live commands or systems are load-bearing (never auto-archived)', () => {
  assert.ok(p.liveReferences('drizzle-neon').includes('commands/db-schema.md'));
  assert.ok(p.liveReferences('better-auth').includes('commands/new-web.md'));
  assert.deepEqual(p.liveReferences('no-such-skill-xyz'), []);
});

test('candidates and held archives are disjoint, and every held one carries a reason', () => {
  const { candidates, held } = p.archiveCandidates({ withHeld: true });
  const names = new Set(candidates.map((c) => c.name));
  for (const h of held) {
    assert.ok(!names.has(h.name), `${h.name} is both a candidate and held`);
    assert.ok(h.reason && h.reason.length > 5);
  }
});

test('queue cap: a detector proposal never evicts a decision waiting on the user; the least-approved type goes first', () => {
  const mk = (slug, type, manual) => ({ slug, fm: { type, manual_spec: String(manual) } });
  const stats = { automation: { approved: 0, rejected: 2 }, inventory: { approved: 1, rejected: 1 } };
  const open = [mk('old-rule', 'rule-change', true), mk('inv', 'inventory', false), mk('auto', 'automation', false), mk('new-type', 'consolidation', false)];
  assert.equal(p.pickEviction(open, stats, false).slug, 'auto');
  assert.equal(p.pickEviction([open[0], open[1], open[3]], stats, false).slug, 'inv', 'equal rates: the older one');
  const allManual = [mk('m1', 'rule-change', true), mk('m2', 'hook-change', true)];
  assert.equal(p.pickEviction(allManual, stats, false), null, 'a detector is refused');
  assert.equal(p.pickEviction(allManual, stats, true).slug, 'm1', 'a manual spec replaces the oldest manual spec');
});
