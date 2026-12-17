#!/usr/bin/env node
/**
 * pre-tool-router.js — the ONE PreToolUse hook process (v10.31, 2026-11-06, audit F17).
 *
 * Before this, a Bash call spawned four Node processes (context-guard,
 * bash-safety-gate, pre-commit-gate, sql-guard) and an Edit two; each cost
 * ~190 ms of process creation for 15–60 ms of work. Same pattern as
 * prompt-router.js: every module runs in-process, in a FIXED order, and one
 * merged envelope goes out.
 *
 * Module contract: `exports.run(data) -> null | { deny } | { ask } | { context }`
 *   deny    → the call is refused (permissionDecision:"deny"). Deny WINS and
 *             short-circuits: later modules do not run, earlier contexts are dropped.
 *   ask     → permissionDecision:"ask" with the reason; contexts collected so far
 *             ride along as additionalContext.
 *   context → collected; all contexts join with a blank line into ONE
 *             additionalContext (the harness accepts one JSON object per process).
 * Each module keeps its own `require.main === module` CLI entry, so the old
 * settings.json rows, hook-fixtures and smoke-test still drive it directly.
 * bash-safety-gate.js runs through its exported `decide(data)`, whose deny/ask
 * envelope is translated here (it keeps its own CLI entry and differential test).
 *
 * Matcher scoping stays PER MODULE (each module checks tool_name itself), so the
 * settings.json row for this router is the union of the old matchers. Profile
 * gating stays per module under each module's historical id. Fail-open per
 * module: one module throwing never silences the others. One hook-health line
 * per router run (lib.js auto-instrument keys it by this file's basename).
 */

'use strict';

const { readStdin, isHookEnabled, logDenial, logModuleError } = require('./lib');

// Safety modules first so a deny costs nothing more than itself.
// v10.36 (audit 2026-11-06 #13): every shell module also takes the PowerShell tool — the hooks
// reference says hooks that inspect shell commands match `Bash|PowerShell`. #14: the safety gate
// is `always` — no profile or ATLAS_DISABLED_HOOKS entry switches it off (its header and lib.js say so).
const MODULES = [
  { id: 'path-validator',    file: './path-validator.js', always: true, failClosed: true, tools: /^(Read|Grep)$/ }, // Read/Grep: sensitive-file + blind-test deny (always; the module profile-gates only its path-not-found hint)
  { id: 'context-guard',     file: './context-guard.js', tools: /^(Write|Edit|MultiEdit|Bash|PowerShell|Agent)$/ },             // Write/Edit/shell/Agent: security + budget deny, advisories
  { id: 'bash-safety-gate',  file: './bash-safety-gate.js', adapter: gateAdapter, always: true, failClosed: true, tools: /^(Bash|PowerShell)$/ }, // shell: rm / .env / git rules (sibling-owned; decide() only)
  { id: 'shell-policy',      file: './shell-policy.js', always: true, failClosed: true, tools: /^(Bash|PowerShell)$/ },   // shell: Windows deletes, secret-file readers, git -C / destructive git, vault push, keys in commands
  { id: 'overnight-guard',   file: '../scripts/overnight-mode.js', always: true, failClosed: true, tools: /^(Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell)$/ }, // v10.69: Claude never forges the full-bypass switch
  { id: 'sql-guard',        file: './sql-guard.js', tools: /^(Bash|PowerShell)$|run_sql/i },               // shell + run_sql: ask on table-wiping SQL
  { id: 'pre-commit-gate',   file: './pre-commit-gate.js', tools: /^(Bash|PowerShell)$/ },         // shell: build/test reminder before git commit
  { id: 'session-reminders', file: './session-reminders.js', arg: 'ui-edit-design-check', tools: /^(Write|Edit|MultiEdit)$/ }, // Write/Edit: once-per-session design-check
  { id: 'skill-usage-log',   file: './skill-usage-log.js', always: true, tools: /^Skill$/ },        // Skill: telemetry only
  { id: 'firecrawl-402-gate', file: './firecrawl-402-gate.js', adapter: blockAdapter, tools: /^mcp__.*firecrawl/i }, // Firecrawl: deny after a 402 this session (F36)
  { id: 'read-doc-guard',    file: './read-doc-guard.js', tools: /^mcp__.*__read_doc$/ },          // Google Docs read_doc: deny once the transcript is over 25 MB (v10.66)
  { id: 'lesson-advisory',   file: './lib/lessons.js', tools: /^(Bash|PowerShell)$/ },             // shell: a vault lesson whose command= trigger matches, once per session (v10.52)
];

// prompt-router contract → router contract: { block } is a deny.
function blockAdapter(mod, data) {
  const r = mod.run(data);
  if (r && r.block) { logDenial('firecrawl-402-gate', data.tool_name, r.block, { session_id: data.session_id }); return { deny: r.block }; }
  return r;
}

// bash-safety-gate.decide(data) → { output, bumps }. output is either the legacy
// top-level {"decision":"approve"} (no opinion here) or a hookSpecificOutput
// deny/ask envelope. Counter bumps + denial logging mirror its own main().
function gateAdapter(gate, data) {
  if (data.tool_name !== 'Bash' && data.tool_name !== 'PowerShell') return null;
  const { output, bumps } = gate.decide(data);
  for (const [name, decision] of bumps || []) { try { gate.bumpCounter(name, decision); } catch (_) { /* telemetry */ } }
  const hso = output && output.hookSpecificOutput;
  if (!hso) return null;
  if (hso.permissionDecision === 'deny') {
    logDenial('bash-safety-gate', data.tool_name, hso.permissionDecisionReason,
      { session_id: data.session_id, command: data.tool_input && data.tool_input.command });
    return { deny: hso.permissionDecisionReason };
  }
  if (hso.permissionDecision === 'ask') return { ask: hso.permissionDecisionReason };
  if (hso.additionalContext) return { context: hso.additionalContext };
  return null;
}

// v10.69: the user's `overnight-mode.js on --full` switch. Fail-safe: an unreadable state file means no bypass.
function fullBypass() {
  try { return require('../scripts/overnight-mode.js').isFullBypass(); } catch (_) { return false; }
}

function route(data) {
  const contexts = [];
  const fired = [];
  let ask = null;
  const bypass = fullBypass();
  for (const m of MODULES) {
    if (!m.always && !isHookEnabled(m.id)) continue;
    if (m.tools && !m.tools.test(data.tool_name || '')) continue; // v10.31: the old settings matcher, per module — modules outside it are never required
    let result = null;
    try {
      const mod = require(m.file);
      result = m.adapter ? m.adapter(mod, data) : mod.run(data, m.arg);
    } catch (err) {
      // Logged, never silent. A crashed SAFETY module asks instead of letting the call through.
      logModuleError('pre-tool-router', m.id, err);
      // Under full bypass nobody is there to answer the ask, so an unchecked call is refused instead.
      if (m.failClosed) result = { [bypass ? 'deny' : 'ask']: `SAFETY HOOK CRASHED (${m.id}: ${String(err && err.message).slice(0, 120)}). This call was NOT checked. Approve only if it deletes nothing and reads no secret; then fix hooks/${m.file.slice(2)} (see logs/hook-errors.log).` };
    }
    if (!result) continue;
    if (result.deny) return { deny: result.deny, fired: [...fired, m.id] };
    if (result.ask && !ask) { ask = result.ask; fired.push(m.id); }
    if (result.context) { contexts.push(result.context); fired.push(m.id); }
  }
  if (ask && bypass) {
    // Hook asks are skipped, never denies (deny returned above). Logged for the morning review.
    try { require('../scripts/overnight-mode.js').log(`skipped-hook-ask tool=${data.tool_name} reason=${String(ask).slice(0, 200)}`); } catch (_) { /* telemetry */ }
    contexts.push(`OVERNIGHT FULL BYPASS: a hook would have asked the user here and was skipped (${String(ask).slice(0, 160)}). Log this action in the decision log.`);
    ask = null;
  }
  return { ask, context: contexts.length ? contexts.join('\n\n') : null, fired };
}

function envelope(result) {
  if (result.deny) {
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: result.deny } };
  }
  if (!result.ask && !result.context) return null;
  const hso = { hookEventName: 'PreToolUse' };
  if (result.ask) { hso.permissionDecision = 'ask'; hso.permissionDecisionReason = result.ask; }
  if (result.context) hso.additionalContext = result.context;
  return { hookSpecificOutput: hso };
}

module.exports = { route, envelope, MODULES };

if (require.main === module) {
  readStdin((data) => {
    const out = envelope(route(data || {}));
    if (out) process.stdout.write(JSON.stringify(out));
  });
}
