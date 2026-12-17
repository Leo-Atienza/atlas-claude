'use strict';
// output-compress.js — deterministic (no model) compression of chatty tool output.
// Shared by scripts/crun.js and hooks/output-compress.js (PostToolUse on Bash).
//
// scrub / compress / salvageLine / safe slicing: ported from Chisle
//   hooks/chisle-compress-output.js — MIT License, Copyright (c) 2026 Jay Pokale.
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this
//   software and associated documentation files, to deal in the Software without
//   restriction, subject to: the above copyright notice and this permission notice shall be
//   included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED
//   "AS IS", WITHOUT WARRANTY OF ANY KIND.
// logCompress / jsonCompress: rules re-implemented from Caveman engine/compressors/log.go and
//   json.go — Apache-2.0, Copyright 2026 Julius Brussee. Changed: JavaScript port; no CCR
//   store, no anomaly / change-point / BM25 selection (ponytail: arrays keep first 3, last 2
//   and error-state items only; add the statistical selection if a real payload needs it).
// testCounts: written for ATLAS (2026-10-19) — exact counts from the runner's own summary
//   line, so a digest never has to trust a model for them.

const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const REPEAT_MIN = 4;
const SALVAGE_RE = /(?<![A-Za-z0-9])(?:err!|(?:error|fail(ed|ure|ing)?|exception|traceback|panic|fatal|denied|refused|timed?[ _-]?out|assert(ion)?|segfault|undefined reference|cannot find|not found|warning)(?![A-Za-z0-9]))/i;
const MAX_SALVAGED = 12;
const MAX_SALVAGE_LINE = 300;

const stripAnsi = (text) => String(text || '').replace(ANSI_RE, '');

function splitsSurrogatePair(text, i) {
  if (i <= 0 || i >= text.length) return false;
  const a = text.charCodeAt(i - 1), b = text.charCodeAt(i);
  return a >= 0xd800 && a <= 0xdbff && b >= 0xdc00 && b <= 0xdfff;
}
function safePrefix(text, n) { let e = Math.max(0, Math.min(text.length, n)); if (splitsSurrogatePair(text, e)) e -= 1; return text.slice(0, e); }
function safeSuffix(text, n) { let s = Math.max(0, text.length - Math.max(0, n)); if (splitsSurrogatePair(text, s)) s += 1; return text.slice(s); }
function safeSlice(text, start, end) {
  let s = Math.max(0, Math.min(text.length, start)), e = Math.max(s, Math.min(text.length, end));
  if (splitsSurrogatePair(text, s)) s += 1;
  if (splitsSurrogatePair(text, e)) e -= 1;
  return text.slice(s, Math.max(s, e));
}

function salvageLine(line) {
  const m = SALVAGE_RE.exec(line);
  if (!m) return null;
  if (line.length <= MAX_SALVAGE_LINE) return line;
  const limit = MAX_SALVAGE_LINE - 2;
  const start = Math.max(0, Math.min(m.index - Math.floor((limit - m[0].length) / 2), line.length - limit));
  return (start > 0 ? '…' : '') + safeSlice(line, start, start + limit) + (start + limit < line.length ? '…' : '');
}

/** Lossless for the reader: ANSI codes, trailing spaces, blank runs, 4+ identical lines. */
function scrub(text) {
  const lines = stripAnsi(text).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').split('\n');
  const out = [];
  for (let i = 0; i < lines.length;) {
    let j = i;
    while (j < lines.length && lines[j] === lines[i]) j++;
    if (j - i >= REPEAT_MIN && lines[i].trim()) out.push(lines[i], `... [line repeated ${j - i}x] ...`);
    else for (let k = i; k < j; k++) out.push(lines[k]);
    i = j;
  }
  return out.join('\n');
}

/**
 * Keep the first `headLines` and last `tailLines` lines plus up to 12 error-like lines from the
 * middle; one giant line gets a character cut instead. `recover` names where the full text is.
 * Returns null when nothing would be removed.
 */
function compress(text, { maxChars = 8000, headLines = 60, tailLines = 40 } = {}, recover = '') {
  const note = recover ? ` Full output: ${recover}` : '';
  const lines = text.split('\n');
  if (lines.length <= headLines + tailLines) {
    const keep = Math.floor(maxChars / 2);
    const cut = text.length - 2 * keep;
    if (cut <= 0) return null;
    return `${safePrefix(text, keep)}\n... [elided ${cut.toLocaleString('en-US')} chars from the middle.${note}] ...\n${safeSuffix(text, keep)}`;
  }
  const middle = lines.slice(headLines, lines.length - tailLines);
  const salvaged = [];
  for (const line of middle) {
    if (salvaged.length >= MAX_SALVAGED) break;
    const s = salvageLine(line);
    if (s) salvaged.push(s);
  }
  const marker = `... [elided ${middle.length.toLocaleString('en-US')} lines, kept first ${headLines}, last ${tailLines}`
    + `${salvaged.length ? `, and ${salvaged.length} error-like line(s) below` : ''}.${note}] ...`;
  const out = [...lines.slice(0, headLines), marker, ...salvaged, ...lines.slice(-tailLines)].join('\n');
  return out.length < text.length ? out : null;
}

// Caveman log.go: errors, warnings and stack frames, plus 2 lines at each end.
const IMPORTANT_RE = /\b(ERROR|FATAL|PANIC|EXCEPTION|TRACEBACK|FAIL|FAILED|FAILURE|WARN|WARNING|CRIT|CRITICAL)\b|^\s+at\s|^\s+File "|\.(?:go|js|ts|mjs|py):\d+|caused by/i;
function logCompress(text, keepHead = 2, keepTail = 2) {
  const lines = text.split('\n');
  if (lines.length < 4) return null;
  const keep = lines.map((l, i) => i < keepHead || i >= lines.length - keepTail || IMPORTANT_RE.test(l));
  const out = [];
  let run = 0;
  const flush = () => { if (run) { out.push(`... ${run} lines elided ...`); run = 0; } };
  lines.forEach((l, i) => { if (keep[i]) { flush(); out.push(l); } else run++; });
  flush();
  const result = out.join('\n');
  return result.length < text.length ? result : null;
}

// Caveman json.go: keep every key and error subtree; collapse long arrays to the first 3,
// the last 2 and any element in an error state, with an {"_elided": n} marker.
const ERROR_KEY_RE = /^(error|errors|message|msg|stack|stacktrace|stack_trace|trace|traceback|exception|reason|detail|details|warning|warnings)$/i;
const ERROR_VALUE_RE = /error|fail|exception|fatal|panic|denied|refused|timeout|timed out/i;
function jsonCompress(text) {
  let v;
  try { v = JSON.parse(String(text).trim()); } catch { return null; }
  if (v === null || typeof v !== 'object') return null;
  let collapsed = false;
  const walk = (node, preserve) => {
    if (Array.isArray(node)) {
      if (preserve || node.length <= 8) return node.map((x) => walk(x, preserve));
      const keepIdx = new Set([0, 1, 2, node.length - 2, node.length - 1]);
      node.forEach((x, i) => { if (keepIdx.size < 50 && ERROR_VALUE_RE.test(JSON.stringify(x) || '')) keepIdx.add(i); });
      const out = [];
      let run = 0;
      node.forEach((x, i) => {
        if (keepIdx.has(i)) { if (run) { out.push({ _elided: run }); run = 0; } out.push(walk(x, false)); } else run++;
      });
      if (run) out.push({ _elided: run });
      collapsed = true;
      return out;
    }
    if (node && typeof node === 'object') {
      const o = {};
      for (const [k, val] of Object.entries(node)) o[k] = walk(val, preserve || ERROR_KEY_RE.test(k));
      return o;
    }
    return node;
  };
  const result = JSON.stringify(walk(v, false), null, 1);
  return collapsed && result.length < text.length ? result : null;
}

// Exact pass/fail counts from a test runner's own summary line (vitest, jest, node:test,
// pytest, mocha, gradle, and ATLAS's "N passed, M failed" style). Last match wins: the
// summary prints at the end. Returns { passed, failed } with -1 for an unknown side, or null.
const COUNT_PATTERNS = [
  [/Tests:?\s+(?:(\d+) failed\s*[|,]\s*)?(\d+) passed/i, (m) => ({ failed: +(m[1] || 0), passed: +m[2] })],
  [/=+ (?:(\d+) failed, )?(\d+) passed/i, (m) => ({ failed: +(m[1] || 0), passed: +m[2] })],
  [/(\d+) passing\b(?:[\s\S]*?(\d+) failing\b)?/i, (m) => ({ passed: +m[1], failed: +(m[2] || 0) })],
  [/(\d+) tests completed, (\d+) failed/i, (m) => ({ passed: +m[1] - +m[2], failed: +m[2] })],
  [/(\d+) pass(?:ed)?, (\d+) fail(?:ed)?\b/i, (m) => ({ passed: +m[1], failed: +m[2] })],
];
function testCounts(text) {
  const t = stripAnsi(text);
  const pass = [...t.matchAll(/^\s*ℹ pass (\d+)/gm)].pop();
  const fail = [...t.matchAll(/^\s*ℹ fail (\d+)/gm)].pop();
  if (pass || fail) return { passed: pass ? +pass[1] : -1, failed: fail ? +fail[1] : -1 };
  for (const [re, toCounts] of COUNT_PATTERNS) {
    const last = [...t.matchAll(new RegExp(re.source, re.flags + 'g'))].pop();
    if (last) return toCounts(last);
  }
  return null;
}

module.exports = { scrub, compress, logCompress, jsonCompress, testCounts, safePrefix, safeSuffix };
