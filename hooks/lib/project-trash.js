'use strict';
/**
 * project-trash.js — session-start-router module (v10.36.2, audit 2026-11-06 #32).
 *
 * CLAUDE.md's deletion rule sends files to `/c/tmp/trash/…` or a project-local `TRASH/` and promised that project
 * trash clears after 3 days, but nothing ever emptied a project `TRASH/` (cleanup-runner rules only see fixed paths
 * under ~/.claude). At session start this moves each entry directly inside `<cwd>/TRASH/` that has sat there for over
 * RETAIN_DAYS into `C:/tmp/trash/project-trash-<project>-<epoch>/`, where the existing 14-day `trash-prune` rule
 * finishes the job. Nothing is deleted here.
 *
 * "Sat there" is NOT the mtime: a rename keeps the old mtime, so a file last edited in July but trashed today would
 * look three months old. The trash time is the `-<epoch>` suffix CLAUDE.md's `mv … $(basename …)-$(date +%s)` adds,
 * or else the first session start that saw the entry (cache/project-trash-seen.json).
 * A cross-drive move (EXDEV) is skipped and reported, never copied-then-deleted. Fixture runs skip the module.
 * Prints nothing; one row per run that moved or skipped something → logs/project-trash.jsonl.
 */
const fs = require('fs');
const path = require('path');
const { paths, appendLine, isFixtureSession, readJsonSafe, writeJsonSafe } = require('../lib');

const RETAIN_DAYS = 3;
const MAX_PER_RUN = 200;
const TRASH_ROOT = `${process.platform === 'win32' ? 'C:' : ''}/tmp/trash`;
const SEEN_FILE = path.join(paths.cache, 'project-trash-seen.json');
const LOG = path.join(paths.logs, 'project-trash.jsonl');

/** When an entry entered TRASH/: its `-<10-digit epoch>` suffix if plausible, else its first-seen time. */
function trashedAt(name, full, seen, now) {
  const m = name.match(/-(\d{10})(?:\.[A-Za-z0-9]{1,8})?$/);
  if (m) {
    const t = Number(m[1]) * 1000;
    if (t > 0 && t <= now) return t;
  }
  if (!seen[full]) seen[full] = now;
  return seen[full];
}

/** opts (tests): { now, trashRoot, seenFile } */
function rotate(cwd, opts = {}) {
  const now = opts.now || Date.now();
  const trashRoot = opts.trashRoot || TRASH_ROOT;
  const seenFile = opts.seenFile || SEEN_FILE;
  const dir = path.join(cwd, 'TRASH');
  let entries;
  try {
    if (!fs.lstatSync(dir).isDirectory()) return { moved: [], skipped: [], dest: null };
    entries = fs.readdirSync(dir);
  } catch { return { moved: [], skipped: [], dest: null }; }
  const seen = readJsonSafe(seenFile, {});
  const cutoff = now - RETAIN_DAYS * 86400000;
  const project = path.basename(path.resolve(cwd)).replace(/[^\w.-]+/g, '_') || 'root';
  const dest = path.join(trashRoot, `project-trash-${project}-${Math.floor(now / 1000)}`);
  const moved = [];
  const skipped = [];
  for (const name of entries.slice(0, MAX_PER_RUN)) {
    const from = path.join(dir, name);
    if (trashedAt(name, from, seen, now) > cutoff) continue;
    try {
      fs.mkdirSync(dest, { recursive: true });
      fs.renameSync(from, path.join(dest, name));
      moved.push(name);
      delete seen[from];
    } catch (e) { skipped.push(`${name}: ${e.code || e.message}`); }
  }
  // Forget entries under this TRASH/ that are gone (moved here, or restored by hand).
  const prefix = dir + path.sep;
  for (const k of Object.keys(seen)) if (k.startsWith(prefix) && !fs.existsSync(k)) delete seen[k];
  writeJsonSafe(seenFile, seen, 0);
  return { moved, skipped, dest: moved.length ? dest : null };
}

/** session-start-router contract: null (prints nothing). */
function run(data) {
  if (isFixtureSession(data && data.session_id)) return null;
  const cwd = data && data.cwd;
  if (!cwd) return null;
  try {
    const r = rotate(cwd);
    if (r.moved.length || r.skipped.length) {
      appendLine(LOG, JSON.stringify({ ts: new Date().toISOString(), cwd, moved: r.moved.length, dest: r.dest, skipped: r.skipped.slice(0, 5) }));
    }
  } catch { /* fail-open: never blocks a session start */ }
  return null;
}

module.exports = { run, rotate, trashedAt, RETAIN_DAYS };
