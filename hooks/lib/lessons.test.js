// node --test hooks/lib/lessons.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lessons-test-'));
process.env.KNOWLEDGE_VAULT_DIR = tmp;
process.env.LESSON_INDEX = path.join(tmp, 'index.json');
process.env.LESSON_HITS = path.join(tmp, 'hits.jsonl');
process.env.ATLAS_HOOK_FIXTURE = ''; // sessions below are real ones unless named fixture-*

const ENTRY = (id, title, extra) => `## ${id}: ${title}\r\n**Date**: 2026-11-01 | **Type**: error | **Tags**: #t\r\n\r\nBody text.\r\n${extra}\r\n**Related**: None\r\n\r\n---\r\n\r\n`;
fs.writeFileSync(path.join(tmp, 'errors.md'),
  ENTRY('KNOWLEDGE-900', 'ESM path', '**Trigger**: error=/ERR_UNSUPPORTED_ESM_URL_SCHEME/ :: Use pathToFileURL.\r\n') +
  ENTRY('KNOWLEDGE-901', 'Tool scoped', '**Trigger**: tool=lighthouse error=/EPERM/ :: Use the CLI.\r\n') +
  ENTRY('KNOWLEDGE-902', 'Before the command', '**Trigger**: command=/expo run:android/ :: Use EAS.\r\n') +
  ENTRY('KNOWLEDGE-903', 'Broken trigger', '**Trigger**: error=/(unclosed/ :: never compiles\r\n') +
  ENTRY('KNOWLEDGE-904', 'No trigger', ''));

const lessons = require('./lessons');
const { addOne, buildReport } = require('../../scripts/lessons');

test('parseTrigger accepts the three forms and refuses bad ones', () => {
  assert.deepStrictEqual(lessons.parseTrigger('error=/a\\/b/i :: fix it'), { tool: null, kind: 'error', source: 'a\\/b', flags: 'i', advice: 'fix it' });
  assert.strictEqual(lessons.parseTrigger('tool=figma command=/x y/ :: z').tool, 'figma');
  assert.match(lessons.parseTrigger('error=/(/ :: x').error, /does not compile/);
  assert.match(lessons.parseTrigger('error=/a*/ :: x').error, /empty string/);
  assert.match(lessons.parseTrigger('error=/abc/').error, /expected/);
  assert.match(lessons.parseTrigger('prompt=/abc/ :: x').error, /expected/);
});

test('scan reads CRLF files, keeps good triggers and reports the bad one', () => {
  const { triggers, bad } = lessons.scan();
  assert.deepStrictEqual(triggers.map((t) => t.id), ['KNOWLEDGE-900', 'KNOWLEDGE-901', 'KNOWLEDGE-902']);
  assert.strictEqual(triggers[0].date, '2026-11-01');
  assert.deepStrictEqual(bad.map((b) => b.id), ['KNOWLEDGE-903']);
});

test('match respects kind and the tool filter', () => {
  assert.strictEqual(lessons.match('error', 'Bash', 'throw new ERR_UNSUPPORTED_ESM_URL_SCHEME(x)').id, 'KNOWLEDGE-900');
  assert.strictEqual(lessons.match('error', 'Bash', 'EPERM, Permission denied'), null);
  assert.strictEqual(lessons.match('error', 'mcp__lighthouse__run_audit', 'EPERM, Permission denied').id, 'KNOWLEDGE-901');
  assert.strictEqual(lessons.match('command', 'Bash', 'ERR_UNSUPPORTED_ESM_URL_SCHEME'), null);
  assert.strictEqual(lessons.match('error', 'Bash', ''), null);
});

test('errorNote injects once per session and logs every occurrence', () => {
  const sid = `real-${Date.now()}`;
  const first = lessons.errorNote({ sessionId: sid, toolName: 'Bash', errorText: 'ERR_UNSUPPORTED_ESM_URL_SCHEME' });
  assert.match(first, /^KNOWN ERROR \(KNOWLEDGE-900, recorded 2026-11-01\): Use pathToFileURL\./);
  assert.doesNotMatch(first, /occurrence/);
  assert.strictEqual(lessons.errorNote({ sessionId: sid, toolName: 'Bash', errorText: 'ERR_UNSUPPORTED_ESM_URL_SCHEME' }), '');
  const other = lessons.errorNote({ sessionId: `${sid}-b`, toolName: 'Bash', errorText: 'ERR_UNSUPPORTED_ESM_URL_SCHEME' });
  assert.match(other, /This is occurrence 3 since the lesson was written/);
  assert.strictEqual(lessons.readHits().filter((h) => h.id === 'KNOWLEDGE-900').length, 3);
  assert.strictEqual(lessons.errorNote({ sessionId: sid, toolName: 'Bash', errorText: 'something else' }), '');
});

test('a fixture session gets the note and leaves no ledger row', () => {
  const before = lessons.readHits().length;
  assert.match(lessons.errorNote({ sessionId: 'fixture-1', toolName: 'mcp__lighthouse__run_audit', errorText: 'EPERM' }), /KNOWLEDGE-901/);
  assert.match(lessons.run({ session_id: 'fixture-1', tool_name: 'Bash', tool_input: { command: 'npx expo run:android' } }).context, /KNOWLEDGE-902/);
  assert.strictEqual(lessons.readHits().length, before);
});

test('run fires before the command, once per session, and ignores other tools input', () => {
  const sid = `real-cmd-${Date.now()}`;
  const data = { session_id: sid, tool_name: 'Bash', tool_input: { command: 'cd app && npx expo run:android --variant debug' } };
  assert.match(lessons.run(data).context, /^LESSON BEFORE YOU RUN THIS \(KNOWLEDGE-902/);
  assert.strictEqual(lessons.run(data), null);
  assert.strictEqual(lessons.run({ session_id: sid, tool_name: 'Bash', tool_input: { command: 'ls' } }), null);
  assert.strictEqual(lessons.run({ session_id: sid, tool_name: 'Read', tool_input: { file_path: 'x' } }), null);
  assert.strictEqual(lessons.readHits().filter((h) => h.id === 'KNOWLEDGE-902' && h.kind === 'command').length, 1);
});

test('the index is rebuilt when a source file changes', () => {
  assert.strictEqual(lessons.loadTriggers().length, 3);
  assert.match(addOne('KNOWLEDGE-904', 'error=/brand new signature/ :: New advice.'), /added to errors\.md/);
  assert.match(addOne('KNOWLEDGE-904', 'error=/brand new signature/ :: New advice.'), /already has/);
  assert.match(addOne('KNOWLEDGE-999', 'error=/x/ :: y'), /no such entry/);
  assert.match(addOne('KNOWLEDGE-904', 'error=/(/ :: y'), /refused/);
  assert.strictEqual(lessons.loadTriggers().length, 4);
  const raw = fs.readFileSync(path.join(tmp, 'errors.md'), 'utf8');
  assert.ok(!/[^\r]\n/.test(raw), 'CRLF line endings are kept');
  assert.match(raw, /\*\*Trigger\*\*: error=\/brand new signature\/ :: New advice\.\r\n\r\n\*\*Related\*\*: None/);
});

test('report: three error hits in the window make a lesson recurring', () => {
  const rep = buildReport(30);
  const row = (id) => rep.rows.find((r) => r.id === id);
  assert.strictEqual(row('KNOWLEDGE-900').verdict, 'recurring');
  assert.strictEqual(row('KNOWLEDGE-900').recurred, 3);
  assert.strictEqual(row('KNOWLEDGE-902').verdict, 'served');
  assert.strictEqual(row('KNOWLEDGE-901').verdict, 'never');
  assert.strictEqual(rep.recurring, 1);
});
