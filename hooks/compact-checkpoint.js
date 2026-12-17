#!/usr/bin/env node
/**
 * compact-checkpoint.js — keeps the user's own words across a context compaction.
 *
 *   save     PreCompact:              read the transcript, write cache/compact-checkpoint-<session>.json
 *   restore  SessionStart "compact":  inject that checkpoint into context after the summary
 *   (both, and context-search.js report, also write the compaction-log row once it can be: see settle())
 *
 * Why: a compaction summary paraphrases. The first things it loses are the limits the user set in their
 * own words, a question Claude asked that never got an answer, and the latest failures (checkpoint
 * contract from DeepSeek-Bot's context plan, Apache-2.0, idea only — 2026-10-19). PreCompact stdout
 * only becomes instructions for the compaction summary (code.claude.com/docs/en/hooks § PreCompact
 * output), never context for Claude, so the documented way back into context is SessionStart with
 * source "compact".
 *
 * 2026-11-10 (ideas from billion-context, github.com/ranxianglei/billion-context, no code copied):
 * the session's FIRST human message (usually the task itself) is pinned verbatim, every kept message
 * carries its transcript ref (m<line>), and the restore note points at scripts/context-search.js,
 * so anything the summary dropped can be searched and quoted exactly from the transcript.
 *
 * Fail-open: any error → exit 0 with no output.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { paths, readStdin, injectContext, readJsonSafe, isHookEnabled, isProbeRun } = require('./lib');
const { redact } = require('./lib/leak-patterns');   // the checkpoint is a file on disk: pasted credentials are masked first

const KEEP_USER = 8;        // newest human messages kept verbatim
const MAX_MSG_CHARS = 1500; // per message
const MAX_FIRST_CHARS = 3000; // the pinned first message is usually the task: allow it more room
const KEEP_FAILURES = 5;

const MAX_TASKS = 12;
const LOG_FILE = () => path.join(paths.cache, 'compaction-log.jsonl'); // shared with scripts/context-search.js
const PENDING_MAX_MS = 3600e3; // a compaction takes ~2 min (durationMs ~100 s in the boundary record)

const checkpointFile = (sid) => path.join(paths.cache, `compact-checkpoint-${String(sid).replace(/[^A-Za-z0-9_-]/g, '')}.json`);

/**
 * A message the user typed. Desktop and terminal sessions stamp origin.kind ("human" vs "peer" /
 * "task-notification"); headless -p sessions write no origin at all, so there it is plain user text
 * that is not meta, not the compaction summary, not a tool result and not local-command chrome.
 */
function isHuman(o) {
  if (o.type !== 'user' || o.isMeta || o.isCompactSummary) return false;
  if (o.origin) return o.origin.kind === 'human';
  const c = o.message && o.message.content;
  if (Array.isArray(c) && c.some((b) => b && b.type === 'tool_result')) return false;
  return !/^\s*<(command-|local-command-)/.test(textOf(c));
}

/**
 * Apply one task-list tool call to the running list (mutates and returns it).
 * The app's update_plan sends a whole list ({items}) or a step change ({advance} / {done:[n]} / {start:n},
 * 1-based); Claude Code's TodoWrite always sends the whole list ({todos}).
 */
function applyTaskCall(list, name, input) {
  if (!input || typeof input !== 'object') return list;
  const whole = /update_plan$/.test(name) ? input.items : name === 'TodoWrite' ? input.todos : null;
  if (Array.isArray(whole)) return whole.map((t) => ({ content: String(t.content || ''), status: t.status || 'pending' }));
  if (!/update_plan$/.test(name)) return list;
  if (input.advance) {
    const cur = list.findIndex((t) => t.status === 'in_progress');
    if (cur >= 0) list[cur].status = 'completed';
    const next = list.findIndex((t, i) => i > cur && t.status === 'pending');
    if (next >= 0) list[next].status = 'in_progress';
  }
  for (const n of Array.isArray(input.done) ? input.done : []) if (list[n - 1]) list[n - 1].status = 'completed';
  if (Number.isInteger(input.start) && list[input.start - 1]) list[input.start - 1].status = 'in_progress';
  return list;
}

/** Every compaction in a transcript, oldest first: its boundary record and the summary written after it. */
function compactionsIn(file) {
  const out = [];
  fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    let o; try { o = JSON.parse(line); } catch { return; }
    const last = out[out.length - 1];
    if (o.type === 'system' && o.subtype === 'compact_boundary') out.push({ ref: `m${i + 1}`, at: o.timestamp || null, meta: o.compactMetadata || {}, summary: null });
    else if (last && last.summary === null && o.isCompactSummary) last.summary = textOf(o.message && o.message.content);
  });
  return out;
}

/**
 * Write the compaction-log row that save() left pending: how the compaction went (sizes + whether the
 * doctrine's lines made it into the summary). Claude Code appends the compact_boundary record only after
 * the SessionStart "compact" hooks finish (Desktop session 814c02d5 and headless 55b70510, 2026-11-10),
 * so restore() cannot see its own boundary; the row lands at the next settle that can: this session's
 * next save/restore, or context-search.js report (settleAll). A boundary still missing after
 * PENDING_MAX_MS means the compaction failed after PreCompact: drop it, no row.
 */
function settle(sid) {
  const file = checkpointFile(sid);
  const cp = readJsonSafe(file, null);
  const p = cp && cp.log_pending;
  if (!p) return;
  const c = cp.transcript_path && fs.existsSync(cp.transcript_path) ? compactionsIn(cp.transcript_path)[p.boundary_index] : null;
  if (c) {
    const s = c.summary;
    fs.appendFileSync(LOG_FILE(), JSON.stringify({
      at: c.at || new Date().toISOString(), event: 'compaction', session: sid, n: p.n, ref: c.ref,
      trigger: c.meta.trigger || null, pre_tokens: c.meta.preTokens ?? null, post_tokens: c.meta.postTokens ?? null,
      summary_chars: s ? s.length : null,
      has_open_objectives: s ? /open objectives:/i.test(s) : null,
      has_task_as_of: s ? /task as of/i.test(s) : null,
    }) + '\n');
  } else if (Date.now() - Date.parse(cp.saved_at) < PENDING_MAX_MS) return;
  delete cp.log_pending;
  fs.writeFileSync(file, JSON.stringify(cp, null, 2));
}

/** Settle every session's pending row; context-search.js report runs this before it reads the log. */
function settleAll() {
  for (const f of fs.readdirSync(paths.cache)) {
    const m = /^compact-checkpoint-(.+)\.json$/.exec(f);
    if (m) try { settle(m[1]); } catch { /* one unreadable checkpoint must not block the rest */ }
  }
}
const textOf = (content) => (typeof content === 'string' ? content
  : Array.isArray(content) ? content.filter((b) => b && b.type === 'text').map((b) => b.text).join('\n') : '');

function save(data) {
  try { settle(data.session_id); } catch { /* the previous compaction's row is a measurement; the checkpoint matters more */ }
  const human = [];
  const failures = [];
  let first = null;
  let tasks = [];
  let ask = null, askAt = -1, humanAt = -1;
  let boundaries = 0;
  fs.readFileSync(data.transcript_path, 'utf8').split('\n').forEach((line, i) => {
    let o; try { o = JSON.parse(line); } catch { return; }
    const c = o.message && o.message.content;
    if (o.type === 'system' && o.subtype === 'compact_boundary') boundaries++;
    else if (isHuman(o)) {
      const t = redact(textOf(c).trim());
      if (t) {
        const ref = `m${i + 1}`; // same ref scheme as scripts/context-search.js
        if (!first) first = { ref, text: t.slice(0, MAX_FIRST_CHARS) };
        human.push({ ref, text: t.slice(0, MAX_MSG_CHARS) });
        humanAt = i;
      }
    } else if (o.type === 'user' && Array.isArray(c)) {
      for (const b of c) {
        if (!b || b.type !== 'tool_result' || !b.is_error) continue;
        const lines = textOf(b.content).split('\n').map((s) => s.trim()).filter(Boolean);
        const first = redact(/^Exit code \d+$/.test(lines[0] || '') && lines[1] ? `${lines[0]}: ${lines[1]}` : (lines[0] || '')).slice(0, 200);
        // <tool_use_error> = a call rejected before it ran (tool misuse), not a task failure
        if (first && !first.startsWith('<tool_use_error>') && !failures.includes(first)) failures.push(first);
      }
    } else if (o.type === 'assistant' && Array.isArray(c)) {
      for (const b of c) {
        if (b && b.type === 'tool_use') tasks = applyTaskCall(tasks, b.name || '', b.input);
        if (b && b.type === 'tool_use' && /wrap_up$/.test(b.name || '') && b.input && b.input.ask) { ask = b.input.ask; askAt = i; }
        if (b && b.type === 'text' && /\?\s*$/.test(b.text || '')) { ask = b.text.trim().split('\n').pop().slice(0, 300); askAt = i; }
      }
    }
  });
  const prev = readJsonSafe(checkpointFile(data.session_id), {});
  const n = (prev.compactions || 0) + 1;
  fs.mkdirSync(paths.cache, { recursive: true });
  fs.writeFileSync(checkpointFile(data.session_id), JSON.stringify({
    saved_at: new Date().toISOString(),
    compactions: n,
    // this compaction's boundary will be the next one appended; settle() logs it once it is there.
    // A probe leaves no pending row: settleAll() would write it later, from a session that is not a probe.
    ...(isProbeRun() ? {} : { log_pending: { n, boundary_index: boundaries } }),
    transcript_path: data.transcript_path,
    first_message: first,
    user_messages: human.slice(-KEEP_USER),
    open_tasks: tasks.filter((t) => t.status !== 'completed').slice(0, MAX_TASKS),
    open_question: askAt > humanAt ? ask : null,
    recent_failures: failures.slice(-KEEP_FAILURES),
  }, null, 2));
}

function restore(data) {
  const cp = readJsonSafe(checkpointFile(data.session_id), null);
  if (!cp) return;
  try { settle(data.session_id); } catch { /* the log is a measurement, never a reason to fail the restore */ }
  if (!Array.isArray(cp.user_messages) || !cp.user_messages.length) return;
  // Checkpoints written before 2026-11-10 hold plain strings with no ref.
  const msg = (m) => (typeof m === 'string' ? { ref: null, text: m } : m);
  const kept = cp.user_messages.map(msg);
  const out = [
    "COMPACTION CHECKPOINT (saved just before the summary). The user's words below are verbatim; where they differ from the summary, they win.",
  ];
  const first = cp.first_message;
  if (first && !kept.some((m) => m.ref === first.ref)) {
    out.push(`the user's FIRST message of this session (${first.ref}), usually the task itself: "${first.text}"`);
  }
  out.push(`the user's last ${kept.length} message(s), oldest first:`,
    ...kept.map((m, i) => `${i + 1}. ${m.ref ? `(${m.ref}) ` : ''}"${m.text}"`));
  if (Array.isArray(cp.open_tasks) && cp.open_tasks.length) {
    out.push('Unfinished steps of your task list at that moment (verbatim; re-send them with update_plan if the list is gone):',
      ...cp.open_tasks.map((t) => `- [${t.status}] ${t.content}`));
  }
  if (cp.open_question) out.push(`Open question you asked that the user has not answered yet: ${cp.open_question}`);
  if (cp.recent_failures && cp.recent_failures.length) out.push(`Recent tool failures: ${cp.recent_failures.join(' | ')}`);
  if (cp.transcript_path) {
    const f = JSON.stringify(cp.transcript_path.replace(/\\/g, '/'));
    out.push(`The summary is not the only record: every message from before it is still in the transcript. When you need an exact path, error string, value or quote the summary lost, run node ~/.claude/scripts/context-search.js search <terms> --file ${f}, then show <ref> (or a range like m120-m140) with the same --file. Refs like (m120) above and in the summary point there.`);
  }
  if (cp.compactions >= 2) out.push(`This session has been compacted ${cp.compactions} times, and each summary of a summary loses detail. At the next stopping point, suggest /handoff and a fresh session.`);
  // v10.36 (audit 2026-11-06 #20): the reflection nudge precompact-reflect.sh used to print as a bare
  // {additionalContext} at PreCompact, where nothing reaches Claude. Its summary instructions now ask
  // for a "Not yet saved" list; this is where Claude is told to act on it.
  out.push('If the summary lists anything under "Not yet saved", save it now: /reflect for patterns, solutions and mistakes; new facts about entities or projects → node ~/.claude/hooks/atlas-kg.js add <subject> <predicate> <object>.');
  injectContext(out.join('\n'));
}

if (require.main === module) {
  if (!isHookEnabled('compact-checkpoint')) process.exit(0);
  const mode = process.argv[2];
  readStdin((data) => {
    try {
      if (!data || !data.session_id) return;
      if (mode === 'save' && data.transcript_path) save(data);
      else if (mode === 'restore') restore(data);
    } catch { /* fail-open */ }
  });
}

module.exports = { save, restore, settleAll, applyTaskCall, isHuman };
