#!/usr/bin/env node
/**
 * post-tool-router.js — the ONE PostToolUse hook process (v10.31, 2026-11-06, audit F17).
 *
 * Before this, a Bash call spawned four Node processes and an Edit eight
 * processes (five Node + three shell rows: whole-project formatter, flutter
 * analyze, code-review-graph refresh). Same module pattern as prompt-router.js.
 *
 * Module contract: `exports.run(data) -> null | { context } | { updatedToolOutput } | { block }`
 *   context           → collected; all join with a blank line into ONE additionalContext.
 *   updatedToolOutput → replaces what Claude reads (PostToolUse decision control);
 *                       the last module to return one wins (today: one producer).
 *   block             → top-level decision:"block" (none of the current modules block).
 * Every module sees the ORIGINAL payload — a rewrite from one module is never fed
 * to the next. Each module keeps its `require.main === module` CLI entry.
 *
 * F20 — post-tool-monitor narrows its own tool set (documented set + MCP fetch/
 * scrape/browser/computer tools); the settings.json matcher for this router is
 * that same union, so a plan-update or Browser-less MCP call spawns nothing.
 * v10.36 (audit 2026-11-06 #15): the settings matcher is case-sensitive, so it now
 * spells `[Bb]rowser` (Claude_Browser) and adds chrome, the PowerShell tool (#13) and
 * the credential-bearing MCP servers (vercel, MCP_DOCKER/Neon, aws-mcp) the secret
 * scan must see; both sides are anchored (#39). scripts/hook-fixtures.js checks the
 * settings matcher against the modules' tool sets, so the two cannot drift apart again.
 * F24 — the formatter formats only the edited file; tsc / flutter analyze are
 * deferred to the Stop router (once per turn, only when such a file changed).
 * F29 — a Bash output over 20 KB gets the deterministic digest injected as
 * updatedToolOutput with the archive path, instead of a crun advisory.
 * dep-audit stays async: its module records the project and a detached child
 * runs the audit; the next router run injects the result.
 */

'use strict';

const { readStdin, isHookEnabled, logModuleError } = require('./lib');

const MODULES = [
  { id: 'output-compress',   file: './output-compress.js', tools: /^(Bash|PowerShell)$/ },             // shell: scrub / head+tail / 20 KB digest → updatedToolOutput
  { id: 'post-tool-monitor', file: './post-tool-monitor.js' },                        // telemetry, failure capture, context monitor, secrets, loops
  { id: 'deletion-guard',    file: './deletion-guard.js', tools: /^(Edit|MultiEdit)$/ },                           // Edit/MultiEdit: removed-symbol advisory
  { id: 'session-reminders', file: './session-reminders.js', arg: 'build-ship-verify', tools: /^Bash$/ },   // Bash: once-per-session ship-verify
  { id: 'session-reminders', file: './session-reminders.js', arg: 'doctrine-changelog', tools: /^(Write|Edit|MultiEdit)$/ },  // Write/Edit under ~/.claude
  { id: 'auto-formatter',    file: './auto-formatter.js', tools: /^(Write|Edit|MultiEdit)$/ },                           // Write/Edit: format ONLY the edited file
  { id: 'tsc-check',         file: './tsc-check.js', tools: /^(Write|Edit|MultiEdit)$/ },                                // Write/Edit .ts: mark pending for the Stop router
  { id: 'dep-audit',         file: './dep-audit.js', tools: /^(Write|Edit|MultiEdit|Bash)$/ },                                // manifest edit / install: detached audit, result next run
  { id: 'code-review-graph', file: './lib/crg-refresh.js', always: true, tools: /^(Write|Edit|MultiEdit)$/ },            // Write/Edit: detached `uvx code-review-graph update`
];

function route(data) {
  const contexts = [];
  const fired = [];
  let updatedToolOutput = null;
  for (const m of MODULES) {
    if (!m.always && !isHookEnabled(m.id)) continue;
    if (m.tools && !m.tools.test(data.tool_name || '')) continue; // v10.31: the old settings matcher, per module — modules outside it are never required
    let result = null;
    try { result = require(m.file).run(data, m.arg); } catch (err) { logModuleError('post-tool-router', m.id, err); /* fail-open per module, logged */ }
    if (!result) continue;
    if (result.block) return { block: result.block, fired: [...fired, m.id] };
    if (result.updatedToolOutput) { updatedToolOutput = result.updatedToolOutput; fired.push(m.id); }
    if (result.context) { contexts.push(result.context); fired.push(m.id); }
  }
  return { context: contexts.length ? contexts.join('\n\n') : null, updatedToolOutput, fired };
}

function envelope(result) {
  if (result.block) return { decision: 'block', reason: result.block };
  if (!result.context && !result.updatedToolOutput) return null;
  const hso = { hookEventName: 'PostToolUse' };
  if (result.context) hso.additionalContext = result.context;
  if (result.updatedToolOutput) hso.updatedToolOutput = result.updatedToolOutput;
  return { hookSpecificOutput: hso };
}

module.exports = { route, envelope, MODULES };

if (require.main === module) {
  readStdin((data) => {
    const out = envelope(route(data || {}));
    if (out) process.stdout.write(JSON.stringify(out));
  });
}
