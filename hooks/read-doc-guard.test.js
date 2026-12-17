'use strict';
// Run: node --test hooks/read-doc-guard.test.js
// One scratch transcript, resized with truncate (no real 25 MB write) and emptied at the end.
// Session ids start with "fixture", so a denial never reaches logs/user-rejections.jsonl.
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const guard = require('./read-doc-guard');
const { route } = require('./pre-tool-router');

const MB = 1024 * 1024;
const DESKTOP = 'mcp__22222222-2222-4222-8222-222222222222__read_doc';
const CLI = 'mcp__claude_ai_Google_Docs__read_doc';
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'read-doc-guard-test-')), 'session.jsonl');
fs.writeFileSync(file, '');
after(() => fs.truncateSync(file, 0));

const sized = (bytes) => { fs.truncateSync(file, bytes); return file; };
const payload = (tool_name, transcript_path) => ({
  hook_event_name: 'PreToolUse', session_id: 'fixture-read-doc-guard', tool_name, transcript_path, tool_input: { documentId: 'x' },
});
const call = (tool_name, transcript_path) => guard.run(payload(tool_name, transcript_path));

function withLimit(value, fn) {
  const before = process.env.READ_DOC_GUARD_MB;
  if (value === undefined) delete process.env.READ_DOC_GUARD_MB; else process.env.READ_DOC_GUARD_MB = value;
  try { return fn(); } finally { if (before === undefined) delete process.env.READ_DOC_GUARD_MB; else process.env.READ_DOC_GUARD_MB = before; }
}

test('a small transcript: read_doc goes through', () => withLimit(undefined, () => {
  assert.strictEqual(call(DESKTOP, sized(1 * MB)), null);
}));

test('exactly 25 MB is still allowed; one byte more is denied, with the way out', () => withLimit(undefined, () => {
  assert.strictEqual(call(DESKTOP, sized(25 * MB)), null);
  const r = call(DESKTOP, sized(25 * MB + 1));
  assert.match(r.deny, /25\.0 MB, over the 25\.0 MB limit/);
  assert.match(r.deny, /read_file_content/);
  assert.match(r.deny, /new chat/);
}));

test('both connector names are guarded; other tools never are', () => withLimit(undefined, () => {
  const big = sized(30 * MB);
  assert.ok(call(DESKTOP, big).deny);
  assert.ok(call(CLI, big).deny);
  for (const t of ['Read', 'mcp__22222222-2222-4222-8222-222222222222__update_doc', 'mcp__x__read_doc_v2', 'mcp__x__read_document', 'read_doc']) {
    assert.strictEqual(call(t, big), null, t);
  }
}));

test('READ_DOC_GUARD_MB sets the limit; empty, junk or negative keeps 25', () => {
  withLimit('5', () => assert.ok(call(DESKTOP, sized(10 * MB)).deny));
  withLimit('0', () => assert.ok(call(DESKTOP, sized(1)).deny));
  for (const v of ['', ' ', 'abc', '-3']) withLimit(v, () => assert.strictEqual(call(DESKTOP, sized(10 * MB)), null, JSON.stringify(v)));
});

test('fails open: no transcript_path, or a file that is not there', () => withLimit(undefined, () => {
  assert.strictEqual(call(DESKTOP, undefined), null);
  assert.strictEqual(call(DESKTOP, path.join(path.dirname(file), 'missing.jsonl')), null);
}));

test('the PreToolUse router runs the guard and denies', () => withLimit(undefined, () => {
  const r = route(payload(DESKTOP, sized(30 * MB)));
  assert.ok(r.deny);
  assert.deepStrictEqual(r.fired, ['read-doc-guard']);
}));

test('standalone: a piped payload gets the deny envelope', () => withLimit(undefined, () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'read-doc-guard.js')], {
    input: JSON.stringify(payload(DESKTOP, sized(30 * MB))), encoding: 'utf8',
  });
  const hso = JSON.parse(r.stdout).hookSpecificOutput;
  assert.strictEqual(hso.permissionDecision, 'deny');
  assert.match(hso.permissionDecisionReason, /read_doc is blocked/);
}));
