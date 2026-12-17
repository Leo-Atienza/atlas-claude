'use strict';
/**
 * idle-wrap.js — session-start-router module (v10.61.0). The safe half of /done for a session the user walked away from.
 *
 * A session left open in the desktop app never fires SessionEnd, so it never gets the dated handoff
 * (hooks/session-handoff.js) that /continue and the next session read. No hook can make an idle session take a
 * turn (Notification is side-effect only), and `claude -p --resume` on a session that is still open can lose
 * transcript messages (code.claude.com/docs/en/sessions.md) — so nothing here resumes a model. At each session
 * start a detached sweep finds transcripts with no write for IDLE_MIN minutes and pipes a SessionEnd-shaped
 * payload to session-handoff.js: git snapshot + local-LLM narrative, `end_reason: idle-wrap …`.
 *
 * Deliberately NOT done: commit, push, build, reflect, dream (the model half of /done — the user runs it), and
 * session-transcript-log.py (it skips a session id it has already written, so an idle copy would freeze a
 * transcript the session later outgrows).
 *
 * No state file: a session is wrapped when a handoff naming its session_id is at least as new as its transcript,
 * and the log holds one row per attempt (session + transcript mtime) so a failed wrap is not retried.
 * A session that is picked up again and goes idle again gets a second dated handoff.
 * ponytail: runs only when some session starts (and at most every MIN_GAP_MIN). Upgrade path if a handoff is ever
 * needed with no session start in between: call `node hooks/lib/idle-wrap.js --sweep` from the hourly usage-resume task.
 *
 * Doors: node hooks/lib/idle-wrap.js --dry-run   (list what a sweep would wrap; writes nothing)
 *        node hooks/lib/idle-wrap.js --sweep     (wrap now)
 * One row per wrapped session → logs/idle-wrap.jsonl. Fail-open; prints nothing as a module.
 *
 * Probes (WP0.5): a live sweep never wraps a session that ran in ~/atlas-runs, and the fixture flag switches the module
 * off. ATLAS_IDLE_WRAP_CANARY=1 turns it on for a canary: the sweep then sees ONLY sessions planted in ~/atlas-runs,
 * ignores the live throttle stamp, and logs to ~/atlas-runs/idle-wrap-canary.jsonl.
 */
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { paths, appendLine, isFixtureSession, inRunFolder, PROBE_ROOT } = require('../lib');
const { cwdSlug } = require('./slug');
const { lastSessionEnd, promptSince } = require('./session');

const IDLE_MIN = 60;        // minutes without a transcript write
const MAX_AGE_H = 24;       // older sessions are not backfilled
const MAX_PER_SWEEP = 3;    // each narrative is up to 25 s of local LLM
const MIN_GAP_MIN = 10;     // several sessions starting together sweep once
const TAIL_BYTES = 65536;
const STAMP = path.join(paths.cache, 'idle-wrap-last-sweep');
const CANARY = process.env.ATLAS_IDLE_WRAP_CANARY === '1';
const LOG = CANARY ? path.join(PROBE_ROOT, 'idle-wrap-canary.jsonl') : path.join(paths.logs, 'idle-wrap.jsonl');
const HANDOFF_HOOK = path.join(paths.hooks, 'session-handoff.js');

/**
 * cwd of a main-thread transcript; null for an empty, sidechain or unreadable file. Reads the last TAIL_BYTES
 * (newest cwd wins), then the first TAIL_BYTES: a session whose final line is one tool result larger than the
 * tail has no whole line there.
 */
function transcriptCwd(file, size) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const len = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(len);
    for (const pos of size > len ? [size - len, 0] : [0]) {
      fs.readSync(fd, buf, 0, len, pos);
      const lines = buf.toString('utf8').split('\n');
      for (let i = lines.length - 1; i >= 0; i--) {
        let o;
        try { o = JSON.parse(lines[i]); } catch { continue; }
        if (o && typeof o.cwd === 'string' && o.cwd) return o.isSidechain ? null : o.cwd;
      }
    }
  } catch { /* unreadable → not a candidate */ } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* already closed */ }
  }
  return null;
}

/** The folder a session started in: that decides whether it is a probe (WP0.5), wherever it moved later. null when not found. */
function startCwd(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(TAIL_BYTES);
    const n = fs.readSync(fd, buf, 0, TAIL_BYTES, 0);
    for (const line of buf.toString('utf8', 0, n).split('\n')) {
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      if (o && typeof o.cwd === 'string' && o.cwd) return o.cwd;
    }
  } catch { /* unreadable → the caller falls back to the newest cwd */ } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* already closed */ }
  }
  return null;
}

/** True when a dated handoff for this session is at least as new as the transcript (SessionEnd or an earlier sweep). */
function alreadyWrapped(handoffRoot, cwd, sessionId, transcriptMtime) {
  const dir = path.join(handoffRoot, cwdSlug(cwd));
  let names;
  try { names = fs.readdirSync(dir); } catch { return false; }
  for (const n of names) {
    const f = path.join(dir, n);
    try {
      if (fs.statSync(f).mtimeMs < transcriptMtime) continue;
      if (fs.readFileSync(f, 'utf8').slice(0, 600).includes(`session_id: ${sessionId}`)) return true;
    } catch { /* skip an unreadable handoff */ }
  }
  return false;
}

/** opts (tests): { now, projectsRoot, handoffRoot, skipSession, endLog } → [{ sessionId, cwd, transcript, idleMin }] newest first. */
function findIdle(opts = {}) {
  const now = opts.now || Date.now();
  const projectsRoot = opts.projectsRoot || path.join(paths.claude, 'projects');
  const handoffRoot = opts.handoffRoot || path.join(paths.claude, 'handoffs');
  const newest = now - IDLE_MIN * 60000;
  const oldest = now - MAX_AGE_H * 3600000;
  const out = [];
  let projects;
  try { projects = fs.readdirSync(projectsRoot); } catch { return out; }
  for (const p of projects) {
    let names;
    try { names = fs.readdirSync(path.join(projectsRoot, p)); } catch { continue; }
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue;
      const sessionId = n.slice(0, -6);
      if (sessionId === opts.skipSession || (!CANARY && isFixtureSession(sessionId))) continue;
      const transcript = path.join(projectsRoot, p, n);
      let st;
      try { st = fs.statSync(transcript); } catch { continue; }
      if (!st.isFile() || st.mtimeMs > newest || st.mtimeMs < oldest) continue;
      const cwd = transcriptCwd(transcript, st.size);
      if (!cwd || inRunFolder(startCwd(transcript) || cwd) !== CANARY || alreadyWrapped(handoffRoot, cwd, sessionId, st.mtimeMs)) continue;
      // v10.64: /done runs the handoff itself and then prints its summary, so the transcript ends newer than that
      // handoff. Ended and no prompt since = nothing to wrap.
      const ended = lastSessionEnd(sessionId, opts.endLog);
      if (ended && !promptSince(transcript, ended)) continue;
      out.push({ sessionId, cwd, transcript, idleMin: Math.round((now - st.mtimeMs) / 60000), mtimeMs: st.mtimeMs });
    }
  }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

/** `session:mtime` keys of every wrap already attempted, from the log. */
function attempted(logFile) {
  const keys = new Set();
  let text = '';
  try { text = fs.readFileSync(logFile, 'utf8'); } catch { return keys; }
  for (const row of text.split('\n')) {
    try { const o = JSON.parse(row); keys.add(`${o.session}:${o.mtime}`); } catch { /* skip a torn row */ }
  }
  return keys;
}

/**
 * One attempt per session per transcript state: session-handoff.js is fail-open (exit 0 and no file on any error),
 * so without this a session whose handoff cannot be written would be retried at every sweep and, being newest,
 * would keep older idle sessions out of the MAX_PER_SWEEP window. opts (tests): findIdle's, plus { logFile, handoffHook }.
 */
function sweep(opts = {}) {
  const logFile = opts.logFile || LOG;
  const handoffRoot = opts.handoffRoot || path.join(paths.claude, 'handoffs');
  const tried = attempted(logFile);
  const idle = findIdle(opts).filter((s) => !tried.has(`${s.sessionId}:${Math.round(s.mtimeMs)}`)).slice(0, MAX_PER_SWEEP);
  for (const s of idle) {
    const payload = JSON.stringify({
      session_id: s.sessionId,
      cwd: s.cwd,
      transcript_path: s.transcript,
      reason: `idle-wrap (no activity for ${s.idleMin} min; the session was still open and may have continued since — this sweep committed, pushed and reflected nothing; check git and the transcript for the real state)`,
    });
    spawnSync(process.execPath, [opts.handoffHook || HANDOFF_HOOK], { input: payload, timeout: 45000, windowsHide: true });
    // ok = the handoff is on disk; the writer's exit code is 0 either way.
    const ok = alreadyWrapped(handoffRoot, s.cwd, s.sessionId, s.mtimeMs);
    appendLine(logFile, JSON.stringify({ ts: new Date().toISOString(), session: s.sessionId, mtime: Math.round(s.mtimeMs), cwd: s.cwd, idle_min: s.idleMin, ok }));
  }
  return idle;
}

/** session-start-router module: at most one detached sweep per MIN_GAP_MIN; prints nothing. */
function run(data) {
  if (!CANARY) {
    if (isFixtureSession(data && data.session_id)) return null;
    try {
      if (Date.now() - fs.statSync(STAMP).mtimeMs < MIN_GAP_MIN * 60000) return null;
    } catch { /* no stamp yet → first sweep */ }
    fs.writeFileSync(STAMP, new Date().toISOString());
  }
  const args = [__filename, '--sweep'];
  if (data && data.session_id) args.push(`--skip=${data.session_id}`);
  spawn(process.execPath, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return null;
}

module.exports = { run, sweep, findIdle, alreadyWrapped, transcriptCwd, startCwd, IDLE_MIN, MAX_AGE_H, MAX_PER_SWEEP };

if (require.main === module) {
  const args = process.argv.slice(2);
  const skip = (args.find((a) => a.startsWith('--skip=')) || '').slice(7) || undefined;
  if (args.includes('--dry-run')) {
    const idle = findIdle({ skipSession: skip });
    for (const s of idle) console.log(`${s.idleMin} min idle  ${s.sessionId}  ${s.cwd}`);
    console.log(`${idle.length} idle session(s) without a handoff; a sweep wraps the newest ${Math.min(idle.length, MAX_PER_SWEEP)}`);
  } else if (args.includes('--sweep')) {
    try { sweep({ skipSession: skip }); } catch { /* fail-open */ }
  }
}
