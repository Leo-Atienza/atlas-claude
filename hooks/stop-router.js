#!/usr/bin/env node
/**
 * stop-router.js — the ONE Node Stop process (v10.31, 2026-11-06, audit F19/F24).
 *
 * Stop fires at the end of EVERY assistant turn. Before this it ran four
 * processes: session-stop.sh (bash, stays), wiki-session-log.js (a vault entry per
 * turn — moved to SessionEnd), session-transcript-log.py (Python started every
 * turn to hit its "exists, skipping" path — moved to SessionEnd) and
 * turn-end-check.js (3 MB transcript read — kept, now in-process and gated).
 *
 * Module contract: `exports.run(data) -> null | { context } | { block }`
 *   block   → top-level {decision:"block", reason} (turn-end-check's unreported-failure
 *             check; honours stop_hook_active like before). Block wins.
 *   context → joined into ONE Stop additionalContext (tsc / flutter results).
 *
 * F24 — tsc-check and the flutter analyze row no longer run on every edit: the
 * PostToolUse router marks `.ts` / `.dart` edits pending per session, and this
 * router runs `tsc --noEmit` / `flutter analyze` ONCE per turn, only when such a
 * file changed this turn (cache/turn-checks-<session>.json, consumed here).
 */

'use strict';

const { readStdin, isHookEnabled, logModuleError } = require('./lib');

const MODULES = [
  { id: 'turn-end-check', file: './turn-end-check.js' },
  { id: 'self-check-gate', file: './self-check-gate.js' },   // v10.62: code changed or a check was asked for, and no Self-check: line
  { id: 'tsc-check',      file: './tsc-check.js' },          // run(data) at Stop = run the deferred type/analyze checks
];

// Every module runs and every block is reported (2026-12-13): before, the first block returned at
// once, so a turn-end-check block hid the self-check gate for that turn. Each gate honours
// stop_hook_active, so one continuation still clears them all.
function route(data, modules = MODULES, logError = logModuleError) {
  const contexts = [];
  const blocks = [];
  const fired = [];
  for (const m of modules) {
    if (!m.mod && !isHookEnabled(m.id)) continue;
    let result = null;
    try { result = (m.mod || require(m.file)).run(data); } catch (err) { logError('stop-router', m.id, err); /* fail-open per module, logged */ }
    if (!result) continue;
    if (result.block) { blocks.push([m.id, result.block]); continue; }
    if (result.context) { contexts.push(result.context); fired.push(m.id); }
  }
  // A block reason is the only text that reaches the model on a blocked stop, so contexts ride along:
  // tsc-check consumes its pending marks when it runs, and its errors would otherwise be lost.
  if (blocks.length) return { block: [...blocks.map((x) => x[1]), ...contexts].join('\n\n'), fired: [...blocks.map((x) => x[0]), ...fired] };
  return { context: contexts.length ? contexts.join('\n\n') : null, fired };
}

module.exports = { route, MODULES };

if (require.main === module) {
  readStdin((data) => {
    const r = route(data || {});
    if (r.block) { process.stdout.write(JSON.stringify({ decision: 'block', reason: r.block })); return; }
    if (!r.context) return;
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'Stop', additionalContext: r.context } }));
  });
}
