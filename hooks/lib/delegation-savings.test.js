'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { delivered, tokensKeptOff } = require('./delegation-savings');

test('only digests Claude receives count as kept off', () => {
  const rows = [
    { task: 'digest-command', status: 'ok', raw_bytes: 4400, digest_bytes: 400 },
    { task: 'summarize-file', status: 'ok', files_bytes: 800 },
    { task: 'pre-digest', status: 'ok', raw_bytes: 90000, digest_bytes: 100 },
    { task: 'output-compress', status: 'ok', raw_bytes: 90000, digest_bytes: 100 },
    { task: 'draft-commit', status: 'error', raw_bytes: 90000 },
    { task: 'digest-command', status: 'ok', raw_bytes: 10, digest_bytes: 50 },
  ];
  assert.strictEqual(tokensKeptOff(rows), 1200);
  assert.strictEqual(delivered(rows).length, 3);
});
