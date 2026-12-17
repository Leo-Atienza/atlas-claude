#!/usr/bin/env node
/**
 * prompt-router.js — the ONE UserPromptSubmit hook process (v10.14, 2026-09-02).
 *
 * Runs every prompt-level module in-process, in a fixed order, and emits ONE
 * merged envelope. Before this, UserPromptSubmit spawned EIGHT processes per
 * prompt (seven Node + one Python). The harness does run same-event hooks in
 * parallel, but on the 2026-09-02 audit machine those eight still cost ~375 ms
 * wall, because process creation — not script time (11–21 ms each) — is the
 * cost. The same modules in one process cost ~120 ms.
 *
 * Module contract: `exports.run(data) -> null | { context } | { block }`
 *   context → collected; every context is joined with a blank line into ONE
 *             hookSpecificOutput.additionalContext (the harness accepts exactly
 *             one JSON object per hook process, so merging is what makes a
 *             single process possible).
 *   block   → the prompt is refused with that reason (UserPromptSubmit
 *             top-level decision:"block"); nothing else is emitted.
 * Every module keeps its own `require.main === module` entry, so the smoke
 * suite, hook-fixtures and the *.test.js harnesses still drive it directly.
 *
 * Profile gating stays PER MODULE under each module's historical id, so
 * ATLAS_HOOK_PROFILE / ATLAS_DISABLED_HOOKS behave exactly as before. Modules
 * marked `always` (telemetry + the standing verify reminder) were never gated.
 * Fail-open per module: one module throwing never silences the others.
 */

'use strict';

const { readStdin, isHookEnabled, logModuleError } = require('./lib');

const MODULES = [
  { id: 'allow-git-toggle',       file: './allow-git-toggle',       always: true },
  { id: 'skill-usage-log',        file: './skill-usage-log',        always: true },
  { id: 'open-ended-scope-guard', file: './open-ended-scope-guard' },
  { id: 'verify-before-answer',   file: './verify-before-answer',   always: true },
  { id: 'web-intent-router',      file: './web-intent-router' },
  { id: 'app-intent-router',      file: './app-intent-router' },
  { id: 'fetch-cascade-router',   file: './fetch-cascade-router' },
  { id: 'self-check-gate',        file: './self-check-gate' },     // v10.62: SELF-CHECK signpost when the user asks for a check of the work
  { id: 'capability-router',     file: './capability-router' },   // v10.32: CAPABILITIES: line from config/capability-index.json
  { id: 'local-llm-gate',         file: './local-llm-gate' },
  { id: 'loop-reset',             file: './lib/loop-detect',        always: true },
];

// The regex routers whose silence hands the prompt to the local classifier
// (v10.16 item 10). The `always` modules (verify reminder, telemetry) fire on
// every prompt and say nothing about intent, so they do not count.
const INTENT_ROUTERS = new Set(['local-llm-gate', 'web-intent-router', 'app-intent-router', 'fetch-cascade-router', 'capability-router']);

// The capability rows each regex signpost already names. When a signpost fires, capability-router
// (which runs after them) leaves those rows out, so one prompt is not told twice to use
// impeccable / tactile / crwl (audit 2026-11-13 #31).
const SIGNPOST_COVERS = {
  'web-intent-router': ['skill:impeccable', 'command:new-web'],
  'app-intent-router': ['skill:tactile', 'command:new-mobile-app'],
  'fetch-cascade-router': ['skill:scrapepipe', 'script:crwl'],
  'self-check-gate': ['skill:self-check'],
};

function route(data) {
  const contexts = [];
  const fired = [];
  const covered = [];
  for (const m of MODULES) {
    if (!m.always && !isHookEnabled(m.id)) continue;
    let result = null;
    try { result = require(m.file).run(m.id === 'capability-router' && covered.length ? { ...data, covered } : data); } catch (err) { logModuleError('prompt-router', m.id, err); /* fail-open per module, logged */ }
    if (!result) continue;
    if (result.block) return { block: result.block, fired };
    if (result.context) { contexts.push(result.context); fired.push(m.id); covered.push(...(SIGNPOST_COVERS[m.id] || [])); }
  }
  return contexts.length ? { context: contexts.join('\n\n'), fired } : { context: null, fired };
}

// v10.16 item 10: when none of the intent routers fired on a real prompt, ask the
// warm local 2B classifier (≤700 ms, skips itself when the model is cold or the
// breaker is open) and append its INTENT line. v10.33: skill-gap runs in parallel
// on every prompt (≤2 s, network only for a cache-miss gap word) and appends its
// SKILL GAP line. Async on purpose — route() stays synchronous for the fixtures and
// the smoke suite.
async function routeWithIntent(data) {
  const result = route(data);
  if (result.block) return result;
  const routersFired = result.fired.some((id) => INTENT_ROUTERS.has(id));
  const jobs = [];
  if (!routersFired && isHookEnabled('intent-classifier')) jobs.push(asyncModule('./intent-classifier', 'classifyPrompt', data.prompt || ''));
  if (isHookEnabled('skill-gap')) jobs.push(asyncModule('./skill-gap', 'gapLookup', data));
  for (const ctx of await Promise.all(jobs)) {
    if (ctx) result.context = result.context ? `${result.context}\n\n${ctx}` : ctx;
  }
  return result;
}

// Fail-open: a module that throws (at require, synchronously or asynchronously) adds nothing.
async function asyncModule(file, fn, arg) {
  try { return await require(file)[fn](arg); } catch (err) { logModuleError('prompt-router', `${file}#${fn}`, err); return null; }
}

module.exports = { route, routeWithIntent, MODULES, INTENT_ROUTERS };

if (require.main === module) {
  readStdin(async (data) => {
    const result = await routeWithIntent(data);
    if (result.block) {
      process.stdout.write(JSON.stringify({ decision: 'block', reason: result.block }));
      return;
    }
    if (!result.context) return;
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: result.context },
      suppressOutput: true,
    }));
  });
}
