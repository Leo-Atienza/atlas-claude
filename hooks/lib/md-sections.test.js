'use strict';
// md-sections: a CRLF page must split into the same sections as its LF twin (errors.md regression, 2026-11-13).
const test = require('node:test');
const assert = require('node:assert');
const { splitSections } = require('./md-sections');

const LF = '## KNOWLEDGE-1: first\n**Date**: 2026-01-02\nbody a\n\n## KNOWLEDGE-2: second\nbody b\n';

test('LF page splits into its sections', () => {
  const s = splitSections(LF);
  assert.deepStrictEqual(s.map((x) => x.heading), ['KNOWLEDGE-1: first', 'KNOWLEDGE-2: second']);
  assert.strictEqual(s[0].date, '2026-01-02');
});

test('CRLF and mixed pages split identically to LF', () => {
  const crlf = LF.replace(/\n/g, '\r\n');
  const mixed = LF.replace('\n', '\r\n');
  for (const page of [crlf, mixed]) {
    const s = splitSections(page);
    assert.deepStrictEqual(s.map((x) => [x.heading, x.start, x.end, x.date]), splitSections(LF).map((x) => [x.heading, x.start, x.end, x.date]));
    assert.ok(!s.some((x) => x.text.includes('\r')));
  }
});
