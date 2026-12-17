#!/usr/bin/env node
/**
 * session-health-summary.js — SessionStart, called by session-start.sh §4/§5.
 *
 * One process for what used to be three inline `node -e` spawns (~300 ms of
 * process creation per session start, v10.14 / 2026-09-02). Logic is the
 * former inline code, unchanged:
 *
 *   §4 error-pattern TTL — drop logs/error-patterns.json entries not seen in
 *      7 days; if more than 100 remain, keep the 100 most recently seen.
 *   §5 health summary    — recurring errors (count ≥ 5, top 3) from the same
 *      file, plus unhealthy tools from logs/tool-health.json: ≥ 3 failures in
 *      48h, BENIGN tools tracked but never shown, chronic issues (streak ≥ 5)
 *      re-surfaced every 5th session with their known diagnosis, streak state
 *      persisted to logs/health-suppress.json (recovered tools decay out).
 *
 * Prints the `HEALTH SUMMARY:` block, or nothing when the system is clean.
 * Fail-open: any error → silent exit 0.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { paths, readJsonSafe, writeJsonSafe } = require('./lib');

const EP_FILE = path.join(paths.logs, 'error-patterns.json');
const TH_FILE = path.join(paths.logs, 'tool-health.json');
const SUPPRESS_FILE = path.join(paths.logs, 'health-suppress.json');

// Tools whose failures are dominated by transient/self-inflicted noise
// (test harness, EOF, ENOENT) rather than a tool defect. Their streak is
// tracked but never surfaced or counted, so they do not dilute the signal.
// StructuredOutput added 2026-06-09: Workflow-subagent schema-validation
// retries — the harness retries until the output validates, so they self-heal.
// PowerShell + Read added 2026-06-24: usage-level exit-1s (Unix-isms in PS,
// foreign build scripts) and EISDIR / file-not-found probes — operator noise
// on a Windows host, not a tool defect.
const BENIGN = new Set(['Bash', 'StructuredOutput', 'PowerShell', 'Read']);

// Known-diagnosed chronic failures (v10.2 audit 2026-07-24): the nag used to
// say "investigate or disable" even after the cause was found, re-spending an
// investigation every 5 sessions. The diagnosis now rides along with the nag.
const DIAGNOSED = {
  'mcp__Claude_Browser__computer': 'diagnosed 2026-07-23, not a tool defect: Browser pane closed (only the user can open it) or data:-snapshot tab for files outside the project. Use shot.mjs headless instead; never retry-loop.',
  'mcp__Claude_Browser__navigate': 'same diagnosis family as computer: pane closed or dev server down. One tabs_context/preview_logs check, then shot.mjs.',
};
const RESURFACE_EVERY = 5; // re-show a chronic issue every Nth session, never permanently silent

function ttlErrorPatterns() {
  const patterns = readJsonSafe(EP_FILE, null);
  if (!patterns || typeof patterns !== 'object') return null;
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let changed = false;
  for (const [key, val] of Object.entries(patterns)) {
    const lastSeen = new Date((val && (val.last_seen || val.first_seen)) || 0).getTime();
    if (lastSeen < cutoff) { delete patterns[key]; changed = true; }
  }
  const entries = Object.entries(patterns);
  if (entries.length > 100) {
    entries.sort(([, a], [, b]) => new Date(b.last_seen || 0) - new Date(a.last_seen || 0));
    const kept = Object.fromEntries(entries.slice(0, 100));
    writeJsonSafe(EP_FILE, kept);
    return kept;
  }
  if (changed) writeJsonSafe(EP_FILE, patterns);
  return patterns;
}

function recurringErrors(patterns) {
  if (!patterns) return '';
  const hot = Object.values(patterns)
    .filter((e) => e && e.count >= 5)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
  if (!hot.length) return '';
  const lines = hot.map((e) => `  ${e.tool} (${e.count}x): ${String(e.sample || '').slice(0, 60)}`);
  return 'Recurring errors:\n' + lines.join('\n');
}

function unhealthyTools() {
  const health = readJsonSafe(TH_FILE, null);
  if (!health || !health.tools) return '';
  const suppress = readJsonSafe(SUPPRESS_FILE, {});
  const cutoff = new Date(Date.now() - 48 * 3600 * 1000).toISOString();

  const bad = Object.entries(health.tools)
    .map(([tool, v]) => {
      const recent = (v.failures || []).filter((ts) => ts > cutoff).length;
      const isMcp = v.is_mcp || /^mcp__/.test(tool);
      return [tool, recent, isMcp];
    })
    .filter(([, recent]) => recent >= 3)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 8);

  // Decay: only tools unhealthy THIS session carry a streak forward; a tool
  // that recovered is absent from newSuppress, so its streak resets to 0.
  const newSuppress = {};
  let suppressed = 0;
  const nativeShow = [];
  const mcpShow = [];
  const chronicShow = [];
  for (const [tool, n, isMcp] of bad) {
    const streak = (suppress[tool] || 0) + 1;
    newSuppress[tool] = streak;
    if (BENIGN.has(tool)) continue; // noise — tracked but never surfaced/counted
    const server = isMcp ? (tool.split('__')[1] || 'unknown') : null;
    const tag = isMcp ? ` [server: ${server}]` : '';
    if (streak < 5) {
      (isMcp ? mcpShow : nativeShow).push(`  ${tool}: ${n} failures (last 48h)${tag}`);
    } else if (streak % RESURFACE_EVERY === 0) {
      const diag = DIAGNOSED[tool];
      chronicShow.push(`  ${tool}: still failing after ${streak} sessions (${n} in last 48h)${tag}` +
        (diag ? ` — known cause: ${diag}` : ' — investigate or disable'));
    } else {
      suppressed++;
    }
  }
  writeJsonSafe(SUPPRESS_FILE, newSuppress);

  const lines = [];
  if (nativeShow.length) lines.push('Unhealthy tools:\n' + nativeShow.join('\n'));
  if (mcpShow.length) lines.push('Unhealthy MCP tools (consider disabling in .mcp.json if not needed):\n' + mcpShow.join('\n'));
  if (chronicShow.length) lines.push('Chronic tool issues:\n' + chronicShow.join('\n'));
  if (suppressed > 0) lines.push(`  (${suppressed} known chronic issue(s) suppressed)`);
  return lines.join('\n');
}

function main() {
  const messages = [];
  try { const rec = recurringErrors(ttlErrorPatterns()); if (rec) messages.push(rec); } catch (_) { /* fail-open */ }
  try { const bad = unhealthyTools(); if (bad) messages.push(bad); } catch (_) { /* fail-open */ }
  if (messages.length) process.stdout.write('HEALTH SUMMARY:\n' + messages.join('\n') + '\n');
}

if (require.main === module) {
  try { main(); } catch (_) { /* fail-open */ }
}

module.exports = { ttlErrorPatterns, recurringErrors, unhealthyTools };
