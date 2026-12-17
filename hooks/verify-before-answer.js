#!/usr/bin/env node
// verify-before-answer.js — UserPromptSubmit module (runs inside prompt-router.js;
// standalone entry kept for direct invocation).
//
// Injects a standing "verify external facts before asserting" reminder into
// Claude's context ONCE PER SESSION (first user prompt). It is *self-scoping*:
// the wording tells Claude to search only when the answer depends on an
// external / time-sensitive fact, and to skip purely local code/logic work.
//
// Origin: the claude-fable-5 miss (2026-06-09) — Claude confidently asserted a
// model "didn't exist" from stale training data + a cached skill table, when the
// model had shipped that very day. A live lookup would have caught it.
//
// v10.29 (2026-11-05 audit, F10): was injected on EVERY prompt — ~770 B × ~30
// prompts ≈ 5.8K tokens per session for a rule CLAUDE.md already states
// ("Don't guess — look up"). Now gated through the same per-session state file
// session-reminders.js uses (cache/session-reminders-<session_id>.json), key
// `verify-before-answer`. No session_id (fixtures, manual runs) → always fires.
//
// Mechanism: UserPromptSubmit hooks can return JSON whose
// hookSpecificOutput.additionalContext is injected into the model's context.
// suppressOutput keeps the raw JSON out of the user's transcript.

'use strict';

const fs = require('fs');
const path = require('path');
const { paths } = require('./lib');

const STATE_KEY = 'verify-before-answer';

const reminder = [
  "VERIFY-BEFORE-ASSERT (standing rule):",
  "Before stating any external or time-sensitive fact — Claude/AI model names or IDs,",
  "version numbers, release dates, pricing, library/framework/API behavior, \"does X exist\",",
  "current events, or anything your training data or a cached skill could be stale on —",
  "confirm it with WebSearch, a page read through the fetch cascade (crwl → Firecrawl → WebFetch), or an authoritative docs/MCP source FIRST.",
  "Do not assert such facts from memory, even when confident; if a source contradicts memory, trust the source.",
  "Skip this for purely local work (editing this repo's code, logic, math, refactors) that needs no external fact.",
  "When unsure whether a claim is current, search rather than guess.",
].join(" ");

function statePath(sessionId) {
  return path.join(paths.cache, `session-reminders-${sessionId}.json`);
}

/** True the first time this session asks; false afterwards. Fail-open → true. */
function firstTimeThisSession(sessionId) {
  const file = statePath(sessionId);
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { /* no state yet */ }
  if (state[STATE_KEY]) return false;
  state[STATE_KEY] = new Date().toISOString();
  try { fs.writeFileSync(file, JSON.stringify(state)); } catch (_) { /* fail-open */ }
  return true;
}

/** prompt-router contract: contributes the standing reminder once per session. */
function run(data) {
  const sessionId = data && typeof data.session_id === 'string' ? data.session_id : '';
  if (sessionId && !firstTimeThisSession(sessionId)) return null;
  return { context: reminder };
}

module.exports = { run, reminder, STATE_KEY };

if (require.main === module) {
  let data = {};
  try { data = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch (_) { /* fail-open */ }
  const result = run(data);
  if (!result) process.exit(0);
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "UserPromptSubmit",
        additionalContext: result.context,
      },
      suppressOutput: true,
    }),
  );
}
