// Proof harness for hooks/app-intent-router.js (upgrade-ledger M4).
// Three layers: classification table, cross-router exclusivity vs web-intent-router,
// and an end-to-end stdin -> injected-JSON run of the real hook process.
'use strict';
const { classify } = require('./app-intent-router.js');
const web = require('./web-intent-router.js');
const { spawnSync } = require('node:child_process');

let pass = 0, fail = 0;
const check = (name, got, want) => {
  const ok = got === want;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`);
};

console.log('--- 1. classification ---');
const CASES = [
  // new mobile (the phrase the whole loop exists to catch)
  ['build me an app', 'new-mobile'],
  ['create a mobile app for tracking my runs', 'new-mobile'],
  ['make an iPhone app that scans receipts', 'new-mobile'],
  ['I want an Android app for my gym', 'new-mobile'],
  ['scaffold a react native app', 'new-mobile'],
  ['build me an app for my recipes', 'new-mobile'],        // possessive must not read as "existing"
  // new desktop
  ['build me a desktop app for notes', 'new-desktop'],
  ['create a tauri app', 'new-desktop'],
  ['make a menu bar app', 'new-desktop'],
  ['build a macOS app for screenshots', 'new-desktop'],
  // mobile wins a mixed prompt (primary path)
  ['build an app for iOS and desktop', 'new-mobile'],
  // existing
  ['improve this app', 'existing'],
  ['polish the app I built last week', 'existing'],
  ['redesign my mobile app', 'existing'],
  ['make the app look better', 'existing'],
  // web work -> belongs to web-intent-router, never this one
  ['build me a web app', null],
  ['create a website', null],
  ['make a landing page', null],
  ['build a next.js app', null],
  ['improve this webapp', null],
  // talk ABOUT the machinery
  ['fully upgrade and improve our app-dev system', null],
  ['check the app-dev capability map', null],
  ['improve this skill', null],
  ['make sure the tactile skill covers gestures', null],
  ['analyze this app for me', null],
  ['upgrade the claude code desktop app', null],
  // no intent at all
  ['what is an app', null],
  ['app', null],
  ['', null],
  [null, null],
];
for (const [prompt, want] of CASES) check(JSON.stringify(prompt), classify(prompt), want);

console.log('\n--- 2. cross-router exclusivity (no prompt may fire BOTH) ---');
const ALL_PROMPTS = CASES.map(([p]) => p).concat([
  'create a website', 'build me a web app', 'redesign this landing page',
  'build me an app', 'make an ios app', 'create a tauri app',
]);
for (const p of ALL_PROMPTS) {
  const a = classify(p), w = web.classify(p);
  check(`exclusive: ${JSON.stringify(p)} (app=${a} web=${w})`, Boolean(a && w), false);
}

console.log('\n--- 3. end-to-end: real hook process, real stdin ---');
const HOOK = require.resolve('./app-intent-router.js');
const run = (prompt) => spawnSync(process.execPath, [HOOK], {
  input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt }),
  encoding: 'utf8', timeout: 10000,
});

const fired = run('build me an app for tracking water intake');
check('e2e fire: exit 0', fired.status, 0);
let ctx = '';
try { ctx = JSON.parse(fired.stdout).hookSpecificOutput.additionalContext; } catch { /* leave empty -> checks fail loudly */ }
check('e2e fire: names the mobile door', ctx.includes('commands/new-mobile-app.md'), true);
check('e2e fire: names the brain', ctx.includes('app-dev/capability-map.md'), true);
check('e2e fire: names the preflight gate', ctx.includes('app-preflight.mjs'), true);
check('e2e fire: signpost is <=3 lines', ctx.split('\n').length <= 3, true);

const silent = run('fully upgrade and improve our app-dev system');
check('e2e veto: exit 0', silent.status, 0);
check('e2e veto: no output', silent.stdout.trim(), '');

const junk = spawnSync(process.execPath, [HOOK], { input: 'not json at all', encoding: 'utf8', timeout: 10000 });
check('e2e malformed stdin: fails open (exit 0)', junk.status, 0);
check('e2e malformed stdin: injects nothing', junk.stdout.trim(), '');

console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
