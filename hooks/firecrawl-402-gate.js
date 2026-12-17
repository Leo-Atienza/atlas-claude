#!/usr/bin/env node
/**
 * firecrawl-402-gate.js — PreToolUse: once Firecrawl has answered 402 ("Insufficient
 * credits") in a session, every further mcp__*firecrawl* call in THAT session is denied.
 *
 * Why (audit 2026-11-05, F36): CLAUDE.md has said "treat a Firecrawl 402 as session-wide"
 * since 2026-10; the rule was prose, and the 402 was still retried 18 times in 14 days.
 * A rule that only fires when it is recalled is not a mechanism. This is the mechanism:
 *   - hooks/tool-failure-handler.js (PostToolUseFailure) sees the 402 and writes
 *     cache/firecrawl-402-<session_id>.flag  (markExhausted below);
 *   - this gate (PreToolUse) denies the next firecrawl call while that flag exists,
 *     with the one-line alternative (`crwl` for a page, WebSearch for a search).
 *
 * v10.58 (when Firecrawl fails, always switch to the local scraper):
 *   - a 402 is also remembered ACROSS sessions for DOWN_TTL_MS (cache/firecrawl-down.json).
 *     Before this every new session spent one or two calls rediscovering it. After the TTL one call is let through again, so a top-up
 *     is picked up within a day.
 *   - a transient failure (429, 5xx, timeout, network) switches the rest of THAT session to
 *     crwl / WebSearch as well. A bad-input error (400, invalid URL) switches nothing.
 *
 * Module contract — the same one hooks/prompt-router.js uses — so the PreToolUse router
 * can run it in-process:   exports.run(data) -> null | { block: "<reason>" }
 * Standalone (`node firecrawl-402-gate.js < payload.json`) it emits the PreToolUse deny
 * envelope through lib.blockTool. Fail-open: any error → null / no output.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { paths, readStdin, blockTool } = require('./lib');

const FIRECRAWL_TOOL_RE = /^mcp__.*firecrawl/i;
// The body Firecrawl returns when the account has no credits (as seen in
// logs/tool-failures.jsonl): "Request failed with status code 402" + agent_hints that say
// "out of credits". `payment required` is the HTTP reason phrase, in case a client surfaces it.
const EXHAUSTED_RE = /\b402\b|insufficient credits|out of credits|payment required/i;

// Rate limit, server error, timeout or network trouble: Firecrawl is not working right now.
const TRANSIENT_RE = /\b(429|5\d\d)\b|rate.?limit|timed? ?out|timeout|ECONN\w+|ENOTFOUND|EAI_AGAIN|fetch failed|socket hang up|service unavailable|internal server error|bad gateway/i;
const DOWN_TTL_MS = 24 * 60 * 60 * 1000;
const cacheDir = () => process.env.FIRECRAWL_GATE_CACHE || paths.cache;
const downPath = () => path.join(cacheDir(), 'firecrawl-down.json');
const ALTERNATIVE = 'Page → crwl "<url>" -o markdown -b ignore_https_errors=false (the scrapepipe skill) · search → WebSearch.';

function flagPath(sessionId) {
  const safe = String(sessionId || 'unknown').replace(/[^\w.-]/g, '_').slice(0, 80);
  return path.join(cacheDir(), `firecrawl-402-${safe}.flag`);
}

// The part of a failure that is Firecrawl's own message. A "failure" whose text is a result
// payload (page markdown, an answer, "result exceeds maximum allowed tokens") is page content:
// 9 of 46 recorded Firecrawl failures were, and one of them mentioned rate limits and payment.
function errorHead(errorStr) {
  const s = String(errorStr || '').trimStart();
  return s.startsWith('{') || s.startsWith('[') || /^Error: result \(/.test(s) ? '' : s.slice(0, 400);
}
function isExhaustedError(errorStr) {
  return EXHAUSTED_RE.test(errorHead(errorStr));
}
// A bad-input error names the parameter it rejects ("timeout must be ..."), so it is ruled out first.
function isTransientError(errorStr) {
  const head = errorHead(errorStr);
  if (EXHAUSTED_RE.test(head) || /input validation|invalid (input|argument|param|url)|-32602|must be |is required/i.test(head)) return false;
  return TRANSIENT_RE.test(head);
}

/** Called by tool-failure-handler.js on a firecrawl 402. Returns the flag path (or null). */
function markExhausted(sessionId, errorStr) {
  try {
    fs.mkdirSync(cacheDir(), { recursive: true });
    const p = flagPath(sessionId);
    const body = JSON.stringify({ ts: new Date().toISOString(), kind: 'credits', error: String(errorStr || '').slice(0, 200) });
    fs.writeFileSync(p, body);
    fs.writeFileSync(downPath(), body); // every session, for DOWN_TTL_MS
    return p;
  } catch (_) {
    return null;
  }
}

/** Called by tool-failure-handler.js on a transient Firecrawl failure: this session only. */
function markFailed(sessionId, errorStr) {
  try {
    fs.mkdirSync(cacheDir(), { recursive: true });
    const p = flagPath(sessionId);
    if (!fs.existsSync(p)) fs.writeFileSync(p, JSON.stringify({ ts: new Date().toISOString(), kind: 'failed', error: String(errorStr || '').replace(/\s+/g, ' ').slice(0, 120) }));
    return p;
  } catch (_) {
    return null;
  }
}

function run(data, now = Date.now()) {
  try {
    if (!FIRECRAWL_TOOL_RE.test(String((data && data.tool_name) || ''))) return null;
    const p = flagPath(data.session_id);
    if (fs.existsSync(p)) {
      let flag = {};
      try { flag = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { /* flag without a body still blocks */ }
      const what = flag.kind === 'failed' ? `failed (${flag.error || 'transient error'})` : 'answered 402 (out of credits)';
      return {
        block: `Firecrawl ${what} earlier in this session${flag.ts ? ` at ${flag.ts}` : ''}; `
          + `every Firecrawl call is skipped for the rest of the session (skills/RULES-OPERATIONS.md, Firecrawl rule). ${ALTERNATIVE}`,
      };
    }
    let down = null;
    try { down = JSON.parse(fs.readFileSync(downPath(), 'utf8')); } catch (_) { /* never out of credits, or unreadable */ }
    const age = down && down.ts ? now - Date.parse(down.ts) : NaN;
    if (!(age >= 0 && age < DOWN_TTL_MS)) return null; // no record, or old enough to try once again
    return {
      block: `Firecrawl had no credits at ${down.ts} (seen in another session); it is skipped in every session until `
        + `${new Date(Date.parse(down.ts) + DOWN_TTL_MS).toISOString()}, then one call is tried again. ${ALTERNATIVE}`,
    };
  } catch (_) {
    return null;
  }
}

module.exports = { run, flagPath, markExhausted, markFailed, isExhaustedError, isTransientError, FIRECRAWL_TOOL_RE, DOWN_TTL_MS };

if (require.main === module) {
  readStdin((data) => {
    const r = run(data);
    if (r) blockTool(r.block);
  });
}
