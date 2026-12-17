#!/usr/bin/env node
/**
 * local-llm-gate.js — UserPromptSubmit module (runs inside prompt-router.js;
 * standalone entry kept for direct invocation and the smoke canaries).
 *
 * Fires ONLY when the prompt is delegation-shaped (summarize / classify /
 * extract / describe-snippet / boilerplate / convert). Injects the delegation
 * gate and the NEVER list before the first Claude token is spent on work a
 * local model does for free.
 *
 * Origin: 2026-08-30 audit. logs/delegations.jsonl held NINE entries total,
 * ever — eight of them a single smoke-test burst on 2026-08-19. Zero organic
 * use. The "LOCAL LLM GATE (mandatory)" has been in CLAUDE.md the whole time.
 * Same failure mode as the Reddit fetch miss (KNOWLEDGE-231): prose-only rules
 * fire only if they happen to be recalled at the right moment, and a gate that
 * must be recalled before every sub-task is a gate that never fires.
 *
 * Directly modeled on fetch-cascade-router.js, which fixed the identical
 * problem for the fetch cascade.
 *
 * ONE injection covers the whole session: once the gate is in context it stays
 * there for subsequent sub-tasks, so this deliberately does NOT also hook
 * PreToolUse:Read. Cheapest surface that works (lazy ladder).
 *
 * Self-scoping: the injected text carries the NEVER list, so a prompt like
 * "summarize the tradeoffs of this architecture" correctly stays with Claude.
 * Fail-open: any error → silent exit 0. Never blocks.
 */

'use strict';

const { readStdin, injectContext, isHookEnabled } = require('./lib');

// Artifact nouns — the thing being summarized/explained/converted. Keeping this
// as its own class is what lets the verb patterns stay tight: "explain this
// stack trace" fires, "explain why the build is failing" does not, because the
// latter names no artifact.
const ART =
  '(files?|functions?|methods?|classes|modules?|components?|snippets?|scripts?|configs?|settings|' +
  'env ?vars?|variables?|logs?|errors?|exceptions?|stack ?traces?|tracebacks?|diffs?|patch|patches|' +
  'outputs?|results?|matches|grep|queries|query|sql|migrations?|schemas?|responses?|payloads?|json|' +
  'yaml|tests?|test failures?|failures?|regexe?s?|package\\.json|readme|changelog|commits?|endpoints?|' +
  'routes?|hooks?|types?|interfaces?|docs?|documentation|messages?|records?|rows?|entries)';

// Delegation-shaped asks. Deliberately verb-anchored rather than loose: a false
// positive costs one paragraph of context, but firing on EVERY prompt would
// train the reader to skip it — which is how the prose version died.
//
// Tuned 2026-08-30 against THREE sets, because the first cut was overfitted to
// ATLAS-audit vocabulary and scored only 5/14 on realistic project prompts
// ("explain this stack trace", "what's in this package.json", "turn this API
// response into a table" all missed). Now 13/14 project · 18/18 atlas · 14/14
// negatives. Deliberate remaining miss: "read this log and tell me what broke"
// — root-cause diagnosis is NEVER-delegate, and the phrasing that would catch
// it also catches "read this file and fix the bug".
const DELEGATABLE_RE = new RegExp(
  [
    '\\b(summar[iy][sz]e|summarise|summary of|tl;?dr|recap)\\b',
    '\\b(classif|categor)(y|ies|ise|ize|ising|izing)\\b',
    '\\b(extract|pull out)\\b',
    '\\blist (all|the|every|out)\\b',
    '\\b(boilerplate|scaffold|stubs?|fixtures?|mocks?)\\b',
    // plurals matter here: `\bbullet\b` misses "convert this diff to bullets".
    '\\b(convert|reformat|rewrite|turn|render|format)\\b.*\\b(to|into|as)\\b.*' +
      '\\b(json|csv|yaml|markdown|tables?|bullets?|lists?|rows?|prose|english|plain)\\b',
    '\\bdraft\\b.*\\b(changelog|commit message|release note|summary)',
    '\\b(describe|explain)\\b.*\\b' + ART + '\\b',
    "\\bwhat('s|s| is| are| does| do|'re)\\b.*\\b" + ART + '\\b',
  ].join('|'),
  'i'
);

// META guard — prompts ABOUT this conversation / my own work, not about a
// document. "give me a summary of what you did" matches `summary of` and fired
// the gate twice in one session before this existed. Nothing here is
// delegatable: a local model has none of the session context, so the nudge is
// pure noise, and noise is what trains the reader to skim past the gate.
// Checked BEFORE the delegation patterns — it wins ties by design.
const META_RE = new RegExp(
  [
    '\\bwhat (you|we|i) (did|have done|accomplished|changed|built|found|fixed)\\b',
    '\\bwhat happened\\b',
    '\\bthis (session|conversation|chat|thread)\\b',
    '\\b(recap|summar[iy][sz]e|summary of) (the |our |this |your )?' +
      '(session|conversation|chat|thread|work|changes|progress)\\b',
    '\\byour (work|changes|findings|progress)\\b',
    "\\bcould ?n[o']?t (you )?(accomplish|do|finish|complete)\\b",
    '\\bwhat (are|were) the problems\\b',
    '\\bso far\\b',
    "\\bwhat'?s new\\b",
    '\\b(what|anything) (else )?(is |are )?(left|remaining|outstanding)\\b',
  ].join('|'),
  'i'
);

const MESSAGE =
  'LOCAL LLM GATE (this prompt looks delegation-shaped): before spending Claude ' +
  'tokens, ask "can a small model answer this from only the text I would paste?" ' +
  'If yes, call mcp__local-agent__local_llm_agent — it is ZERO-cost, offline, and ' +
  'warm latency is ~0.2s (short) to ~1.4s (schema-constrained), NOT the multi-second ' +
  'figure older notes claim. Pass `task` for a tuned template (summarize-file, ' +
  'explain-grep, boilerplate, extract-fields, describe-snippet, classify, ' +
  'convert-format, answer-doc, draft-changelog) and `format` (a JSON schema) when ' +
  'you need machine-readable output — Ollama constrains the sampler, so it is ' +
  'genuinely reliable. Leave `model` out: the eval-gated table local-llm/routing.json ' +
  'picks it per task, and a `model` you pass overrides that pick (only vision passes one: ' +
  'qwen3.5:4b with `images`). ' +
  'ESCALATE to Claude when the reply\'s self_check.escalate_recommended is true. ' +
  'NEVER delegate regardless of how the ask is phrased: architecture or design ' +
  'tradeoffs, multi-step or cross-file debugging, security review, planning, or ' +
  'anything committed/shipped without human review — "summarize the tradeoffs of ' +
  'this design" is a Claude task, not a delegation. ' +
  'Ignore this line if the sub-task is not actually bounded and single-document.';

/** prompt-router contract: { context } when the prompt is delegation-shaped, else null. */
function run(data) {
  const prompt = String(data?.prompt || data?.user_prompt || '');
  if (META_RE.test(prompt)) return null; // asking about the session, not a doc
  if (!DELEGATABLE_RE.test(prompt)) return null;
  // The full text once per session; afterwards one line (it was 1.3 KB on every matching prompt).
  const first = require('./lib').firstTimeThisSession(data && data.session_id, 'local-llm-gate');
  return { context: first ? MESSAGE : 'LOCAL LLM GATE: delegation-shaped prompt — the rule injected earlier this session applies.' };
}

module.exports = { run, DELEGATABLE_RE, META_RE };

if (require.main === module) {
  if (!isHookEnabled('local-llm-gate')) process.exit(0);
  readStdin((data) => {
    try {
      const result = run(data);
      if (!result) process.exit(0);
      injectContext(result.context);
    } catch {
      process.exit(0); // fail-open
    }
  });
}
