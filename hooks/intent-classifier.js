#!/usr/bin/env node
/**
 * intent-classifier.js — ask the warm local 2B classifier what a prompt wants
 * when every regex module in prompt-router.js stayed silent (ATLAS v10.16
 * item 10 — Local-Splitter T6, local triage in front of the cloud model).
 *
 * The regex routers (local-llm-gate, web/app intent, fetch cascade) are
 * precise but literal; a prompt phrased outside their vocabulary gets no
 * signpost. This module fills that gap with ONE schema-constrained call:
 *   { delegatable_subtasks: string[≤3], web_or_app_door: web|app|none, needs_recall: bool }
 * and turns an actionable answer into a short INTENT line for the context.
 *
 * Hard budget: BUDGET_MS (700) wall per prompt. It never loads a model —
 * if the classifier is not already resident (the session-start warm-up
 * loads it) the call is skipped, and three timeouts within 5 min open the
 * model's breaker (lib/ollama.js), which backs the module off automatically.
 * Skipped outright for slash commands, `>` toggles, tiny or huge prompts.
 * Every attempt logs one row to logs/intent-classifier.jsonl so the
 * false-positive rate and the timeout rate are measurable
 * (local-llm/evals/intent-eval.mjs is the 40-case eval that gates it).
 *
 * Module contract for prompt-router: async classifyPrompt(prompt) → string|null.
 * Standalone: echo '{"prompt":"..."}' | node hooks/intent-classifier.js
 */

'use strict';

const path = require('path');
const { paths, isHookEnabled, readStdin, appendLine } = require('./lib');
const { ollamaChat, isBreakerOpen, listResident } = require('./lib/ollama');
const { loadLocalLlmConfig } = require('./lib/local-llm-config');

const HOOK_ID = 'intent-classifier';
const BUDGET_MS = Number(process.env.ATLAS_INTENT_BUDGET_MS || 700);
const LOG = path.join(paths.logs, 'intent-classifier.jsonl');
const MIN_CHARS = 20;
const MAX_CHARS = 2000;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['delegatable_subtasks', 'web_or_app_door', 'needs_recall'],
  properties: {
    delegatable_subtasks: { type: 'array', maxItems: 3, items: { type: 'string' } },
    web_or_app_door: { type: 'string', enum: ['web', 'app', 'none'] },
    needs_recall: { type: 'boolean' },
  },
};

// Short on purpose: on a 4 GB card the 2B is CPU/GPU-split, so prompt evaluation
// is the latency — every 100 system tokens costs ~150–250 ms per prompt.
const SYSTEM = [
  'Triage a developer request as JSON.',
  'delegatable_subtasks: ≤3 sub-tasks a small local model could do from text alone (summarise a file/log/diff, classify text, extract fields, convert a format, write boilerplate). EMPTY for debugging, architecture, security, planning, refactoring, questions.',
  'web_or_app_door: "web" = create/improve a website or web UI; "app" = build/improve a mobile or desktop app; else "none".',
  'needs_recall: true only if it asks about the developer\'s OWN past work or decisions.',
  'When unsure: [] / "none" / false.',
].join('\n');

// v10.36 (audit 2026-11-06 #16): hook self-tests (hook-fixtures re-enables this module) wrote every
// row of this log while the classifier was disabled live, so its "timeout rate" measured fixtures.
// appendLine drops them now, with every other probe row (lib.js PROBE_SKIPS).
function log(entry) {
  appendLine(LOG, JSON.stringify({ ts: new Date().toISOString(), ...entry }));
}

function skipReason(prompt) {
  const p = String(prompt || '').trim();
  if (p.length < MIN_CHARS) return 'short';
  if (p.length > MAX_CHARS) return 'long';
  if (p.startsWith('/') || p.startsWith('>') || p.startsWith('!')) return 'command';
  return null;
}

/** Classify; returns { result, ms, skipped } — never throws. */
async function classify(prompt) {
  const t0 = Date.now();
  const skipped = skipReason(prompt);
  if (skipped) return { result: null, ms: 0, skipped };
  const cfg = loadLocalLlmConfig();
  const model = (cfg.models && cfg.models.classifier) || 'qwen3.5:2b';
  if (isBreakerOpen(model)) return { result: null, ms: Date.now() - t0, skipped: 'breaker' };
  const resident = await listResident(250);
  if (!resident || !resident.some((m) => m.name === model)) return { result: null, ms: Date.now() - t0, skipped: 'not-resident' };
  const remaining = BUDGET_MS - (Date.now() - t0);
  if (remaining < 200) return { result: null, ms: Date.now() - t0, skipped: 'budget' };
  const reply = await ollamaChat({
    model,
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: `Request:\n${String(prompt).trim()}` }],
    format: SCHEMA,
    options: { temperature: 0, num_predict: 120 },
    timeoutMs: remaining,
  });
  const ms = Date.now() - t0;
  if (!reply) return { result: null, ms, skipped: ms >= BUDGET_MS - 50 ? 'timeout' : 'no-reply' };
  if (!reply.parsed) return { result: null, ms, skipped: 'schema' };
  return { result: reply.parsed, ms, skipped: null, model, tokens_in: reply.tokens_in };
}

function buildContext(result, ms) {
  if (!result) return null;
  const parts = [];
  const subs = Array.isArray(result.delegatable_subtasks) ? result.delegatable_subtasks.filter((s) => typeof s === 'string' && s.trim()).slice(0, 3) : [];
  if (subs.length) parts.push(`delegatable sub-task${subs.length > 1 ? 's' : ''}: ${subs.map((s) => `"${s.trim().slice(0, 60)}"`).join(', ')} → local_llm_agent (pass files:, or crun for command output)`);
  if (result.web_or_app_door === 'web') parts.push('web door → NEW: commands/new-web.md · EXISTING: read .impeccable.md + cook-log, then impeccable craft');
  if (result.web_or_app_door === 'app') parts.push('app door → NEW: commands/new-mobile-app.md / new-desktop-app.md · EXISTING: read .tactile.md + wiki/app-dev/cook-log.md, then tactile craft');
  if (result.needs_recall === true) parts.push('past-work reference → run node ~/.claude/scripts/recall.js "<topic>" before answering from memory');
  if (!parts.length) return null;
  return `INTENT (local classifier, ${ms} ms, advisory — the regex routers were silent): ${parts.join(' · ')}`;
}

/** prompt-router entry: null when disabled / skipped / nothing actionable. */
async function classifyPrompt(prompt) {
  if (!isHookEnabled(HOOK_ID)) return null;
  const r = await classify(prompt);
  const context = buildContext(r.result, r.ms);
  log({ ms: r.ms, skipped: r.skipped || null, model: r.model || null, tokens_in: r.tokens_in ?? null, door: r.result ? r.result.web_or_app_door : null, delegatable: r.result ? (r.result.delegatable_subtasks || []).length : null, recall: r.result ? r.result.needs_recall : null, emitted: !!context, prompt_chars: String(prompt || '').length });
  return context;
}

module.exports = { classify, buildContext, classifyPrompt, SCHEMA, SYSTEM, BUDGET_MS, HOOK_ID };

if (require.main === module) {
  readStdin(async (data) => {
    const ctx = await classifyPrompt(data.prompt || '');
    if (ctx) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: ctx }, suppressOutput: true }));
  });
}
