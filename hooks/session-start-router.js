#!/usr/bin/env node
/**
 * session-start-router.js — the ONE Node SessionStart process (v10.31, 2026-11-06, audit F22/F31).
 *
 * Before this, six Node processes ran at every session start (archived-skill-offer,
 * system-doctor-advisory, system-detect, ensure-frontend-mcp, web-project-context and
 * the Python-free rest) — five of them emitting 0 bytes on most starts, ~1.5 s of
 * process creation. session-start.sh (bash) stays as its own row: its sections are
 * builtins and already-overlapped node consumers.
 *
 * Module contract: `exports.run(data) -> null | { context }` (or the export named by the
 * row's `fn`, for a file that also serves another event); contexts join with a blank line
 * into ONE SessionStart additionalContext. Each module keeps its own
 * `require.main === module` CLI entry. Fail-open per module.
 *
 * F31 — `proposals-surface` prints one line naming the open proposals (and the
 * auto-applied inventory archives, if any), so /review-proposals stops being a
 * command nobody runs.
 */

'use strict';

const { readStdin, isHookEnabled, logModuleError } = require('./lib');

const MODULES = [
  { id: 'system-doctor-advisory', file: './system-doctor-advisory.js', always: true },
  { id: 'proposals-surface',      file: './lib/proposals-surface.js',  always: true },
  { id: 'system-detect',          file: './system-detect.js' },
  { id: 'capability-pack',        file: './capability-router.js', fn: 'startRun' }, // v10.32: index regen + DOMAIN PACK line (reads system-detect's files, never rescans)
  { id: 'skill-gap',              file: './skill-gap.js', fn: 'startRun' },         // v10.33: weekly skills.sh vocab rebuild, detached; prints nothing
  { id: 'project-trash',          file: './lib/project-trash.js' },                 // v10.36.2: <cwd>/TRASH/ entries >3 d → C:/tmp/trash; prints nothing
  { id: 'idle-wrap',              file: './lib/idle-wrap.js' },                     // v10.61.0: detached sweep, dated handoff for sessions idle ≥ 60 min; prints nothing
  { id: 'web-project-context',    file: './web-project-context.js',    always: true },
  { id: 'archived-skill-offer',   file: './archived-skill-offer.js' },
  { id: 'ensure-frontend-mcp',    file: '../scripts/ensure-frontend-mcp.js' },
  { id: 'overnight-mode',         file: '../scripts/overnight-mode.js', fn: 'sessionStart', always: true }, // v10.69: restore an expired switch; tell a loop session its mode
  { id: 'memory-home',            file: '../scripts/memory-home.js' },              // v10.74: link this project's memory folder into ~\Documents\Wiki, name the parent levels
];

function route(data) {
  const contexts = [];
  const fired = [];
  for (const m of MODULES) {
    if (!m.always && !isHookEnabled(m.id)) continue;
    let result = null;
    try { result = require(m.file)[m.fn || 'run'](data); } catch (err) { logModuleError('session-start-router', m.id, err); /* fail-open per module, logged */ }
    if (result && result.context) { contexts.push(result.context); fired.push(m.id); }
  }
  return { context: contexts.length ? contexts.join('\n\n') : null, fired };
}

module.exports = { route, MODULES };

if (require.main === module) {
  readStdin((data) => {
    const r = route(data || {});
    if (!r.context) return;
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: r.context },
    }));
  });
}
