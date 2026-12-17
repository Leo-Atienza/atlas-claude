// lib/session.js — shared session-state readers for the session-end writers.
//
// Lifted verbatim from wiki-session-log.js (which had the best implementations)
// so the four continuity writers stop carrying private copies. The writers stay
// SEPARATE processes (different events, timeout budgets, fail-open domains) —
// only the duplicated plumbing is unified here.
//
// Callers: hooks/wiki-session-log.js, hooks/session-handoff.js, scripts/recall.js

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { cwdSlug } = require('./slug');

const HOME = os.homedir();
const HANDOFFS_DIR = path.join(HOME, '.claude', 'handoffs');
const ACTION_GRAPH = path.join(HOME, '.claude', 'hooks', 'atlas-action-graph.js');

/**
 * Parse the per-CWD overwriting handoff written by session-stop.sh §1.
 * Returns { branch, changes, commits[] } or null when absent/unreadable.
 */
function readHandoff(cwd) {
  const slug = cwdSlug(cwd);
  const file = path.join(HANDOFFS_DIR, `${slug}.md`);
  if (!fs.existsSync(file)) return null;
  try {
    const content = fs.readFileSync(file, 'utf8');
    const branch = (content.match(/^branch:\s*(.+)$/m) || [])[1] || '';
    const changes = (content.match(/^uncommitted_changes:\s*(\d+)$/m) || [])[1] || '';
    const commits = [];
    const cMatch = content.match(/recent_commits:\n([\s\S]*?)(?=\n\S|\n$|$)/);
    if (cMatch) {
      for (const line of cMatch[1].split('\n')) {
        const t = line.trim();
        if (t) commits.push(t);
      }
    }
    return { branch: branch.trim(), changes: changes.trim(), commits };
  } catch {
    return null;
  }
}

/**
 * Action-graph working-set digest for a session ('' when empty/unavailable).
 */
function getDigest(sessionId, budget = 300) {
  if (!fs.existsSync(ACTION_GRAPH)) return '';
  try {
    const out = execFileSync('node', [ACTION_GRAPH, 'digest', sessionId, `--budget=${budget}`], {
      encoding: 'utf8',
      timeout: 4000,
    });
    const trimmed = out.trim();
    if (!trimmed || trimmed === 'Action graph empty.') return '';
    return trimmed;
  } catch {
    return '';
  }
}

const SESSION_END_LOG = path.join(HOME, '.claude', 'logs', 'session-end.jsonl');
const INJECTED_RE = /^<(system-reminder|task-notification|local-command-stdout|side-sessions-event|ci-monitor-event)\b/;

/** Epoch ms of the newest end-of-session run logged for this session (scripts/session-end.js), 0 when none. */
function lastSessionEnd(sessionId, logFile = SESSION_END_LOG) {
  let text = '';
  try { text = fs.readFileSync(logFile, 'utf8'); } catch { return 0; }
  let last = 0;
  for (const row of text.split('\n')) {
    try {
      const o = JSON.parse(row);
      if (o.session === sessionId) last = Math.max(last, Date.parse(o.ts) || 0);
    } catch { /* skip a torn row */ }
  }
  return last;
}

/**
 * True when the transcript holds a prompt the user typed after sinceMs (tool results, meta lines and injected
 * reminders are not prompts). An unreadable transcript counts as true: the callers skip work on false.
 */
function promptSince(transcriptPath, sinceMs) {
  let lines;
  try { lines = fs.readFileSync(transcriptPath, 'utf8').split('\n'); } catch { return true; }
  for (let i = lines.length - 1; i >= 0; i--) {
    let o;
    try { o = JSON.parse(lines[i]); } catch { continue; }
    const ts = o && Date.parse(o.timestamp);
    if (!ts) continue;
    if (ts <= sinceMs) return false;
    if (o.type !== 'user' || o.isMeta || o.isSidechain || !o.message) continue;
    const c = o.message.content;
    const text = typeof c === 'string' ? c
      : Array.isArray(c) ? c.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n') : '';
    if (text.trim() && !INJECTED_RE.test(text.trim())) return true;
  }
  return false;
}

module.exports = { cwdSlug, readHandoff, getDigest, lastSessionEnd, promptSince, HANDOFFS_DIR, SESSION_END_LOG };
