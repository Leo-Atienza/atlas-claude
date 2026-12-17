// lib/jsonl.js — the ONE JSON / JSONL file reader for ATLAS hooks and scripts (v10.31, audit F25).
//
// Before this, readJson lived in five files and readJsonl in four, each a near-identical
// try/parse/catch. They are kept here (not in hooks/lib.js) on purpose: lib.js runs an
// auto-instrument IIFE that appends a hook-health row for the ENTRY script, so a plain
// script requiring it would stamp itself into logs/hook-health.jsonl. This module has no
// side effects.
//
// Semantics are the union of the copies, byte-for-byte on the happy path:
//   readJson(p, fallback = null)        → parsed object, or `fallback` when the file is
//                                         missing or malformed (drift-proposer / observability /
//                                         local-llm-config passed no fallback → null;
//                                         task-preflight / usage-report passed their own).
//   readJsonl(p, { limit = 0, since })  → array of parsed rows (malformed lines skipped),
//                                         last `limit` rows when limit > 0, rows with
//                                         `ts >= since` (ms) when `since` is given; `null`
//                                         when the file cannot be read. Callers that want
//                                         `[]` for a missing file write `readJsonl(p) || []`.

'use strict';

const fs = require('fs');

function readJson(p, fallback = null) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return fallback; }
}

function readJsonl(p, { limit = 0, since = 0 } = {}) {
  let text;
  try { text = fs.readFileSync(p, 'utf8'); } catch (_) { return null; }
  const lines = text.split('\n').filter((l) => l.trim());
  const slice = limit > 0 ? lines.slice(-limit) : lines;
  const out = [];
  for (const l of slice) {
    let row;
    try { row = JSON.parse(l); } catch (_) { continue; } // skip malformed
    if (!row) continue; // the copies all did `.filter(Boolean)`
    if (since && row.ts && Date.parse(row.ts) < since) continue;
    out.push(row);
  }
  return out;
}

module.exports = { readJson, readJsonl };
