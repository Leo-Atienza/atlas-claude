// capability-router.test.js — node --test (v10.32). Runs against the real generated index and a
// throw-away session id so suppression state never touches a live session file.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.ATLAS_HOOK_FIXTURE = '1'; // no rows appended to logs/capability-suggestions.jsonl

const router = require('./capability-router.js');
const { paths } = require('./lib');
const { stem, tokenize } = require('./lib/capability-text');
const INDEX = path.join(paths.claude, 'config', 'capability-index.json');

const cwd = 'C:/tmp/claude-scratchpad/capability-router-test'; // no active-system / detect file → no domain bonus
const freshSid = () => `fixture-cap-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const runP = (prompt, session_id = freshSid()) => router.run({ hook_event_name: 'UserPromptSubmit', prompt, session_id, cwd });
const names = (ctx) => ctx.replace(/^CAPABILITIES:\s*/, '').split(' · ').map((p) => p.split(/ — | \(/)[0].trim());

test('index exists with ≥ 60 rows across ≥ 5 kinds', () => {
  const idx = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  assert.ok(idx.rows.length >= 60, `rows ${idx.rows.length}`);
  assert.ok(new Set(idx.rows.map((r) => r.kind)).size >= 5);
});

test('stemmer collapses inflections to one form on both sides', () => {
  assert.equal(stem('pages'), stem('page'));
  assert.equal(stem('scraping'), stem('scrape'));
  assert.equal(stem('scraped'), stem('scrapes'));
  assert.equal(stem('deployed'), stem('deploy'));
  assert.equal(stem('releases'), stem('release'));
  assert.deepEqual(tokenize('Scrape THIS site, into markdown!'), ['scrap', 'sit', 'markdown']);
});

const hasLighthouse = JSON.parse(fs.readFileSync(INDEX, 'utf8')).rows.some((r) => /lighthouse/.test(JSON.stringify(r)));
test('web-perf prompt surfaces lighthouse', { skip: !hasLighthouse && 'the lighthouse MCP server is not connected here' }, () => {
  const r = runP('run a web performance audit on https://example.com and fix the slow page');
  assert.ok(r && /^CAPABILITIES: /.test(r.context), 'line present');
  assert.ok(/\blighthouse\b/.test(r.context), r.context);
  assert.ok(r.context.length <= 300, `len ${r.context.length}`);
});

test('"scrape this site into markdown" surfaces scrapepipe', () => {
  const r = runP('scrape this site into markdown for me please');
  assert.ok(r && /scrapepipe/.test(r.context), r && r.context);
});

test('"what did I decide last week about X" surfaces /recall', () => {
  const r = runP('what did I decide last week about the hook dispatcher');
  assert.ok(r && /\brecall\b/.test(r.context), r && r.context);
});

test('"ok thanks" is silent', () => {
  assert.equal(runP('ok thanks'), null);
  assert.equal(runP('ok thanks, that looks good to me now'), null); // long acknowledgement
});

test('a 3-word prompt is silent', () => {
  assert.equal(runP('fix the typo'), null);
  assert.equal(router.vetoed('scrape site markdown'), 'short');
});

test('harness-injected and pasted text is vetoed', () => {
  assert.equal(router.vetoed('<command-name>/effort</command-name> with more words here'), 'injected');
  assert.equal(router.vetoed('This session is being continued from a previous conversation that ran out of context.'), 'injected');
  assert.equal(router.vetoed('x '.repeat(1300)), 'pasted');
});

test('the same suggestion is suppressed on the next prompt in the same session', () => {
  const sid = freshSid();
  const first = runP('scrape this site into markdown for me please', sid);
  assert.ok(first && /scrapepipe/.test(first.context));
  const second = runP('scrape this site into markdown for me please', sid);
  assert.ok(!second || !/scrapepipe/.test(second.context), second && second.context);
  // after SUPPRESS_PROMPTS further prompts it may come back
  const file = path.join(paths.cache, `session-reminders-${sid}.json`);
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(state[router.STATE_KEY].n, 2);
  assert.ok('skill:scrapepipe' in state[router.STATE_KEY].seen);
  fs.renameSync(file, path.join(os.tmpdir(), `${path.basename(file)}.${Date.now()}`)); // never delete: parked in tmp
});

test('a prompt that already says /recall does not suggest it', () => {
  const r = runP('/recall what did I decide last week about the hook dispatcher');
  assert.ok(!r || !/\brecall\b/.test(r.context), r && r.context);
  // and a prompt carrying the exact invoke of a non-slash capability skips that row
  const idx = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  const scored = router.scoreRows('use Skill: scrapepipe to scrape this site into markdown', idx.rows, null);
  assert.ok(!scored.some((s) => s.row.id === 'skill:scrapepipe'));
});

test('score ties resolve deterministically (uses_30d desc, then id asc)', () => {
  const rows = [
    { id: 'skill:b', kind: 'skill', name: 'bbbbbb', when: '', invoke: 'Skill: bbbbbb', domain: 'general', triggers: ['alpha beta'], uses_30d: 0, listed: true },
    { id: 'skill:a', kind: 'skill', name: 'aaaaaa', when: '', invoke: 'Skill: aaaaaa', domain: 'general', triggers: ['alpha beta'], uses_30d: 0, listed: true },
    { id: 'skill:c', kind: 'skill', name: 'cccccc', when: '', invoke: 'Skill: cccccc', domain: 'general', triggers: ['alpha beta'], uses_30d: 3, listed: true },
  ];
  const once = router.scoreRows('please run alpha beta on this now', rows, null).map((s) => s.row.id);
  const again = router.scoreRows('please run alpha beta on this now', rows, null).map((s) => s.row.id);
  assert.deepEqual(once, ['skill:c', 'skill:a', 'skill:b']);
  assert.deepEqual(again, once);
});

test('listed rows render as "<name> (kind)", others carry when → invoke; line ≤ 300 chars', () => {
  const line = router.formatLine([
    { row: { name: 'scrapepipe', kind: 'skill', listed: true } },
    { row: { name: 'lighthouse', kind: 'mcp', listed: false, when: 'W'.repeat(80), invoke: 'mcp__lighthouse__run_audit' } },
  ]);
  assert.ok(line.startsWith('CAPABILITIES: scrapepipe (skill) · lighthouse — '));
  assert.ok(line.includes('→ mcp__lighthouse__run_audit'));
  assert.ok(line.length <= 300);
});

test('domain pack: top 5 of the system domain, ≤ 200 chars, silent without a system', () => {
  const idx = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  const line = router.domainPack({ name: 'full-stack', domain: 'web' }, idx.rows);
  assert.ok(line && line.startsWith('DOMAIN PACK (full-stack): ') && line.endsWith(' — /system show full-stack for all'), line);
  assert.ok(line.length <= 200, `len ${line.length}`);
  assert.equal(router.domainPack(null, idx.rows), null);
});
