// lib/frontmatter.js — the ONE YAML-ish front-matter reader for ATLAS scripts (v10.31, audit F35).
//
// Before this, four scripts carried their own copy and two of them split on `---\n`
// only, so a CRLF page (45 of 649 vault pages on 2026-11-05, including the two files
// knowledge-append.js writes to) parsed as "no front matter": no topic, no summary,
// no `updated` in the namespace index. Line endings are normalised FIRST, the way
// gray-matter does it (it strips `\r` before looking for the closing fence), so a
// CRLF, LF or mixed file reads the same. The vault files themselves are not rewritten
// — Obsidian owns their line endings.
//
// Deliberately small: `key: value` scalars, a quoted scalar loses its quotes, and a
// folded multi-line scalar (continuation lines indented under a key) is joined with
// spaces — the shapes the vault actually uses. A block scalar (`key: >-`, `>`, `|`,
// `|-` …) is read the same way: the indicator is YAML syntax, not text, so it is
// dropped and its lines are joined with spaces (audit 2026-11-06 F10: 28 skill
// descriptions used to read as ">- …"). Lists stay as their raw text
// (`tags: []`, `sources: ["a", "b"]`) for the caller to JSON.parse when it wants to.

'use strict';

const CLOSE_FENCE = /\n---[ \t]*(?:\n|$)/;
const KEY_VALUE = /^([A-Za-z_][\w-]*):\s*(.*)$/;
// `>` / `|` with an optional chomping (+/-) and indentation (1-9) indicator, in either order.
const BLOCK_SCALAR = /^[>|](?:[1-9][+-]?|[+-][1-9]?)?(?:\s+#.*)?$/;

/** `\r\n` and lone `\r` → `\n`. Also drops a leading BOM. */
function normalizeNewlines(text) {
  return String(text == null ? '' : text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

function unquote(s) {
  const m = /^(['"])(.*)\1$/.exec(s);
  return m ? m[2] : s;
}

/**
 * @param {string} text  whole file contents, any line endings
 * @returns {{ found: boolean, data: object, raw: string, body: string }}
 *   found=false → data is {} and body is the normalised text unchanged.
 */
function parseFrontmatter(text) {
  const src = normalizeNewlines(text);
  const empty = { found: false, data: {}, raw: '', body: src };
  if (!src.startsWith('---\n')) return empty;
  const close = CLOSE_FENCE.exec(src.slice(3));
  if (!close) return empty;
  const raw = src.slice(4, 3 + close.index);
  const body = src.slice(3 + close.index + close[0].length);
  const data = {};
  let lastKey = null;
  let inBlock = false; // inside a `>` / `|` block scalar: lines are literal text, never unquoted
  for (const line of raw.split('\n')) {
    const kv = KEY_VALUE.exec(line);
    if (kv) {
      lastKey = kv[1];
      const value = kv[2].trim();
      inBlock = BLOCK_SCALAR.test(value);
      data[lastKey] = inBlock ? '' : unquote(value);
    } else if (lastKey && /^\s+\S/.test(line)) {
      const piece = inBlock ? line.trim() : unquote(line.trim());
      data[lastKey] = `${data[lastKey]} ${piece}`.trim(); // folded multi-line scalar
    }
  }
  return { found: true, data, raw, body };
}

module.exports = { parseFrontmatter, normalizeNewlines };
