#!/usr/bin/env node
// usage-stalled.js — which sessions stopped on a usage limit and have not moved since?
//
// harness-event-log.js records every StopFailure in logs/harness-events.jsonl. A session whose newest
// rate_limit failure is newer than its transcript's last write is still stalled. The hourly `usage-resume`
// scheduled task runs this first: an empty list ends the run in one command.
//
//   node scripts/usage-stalled.js            → {"stalled":[{session, failed_at, cwd, resumes_24h}], "capped":[...]}
//   node scripts/usage-stalled.js --mark <session>   → record that a resume message was sent
//
// A session is offered at most MAX_RESUMES times per 24 h, so one that keeps hitting the limit cannot loop.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = process.env.CLAUDE_HOME || path.resolve(__dirname, '..');
const LOG = path.join(ROOT, 'logs', 'harness-events.jsonl');
const RESUMES = path.join(ROOT, 'cache', 'usage-resume-log.jsonl');
const PROJECTS = path.join(ROOT, 'projects');
const WINDOW_MS = 24 * 3600 * 1000;
const MAX_RESUMES = 6;
const SLACK_MS = 90 * 1000;   // the failing turn itself still writes to the transcript

function readJsonl(file) {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
  catch { return []; }
}

function findTranscript(prefix) {
  let dirs = [];
  try { dirs = fs.readdirSync(PROJECTS); } catch { return null; }
  for (const d of dirs) {
    let files = [];
    try { files = fs.readdirSync(path.join(PROJECTS, d)); } catch { continue; }
    const f = files.find((n) => n.startsWith(prefix) && n.endsWith('.jsonl'));
    if (f) return path.join(PROJECTS, d, f);
  }
  return null;
}

function transcriptCwd(file) {
  try {
    const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(16384);
    const n = fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
    const m = buf.toString('utf8', 0, n).match(/"cwd":"((?:[^"\\]|\\.)*)"/);
    return m ? JSON.parse(`"${m[1]}"`) : '';
  } catch { return ''; }
}

function stalled(now = Date.now()) {
  const last = new Map();   // session prefix → newest rate_limit failure (ms)
  for (const e of readJsonl(LOG)) {
    if (e.event !== 'StopFailure' || e.error !== 'rate_limit' || !e.session) continue;
    const t = Date.parse(e.ts);
    if (now - t <= WINDOW_MS && t > (last.get(e.session) || 0)) last.set(e.session, t);
  }
  const sent = readJsonl(RESUMES).filter((r) => now - Date.parse(r.ts) <= WINDOW_MS);
  const out = { stalled: [], capped: [] };
  for (const [session, t] of last) {
    const file = findTranscript(session);
    if (!file) continue;
    if (fs.statSync(file).mtimeMs > t + SLACK_MS) continue;   // it has moved since: resumed or continued by hand
    const resumes = sent.filter((r) => r.session === session).length;
    const row = { session, failed_at: new Date(t).toISOString(), cwd: transcriptCwd(file), resumes_24h: resumes };
    (resumes >= MAX_RESUMES ? out.capped : out.stalled).push(row);
  }
  return out;
}

if (require.main === module) {
  const i = process.argv.indexOf('--mark');
  if (i > -1) {
    const session = process.argv[i + 1];
    if (!session) { console.error('usage: usage-stalled.js --mark <session>'); process.exit(2); }
    fs.mkdirSync(path.dirname(RESUMES), { recursive: true });
    fs.appendFileSync(RESUMES, JSON.stringify({ ts: new Date().toISOString(), session }) + '\n');
    console.log('marked', session);
  } else {
    console.log(JSON.stringify(stalled()));
  }
}

module.exports = { stalled, MAX_RESUMES };
