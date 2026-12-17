#!/usr/bin/env node
/**
 * hooks/system-doctor-advisory.js
 *
 * SessionStart hook. Reads the most recent system-doctor result from
 * cache/system-ground-truth.json and surfaces a one-line DRIFT
 * advisory if any validator is currently red, OR if the snapshot is
 * stale (over 7 days old by its generated_at, mtime as the fallback; v10.71.3).
 *
 * This replaces the narrower hooks/detect-orphan-hooks.js with a
 * surface that catches drift across every validator in
 * scripts/lib/validators.js — not just orphan hooks.
 *
 * Why read the snapshot instead of re-running the validators here?
 *   - Cheap: one file read (~5ms) vs spawning one child process per validator (~2s)
 *   - Deterministic: snapshot is the canonical ground truth (per
 *     CLAUDE.md "Auditing the ATLAS system itself" protocol)
 *   - The weekly-validator-sweep task refreshes the snapshot (runs are in
 *     logs/validator-sweep.jsonl); /health and `sync-counts.js --regen` do
 *     too. Between those it ages, hence the 7-day hint below. An audit still
 *     regenerates it first (RULES-OPERATIONS § Auditing: authoritative < 24 h).
 *
 * If the snapshot is stale (>7d) the user gets a hint to refresh.
 * Fail-open: any error → silent exit 0.
 *
 * Output via stdout JSON: { additionalContext: "..." } consumed by
 * Claude Code's SessionStart additionalContext mechanism.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const HOME = require('os').homedir();
const SNAPSHOT = path.join(HOME, '.claude', 'cache', 'system-ground-truth.json');
const CHANGELOG = path.join(HOME, '.claude', 'SYSTEM_CHANGELOG.md');
const STALE_MS = 7 * 24 * 3600 * 1000;

// v10.71.3: "45 min", "3 h", "2 d" — the DRIFT line carries the snapshot's age.
function formatAge(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} d`;
}

/**
 * session-start-router contract (v10.31): null | { context }
 * opts (tests only): { snapshot, changelog, now } — paths and clock to read instead of the real ones.
 */
function run(opts = {}) {
  const snapPath = opts.snapshot || SNAPSHOT;
  const changelog = opts.changelog || CHANGELOG;
  const now = opts.now || Date.now();
  if (!fs.existsSync(snapPath)) {
    // No snapshot ever generated — softly nudge but don't spam
    return { context: 'NOTE: system-snapshot.json not found. Run `node scripts/system-snapshot.js` once to enable SessionStart drift detection.' };
  }

  let stat, snap;
  try {
    stat = fs.statSync(snapPath);
    snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
  } catch (_) { return null; }   // unreadable / corrupt — fail-open silent

  // Stale check. v10.71.3: age from the snapshot's own generated_at, mtime as the fallback.
  // A generated_at ahead of the clock (skew, another machine) is not trusted: it would hide staleness.
  const generated = Date.parse(snap?.generated_at);
  const takenAt = Number.isFinite(generated) && generated <= now ? generated : stat.mtimeMs;
  const age = now - takenAt;
  if (age > STALE_MS) {
    const days = Math.round(age / (24 * 3600 * 1000));
    return { context: `NOTE: system-doctor snapshot is ${days}d old — run \`/system-doctor\` (or \`node scripts/system-snapshot.js\`) for a current view.` };
  }

  // Surface failures from the most recent run
  const status = snap?.overall?.validators_status || {};
  const failed = Object.entries(status).filter(([, ok]) => !ok).map(([name]) => name);
  if (failed.length === 0) return null;   // all green — silent

  const list = failed.slice(0, 4).join(', ');
  const more = failed.length > 4 ? ` (+${failed.length - 4} more)` : '';
  // v10.71.3: a red snapshot taken before the last system change may already be fixed — say so
  // (every ATLAS edit gets a SYSTEM_CHANGELOG.md entry, so its mtime marks the last change).
  let changedSince = '';
  try { if (fs.statSync(changelog).mtimeMs > takenAt) changedSince = ' The system changed after this snapshot, so it may be out of date.'; } catch (_) {}
  return { context: `DRIFT: /system-doctor snapshot (${formatAge(age)} old) reports ${failed.length} red validator(s) — ${list}${more}.${changedSince} Run \`/system-doctor\` for the full report.` };
}

module.exports = { run, formatAge };

if (require.main === module) {
  const r = run();
  if (r) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: r.context },
    }) + '\n');
  }
  process.exit(0);
}
