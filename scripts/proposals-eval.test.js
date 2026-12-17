#!/usr/bin/env node
// proposals-eval.test.js — runnable check for the proposal eval gate (proposals.js eval).
// Run: node --test scripts/proposals-eval.test.js   (zero deps, temp dirs only)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'proposals-eval-'));
process.env.PROPOSALS_DIR = path.join(tmp, 'proposals');
process.env.PROPOSAL_STATS = path.join(tmp, 'stats.json');
process.env.PROPOSAL_EVAL_DIR = path.join(tmp, 'evals');
const { addProposal, runEval, pairedVerdict } = require('./proposals.js');

test('pairedVerdict: drop, gain, flat, mismatch', () => {
  assert.strictEqual(pairedVerdict([1, 1, 1, 1], [1, 0, 1, 1]).verdict, 'REGRESSED');
  assert.strictEqual(pairedVerdict([0, 0, 0, 0, 0], [1, 1, 1, 1, 1]).verdict, 'IMPROVED');
  assert.strictEqual(pairedVerdict([1, 0, 1], [1, 0, 1]).verdict, 'NO-CHANGE');
  assert.strictEqual(pairedVerdict([1, 0, 1], [1, 1, 0]).verdict, 'NO-CHANGE'); // mean 0, one up one down
  assert.strictEqual(pairedVerdict([1, 0], [1]).verdict, 'ERROR');
});

test('eval baseline → candidate → verdict through eval_cmd', () => {
  const scoreFile = path.join(tmp, 'scores.json');
  const cmd = `node -e "console.log('noise'); console.log(require('fs').readFileSync(process.argv[1],'utf8'))" "${scoreFile}"`;
  const r = addProposal('automation', 'eval gate test', 'spec', { eval: cmd });
  assert.ok(r.ok, r.reason);
  fs.writeFileSync(scoreFile, JSON.stringify({ scores: [1, 1, 0, 1] }));
  assert.ok(runEval(r.slug, 'baseline').ok);
  fs.writeFileSync(scoreFile, JSON.stringify({ scores: [1, 0, 0, 1] }));
  assert.ok(runEval(r.slug, 'candidate').ok);
  const v = runEval(r.slug, 'verdict');
  assert.strictEqual(v.rec.verdict.verdict, 'REGRESSED');
  assert.strictEqual(v.rec.verdict.worse_cases, 1);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
