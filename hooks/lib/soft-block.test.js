'use strict';
// node --test hooks/lib/soft-block.test.js
const test = require('node:test');
const assert = require('node:assert');
const { detectSoftBlock, crwlShape } = require('./soft-block');

const URL = '"https://example.com/docs" -o markdown -b ignore_https_errors=false';

test('crwlShape: stdout holds the page only for a bare crwl fetch', () => {
  assert.strictEqual(crwlShape(`crwl ${URL}`), 'stdout');
  assert.strictEqual(crwlShape(`cd /c/tmp && crwl ${URL} 2> crwl.err`), 'stdout');
  assert.strictEqual(crwlShape(`crwl crawl "https://example.com" -o all`), 'stdout');
  assert.strictEqual(crwlShape(`crwl ${URL} | head -50`), 'piped');
  assert.strictEqual(crwlShape(`crwl ${URL} 2>&1 | wc -c`), 'piped');
});

test('crwlShape: a fetch written to a file, or a mere mention, is not a page on stdout', () => {
  for (const c of [
    `crwl ${URL} > hooks-doc.md 2> crwl.err; echo "exit=$?"; wc -c hooks-doc.md`,   // the audit's reproduction
    `crwl ${URL} >> pages.md`,
    `crwl ${URL} -O out.md`,
    `crwl crawl "https://example.com" -o all --output-file=out.json`,
    `crwl ${URL} &> all.txt`,
    'which crwl',
    'crwl --version',
    'grep -rn "use crwl first" skills/',
    'echo "try crwl https://example.com next"',
    'ls',
  ]) assert.strictEqual(crwlShape(c), null, c);
});

test('detectSoftBlock: tiers', () => {
  assert.match(detectSoftBlock('Attention Required! | Cloudflare'), /Cloudflare/);
  assert.match(detectSoftBlock('Access Denied'), /access denied/);
  assert.match(detectSoftBlock('exit=0'), /near-empty/);
  assert.strictEqual(detectSoftBlock('1405314', { nearEmpty: false }), null, 'short filtered output is not a block');
  assert.match(detectSoftBlock('Access Denied', { nearEmpty: false }), /access denied/, 'block phrases still count when piped');
  assert.strictEqual(detectSoftBlock('# Title\n\n' + 'Real page text. '.repeat(60)), null);
});
