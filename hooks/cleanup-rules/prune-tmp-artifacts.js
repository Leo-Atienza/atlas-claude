#!/usr/bin/env node
/**
 * prune-tmp-artifacts.js — custom cleanup rule (daily via `interval_hours`).
 *
 * Replaces session-start.sh §7i (prune half) + §8 (v10.14, 2026-09-02), which
 * spent eight `find` spawns plus a node AND a python spawn — the latter two
 * only to learn which temp dir to look in — on every session start.
 *
 *   1. os.tmpdir(): hook bridge files older than 24h —
 *      claude-ctx-*.json, claude-fail-streak-*.json, claude-loop-*.json, claude-handoff-*.trigger
 *   2. /tmp/claude — which Node resolves to C:\tmp\claude on Windows, exactly
 *      where the Python git checks and allow-git-toggle.js write/read them:
 *      allow-git-* session flags older than 24h
 *   3. atlas-action-graph/: session .state.json / .jsonl / .bak older than 7d
 *      (the module's own pruneOldSessions)
 *   4. atlas-action-graph/snapshots/*.json older than 7d → moved to
 *      C:/tmp/trash/atlas-action-graph-snapshots/ (mv, never delete — the
 *      `global-trash-prune` rule expires that trash after 14d idle)
 *
 * Cleanup-runner contract: argv[2] = CLAUDE_DIR, optional --dry-run; prints
 * one JSON line. Fail-open per target.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const CLAUDE_DIR = process.argv[2] || path.resolve(__dirname, '..', '..');
const DRY_RUN = process.argv.includes('--dry-run');
const NOW = Date.now();
const DAY_MS = 86_400_000;

// Same trash root the cleanup-config `global-trash-prune` rule expires.
const SNAPSHOT_TRASH = `${process.platform === 'win32' ? 'C:' : ''}/tmp/trash/atlas-action-graph-snapshots`;

const TMP_PATTERNS = [/^claude-ctx-.*\.json$/, /^claude-fail-streak-.*\.json$/, /^claude-loop-.*\.json$/, /^claude-handoff-.*\.trigger$/, /^claude-deletion-guard-.*\.json$/];

function olderThan(fp, days) {
  try { return NOW - fs.statSync(fp).mtimeMs > days * DAY_MS; } catch { return false; }
}

function listFiles(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name); }
  catch { return []; }
}

function pruneMatching(dir, matches, days, out) {
  for (const name of listFiles(dir)) {
    if (!matches(name)) continue;
    const fp = path.join(dir, name);
    if (!olderThan(fp, days)) continue;
    if (DRY_RUN) { out.would_delete.push(fp); continue; }
    try { fs.unlinkSync(fp); out.deleted_count++; } catch { /* fail-open */ }
  }
}

function main() {
  const out = { deleted_count: 0, pruned_sessions: 0, trashed_count: 0, would_delete: [] };

  // 1. Hook bridge files in the OS temp dir (written by statusline / post-tool-monitor).
  pruneMatching(os.tmpdir(), (n) => TMP_PATTERNS.some((re) => re.test(n)), 1, out);

  // 2. allow-git session flags.
  pruneMatching(path.resolve('/tmp/claude'), (n) => n.startsWith('allow-git-'), 1, out);

  // 3. Action-graph session files (module-owned rule: 7 days).
  try {
    if (!DRY_RUN) out.pruned_sessions = require('../atlas-action-graph').pruneOldSessions(7);
  } catch { /* fail-open */ }

  // 4. Action-graph snapshots → trash after 7 days.
  const snapDir = path.join(CLAUDE_DIR, 'atlas-action-graph', 'snapshots');
  for (const name of listFiles(snapDir)) {
    if (!name.endsWith('.json')) continue;
    const fp = path.join(snapDir, name);
    if (!olderThan(fp, 7)) continue;
    if (DRY_RUN) { out.would_delete.push(fp); continue; }
    try {
      fs.mkdirSync(SNAPSHOT_TRASH, { recursive: true });
      fs.renameSync(fp, path.join(SNAPSHOT_TRASH, name));
      out.trashed_count++;
    } catch { /* fail-open */ }
  }

  if (!DRY_RUN) delete out.would_delete;
  process.stdout.write(JSON.stringify(out) + '\n');
}

main();
