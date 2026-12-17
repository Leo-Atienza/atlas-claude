#!/usr/bin/env node
/**
 * context-search.js — get exact details back after a context compaction.
 *
 * A Claude Code compaction replaces the conversation with a summary, but the session transcript
 * (projects/<slug>/<session>.jsonl) keeps every message from before it. This script makes that
 * transcript searchable and quotable, so a summary is no longer the only record:
 *
 *   node context-search.js status                       compactions so far, with refs
 *   node context-search.js search <term> [term...]      messages containing ALL terms → ref + snippet
 *   node context-search.js show m120 m300-m310          exact text of those messages
 *   node context-search.js report                       how compactions went, and how often this was used
 *
 * Options: --file <transcript.jsonl> | --session <id>   (default: $CLAUDE_CODE_SESSION_ID, else the newest transcript)
 *          search: --role user|assistant|tool|summary  --limit N (default 20)
 *                  --any (match ANY term, not all)  --regex (terms form one case-insensitive regex)
 *                  --rank (best matches first, by term frequency × rarity, instead of oldest→newest)
 *          show:   --max N (chars per message, default 4000)  --around N (also N messages before/after)
 *
 * A ref is `m<line>`: the 1-based line of the message in the transcript. The file is append-only,
 * so a ref stays valid for the life of the session.
 *
 * Limits: the compaction summary can quote the user with a ref only where a ref was visible to it (the
 * checkpoint's messages, earlier search output); Claude Code shows no line refs on live messages,
 * so most quotes in a summary are paraphrased, and search is how to get the exact words back.
 * If CLAUDE_CODE_TRANSCRIPT_LOCAL_GC=1 is set (-p / Agent SDK only), Claude Code trims the history
 * from before each compaction out of the file and this script can no longer reach it.
 *
 * Idea credit: billion-context (github.com/ranxianglei/billion-context) — its `search_context` and
 * `decompress` tools keep compression reversible. Idea only, no code copied (2026-11-10).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const PROJECTS = path.join(CONFIG_DIR, 'projects');
const LOG_FILE = path.join(CONFIG_DIR, 'cache', 'compaction-log.jsonl'); // written by hooks/compact-checkpoint.js too

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => {
    if (!b || typeof b !== 'object') return '';
    if (b.type === 'text') return b.text || '';
    if (b.type === 'tool_use') return `[tool_use ${b.name}] ${JSON.stringify(b.input)}`;
    if (b.type === 'tool_result') return `[tool_result${b.is_error ? ' ERROR' : ''}] ${textOf(b.content)}`;
    return ''; // thinking, images, documents: not searchable text
  }).filter(Boolean).join('\n');
}

/** Parse a transcript into { messages: [{ref, line, role, text}], boundaries: [{ref, line, preTokens, postTokens, trigger}] }. */
function parseTranscript(raw) {
  const messages = [];
  const boundaries = [];
  raw.split('\n').forEach((lineText, i) => {
    let o;
    try { o = JSON.parse(lineText); } catch { return; }
    const line = i + 1;
    const ref = `m${line}`;
    if (o.type === 'system' && o.subtype === 'compact_boundary') {
      const m = o.compactMetadata || {};
      boundaries.push({ ref, line, trigger: m.trigger || '?', preTokens: m.preTokens, postTokens: m.postTokens });
      return;
    }
    if (o.type !== 'user' && o.type !== 'assistant') return;
    const c = o.message && o.message.content;
    const text = textOf(c).trim();
    if (!text) return;
    let role = o.type;
    if (o.isCompactSummary) role = 'summary';
    else if (o.type === 'user' && Array.isArray(c) && c.some((b) => b && b.type === 'tool_result')) role = 'tool';
    else if (o.type === 'user' && o.isMeta) return; // injected skill/command bodies, not conversation
    messages.push({ ref, line, role, text });
  });
  return { messages, boundaries };
}

function newestTranscript() {
  let best = null;
  for (const dir of fs.readdirSync(PROJECTS, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const d = path.join(PROJECTS, dir.name);
    for (const f of fs.readdirSync(d)) {
      if (!f.endsWith('.jsonl')) continue;
      const p = path.join(d, f);
      const t = fs.statSync(p).mtimeMs;
      if (!best || t > best.t) best = { p, t };
    }
  }
  return best && best.p;
}

function resolveFile(opts) {
  if (opts.file) return opts.file;
  // Claude Code exports CLAUDE_CODE_SESSION_ID to the shells it runs, so "this session" is exact there.
  const sid = opts.session || process.env.CLAUDE_CODE_SESSION_ID;
  if (sid) {
    const id = sid.replace(/[^A-Za-z0-9_-]/g, '');
    for (const dir of fs.readdirSync(PROJECTS)) {
      const p = path.join(PROJECTS, dir, `${id}.jsonl`);
      if (fs.existsSync(p)) return p;
    }
    throw new Error(`no transcript for session ${id} under ${PROJECTS}`);
  }
  // Outside Claude Code (no session id): the newest transcript, which is a guess when several sessions run.
  const p = newestTranscript();
  if (!p) throw new Error(`no transcripts under ${PROJECTS}`);
  return p;
}

const countOf = (hay, needle) => { let n = 0; for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) n++; return n; };

/**
 * Matching messages with a snippet around the first match.
 * Default: every term must appear (case-insensitive), results oldest→newest, the newest `limit` kept.
 * any: one term is enough. regex: the terms, joined by spaces, are one case-insensitive regex.
 * rank: order by Σ term count × log(1 + N / messages containing the term), best first.
 */
function search(parsed, terms, { role, limit = 20, any = false, regex = false, rank = false } = {}) {
  const lastBoundary = parsed.boundaries.length ? parsed.boundaries[parsed.boundaries.length - 1].line : 0;
  const pool = parsed.messages.filter((m) => !role || m.role === role);
  const re = regex ? new RegExp(terms.join(' '), 'gi') : null;
  const needles = terms.map((t) => t.toLowerCase());
  const df = needles.map((n) => pool.filter((m) => m.text.toLowerCase().includes(n)).length);
  const hits = [];
  for (const m of pool) {
    const low = m.text.toLowerCase();
    let at, score;
    if (re) {
      const all = [...m.text.matchAll(re)];
      if (!all.length) continue;
      at = all[0].index;
      score = all.length;
    } else {
      const present = needles.map((n) => low.includes(n));
      if (any ? !present.some(Boolean) : !present.every(Boolean)) continue;
      at = low.indexOf(needles[present.indexOf(true)]);
      score = needles.reduce((s, n, i) => s + countOf(low, n) * Math.log(1 + pool.length / Math.max(1, df[i])), 0);
    }
    const start = Math.max(0, at - 80);
    const snippet = m.text.slice(start, at + 160).replace(/\s+/g, ' ');
    hits.push({ ref: m.ref, line: m.line, role: m.role, preCompact: m.line < lastBoundary, score, snippet: (start ? '…' : '') + snippet });
  }
  const kept = rank ? [...hits].sort((a, b) => b.score - a.score || b.line - a.line).slice(0, limit) : hits.slice(-limit);
  return { total: hits.length, hits: kept };
}

/** Expand "m10", "m10-m20", "10-20" into an inclusive [from, to] line range. */
function parseRef(s) {
  const m = /^m?(\d+)(?:-m?(\d+))?$/.exec(String(s).trim());
  if (!m) throw new Error(`bad ref "${s}" (expected m120 or m120-m140)`);
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : a;
  return [Math.min(a, b), Math.max(a, b)];
}

function show(parsed, refs, { max = 4000, around = 0 } = {}) {
  const ranges = refs.map(parseRef);
  const msgs = parsed.messages;
  const hit = msgs.map((m) => ranges.some(([a, b]) => m.line >= a && m.line <= b));
  // --around counts messages, not lines: a transcript line is often not a message.
  const keep = hit.map((_, i) => hit.slice(Math.max(0, i - around), i + around + 1).some(Boolean));
  return msgs
    .filter((_, i) => keep[i])
    .map((m) => ({ ref: m.ref, role: m.role, text: m.text.length > max ? `${m.text.slice(0, max)}\n… [${m.text.length - max} more chars; raise --max]` : m.text }));
}

const BOOL_FLAGS = new Set(['any', 'regex', 'rank']);

/** Summarize the compaction log: per-compaction doctrine hits, and searches run in compacted sessions. */
function report(entries) {
  const comps = entries.filter((e) => e.event === 'compaction');
  const searches = entries.filter((e) => e.event === 'context-search');
  const compacted = new Set(comps.map((e) => e.session));
  const withSummary = comps.filter((e) => e.has_open_objectives !== null);
  const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : 'n/a');
  return {
    compactions: comps.length,
    open_objectives_line: pct(withSummary.filter((e) => e.has_open_objectives).length, withSummary.length),
    task_as_of_label: pct(withSummary.filter((e) => e.has_task_as_of).length, withSummary.length),
    searches: searches.length,
    searches_in_compacted_sessions: searches.filter((e) => compacted.has(e.session)).length,
    recent: [...comps].sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-5), // backfilled rows append late
  };
}

function readLog() {
  if (!fs.existsSync(LOG_FILE)) return [];
  return fs.readFileSync(LOG_FILE, 'utf8').split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

function logUse(cmd, file) {
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    fs.appendFileSync(LOG_FILE, JSON.stringify({ at: new Date().toISOString(), event: 'context-search', cmd, session: path.basename(file, '.jsonl') }) + '\n');
  } catch { /* measurement only */ }
}

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--') && BOOL_FLAGS.has(a.slice(2))) opts[a.slice(2)] = true;
    else if (a.startsWith('--')) {
      const v = argv[i + 1];
      if (v === undefined) throw new Error(`${a} needs a value`);
      opts[a.slice(2)] = v;
      i++;
    } else opts._.push(a);
  }
  return opts;
}

function main(argv) {
  const opts = parseArgs(argv);
  const [cmd, ...rest] = opts._;
  if (!['status', 'search', 'show', 'report'].includes(cmd)) {
    console.log('usage: context-search.js status | search <term...> | show <ref...> | report  [--file f | --session id] [--role r] [--limit n] [--any] [--regex] [--rank] [--max n] [--around n]');
    return cmd ? 1 : 0;
  }
  if (cmd === 'report') {
    // Rows whose boundary record landed after the restore hook ran are written now (settle() in the hook).
    try { require('../hooks/compact-checkpoint').settleAll(); } catch { /* measurement only */ }
    const r = report(readLog());
    console.log(`log: ${LOG_FILE}`);
    console.log(`${r.compactions} compaction(s) logged · "Open objectives:" line in ${r.open_objectives_line} · "TASK AS OF" label in ${r.task_as_of_label}`);
    console.log(`${r.searches} context-search run(s), ${r.searches_in_compacted_sessions} in sessions that compacted`);
    for (const e of r.recent) console.log(`  ${e.at.slice(0, 16)} ${e.session.slice(0, 8)} #${e.n} ${e.trigger} ${e.pre_tokens ?? '?'} → ${e.post_tokens ?? '?'} tok, summary ${e.summary_chars ?? '?'} chars, objectives=${e.has_open_objectives}`);
    return 0;
  }
  const file = resolveFile(opts);
  logUse(cmd, file);
  const parsed = parseTranscript(fs.readFileSync(file, 'utf8'));
  console.log(`transcript: ${file}`);
  if (cmd === 'status') {
    console.log(`${parsed.messages.length} messages, ${parsed.boundaries.length} compaction(s)`);
    for (const b of parsed.boundaries) console.log(`  ${b.ref}  ${b.trigger}  ${b.preTokens ?? '?'} → ${b.postTokens ?? '?'} tokens`);
    if (parsed.boundaries.length) console.log('Everything before a boundary ref is still here: search it, then show the refs you need.');
    return 0;
  }
  if (!rest.length) throw new Error(`${cmd} needs at least one ${cmd === 'search' ? 'term' : 'ref'}`);
  if (cmd === 'search') {
    const limit = opts.limit ? Number(opts.limit) : 20;
    const { total, hits } = search(parsed, rest, { role: opts.role, limit, any: opts.any, regex: opts.regex, rank: opts.rank });
    console.log(`${total} match(es)${total > hits.length ? `, ${opts.rank ? 'best' : 'newest'} ${hits.length} shown (--limit)` : ''}`);
    for (const h of hits) console.log(`${h.ref} [${h.role}${h.preCompact ? ', pre-compact' : ''}] ${h.snippet}`);
    return 0;
  }
  const out = show(parsed, rest, { max: opts.max ? Number(opts.max) : 4000, around: opts.around ? Number(opts.around) : 0 });
  if (!out.length) console.log('no messages at those refs (refs are message lines; run search to find them)');
  for (const m of out) console.log(`\n── ${m.ref} [${m.role}] ──\n${m.text}`);
  return 0;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(`context-search: ${e.message}`); process.exitCode = 1; }
}

module.exports = { parseTranscript, search, show, parseRef, textOf, report };
