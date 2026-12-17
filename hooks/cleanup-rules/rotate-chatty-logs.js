#!/usr/bin/env node
/**
 * rotate-chatty-logs.js
 *
 * Custom cleanup rule. Size backstop for EVERY logs/*.jsonl: a file over THRESHOLD
 * is rotated to <name>.bak (non-destructive; the log-bak-prune rule expires .bak
 * files after 30 days).
 *
 * v10.31 (audit F38): was a fixed list of seven logs at 500 KB while six others
 * (local-llm-candidates.jsonl fastest, 912 KB/14 d) sat outside every cap. Now the
 * whole directory at lib.js's 2 MB — the cleanup-config line-cap rules
 * (chatty-logs-line-cap 500 rows, ledgers-line-cap and fast-ledgers-line-cap 5,000
 * rows) do the real bounding every session, and a row cap keeps the 14-day windows
 * that observability.js / scorecard.js / digest-worker.js read from collapsing the
 * way a size rotation would. EXCLUDED: the two row-capped usage ledgers (their
 * 5,000 rows may pass 1 MB and must not be cut by size) and hook-health.jsonl
 * (rotated daily by lib.js since F23). v10.36 (audit 2026-11-06 #17): cleanup.jsonl too —
 * cleanup-log-line-cap keeps its 10,000 rows (~1.8 MB, a week of history), which a
 * rename to .bak would cut to zero.
 *
 * Added 2026-05-15 per audit recommendation (P1-5 in plans/thoroughly-evaluate-my-claude-serene-quail.md).
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { paths, rotateIfLarge } = require('../lib');

const THRESHOLD = 2_000_000; // 2 MB — lib.js's default; the line-cap rules bound the ledgers below this
const EXCLUDED = new Set(['skill-usage.jsonl', 'subagent-stats.jsonl', 'hook-health.jsonl', 'cleanup.jsonl']);

function targets() {
  try { return fs.readdirSync(paths.logs).filter((n) => n.endsWith('.jsonl') && !EXCLUDED.has(n)).sort(); }
  catch { return []; }
}

function run() {
  const result = { rotated: [], skipped: [] };
  for (const name of targets()) {
    const filePath = path.join(paths.logs, name);
    try {
      if (!fs.existsSync(filePath)) {
        result.skipped.push({ file: name, reason: 'missing' });
        continue;
      }
      const size = fs.statSync(filePath).size;
      if (size <= THRESHOLD) {
        result.skipped.push({ file: name, reason: 'under-threshold', size });
        continue;
      }
      rotateIfLarge(filePath, THRESHOLD);
      result.rotated.push({ file: name, size });
    } catch (err) {
      result.skipped.push({ file: name, reason: 'error', err: err.code || err.message });
    }
  }
  return result;
}

// Cleanup-runner contract: stdout JSON line consumed by cleanup-runner.js
const out = run();
process.stdout.write(JSON.stringify({
  rotated_count: out.rotated.length,
  skipped_count: out.skipped.length,
  rotated: out.rotated.map(r => r.file),
}) + '\n');
