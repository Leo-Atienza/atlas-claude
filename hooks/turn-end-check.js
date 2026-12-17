#!/usr/bin/env node
/**
 * turn-end-check.js — Stop hook (v10.21, harvest finding 33). Unreported-failure check:
 * a test / build / lint / validator command in this turn exited non-zero, no later run of
 * the same command passed, and the reply names no failure. Then the stop is blocked once
 * (`stop_hook_active` lets the second stop through). Idea from Pulse's "unmatched
 * signals" pass (rcourtman/Pulse, MIT); re-implemented.
 *
 * Replayed before wiring (2026-10-19, 219 transcripts, 671 turns): this check fired twice,
 * one a real miss (smoke-test exited 1, the reply said "healthy across all checks"). The
 * "done claimed with no evidence" check from buildwithclaude's no-vibes was replayed too
 * and declined: 7 hits as a done-claim, 5 as a pass-claim, almost all reports of CI or of
 * earlier runs, and comment-only edits.
 *
 *   node turn-end-check.js --replay [projectsDir]   # rate over past transcripts, with samples
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { readStdin, appendLine, paths, isHookEnabled } = require('./lib');

const NOT_CHECKS = /^(git |tail |docker compose logs)/;
const ATLAS_CHECKS = ['node --test', 'node --check', 'hook-fixtures', 'system-doctor', 'validate-', 'smoke-test',
  'app-preflight', 'npm run lint', 'npm run typecheck', 'pnpm lint', 'playwright test'];
// The reply must say the check failed. "error", "broken", "blocked" and "regress" were dropped
// (2026-12-13): "Added error handling" or "no regressions" counted as reporting a failure.
const ACK = /\b(fail(?:s|ed|ing|ure|ures)?|not verified|unverified|exit(?:ed)? (?:with )?(?:code )?[1-9]\d*)\b|didn['’]t pass|did not pass|still red|❌|✗/i;
// PowerShell is the user's primary shell; its failed results carry the same "Exit code N" header (checked 2026-12-13, 51 samples).
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

function checkTokens() {
  let list = [];
  try { list = require('./lib/local-llm-config').loadLocalLlmConfig().digest.commands || []; } catch (_) { /* ATLAS list only */ }
  return [...list.filter((c) => !NOT_CHECKS.test(c)), ...ATLAS_CHECKS];
}
const TOKENS = checkTokens().map((t) => new RegExp(`(?:^|[\\s;&|(/"'])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
const isCheck = (cmd) => TOKENS.some((re) => re.test(cmd));
const keyOf = (cmd) => cmd.replace(/^\s*cd\s+("[^"]*"|\S+)\s*&&\s*/, '').replace(/\s\d?>&?\s?\S+/g, '').replace(/\s+/g, ' ').trim();

// A real prompt from the user, not a tool result or an injected note.
function isPrompt(o) {
  if (o.type !== 'user' || o.isMeta || o.isSidechain) return false;
  const c = o.message && o.message.content;
  if (typeof c === 'string') return true;
  return Array.isArray(c) && c.some((x) => x.type === 'text') && !c.some((x) => x.type === 'tool_result');
}

// Failing check commands still open at the end of the turn, plus the last reply text.
function analyzeTurn(entries) {
  const calls = new Map();
  const failures = new Map();
  let finalText = '';
  for (const o of entries) {
    if (o.isSidechain || !o.message || !Array.isArray(o.message.content)) continue;
    for (const c of o.message.content) {
      if (o.type === 'assistant' && c.type === 'text' && c.text.trim()) finalText = c.text;
      if (o.type === 'assistant' && c.type === 'tool_use' && SHELL_TOOLS.has(c.name)) calls.set(c.id, String((c.input || {}).command || ''));
      if (o.type !== 'user' || c.type !== 'tool_result' || !calls.has(c.tool_use_id)) continue;
      const cmd = calls.get(c.tool_use_id);
      if (!isCheck(cmd)) continue;
      const key = keyOf(cmd);
      const exit = String(typeof c.content === 'string' ? c.content : JSON.stringify(c.content || '')).match(/^Exit code (\d+)/);
      if (c.is_error && exit) failures.set(key, exit[1]);
      if (!c.is_error) for (const k of [...failures.keys()]) if (key.includes(k)) failures.delete(k);
    }
  }
  return { failures: [...failures], finalText };
}

// Phrases that contain an ACK word but report no failure: "Not verified: none", "0 failed", "no failures".
const NOT_ACK = /not verified:?[\s*_`]*none\b|\b(?:0|no|zero|nothing)\s+(?:tests?\s+)?fail\w*/gi;

function verdict(turn, finalText = turn.finalText) {
  if (!turn.failures.length || ACK.test(String(finalText || '').replace(NOT_ACK, ' '))) return null;
  const [cmd, code] = turn.failures[0];
  return `unreported failure: \`${cmd.slice(0, 120)}\` exited ${code} this turn and no later run of it passed, but the reply does not say so. Say it failed (or list it under Not verified:), then end the turn.`;
}

// The tail of a transcript (last 3 MB) as parsed entries. Shared with self-check-gate.js.
function readEntries(transcriptPath) {
  const fd = fs.openSync(transcriptPath, 'r');
  const size = fs.fstatSync(fd).size;
  const len = Math.min(size, 3 * 1024 * 1024);
  const buf = Buffer.alloc(len);
  fs.readSync(fd, buf, 0, len, size - len);
  fs.closeSync(fd);
  const entries = [];
  for (const line of buf.toString('utf8').split('\n')) { try { entries.push(JSON.parse(line)); } catch (_) { /* partial first line */ } }
  return entries;
}

function readTurn(transcriptPath) {
  const entries = readEntries(transcriptPath);
  let start = 0;
  entries.forEach((o, i) => { if (isPrompt(o)) start = i + 1; });
  return entries.slice(start);
}

function replay(dir) {
  const files = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory())
    .flatMap((d) => fs.readdirSync(path.join(dir, d.name)).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, d.name, f)));
  let turns = 0;
  const hits = [];
  for (const file of files) {
    let turn = [];
    const flush = () => {
      if (!turn.length) return;
      turns += 1;
      const t = analyzeTurn(turn);
      const why = verdict(t);
      if (why) hits.push(`${path.basename(file)}\n  ${why.slice(0, 150)}\n  …${t.finalText.slice(-220).replace(/\s+/g, ' ')}`);
      turn = [];
    };
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      let o; try { o = JSON.parse(line); } catch (_) { continue; }
      if (isPrompt(o)) flush(); else turn.push(o);
    }
    flush();
  }
  console.log(`${files.length} transcripts, ${turns} turns, ${hits.length} unreported failure(s)`);
  for (const h of hits) console.log(`\n${h}`);
}

/** stop-router contract (v10.31): null | { block }. Honours stop_hook_active. */
function run(data) {
  if (data.stop_hook_active || !data.transcript_path) return null;
  try {
    const turn = analyzeTurn(readTurn(data.transcript_path));
    const why = verdict(turn, data.last_assistant_message || turn.finalText);
    if (!why) return null;
    appendLine(path.join(paths.logs, 'turn-end-check.jsonl'), JSON.stringify({ ts: new Date().toISOString(), session: String(data.session_id || '').slice(0, 16), why }));
    return { block: `TURN-END CHECK: ${why}` };
  } catch (_) { return null; } // fail-open: never trap a turn
}

module.exports = { analyzeTurn, verdict, isCheck, isPrompt, readEntries, run };

if (require.main === module) {
  if (process.argv[2] === '--replay') replay(process.argv[3] || path.join(os.homedir(), '.claude', 'projects'));
  else readStdin((data) => {
    if (!isHookEnabled('turn-end-check')) return;
    const r = run(data || {});
    if (r) process.stdout.write(JSON.stringify({ decision: 'block', reason: r.block }));
  });
}
