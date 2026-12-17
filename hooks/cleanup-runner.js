#!/usr/bin/env node
require('./lib'); // F5: auto-instrument per-hook health on exit (lib.js IIFE)
/**
 * ATLAS v7.0 — Unified cleanup engine.
 *
 * Replaces session-start.sh §7a, §7a2, §7a3, §7b–§7h, §7j, §7k with a single
 * declarative-config-driven loop. Reads hooks/cleanup-config.json.
 *
 * Output contract:
 *   - JSONL records appended to logs/cleanup.jsonl (one line per rule)
 *   - Chat-visible nag messages emitted on stdout (surfaces through SessionStart)
 *   - stderr used only for unexpected exceptions (fail-open — never propagates)
 *
 * Flags:
 *   --dry-run      plan only, no file modifications, human-readable stdout
 *   --json         emit JSONL to stdout (for observability consumer)
 *   --only=<name>  run a single named rule
 *   --background   run only the rules marked `"background": true` (v10.71.3)
 *
 * Background rules (v10.71.3): a rule with `"background": true` is a slow filesystem walk that
 * must not hold up SessionStart. The normal (session-start) run skips it and, when one is due,
 * launches `cleanup-runner.js --background` fully detached, the way lib/idle-wrap.js does.
 * The detached run keeps the same interval stamps and writes to the same cleanup.jsonl, so
 * drift-proposer still sees its errors. --dry-run and --only still plan or force every rule.
 *
 * A rule with interval_hours runs under a lock (takeLock), so sessions that start together run it once.
 * Env overrides for tests only: CLEANUP_CONFIG, CLEANUP_LOG, CLEANUP_STAMP_DIR.
 *
 * Exits 0 always. Individual rule failures recorded in jsonl, never throw.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn, spawnSync } = require('child_process');

const CLAUDE_DIR = path.resolve(__dirname, '..');
const CONFIG_PATH = process.env.CLEANUP_CONFIG || path.join(__dirname, 'cleanup-config.json');
const LOG_PATH = process.env.CLEANUP_LOG || path.join(CLAUDE_DIR, 'logs', 'cleanup.jsonl');
const STAMP_DIR = process.env.CLEANUP_STAMP_DIR || path.join(CLAUDE_DIR, 'cache', 'cleanup-stamps');

const argv = process.argv.slice(2);
const DRY_RUN = argv.includes('--dry-run');
const JSON_MODE = argv.includes('--json');
const BACKGROUND = argv.includes('--background');
const ONLY = (argv.find(a => a.startsWith('--only=')) || '').slice(7) || null;

// ── utilities ───────────────────────────────────────────────────────────

const NOW = Date.now();
const DAY_MS = 86_400_000;

function globToRegex(g) {
  if (!g) return null;
  const esc = g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp('^' + esc + '$');
}

function resolvePath(p) {
  if (!p) return CLAUDE_DIR;
  if (process.platform !== 'win32') p = p.replace(/^C:\/tmp\b/, '/tmp'); // cleanup-config.json is written for Windows
  return path.isAbsolute(p) ? p : path.join(CLAUDE_DIR, p);
}

// v10.36 (audit 2026-11-06 #16): optional `match_re` / `exclude_re` (a regex on the entry NAME)
// narrow a rule's glob — the keep-last-10 session-reminders rule must not count hook self-test
// state files, which had pushed every real session's file out.
function nameFilter(rule) {
  const match = rule.match_re ? new RegExp(rule.match_re) : null;
  const exclude = rule.exclude_re ? new RegExp(rule.exclude_re) : null;
  return (name) => (!match || match.test(name)) && !(exclude && exclude.test(name));
}

function listEntries(dir, { glob, maxDepth = 1, type = 'f', filter = null } = {}) {
  const rx = globToRegex(glob);
  const out = [];
  function walk(d, depth) {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); }
    catch { return; }
    for (const ent of entries) {
      const full = path.join(d, ent.name);
      const isDir = ent.isDirectory();
      const isFile = ent.isFile();
      // 'l' = a symlink or junction: neither a file nor a dir here, and never walked into.
      const matchesType = (type === 'f' && isFile) || (type === 'd' && isDir) || (type === 'l' && ent.isSymbolicLink()) || (type === 'any');
      const matchesGlob = (!rx || rx.test(ent.name)) && (!filter || filter(ent.name));
      if (matchesType && matchesGlob) out.push(full);
      if (isDir && depth < maxDepth) walk(full, depth + 1);
    }
  }
  walk(dir, 1);
  return out;
}

function safeStat(p) { try { return fs.statSync(p); } catch { return null; } }

// `age_basis: "changed"` (the trash rules): a rename keeps a file's old mtime but resets its ctime (verified on NTFS
// 2026-11-06: 60-day mtime, ctime 0 s after `mv`), so the later of the two is when the item was trashed. Without it,
// a year-old file moved to the trash today was expired at the very next session start (audit 2026-11-06 #32).
function ageStamp(st, basis) {
  return basis === 'changed' ? Math.max(st.mtimeMs, st.ctimeMs || 0) : st.mtimeMs;
}

function olderThan(filepath, days, basis) {
  const st = safeStat(filepath);
  return st && (NOW - ageStamp(st, basis)) > days * DAY_MS;
}

// A link's OWN times (lstat): statSync follows the link, and a dangling one has no stat at all.
function linkOlderThan(p, days, basis) {
  try { return (NOW - ageStamp(fs.lstatSync(p), basis)) > days * DAY_MS; } catch { return false; }
}

// A folder's own times do not move when a file deep inside it is edited. With `age_basis: "changed"` a `trash` rule
// therefore ages a folder by the newest change anywhere in it, so a folder still being worked in is never swept.
function treeOlderThan(p, days, basis) {
  if (!olderThan(p, days, basis)) return false;
  return basis !== 'changed' || !safeStat(p).isDirectory()
    || listEntries(p, { maxDepth: 20, type: 'any' }).every((f) => linkOlderThan(f, days, basis));
}

function safeUnlink(p) { try { fs.unlinkSync(p); return true; } catch { return false; } }
function safeRmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); return true; } catch { return false; } }
function safeMv(src, dst) { try { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.renameSync(src, dst); return true; } catch { return false; } }

function appendJsonl(record) {
  try { fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true }); fs.appendFileSync(LOG_PATH, JSON.stringify(record) + '\n'); } catch {}
}

// ── rule handlers ───────────────────────────────────────────────────────

function handleAgePrune(rule) {
  const dir = resolvePath(rule.path);
  if (!safeStat(dir)) return { deleted: [], skipped: ['no-dir'] };
  const filter = nameFilter(rule);
  const files = listEntries(dir, { glob: rule.glob, maxDepth: rule.max_depth || 1, type: 'f', filter });
  // `match_all` also expires directory-shaped entries at the top level (e.g. a
  // dated TRASH/<folder>/), which the files-only pass would otherwise leave stuck
  // forever. Opt-in per rule; only TRASH sets it, and it removes via safeRmrf
  // (the path is already an expiry/trash target).
  const dirs = rule.match_all
    ? listEntries(dir, { glob: rule.glob, maxDepth: 1, type: 'd', filter })
    : [];
  // v10.36 (audit 2026-11-06 #40): `match_all` also expires top-level symlinks and junctions,
  // which the file and dir passes never saw (6 links sat in C:/tmp/trash for months). By the
  // link's own mtime, and only the LINK is unlinked — never followed (they point into live
  // folders such as ~/.agents/skills).
  const links = rule.match_all
    ? listEntries(dir, { glob: rule.glob, maxDepth: 1, type: 'l', filter })
    : [];
  const fileVictims = files.filter(f => olderThan(f, rule.age_days, rule.age_basis));
  const dirVictims = dirs.filter(d => olderThan(d, rule.age_days, rule.age_basis));
  const linkVictims = links.filter(l => linkOlderThan(l, rule.age_days, rule.age_basis));
  if (DRY_RUN) return { would_delete: [...fileVictims, ...dirVictims, ...linkVictims].slice(0, 50), total: fileVictims.length + dirVictims.length + linkVictims.length };
  const deleted = [];
  for (const v of fileVictims) if (safeUnlink(v)) deleted.push(v);
  for (const v of dirVictims) if (safeRmrf(v)) deleted.push(v);
  for (const v of linkVictims) if (safeUnlink(v)) deleted.push(v);
  return { deleted_count: deleted.length };
}

function handleAgeAndCount(rule) {
  const dir = resolvePath(rule.path);
  if (!safeStat(dir)) return { deleted: [], skipped: ['no-dir'] };
  const files = listEntries(dir, { glob: rule.glob, maxDepth: rule.max_depth || 1, type: 'f', filter: nameFilter(rule) });
  const ageVictims = files.filter(f => olderThan(f, rule.age_days));
  const survivors = files.filter(f => !ageVictims.includes(f));
  survivors.sort((a, b) => (safeStat(b)?.mtimeMs || 0) - (safeStat(a)?.mtimeMs || 0));
  const countVictims = survivors.slice(rule.keep_last);
  const victims = [...ageVictims, ...countVictims];
  if (DRY_RUN) return { would_delete: victims.slice(0, 50), total: victims.length, age_prune: ageVictims.length, count_prune: countVictims.length };
  let deleted = 0; for (const v of victims) if (safeUnlink(v)) deleted++;
  return { deleted_count: deleted, age_prune: ageVictims.length, count_prune: countVictims.length };
}

function handleKeepLast(rule) {
  const dir = resolvePath(rule.path);
  if (!safeStat(dir)) return { deleted: [], skipped: ['no-dir'] };
  const files = listEntries(dir, { glob: rule.glob, maxDepth: rule.max_depth || 1, type: 'f', filter: nameFilter(rule) });
  files.sort((a, b) => (safeStat(b)?.mtimeMs || 0) - (safeStat(a)?.mtimeMs || 0));
  const victims = files.slice(rule.keep_last);
  if (DRY_RUN) return { would_delete: victims, total: victims.length, kept: Math.min(files.length, rule.keep_last) };
  let deleted = 0; for (const v of victims) if (safeUnlink(v)) deleted++;
  return { deleted_count: deleted, kept: Math.min(files.length, rule.keep_last) };
}

function handleDeleteMatchingDirs(rule) {
  const dir = resolvePath(rule.path);
  if (!safeStat(dir)) return { deleted: [], skipped: ['no-dir'] };
  const victims = listEntries(dir, { maxDepth: 5, type: 'd' }).filter(d => path.basename(d) === rule.dir_name);
  if (DRY_RUN) return { would_delete: victims, total: victims.length };
  let deleted = 0; for (const v of victims) if (safeRmrf(v)) deleted++;
  return { deleted_count: deleted };
}

function handleAgePruneDirs(rule) {
  const dir = resolvePath(rule.path);
  if (!safeStat(dir)) return { deleted: [], skipped: ['no-dir'] };
  const subs = listEntries(dir, { maxDepth: 1, type: 'd' });
  const victims = subs.filter(s => olderThan(s, rule.age_days));
  if (DRY_RUN) return { would_delete: victims, total: victims.length };
  let deleted = 0; for (const v of victims) if (safeRmrf(v)) deleted++;
  return { deleted_count: deleted };
}

function handleGzipThenTrash(rule) {
  const dir = resolvePath(rule.path);
  if (!safeStat(dir)) return { skipped: ['no-dir'] };
  const rx = globToRegex(rule.glob);
  const gzRx = globToRegex(rule.glob + '.gz');
  // Walk to the specified depth level finding matching jsonl and jsonl.gz
  const files = [];
  const gzipped = [];
  function walk(d, depth) {
    let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory() && depth < rule.depth) walk(full, depth + 1);
      else if (ent.isFile() && depth === rule.depth) {
        if (rx && rx.test(ent.name)) files.push(full);
        else if (gzRx && gzRx.test(ent.name)) gzipped.push(full);
      }
    }
  }
  walk(dir, 1);
  const minBytes = rule.gzip_min_size_mb * 1_048_576;
  const gzipCandidates = files.filter(f => {
    const st = safeStat(f);
    return st && (NOW - st.mtimeMs) > rule.gzip_age_days * DAY_MS && st.size > minBytes;
  });
  const trashCandidates = gzipped.filter(f => olderThan(f, rule.trash_age_days));
  if (DRY_RUN) return { would_gzip: gzipCandidates.slice(0, 50), would_trash: trashCandidates.slice(0, 50), gzip_total: gzipCandidates.length, trash_total: trashCandidates.length };
  let gzippedN = 0;
  for (const src of gzipCandidates) {
    const tmp = src + '.gz.tmp';
    try {
      // A session can be resumed while this runs in the background. Look at the file again when its turn comes and
      // once more before the delete, so a transcript that grew in between stays as it is. An earlier archive with the
      // same name is never replaced.
      const before = fs.statSync(src);
      if ((NOW - before.mtimeMs) <= rule.gzip_age_days * DAY_MS || safeStat(src + '.gz')) continue;
      fs.writeFileSync(tmp, zlib.gzipSync(fs.readFileSync(src)));
      const after = fs.statSync(src);
      if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) { safeUnlink(tmp); continue; }
      fs.renameSync(tmp, src + '.gz');
      fs.unlinkSync(src);
      gzippedN++;
    } catch { safeUnlink(tmp); }
  }
  let trashedN = 0;
  for (const src of trashCandidates) {
    const dst = path.join(resolvePath(rule.trash_dir), path.basename(src));
    if (safeMv(src, dst)) trashedN++;
  }
  return { gzipped_count: gzippedN, trashed_count: trashedN };
}

function handlePerProjectUuidDirs(rule) {
  const dir = resolvePath(rule.path);
  if (!safeStat(dir)) return { skipped: ['no-dir'] };
  const uuidRx = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let ageDeleted = 0, countDeleted = 0, victims = [];
  let projects = [];
  try { projects = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()); } catch {}
  for (const proj of projects) {
    const projPath = path.join(dir, proj.name);
    let sessions = [];
    try { sessions = fs.readdirSync(projPath, { withFileTypes: true }).filter(e => e.isDirectory() && uuidRx.test(e.name)).map(e => path.join(projPath, e.name)); } catch { continue; }
    const ageVictims = sessions.filter(s => olderThan(s, rule.age_days));
    const survivors = sessions.filter(s => !ageVictims.includes(s));
    survivors.sort((a, b) => (safeStat(b)?.mtimeMs || 0) - (safeStat(a)?.mtimeMs || 0));
    const countVictims = survivors.slice(rule.keep_last);
    victims.push(...ageVictims, ...countVictims);
    if (!DRY_RUN) {
      for (const v of ageVictims) if (safeRmrf(v)) ageDeleted++;
      for (const v of countVictims) if (safeRmrf(v)) countDeleted++;
    }
  }
  if (DRY_RUN) return { would_delete: victims.slice(0, 100), total: victims.length };
  return { age_deleted: ageDeleted, count_deleted: countDeleted };
}

function handleWeeklyNag(rule) {
  const stateFile = resolvePath(rule.state);
  let lastCheck = 0;
  try { lastCheck = parseInt(fs.readFileSync(stateFile, 'utf8'), 10) || 0; } catch {}
  const dueSec = 7 * 86400;
  const nowSec = Math.floor(NOW / 1000);
  if (nowSec - lastCheck < dueSec) return { skipped: ['nag-not-due'] };
  // Run the check script; it prints nag text to stdout if it fires, exits 0 in either case.
  const scriptPath = resolvePath(rule.check);
  const res = spawnSync(process.execPath, [scriptPath, CLAUDE_DIR], { encoding: 'utf8' });
  const nag = (res.stdout || '').trim();
  // v10.15.3: the stamp records the CHECK, not the nag. Until now it was written only
  // when the nag fired, so a check that stayed quiet re-spawned its node script on
  // every session (plugin-skill-pack-nag: 55–194 ms per start for weeks). "Weekly"
  // now means the check runs weekly; a condition that turns true mid-week is
  // reported at the next weekly check, which is what an advisory nag is for.
  if (!DRY_RUN) { try { fs.writeFileSync(stateFile, String(nowSec)); } catch {} }
  if (nag) {
    process.stdout.write(nag + '\n');
    return { nagged: true, nag_length: nag.length };
  }
  return { nagged: false };
}

function handleLineCap(rule) {
  // Keep the last `keep_lines` lines of each listed file. Was session-start.sh
  // §3 — ten `wc -l` + `tail` spawns per session start; in-process since v10.14.
  const dir = resolvePath(rule.path);
  const keep = rule.keep_lines || 500;
  const trimmed = [];
  for (const name of rule.files || []) {
    const fp = path.join(dir, name);
    let text; try { text = fs.readFileSync(fp, 'utf8'); } catch { continue; }
    const lines = text.split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    if (lines.length <= keep) continue;
    if (!DRY_RUN) { try { fs.writeFileSync(fp, lines.slice(-keep).join('\n') + '\n'); } catch { continue; } }
    trimmed.push({ file: name, from: lines.length });
  }
  if (DRY_RUN) return { would_trim: trimmed, total: trimmed.length };
  return { trimmed_count: trimmed.length, trimmed: trimmed.map((t) => t.file) };
}

// v10.31 (audit F38): `trash` — the mv-not-delete expiry for things worth a second chance
// (backups, file-history, telemetry dumps, KG snapshots). Victims are entries older than
// `age_days` and/or beyond the newest `keep_last` (both optional; union when both are set),
// files by default, top-level dirs too with `match_all`. Each run moves them under ONE dated
// folder `<trash_dir>/<rule>-<epoch>/<path relative to rule.path>` — restorable with a single
// mv back, and the `global-trash-prune` rule expires that folder 14 d later (its match_all
// covers dir-shaped items). Nothing is unlinked here.
function handleTrash(rule) {
  const dir = resolvePath(rule.path);
  if (!safeStat(dir)) return { skipped: ['no-dir'] };
  const filter = nameFilter(rule);
  const files = listEntries(dir, { glob: rule.glob, maxDepth: rule.max_depth || 1, type: 'f', filter });
  const dirs = rule.match_all ? listEntries(dir, { glob: rule.glob, maxDepth: 1, type: 'd', filter }) : [];
  const all = [...files, ...dirs];
  const ageVictims = rule.age_days ? all.filter(f => treeOlderThan(f, rule.age_days, rule.age_basis)) : [];
  let countVictims = [];
  if (rule.keep_last) {
    const sorted = [...all].sort((a, b) => (safeStat(b)?.mtimeMs || 0) - (safeStat(a)?.mtimeMs || 0));
    countVictims = sorted.slice(rule.keep_last);
  }
  const victims = [...new Set([...ageVictims, ...countVictims])];
  const bytes = victims.reduce((n, v) => n + sizeOf(v), 0);
  if (DRY_RUN) return { would_trash: victims.slice(0, 50), total: victims.length, bytes, age_prune: ageVictims.length, count_prune: countVictims.length };
  const trashRoot = path.join(resolvePath(rule.trash_dir || 'C:/tmp/trash'), `${rule.name}-${Math.floor(NOW / 1000)}`);
  let trashed = 0;
  for (const v of victims) if (safeMv(v, path.join(trashRoot, path.relative(dir, v)))) trashed++;
  return { trashed_count: trashed, bytes, trash_dir: trashed ? trashRoot : undefined, age_prune: ageVictims.length, count_prune: countVictims.length };
}

// Bytes under a file or directory (bounded walk — reporting only, never a gate).
function sizeOf(p) {
  const st = safeStat(p);
  if (!st) return 0;
  if (st.isFile()) return st.size;
  let total = 0;
  const walk = (d, depth) => {
    if (depth > 8) return;
    let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full, depth + 1);
      else if (ent.isFile()) total += safeStat(full)?.size || 0;
    }
  };
  walk(p, 1);
  return total;
}

function handleCustom(rule) {
  const scriptPath = resolvePath(rule.script);
  const args = DRY_RUN ? [scriptPath, CLAUDE_DIR, '--dry-run'] : [scriptPath, CLAUDE_DIR];
  const res = spawnSync(process.execPath, args, { encoding: 'utf8' });
  try { return JSON.parse(res.stdout || '{}'); }
  catch { return { stdout: (res.stdout || '').slice(0, 500) }; }
}

const HANDLERS = {
  'age-prune': handleAgePrune,
  'age-and-count': handleAgeAndCount,
  'keep-last': handleKeepLast,
  'delete-matching-dirs': handleDeleteMatchingDirs,
  'age-prune-dirs': handleAgePruneDirs,
  'gzip-then-trash': handleGzipThenTrash,
  'per-project-uuid-dirs': handlePerProjectUuidDirs,
  'weekly-nag': handleWeeklyNag,
  'line-cap': handleLineCap,
  'trash': handleTrash,
  'custom': handleCustom,
};

// ── main ────────────────────────────────────────────────────────────────

// Which rules this invocation runs. --only forces one named rule; --background runs only the
// background rules; --dry-run plans every rule (its documented "full plan"); the normal
// session-start run skips the background rules.
function selectRules(rules, { only = null, background = false, dryRun = false } = {}) {
  if (only) return rules.filter(r => r.name === only);
  if (background) return rules.filter(r => r.background);
  if (dryRun) return rules;
  return rules.filter(r => !r.background);
}

// True when a background rule has no stamp or its interval has passed (a background rule
// without interval_hours is always due). A rule another run holds the lock for is not due.
function backgroundDue(rules, stampDir = STAMP_DIR, now = Date.now()) {
  return rules.some(r => {
    if (!r.background) return false;
    if (!r.interval_hours) return true;
    if (lockHeld(path.join(stampDir, `${r.name}.lock`), now)) return false;
    const st = safeStat(path.join(stampDir, `${r.name}.stamp`));
    return !st || (now - st.mtimeMs) >= r.interval_hours * 3600_000;
  });
}

// One process gets the lock: an exclusive create ('wx') fails when the file is there. Without it, sessions that
// started together each ran every daily rule (about a minute of transcripts-rotation, three times). A run killed
// mid-walk leaves its lock behind; a start that finds one older than LOCK_STALE_MS clears it (longest run
// measured: 167 s).
// ponytail: that start only clears it and the next one runs the rule; upgrade path = store the pid, check it is alive.
const LOCK_STALE_MS = 3600_000;
function takeLock(file) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); }
  catch { return true; }   // nowhere to put a lock: run anyway, as before the lock existed
  try { fs.closeSync(fs.openSync(file, 'wx')); return true; }
  catch (e) {
    if (e.code !== 'EEXIST') return true;   // no lock can be made here (disk full, access denied): run anyway too
    const st = safeStat(file);   // one look decides: a lock another start creates after it is left alone
    if (st && Date.now() - st.mtimeMs > LOCK_STALE_MS) safeUnlink(file);
    return false;
  }
}

function lockHeld(file, now = Date.now()) {
  const st = safeStat(file);
  return !!st && (now - st.mtimeMs) <= LOCK_STALE_MS;
}

function spawnBackground() {
  try {
    spawn(process.execPath, [__filename, '--background'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch { /* fail-open: the rules run on a later start */ }
}

function main() {
  let config;
  try { config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); }
  catch (e) { process.stderr.write(`cleanup-runner: cannot read config: ${e.message}\n`); return; }
  const allRules = config.rules || [];
  const rules = selectRules(allRules, { only: ONLY, background: BACKGROUND, dryRun: DRY_RUN });
  if (!BACKGROUND && !DRY_RUN && !ONLY && backgroundDue(allRules)) spawnBackground();
  const sessionId = process.env.CLAUDE_SESSION_ID || `local-${Date.now()}`;
  for (const rule of rules) {
    // Per-rule interval throttle (added 2026-06-20): a rule with interval_hours
    // runs at most once per that window, tracked by a stamp file — this lets the
    // two subprocess-spawning `custom` rules skip most SessionStarts (their node
    // startup was ~40% of cleanup time). Bypassed by --dry-run (full plan) and
    // --only=<name> (forced run). Rules without interval_hours run every session,
    // unchanged. Safe: the chatty logs these throttle are still capped to 500
    // lines every session by the `chatty-logs-line-cap` rule (in-process line-cap
    // mode, v10.14 — formerly session-start.sh §3), so nothing grows unbounded.
    const stamp = path.join(STAMP_DIR, `${rule.name}.stamp`);
    const lock = path.join(STAMP_DIR, `${rule.name}.lock`);
    const throttled = rule.interval_hours && !DRY_RUN && !ONLY;
    if (throttled) {
      const notDue = () => { const st = safeStat(stamp); return st && (NOW - st.mtimeMs) < rule.interval_hours * 3600_000; };
      let skipped = null;
      if (notDue()) skipped = 'interval-not-due';
      else if (!takeLock(lock)) skipped = 'running-elsewhere';
      // Another start can finish the rule between the two checks above, so look at the stamp again under the lock.
      else if (notDue()) { safeUnlink(lock); skipped = 'interval-not-due'; }
      if (skipped) {
        appendJsonl({ ts: new Date().toISOString(), session_id: sessionId, rule: rule.name, mode: rule.mode, duration_ms: 0, skipped });
        continue;
      }
    }
    const handler = HANDLERS[rule.mode];
    const start = Date.now();
    let result;
    if (!handler) { result = { error: `unknown mode: ${rule.mode}` }; }
    else { try { result = handler(rule); } catch (e) { result = { error: e.message }; } }
    // No stamp on an error, so the rule retries on the next start. The stamp goes down before the lock comes off.
    if (throttled) {
      if (!(result && result.error)) { try { fs.writeFileSync(stamp, String(NOW)); } catch {} }
      safeUnlink(lock);
    }
    const record = { ts: new Date().toISOString(), session_id: sessionId, rule: rule.name, mode: rule.mode, duration_ms: Date.now() - start, dry_run: DRY_RUN, ...result };
    if (JSON_MODE || DRY_RUN) process.stdout.write(JSON.stringify(record) + '\n');
    else appendJsonl(record);
  }
}

module.exports = { selectRules, backgroundDue, sizeOf };

if (require.main === module) main();
