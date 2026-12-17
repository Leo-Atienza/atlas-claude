// The one failure recorder (v10.50, audit 2026-11-13 #28).
//
// tool-failure-handler.js (PostToolUseFailure, 98% of failures) and post-tool-monitor.js
// (PostToolUse, a call that returned error content) both record through here: one row shape in
// logs/tool-failures.jsonl and one fingerprint count in logs/error-patterns.json. Before, only
// the monitor counted fingerprints, so the readers of that file (session-health-summary.js,
// scripts/task-preflight.js, /health §13, /analyze-mistakes) saw almost no failure.
//
// Fingerprint = tool + first 100 chars of the error, unchanged. Masking numbers and paths the
// way Sentry parameterizes a message was measured on 162 real rows and grouped no better
// (5 patterns at count >= 3 either way), so it was not added.
'use strict';

const path = require('path');
const crypto = require('crypto');
const { paths, readJsonSafe, writeJsonSafe, appendLine, rotateIfLarge } = require('../lib');

const NOTE_AT = 3;     // first note at the 3rd occurrence inside the 7-day TTL...
const NOTE_EVERY = 5;  // ...then at every 5th, so a chronic error does not nag on each call

function fingerprint(toolName, errorText) {
  return crypto.createHash('md5')
    .update(`${toolName}:${String(errorText || '').slice(0, 100)}`)
    .digest('hex')
    .slice(0, 12);
}

/**
 * Append the failure row and count its fingerprint. Returns how many times this fingerprint
 * has been seen (session-health-summary.js drops entries not seen for 7 days).
 * The caller decides whether to record at all (both hooks skip fixture sessions).
 */
function recordFailure({ sessionId, toolName, toolInput, errorText }, dir = paths.logs) {
  const error = String(errorText || '').slice(0, 500);
  const ts = new Date().toISOString();
  const logPath = path.join(dir, 'tool-failures.jsonl');
  appendLine(logPath, JSON.stringify({
    ts,
    tool: toolName,
    error,
    input_summary: JSON.stringify(toolInput || {}).slice(0, 300),
    session: String(sessionId || '').slice(0, 16),
  }));
  rotateIfLarge(logPath);

  const patternsPath = path.join(dir, 'error-patterns.json');
  const patterns = readJsonSafe(patternsPath, {});
  const key = fingerprint(toolName, error);
  const entry = patterns[key] || { count: 0, tool: toolName, sample: error.slice(0, 100), first_seen: ts };
  entry.count += 1;
  entry.last_seen = ts;
  patterns[key] = entry;
  writeJsonSafe(patternsPath, patterns);
  return { count: entry.count };
}

/** The "RECURRING FAILURE" note for this count, or '' when this occurrence gets none. */
function recurringNote(count, toolName, errorText, recoveryHint = '') {
  if (count !== NOTE_AT && (count < NOTE_AT || count % NOTE_EVERY !== 0)) return '';
  return `RECURRING FAILURE (${count}x): ${toolName} — ${String(errorText || '').slice(0, 80)}... ` +
    `${recoveryHint ? `Recovery hint: ${recoveryHint} ` : ''}` +
    `Consider capturing this via /remember (routes a type:error entry to wiki/engineering/errors.md).`;
}

module.exports = { recordFailure, recurringNote, fingerprint };
