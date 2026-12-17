// lessons.js — a vault lesson served at the point of use, and a ledger of each time it fired (v10.52).
//
// Before: a mistake recorded in wiki/engineering/*.md was read back only if a session chose to
// run recall.js (4 of 298 sessions in 28 days); the failure hooks answered from hardcoded classes
// and never opened the vault. Matching lesson prose to error text was tested first on 503 real
// failure rows and was right about one time in three, so a lesson opts in with an explicit line:
//
//   **Trigger**: error=/ERR_UNSUPPORTED_ESM_URL_SCHEME/ :: Wrap the path in pathToFileURL(p).href.
//   **Trigger**: tool=lighthouse error=/EPERM/i :: Use the CLI fallback: npx lighthouse <url> ...
//   **Trigger**: command=/expo run:android/ :: Local Android builds hit MAX_PATH here; use EAS.
//
//   error=    tested against the failure text, in tool-failure-handler.js and post-tool-monitor.js
//   command=  tested against a Bash/PowerShell command BEFORE it runs (pre-tool-router module)
//   tool=     optional regex on the tool name (case-insensitive)
//   :: text   the one line injected. Idea: the helpful/harmful counters on playbook bullets in
//             ACE (Agentic Context Engineering); here the counter is logs/lesson-hits.jsonl.
//
// Every match appends {ts,id,kind,tool,session} to logs/lesson-hits.jsonl. scripts/lessons.js
// report reads it: an error trigger that keeps firing is a lesson that did not change behaviour.
//
// No require of ../lib at load: scripts use this file too, and lib.js writes a hook-health row
// for whatever process loads it. The two hook-facing functions require it lazily.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { engineeringDir } = require('./paths');
const { splitSections } = require('./md-sections');

const FILES = ['errors.md', 'failures.md', 'solutions.md', 'patterns.md'];
const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const INDEX = () => process.env.LESSON_INDEX || path.join(CLAUDE_DIR, 'cache', 'lesson-triggers.json');
const HITS = () => process.env.LESSON_HITS || path.join(CLAUDE_DIR, 'logs', 'lesson-hits.jsonl');
const TRIGGER_LINE = /^\*\*Trigger\*\*:\s*(.+)$/;
const TRIGGER_BODY = /^(?:tool=(\S+)\s+)?(error|command)=\/(.+)\/([imsu]*)\s+::\s+(\S.*)$/;
const MAX_TEXT = 4000;   // chars of error text / command a regex ever sees
const MAX_ADVICE = 400;

/** Parse the part after `**Trigger**:`. Returns { tool, kind, source, flags, advice } or { error }. */
function parseTrigger(body) {
  const m = TRIGGER_BODY.exec(String(body || '').trim());
  if (!m) return { error: 'expected: [tool=<regex> ]error|command=/<regex>/[flags] :: <advice>' };
  const [, tool, kind, source, flags, advice] = m;
  if (source.length > 300) return { error: 'regex longer than 300 characters' };
  if (advice.length > MAX_ADVICE) return { error: `advice longer than ${MAX_ADVICE} characters` };
  try { new RegExp(source, flags); } catch (e) { return { error: `regex does not compile: ${e.message}` }; }
  if (tool) { try { new RegExp(tool, 'i'); } catch (e) { return { error: `tool regex does not compile: ${e.message}` }; } }
  // A trigger that matches the empty string would fire on every call.
  if (new RegExp(source, flags).test('')) return { error: 'regex matches the empty string' };
  return { tool: tool || null, kind, source, flags, advice: advice.trim() };
}

/** Every trigger in the vault files: { triggers: [...], bad: [{id, file, line, error}] }. */
function scan(dir = engineeringDir()) {
  const triggers = [];
  const bad = [];
  for (const file of FILES) {
    let body;
    try { body = fs.readFileSync(path.join(dir, file), 'utf8'); } catch (_) { continue; }
    for (const s of splitSections(body)) {
      const h = /^(KNOWLEDGE-\d+):\s*(.+)$/.exec(s.heading);
      if (!h) continue;
      for (const line of s.text.split('\n')) {
        const t = TRIGGER_LINE.exec(line.trim());
        if (!t) continue;
        const p = parseTrigger(t[1]);
        if (p.error) bad.push({ id: h[1], file, line: line.trim().slice(0, 160), error: p.error });
        else triggers.push({ id: h[1], title: h[2], date: s.date, file, ...p });
      }
    }
  }
  return { triggers, bad };
}

function signature(dir) {
  return FILES.map((f) => {
    try { const st = fs.statSync(path.join(dir, f)); return `${f}:${st.size}:${Math.floor(st.mtimeMs)}`; } catch (_) { return `${f}:-`; }
  }).join('|');
}

/** Triggers from the cached index; rebuilt when a source file's size or mtime changed. */
function loadTriggers(dir = engineeringDir()) {
  const sig = `${dir}|${signature(dir)}`;
  try {
    const cached = JSON.parse(fs.readFileSync(INDEX(), 'utf8'));
    if (cached.sig === sig && Array.isArray(cached.triggers)) return cached.triggers;
  } catch (_) { /* no index yet, or unreadable: rebuild */ }
  const { triggers, bad } = scan(dir);
  try {
    fs.mkdirSync(path.dirname(INDEX()), { recursive: true });
    fs.writeFileSync(INDEX(), JSON.stringify({ sig, built: new Date().toISOString(), triggers, bad }));
  } catch (_) { /* a read-only cache costs a rescan next time, nothing else */ }
  return triggers;
}

/** The first trigger of `kind` that matches, or null. */
function match(kind, toolName, text, triggers = loadTriggers()) {
  const hay = String(text || '').slice(0, MAX_TEXT);
  if (!hay) return null;
  for (const t of triggers) {
    if (t.kind !== kind) continue;
    try {
      if (t.tool && !new RegExp(t.tool, 'i').test(String(toolName || ''))) continue;
      if (new RegExp(t.source, t.flags).test(hay)) return t;
    } catch (_) { /* an index written by an older parser: skip the row */ }
  }
  return null;
}

function readHits(file = HITS()) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (_) { return []; }
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try { out.push(JSON.parse(line)); } catch (_) { /* a torn line */ }
  }
  return out;
}

function recordHit(t, toolName, sessionId) {
  try {
    fs.mkdirSync(path.dirname(HITS()), { recursive: true });
    require('../lib').appendLine(HITS(), JSON.stringify({
      ts: new Date().toISOString(), id: t.id, kind: t.kind, tool: toolName, session: String(sessionId || '').slice(0, 16),
    }));
  } catch (_) { /* the ledger is telemetry: never fail the hook over it */ }
}

function lessonRef(t) { return `${t.id}${t.date ? `, recorded ${t.date}` : ''}`; }

/**
 * Failure hooks: the note for this failure, or ''. Logs every match; the text is injected once
 * per session per lesson (a second identical failure already has the advice above it).
 */
function errorNote(input) {
  try { return errorNoteUnsafe(input); } catch (_) { return ''; } // an advisory never breaks the failure hook
}
function errorNoteUnsafe({ sessionId, toolName, errorText }) {
  const { isFixtureSession, firstTimeThisSession } = require('../lib');
  const t = match('error', toolName, errorText);
  if (!t) return '';
  const fixture = isFixtureSession(sessionId);
  const before = fixture ? 0 : readHits().filter((h) => h.id === t.id && h.kind === 'error').length;
  if (!fixture) recordHit(t, toolName, sessionId);
  if (!fixture && !firstTimeThisSession(sessionId, `lesson-${t.id}`)) return '';
  const again = before ? ` This is occurrence ${before + 1} since the lesson was written.` : '';
  return `KNOWN ERROR (${lessonRef(t)}): ${t.advice}${again} Detail: wiki/engineering/${t.file} § ${t.id}.`;
}

/** pre-tool-router module: a lesson whose command trigger matches the command about to run. */
function run(data) {
  try { return runUnsafe(data); } catch (_) { return null; }
}
function runUnsafe(data) {
  const { isFixtureSession, firstTimeThisSession } = require('../lib');
  const command = data && data.tool_input && data.tool_input.command;
  if (typeof command !== 'string' || !command) return null;
  const t = match('command', data.tool_name, command);
  if (!t) return null;
  const fixture = isFixtureSession(data.session_id);
  if (!fixture) {
    if (!firstTimeThisSession(data.session_id, `lesson-${t.id}`)) return null;
    recordHit(t, data.tool_name, data.session_id);
  }
  return { context: `LESSON BEFORE YOU RUN THIS (${lessonRef(t)}): ${t.advice} Detail: wiki/engineering/${t.file} § ${t.id}.` };
}

module.exports = { FILES, parseTrigger, scan, loadTriggers, match, readHits, errorNote, run, TRIGGER_LINE };
