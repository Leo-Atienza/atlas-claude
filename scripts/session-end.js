#!/usr/bin/env node
'use strict';
/**
 * session-end.js — the end-of-session work, runnable from /done as well as from SessionEnd (v10.64.0).
 *
 * Until v10.64 the three writers below were wired to SessionEnd only, and the desktop app fires SessionEnd when a
 * session is closed or archived, never when the user types /done. So a finished session had to be archived to get its
 * dated handoff, vault log entry and vault transcript, and an archived session is one the user may want to reopen.
 * Now /done runs them (commands/done.md Step 4) and archiving is optional.
 *
 *   hooks/session-handoff.js          dated handoff   → ~/.claude/handoffs/<slug>/<ts>.md
 *   hooks/wiki-session-log.js         daily entry     → vault session-log/<project>/<date>.md
 *   hooks/session-transcript-log.py   distilled transcript → vault session-log/transcripts/
 *
 * One row per run → logs/session-end.jsonl. That log is the only state: a later run for the same session is
 * skipped unless the user typed a prompt after the logged run, so /done followed by an archive writes once, and a
 * session that is reopened and worked in again gets a second handoff and a refreshed transcript when it ends.
 *
 * Doors: node scripts/session-end.js --from-done [--session <id>]   (called by /done; id from CLAUDE_CODE_SESSION_ID)
 *        node scripts/session-end.js                                (SessionEnd hook; payload on stdin)
 *        add --dry-run to either: print the decision, run and write nothing.
 * Fail-open as a hook (exit 0 always); --from-done exits 1 only when it cannot tell which session it is in.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { paths, appendLine, notePayload, isProbeRun } = require('../hooks/lib');
const { lastSessionEnd, promptSince, SESSION_END_LOG } = require('../hooks/lib/session');
const { transcriptCwd, startCwd, alreadyWrapped } = require('../hooks/lib/idle-wrap');
const { vaultRoot } = require('../hooks/lib/paths');

const HOOK_BUDGET_MS = 85000;   // inside the 90 s SessionEnd timeout in settings.json
const DONE_BUDGET_MS = 150000;  // /done calls this with a 180 s Bash timeout

/** <projectsRoot>/<slug>/<sessionId>.jsonl, or '' — a session id is a UUID, so one match at most. */
function findTranscript(sessionId, projectsRoot = path.join(paths.claude, 'projects')) {
  let dirs;
  try { dirs = fs.readdirSync(projectsRoot); } catch { return ''; }
  for (const d of dirs) {
    const f = path.join(projectsRoot, d, `${sessionId}.jsonl`);
    if (fs.existsSync(f)) return f;
  }
  return '';
}

/**
 * payload: the SessionEnd shape { session_id, cwd, transcript_path, reason }.
 * opts (tests): { logFile, steps, budgetMs, dryRun } → { skipped } or { ran: [{ name, status, ms }], refresh }.
 */
function run(payload, opts = {}) {
  const logFile = opts.logFile || SESSION_END_LOG;
  const sessionId = payload.session_id;
  if (!sessionId) return { skipped: 'no session id in the payload' };
  const home = { ...payload, cwd: startCwd(payload.transcript_path) || payload.cwd };
  notePayload(home); // a session that only ended in ~/atlas-runs is not a probe
  const prev = lastSessionEnd(sessionId, logFile);
  if (prev && !promptSince(payload.transcript_path, prev)) {
    return { skipped: `already ran at ${new Date(prev).toISOString()} and no prompt since` };
  }
  if (opts.dryRun) return { ran: [], refresh: !!prev };

  const node = process.execPath;
  const steps = opts.steps || [
    { name: 'handoff', cmd: node, args: [path.join(paths.hooks, 'session-handoff.js')], capMs: 45000 },
    { name: 'wiki-log', cmd: node, args: [path.join(paths.hooks, 'wiki-session-log.js')], capMs: 10000 },
    // --refresh: the transcript writer skips a session it has already written; after an earlier run it must rewrite.
    { name: 'transcript', cmd: process.platform === 'win32' ? 'python' : 'python3', args: [path.join(paths.hooks, 'session-transcript-log.py'), ...(prev ? ['--refresh'] : [])], capMs: 90000 },
  ].filter((s) => s.name === 'handoff' || (!isProbeRun() && fs.existsSync(vaultRoot()))); // WP0.5: a probe never reaches the vault; its handoff stays in its own folder's slug
  const started = Date.now();
  const deadline = started + (opts.budgetMs || HOOK_BUDGET_MS);
  const input = JSON.stringify(isProbeRun() ? home : payload); // a probe that moved must not leave its handoff in a real project
  const cwd = payload.cwd && fs.existsSync(payload.cwd) ? payload.cwd : undefined; // wiki-session-log.js reads process.cwd()
  const ran = [];
  for (const s of steps) {
    const timeout = Math.min(s.capMs, deadline - Date.now());
    if (timeout < 1000) { ran.push({ name: s.name, status: 'no time left', ms: 0 }); continue; }
    const t0 = Date.now();
    const r = spawnSync(s.cmd, s.args, { input, cwd, timeout, windowsHide: true });
    ran.push({ name: s.name, status: r.error ? (r.error.code || 'error') : r.status, ms: Date.now() - t0 });
  }
  // ts = when the run began: a prompt typed while it ran is newer than the row, so the next run is not skipped.
  appendLine(logFile, JSON.stringify({ ts: new Date(started).toISOString(), session: sessionId, via: payload.reason || '', ran }));
  return { ran, refresh: !!prev, started };
}

module.exports = { run };

if (require.main === module) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  if (!args.includes('--from-done')) {
    try {
      let payload = {};
      try { payload = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { /* no payload → run() skips */ }
      const r = run(payload, { dryRun });
      if (dryRun) console.log(JSON.stringify(r));
    } catch { /* fail-open: never block a session that is closing */ }
    process.exit(0);
  }

  const at = args.indexOf('--session');
  const sessionId = (at >= 0 && args[at + 1]) || process.env.CLAUDE_CODE_SESSION_ID || '';
  const transcript = sessionId && findTranscript(sessionId);
  if (!transcript) {
    console.error(sessionId
      ? `session-end: no transcript for session ${sessionId} under ~/.claude/projects`
      : 'session-end: CLAUDE_CODE_SESSION_ID is not set; pass --session <id>');
    process.exit(1);
  }
  const cwd = transcriptCwd(transcript, fs.statSync(transcript).size) || process.cwd();
  const r = run({ session_id: sessionId, cwd, transcript_path: transcript, reason: '/done' }, { dryRun, budgetMs: DONE_BUDGET_MS });
  if (r.skipped) console.log(`session-end: skipped (${r.skipped})`);
  else if (dryRun) console.log(`session-end: would run for ${sessionId} in ${cwd}${r.refresh ? ' (transcript refresh)' : ''}`);
  else {
    const wrote = alreadyWrapped(path.join(paths.claude, 'handoffs'), cwd, sessionId, r.started);
    console.log(`session-end: ${r.ran.map((s) => `${s.name} ${s.status === 0 ? 'ok' : s.status} ${(s.ms / 1000).toFixed(1)}s`).join(' · ')} · dated handoff ${wrote ? 'written' : 'NOT written'}`);
  }
}
