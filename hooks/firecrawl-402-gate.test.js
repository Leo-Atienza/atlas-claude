'use strict';
// Run: node --test hooks/firecrawl-402-gate.test.js
// The cache directory is a scratch folder (FIRECRAWL_GATE_CACHE), so no live flag is touched.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-gate-test-'));
process.env.FIRECRAWL_GATE_CACHE = dir;
const gate = require('./firecrawl-402-gate');

const SCRAPE = 'mcp__11111111-1111-4111-8111-111111111111__firecrawl_scrape';
const call = (sid, now) => gate.run({ tool_name: SCRAPE, session_id: sid }, now);

test('error classes: credits, transient, neither', () => {
  assert.ok(gate.isExhaustedError('Insufficient credits to perform this request.'));
  assert.ok(gate.isExhaustedError("Tool 'firecrawl_search' execution failed: Request failed with status code 402"));
  assert.ok(gate.isTransientError("Tool 'firecrawl_scrape' execution failed: Request failed with status code 503"));
  assert.ok(gate.isTransientError('Rate limit exceeded, retry after 30s'));
  assert.ok(gate.isTransientError('fetch failed: ECONNRESET'));
  assert.ok(!gate.isTransientError('Request failed with status code 402'), 'credits is not transient');
  assert.ok(!gate.isTransientError('Input validation error: timeout must be a positive integer'));
  assert.ok(!gate.isTransientError("Tool 'firecrawl_scrape' execution failed: We apologize for the inconvenience but we do not support this site."));
});

test('a result payload recorded as a failure is page content, never an error class', () => {
  const page = '{"answer":"Extra API keys do not change your rate limits. Status 402 means payment required; a 503 is a timeout."}';
  assert.ok(!gate.isExhaustedError(page));
  assert.ok(!gate.isTransientError(page));
  assert.ok(!gate.isTransientError('Error: result (279,919 characters) exceeds maximum allowed tokens. timeout 500'));
});

test('no flag and no record: the call goes through; other tools are never touched', () => {
  assert.strictEqual(call('s-clean'), null);
  assert.strictEqual(gate.run({ tool_name: 'WebFetch', session_id: 's-clean' }), null);
});

test('a transient failure switches that session only, and names crwl', () => {
  gate.markFailed('s-flaky', 'Request failed with status code 503');
  const r = call('s-flaky');
  assert.match(r.block, /failed \(Request failed with status code 503\)/);
  assert.match(r.block, /crwl "<url>" -o markdown -b ignore_https_errors=false/);
  assert.strictEqual(call('s-other'), null, 'another session still tries Firecrawl');
});

test('out of credits switches every session for 24 h, then one call is tried again', () => {
  gate.markExhausted('s-broke', 'Insufficient credits');
  assert.match(call('s-broke').block, /402 \(out of credits\)/);
  const other = call('s-new');
  assert.match(other.block, /seen in another session/);
  assert.match(other.block, /WebSearch/);
  assert.strictEqual(call('s-new', Date.now() + gate.DOWN_TTL_MS + 1000), null, 'after the TTL a call goes through');
  assert.match(call('s-broke', Date.now() + gate.DOWN_TTL_MS + 1000).block, /earlier in this session/, 'the session that saw it stays switched');
});

test('an unreadable record fails open', () => {
  fs.writeFileSync(path.join(dir, 'firecrawl-down.json'), 'not json');
  assert.strictEqual(call('s-after-corrupt'), null);
});
