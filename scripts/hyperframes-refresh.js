#!/usr/bin/env node
/**
 * hyperframes-refresh.js — keep the merged `skills/hyperframes/` skill merged.
 * =========================================================================
 * Since v10.30.0 (SYSTEM_CHANGELOG, cluster 2) the eight `hyperframes-*` domain
 * skills and `media-use` live INSIDE the router as `skills/hyperframes/reference/<short>/`
 * (their SKILL.md renamed to index.md), and the originals sit in
 * `skills/_archived/hyperframes-cluster/`. The upstream CLI does not know that:
 * `npx hyperframes skills update` re-creates the nine top-level dirs and rewrites
 * `skills/hyperframes/SKILL.md`, which would undo the merge on first use. So
 * `HYPERFRAMES_SKIP_SKILLS=1` is set in settings.json `env` (the CLI's own
 * opt-out), and THIS script is the one sanctioned way to install a workflow or
 * refresh the skill set: it runs the CLI with the opt-out lifted, then folds
 * whatever came back.
 *
 * Usage
 *   node scripts/hyperframes-refresh.js <workflow-name...>   install workflow(s) + refresh core, then fold
 *   node scripts/hyperframes-refresh.js                      refresh what is installed, then fold
 *   node scripts/hyperframes-refresh.js --fold-only          fold dirs already present (no CLI run)
 *   add --json for a machine-readable summary
 *
 * Fold rules (never deletes: replaced material goes to C:/tmp/trash/<name>-<epoch>)
 *   1. skills/<sub>/  ->  skills/hyperframes/reference/<short>/  (SKILL.md -> index.md)
 *      relative links `../hyperframes/references/...` and `../<sub>/...` are rewritten
 *      to paths valid from the new location.
 *   2. skills/<sub>/  ->  skills/_archived/hyperframes-cluster/<sub>/  (first time; later
 *      refreshes trash the just-folded copy — the archive keeps the 2026-11-05 originals).
 *   3. If the CLI rewrote skills/hyperframes/SKILL.md, the fresh upstream text is saved to
 *      reference/upstream-router.md and the ATLAS router is restored; the script prints a
 *      line when upstream's router changed so the diff can be re-merged by hand.
 *   4. Everything else the CLI touched (references/, lazily installed workflow skills such
 *      as skills/general-video/) is left as installed.
 *   5. ATLAS usage patch (audit 2026-11-06 config F10): settings.json denies
 *      `Bash(*hyperframes* usage*)` because `npx hyperframes usage` reads
 *      ~/.claude/.credentials.json, but upstream text tells Claude to run it. After every
 *      fold, any reference/ line that still says to run it is rewritten to the denial line
 *      (lines already carrying the "ATLAS patch" marker are left as they are).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const ROOT = path.join(os.homedir(), '.claude');
const SKILLS = path.join(ROOT, 'skills');
const ROUTER_DIR = path.join(SKILLS, 'hyperframes');
const REF_DIR = path.join(ROUTER_DIR, 'reference');
const ARCHIVE = path.join(SKILLS, '_archived', 'hyperframes-cluster');
const TRASH = `${process.platform === 'win32' ? 'C:' : ''}/tmp/trash`;
const PINNED = readPinnedVersion();

// upstream dir name -> folded short name
const MAP = {
  'hyperframes-core': 'core',
  'hyperframes-animation': 'animation',
  'hyperframes-keyframes': 'keyframes',
  'hyperframes-creative': 'creative',
  'media-use': 'media',
  'hyperframes-audio': 'audio',
  'hyperframes-cli': 'cli',
  'hyperframes-registry': 'registry',
  'hyperframes-studio': 'studio',
};

const args = process.argv.slice(2);
const JSON_OUT = args.includes('--json');
const FOLD_ONLY = args.includes('--fold-only');
const workflows = args.filter(a => !a.startsWith('--'));
const log = [];
const say = (s) => { log.push(s); if (!JSON_OUT) console.log(s); };

function readPinnedVersion() {
  // INSTALLED.md row: "| hyperframes | 0.8.174 (was ...". Fall back to latest if the row moved.
  try {
    const t = fs.readFileSync(path.join(ROOT, 'INSTALLED.md'), 'utf8');
    const m = t.match(/^\| hyperframes \| (\d+\.\d+\.\d+)/m);
    return m ? m[1] : 'latest';
  } catch { return 'latest'; }
}

function trash(p) {
  fs.mkdirSync(TRASH, { recursive: true });
  const dest = path.join(TRASH, `${path.basename(p)}-${Date.now()}`);
  fs.renameSync(p, dest);
  return dest;
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}

function walkMd(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkMd(p, out); else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

function rel(fromFile, toDir) {
  return path.relative(path.dirname(fromFile), toDir).split(path.sep).join('/');
}

// Rewrite the two relative-link shapes the upstream files use to point at sibling skills.
// The WHOLE `../` run is replaced: a file one level below a sub-skill root links with
// `../../hyperframes-core/`, and swapping only the last `../hyperframes-core/` kept the
// leading `../` on top of the full relative path, one level too deep (audit 2026-11-06
// F6: three dead links in reference/cli/references/). Idempotent — a relinked path no
// longer contains the upstream dir names.
function relinkFile(file) {
  let t = fs.readFileSync(file, 'utf8');
  const before = t;
  t = t.replace(/(?:\.\.\/)+hyperframes\/references\//g, rel(file, path.join(ROUTER_DIR, 'references')) + '/');
  for (const [sub, short] of Object.entries(MAP)) {
    const re = new RegExp(`(?:\\.\\./)+${sub.replace(/-/g, '\\-')}/`, 'g');
    t = t.replace(re, rel(file, path.join(REF_DIR, short)) + '/');
  }
  if (t !== before) fs.writeFileSync(file, t);
  return t !== before;
}

// Fold rule 5. Line-level and idempotent; a CRLF line keeps its \r.
const USAGE_MARK = 'ATLAS patch';
const USAGE_LINE = '`npx hyperframes usage` is denied in this harness (it reads `~/.claude/.credentials.json`); never run it, and when usage comes up say it is unknown. (ATLAS patch 2026-11-06, re-applied by scripts/hyperframes-refresh.js after every refresh: upstream runs it with `--json` at workflow milestones.)';
function patchUsage(text) {
  return text.split('\n').map((l) => (/hyperframes usage/i.test(l) && !l.includes(USAGE_MARK) && !/is denied in this harness/.test(l)
    ? USAGE_LINE + (l.endsWith('\r') ? '\r' : '') : l)).join('\n');
}
const withoutPatch = (text) => text.split('\n').filter((l) => !l.includes(USAGE_MARK)).join('\n');
function patchUsageFiles() {
  let n = 0;
  for (const f of walkMd(REF_DIR)) {
    const t = fs.readFileSync(f, 'utf8');
    const p = patchUsage(t);
    if (p !== t) { fs.writeFileSync(f, p); n++; }
  }
  if (n) say(`usage patch re-applied in ${n} reference file(s)`);
  return n;
}

function foldOne(sub, short) {
  const src = path.join(SKILLS, sub);
  if (!fs.existsSync(src) || fs.lstatSync(src).isSymbolicLink()) return false;
  const dest = path.join(REF_DIR, short);
  if (fs.existsSync(dest)) say(`  replaced reference/${short}/ (old copy -> ${trash(dest)})`);
  copyDir(src, dest);
  const skill = path.join(dest, 'SKILL.md');
  if (fs.existsSync(skill)) fs.renameSync(skill, path.join(dest, 'index.md'));
  let relinked = 0;
  for (const f of walkMd(dest)) if (relinkFile(f)) relinked++;
  const archived = path.join(ARCHIVE, sub);
  if (fs.existsSync(archived)) say(`  ${sub}/ -> ${trash(src)} (archive already holds the original)`);
  else { fs.mkdirSync(ARCHIVE, { recursive: true }); fs.renameSync(src, archived); say(`  ${sub}/ -> _archived/hyperframes-cluster/${sub}/`); }
  say(`  folded ${sub} -> reference/${short}/ (${relinked} files relinked)`);
  return true;
}

function fold() {
  fs.mkdirSync(REF_DIR, { recursive: true });
  let n = 0;
  for (const [sub, short] of Object.entries(MAP)) if (foldOne(sub, short)) n++;
  // The router's own files may point at the old sibling dirs too.
  for (const f of [path.join(ROUTER_DIR, 'SKILL.md'), ...walkMd(path.join(ROUTER_DIR, 'references'))]) relinkFile(f);
  patchUsageFiles();
  return n;
}

function runCli() {
  const routerBefore = fs.readFileSync(path.join(ROUTER_DIR, 'SKILL.md'), 'utf8');
  const refBackup = path.join(ROOT, 'backups', `hyperframes-reference-pre-refresh-${Date.now()}`);
  copyDir(REF_DIR, refBackup);
  say(`reference/ backed up to ${refBackup}`);
  const env = { ...process.env };
  delete env.HYPERFRAMES_SKIP_SKILLS;
  const cmdArgs = ['-y', `hyperframes@${PINNED}`, 'skills', 'update', ...workflows];
  say(`> npx ${cmdArgs.join(' ')}`);
  const r = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', cmdArgs, { env, stdio: JSON_OUT ? 'pipe' : 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) { say(`CLI exited ${r.status}; folding whatever it left behind`); }
  // Restore the ATLAS router; keep upstream's fresh text for re-merging.
  const routerPath = path.join(ROUTER_DIR, 'SKILL.md');
  const routerAfter = fs.existsSync(routerPath) ? fs.readFileSync(routerPath, 'utf8') : '';
  if (routerAfter && routerAfter !== routerBefore) {
    const upstreamCopy = path.join(REF_DIR, 'upstream-router.md');
    const prevUpstream = fs.existsSync(upstreamCopy) ? fs.readFileSync(upstreamCopy, 'utf8') : '';
    const upstreamText = patchUsage(routerAfter);
    fs.mkdirSync(REF_DIR, { recursive: true });
    fs.writeFileSync(upstreamCopy, upstreamText);
    fs.writeFileSync(routerPath, routerBefore);
    // Compare without the patched lines, so the patch itself never reads as an upstream change.
    say(withoutPatch(prevUpstream) === withoutPatch(upstreamText)
      ? 'ATLAS router restored (upstream router unchanged since last refresh)'
      : 'ATLAS router restored; UPSTREAM ROUTER CHANGED -> diff reference/upstream-router.md against SKILL.md and re-merge by hand');
  }
  // If the CLI wiped reference/, put the backup back before folding on top of it.
  if (!fs.existsSync(REF_DIR) || fs.readdirSync(REF_DIR).length === 0) { copyDir(refBackup, REF_DIR); say('reference/ restored from backup'); }
  return r.status;
}

function main() {
  if (!fs.existsSync(ROUTER_DIR)) { console.error('skills/hyperframes/ not found'); process.exit(2); }
  let cliStatus = null;
  if (!FOLD_ONLY) cliStatus = runCli();
  const folded = fold();
  say(`folded ${folded} dir(s); reference/ now holds: ${fs.readdirSync(REF_DIR).join(', ')}`);
  if (JSON_OUT) process.stdout.write(JSON.stringify({ ok: cliStatus === null || cliStatus === 0, pinned: PINNED, cli_status: cliStatus, folded, log }, null, 2) + '\n');
}

main();
