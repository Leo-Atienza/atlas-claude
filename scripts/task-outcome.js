#!/usr/bin/env node
/**
 * task-outcome.js — the last step of every scheduled task (v10.22, harvest finding 34).
 * Records how the run ended, so the morning brief reports results instead of "ran".
 * Idea from GitBot's run verdict (a final SETUP_COMPLETE / SETUP_FAILED marker; the
 * reader takes the last one; gitbot-hq/GitBot, MIT); re-implemented, no code copied.
 *
 *   node task-outcome.js <task-id> OK ["<one-line verdict>"] [--report <path>]
 *   node task-outcome.js <task-id> SKIPPED|FAILED "<one-line reason>" [--report <path>]
 *
 * Appends {ts, task, status, why, report} to ~/.claude/logs/scheduled-outcomes.jsonl and prints
 * the marker the run ends its final message with (TASK_OK, TASK_SKIPPED: why, TASK_FAILED: why).
 * Exit 1 on bad usage, so a malformed call is visible in the run.
 *
 * v10.31 (audit F37): a WEEKLY or MONTHLY task also leaves a one-line pointer (date · task · status —
 * verdict · report path) in wiki/personal/suggestions.md, the one file session-start surfaces, inside
 * its own managed block (last POINTER_KEEP lines). Reports nobody opens were the finding; the pointer
 * is the smallest thing that makes them findable. Weekly/monthly = the task's cron in
 * cache/scheduled-tasks-latest.json pins a day-of-month or day-of-week; without a cache row the
 * id prefix (weekly-/monthly-) decides. Daily tasks already reach the inbox through the morning brief.
 * Fail-open: a pointer failure never changes the exit code or the marker.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isProbeRun } = require('../hooks/lib');

const HOME = os.homedir();
const LOG = path.join(HOME, '.claude', 'logs', 'scheduled-outcomes.jsonl');
const CACHE = path.join(HOME, '.claude', 'cache', 'scheduled-tasks-latest.json');
const INBOX = process.env.SUGGESTIONS_FILE || path.join(HOME, 'Documents', 'Wiki', 'wiki', 'personal', 'suggestions.md');
const POINTER_START = '<!-- scheduled-pointers:start -->';
const POINTER_END = '<!-- scheduled-pointers:end -->';
const INBOX_MARKER = '<!-- managed by scripts/suggestions.js';
const POINTER_KEEP = 12;

const argv = process.argv.slice(2);
const ri = argv.indexOf('--report');
const report = ri > -1 ? (argv[ri + 1] || '').trim() : '';
if (ri > -1) argv.splice(ri, 2);
const [task, status, ...rest] = argv;
const why = rest.join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);

if (!/^[a-z0-9][a-z0-9-]*$/.test(task || '') || !['OK', 'SKIPPED', 'FAILED'].includes(status) || (status !== 'OK' && !why) || (ri > -1 && !report)) {
  console.error('usage: node task-outcome.js <task-id> OK ["<verdict>"] | SKIPPED "<why>" | FAILED "<why>"  [--report <path>]');
  process.exit(1);
}
// Not lib's appendLine: that swallows a failed write, and this script must fail when its row is not there.
if (!isProbeRun()) {
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(LOG, JSON.stringify({ ts: new Date().toISOString(), task, status, why, ...(report ? { report } : {}) }) + '\n');
}

// Weekly/monthly detection: cron fields are "min hour dom month dow"; a pinned dom or dow means not-daily.
function isPeriodic(id) {
  try {
    const rows = JSON.parse(fs.readFileSync(CACHE, 'utf8')).tasks || [];
    const row = rows.find((t) => t.taskId === id);
    if (row && typeof row.cronExpression === 'string') {
      const f = row.cronExpression.trim().split(/\s+/);
      return f.length === 5 && (f[2] !== '*' || f[4] !== '*');
    }
  } catch { /* no cache → fall through to the name */ }
  return /^(weekly|monthly)-/.test(id);
}

function writePointer() {
  const today = new Date().toISOString().slice(0, 10);
  const line = `- ${today} · ${task} · ${status}${why ? ` — ${why}` : ''}${report ? ` · report: ${report}` : ''}`;
  let text = fs.readFileSync(INBOX, 'utf8');
  const s = text.indexOf(POINTER_START);
  const e = text.indexOf(POINTER_END);
  let lines = [];
  if (s > -1 && e > s) {
    lines = text.slice(s + POINTER_START.length, e).split('\n').map((l) => l.trim()).filter((l) => l.startsWith('- '));
    text = text.slice(0, s) + text.slice(e + POINTER_END.length).replace(/^\n+/, '');
  }
  lines.push(line);
  lines = lines.slice(-POINTER_KEEP);
  const block = `${POINTER_START}\n**Scheduled-task pointers** (last ${POINTER_KEEP}; cron is the intended time — the desktop app fires missed slots as a catch-up burst at its next launch)\n${lines.join('\n')}\n${POINTER_END}\n\n`;
  const m = text.indexOf(INBOX_MARKER);
  text = m > -1 ? text.slice(0, m) + block + text.slice(m) : text.replace(/\s*$/, '\n\n') + block;
  fs.writeFileSync(INBOX, text);
}

if (isPeriodic(task) && !isProbeRun()) {
  try { if (fs.existsSync(INBOX)) writePointer(); } catch (err) { console.error(`task-outcome: pointer not written (${err.message})`); }
}
console.log(`TASK_${status}${why ? `: ${why}` : ''}`);
