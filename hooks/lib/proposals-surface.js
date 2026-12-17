'use strict';
/**
 * proposals-surface.js — session-start-router module (v10.31, audit F31).
 *
 * The proposal queue was dead: 52 proposals, 36 expired, /review-proposals invoked
 * 0 times in 30 days, the same inventory archives re-filed after every expiry.
 * This module (1) expires what is past its date, (2) auto-applies an inventory
 * archive whose title has expired TWICE unreviewed (scripts/proposals.js
 * autoApplyStuckArchives — mv to skills/_archived, doctor must stay green or it
 * rolls back), and (3) prints ONE line naming the open proposals so the review
 * command is seen. Throttled to once per 6 h across sessions (cache stamp) —
 * the queue does not change faster than that. Fail-open; never blocks a start.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { paths, readJsonSafe, writeJsonSafe, isFixtureSession } = require('../lib');

const STAMP = path.join(paths.cache, 'proposals-surface.json');
const THROTTLE_MS = 6 * 3600 * 1000;

function run(data) {
  // v10.36 (audit 2026-11-06 #3): a test or fixture run never expires proposals, never spawns the real
  // auto-apply and never consumes the stamp (it used to, and swallowed the one-time AUTO-ARCHIVED notice).
  if (isFixtureSession(data && data.session_id)) return null;
  const stamp = readJsonSafe(STAMP, {});
  const now = Date.now();
  const due = !stamp.ts || now - stamp.ts > THROTTLE_MS;
  let proposals;
  try { proposals = require('../../scripts/proposals'); } catch { return null; }
  // What the last detached auto-apply pass did (logs/proposals-auto-apply.jsonl rows
  // newer than the previous stamp) — surfaced once, here.
  let applied = [];
  if (due) {
    try { proposals.expire(); } catch (_) { /* fail-open */ }
    try {
      const since = stamp.ts || 0;
      applied = fs.readFileSync(path.join(paths.logs, 'proposals-auto-apply.jsonl'), 'utf8').split('\n').filter(Boolean)
        .map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .filter((r) => r && r.outcome === 'applied' && Date.parse(r.ts) > since).map((r) => r.target);
    } catch (_) { applied = []; }
    // The apply itself runs system-doctor (minutes), so it is DETACHED — never inside a
    // SessionStart hook's budget. Its outcome is read by the next due pass above.
    if (proposals.archiveCandidates().length) {
      try {
        spawn(process.execPath, [path.join(paths.claude, 'scripts', 'proposals.js'), 'auto-apply'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      } catch (_) { /* fail-open */ }
    }
    writeJsonSafe(STAMP, { ts: now, applied });
  }
  let open = [];
  try { open = proposals.list(); } catch { return null; }
  // Archives the guards hold back (an earlier attempt rolled back, or a command / system / rule names the skill):
  // a decision for the user, shown every start until resolved, never retried automatically.
  let held = [];
  try { held = proposals.archiveCandidates({ withHeld: true }).held; } catch (_) { held = []; }
  if (!open.length && !applied.length && !held.length) return null;
  const parts = [];
  if (open.length) {
    const names = open.map((p) => (p.fm.title || (p.raw.match(/^## Proposal: (.+)$/m) || [])[1] || p.slug).trim().slice(0, 50));
    parts.push(`OPEN PROPOSALS (${open.length}): ${names.join(' · ')} — review with /review-proposals (approve / reject / defer); inventory archives auto-apply after two unreviewed expiries.`);
  }
  if (applied.length) parts.push(`AUTO-ARCHIVED (proposal expired twice unreviewed): ${applied.join(', ')} → skills/_archived/ (rollback: mv back; see SYSTEM_CHANGELOG).`);
  if (held.length) parts.push(`AUTO-ARCHIVE HELD (not retried; approve or reject in /review-proposals): ${held.map((h) => `${h.name} (${h.reason})`).join(' · ').slice(0, 300)}`);
  return { context: parts.join('\n') };
}

module.exports = { run };
