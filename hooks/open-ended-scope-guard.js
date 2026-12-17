#!/usr/bin/env node
/**
 * open-ended-scope-guard.js — UserPromptSubmit module (runs inside
 * prompt-router.js; standalone entry kept for direct invocation).
 *
 * Detects open-ended "finish the app" style prompts and injects a scope-bounding
 * reminder. Wrong approaches and oversized changes
 * mostly follow broad
 * prompts like "continue thoroughly" or "finish the app".
 *
 * Triggers on prompts containing open-ended completion verbs WITHOUT specific
 * deliverable nouns. Examples that fire:
 *   - "finish the app"
 *   - "continue with the project"
 *   - "wrap up the implementation"
 *   - "execute the plan"
 *
 * Does NOT fire on already-bounded prompts:
 *   - "finish the login screen and add tests" (has specific deliverable)
 *   - "continue with step 3 of the R7 plan" (has specific reference)
 *
 * Fail-open: any error → silent exit 0.
 * Non-blocking: only injects context, never refuses prompts.
 */

'use strict';

const path = require('path');
const { readStdin, isHookEnabled, injectContext, readJsonSafe, paths } = require('./lib');

// Open-ended verbs that need scope bounding when paired with vague nouns
const VAGUE_PATTERNS = [
  /\bfinish\s+(the\s+)?(app|project|implementation|build|work|feature|thing|stuff|everything|all|it)\b/i,
  /\bcontinue\s+(thoroughly|with\s+the\s+(app|project|work|build|feature|implementation)|the\s+(app|project|work|implementation))\b/i,
  /\bwrap\s+up\s+(the\s+)?(app|project|implementation|work|everything)\b/i,
  /\bcomplete\s+(the\s+)?(app|project|implementation|work|everything|remaining)\b/i,
  /\bexecute\s+(the\s+)?(plan|tasks?|everything|all\s+tasks?)\b/i,
  /\bkeep\s+going\b/i,
  /\bdo\s+everything\b/i,
];

// Specific signals that mean the prompt IS bounded — skip the guard
const BOUNDED_SIGNALS = [
  /\bstep\s+\d+/i,                          // "step 3", "step 12"
  /\bphase\s+\d+/i,                         // "phase 2"
  /\bstage\s+\d+/i,                         // "stage 10"
  /\bwave\s+\d+/i,                          // "wave 4"
  /\b[Rr]\d+\b/,                            // "R6", "R7"
  /\bplan\s+(in|at|from)\s+[\w./-]+\.md/i,  // "plan in NEXT_STEPS.md"
  /\bbut\s+only\b/i,                        // explicit narrowing
  /\bjust\s+(the|a|one)\b/i,                // "just the login screen"
  /\bspecifically\b/i,                      // "specifically the auth flow"
  /\bonly\s+\w+/i,                          // "only the tests"
];

function isOpenEnded(prompt) {
  if (!prompt || prompt.length < 4) return false;
  // If any bounded signal appears, treat as scoped already
  for (const p of BOUNDED_SIGNALS) {
    if (p.test(prompt)) return false;
  }
  // Otherwise check for vague completion verbs
  return VAGUE_PATTERNS.some(p => p.test(prompt));
}

const MESSAGE = [
  'SCOPE GUARD: This prompt is open-ended ("finish/continue/wrap up...").',
  '',
  'Before doing any work, respond with a brief scope plan:',
  '  1. List the 1-3 SPECIFIC deliverables you intend to complete in this turn.',
  '  2. State the explicit STOP CONDITION (when you\'ll consider it done).',
  '  3. Confirm what you will NOT touch (don\'t silently refactor unrelated code).',
  '',
  'Wait for user confirmation OR proceed only if the bounded scope is genuinely',
  'small (single file, <20 lines, no ambiguity).',
  '',
  'Why: Insights report flagged this prompt pattern as the #1 source of wrong_approach',
  'and excessive_changes friction. "Finish the app" prompts produce unfocused work.',
].join('\n');

// Usage window (v10.20): statusline.js writes cache/rate-limits.json from the statusline payload.
// When the 5-hour window is at 80 % or more and the prompt asks for a fan-out, warn before a
// multi-agent run uses up the rest of it.
const FANOUT = /\b(workflow|fan[- ]?out|parallel|sub-?agents?|council|ultracode|sweep|thorough(?:ly)?|every|all\s+\d+)\b/i;
const RATE_MAX_AGE_MS = 15 * 60 * 1000;

function usageWarning(prompt) {
  if (!FANOUT.test(prompt)) return null;
  const rl = readJsonSafe(path.join(paths.cache, 'rate-limits.json'), null);
  if (!rl || !rl.five_hour || Date.now() - (rl.ts || 0) > RATE_MAX_AGE_MS || rl.five_hour.pct < 80) return null;
  const at = rl.five_hour.resets_at ? new Date(rl.five_hour.resets_at * 1000).toTimeString().slice(0, 5) : 'unknown';
  return `USAGE WINDOW: the 5-hour limit is at ${rl.five_hour.pct}% (resets ${at}) and this prompt asks for a fan-out. Tell the user before you start a multi-agent run, and offer a smaller scope or a start after the reset.`;
}

/** prompt-router contract: { context } when the prompt is open-ended or a fan-out near the limit, else null. */
function run(data) {
  const prompt = data?.prompt || data?.message || '';
  const parts = [];
  if (isOpenEnded(prompt)) parts.push(MESSAGE);
  const warning = usageWarning(prompt);
  if (warning) parts.push(warning);
  return parts.length ? { context: parts.join('\n\n') } : null;
}

module.exports = { run, isOpenEnded };

if (require.main === module) {
  if (!isHookEnabled('open-ended-scope-guard')) process.exit(0);
  readStdin((data) => {
    const result = run(data);
    if (!result) process.exit(0);
    injectContext(result.context, 'UserPromptSubmit');
  });
}
