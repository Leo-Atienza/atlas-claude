#!/usr/bin/env node
// Copies ATLAS into ~/.claude. Files you already have are never overwritten.
//
//   node install.mjs             install
//   node install.mjs --dry-run   show what would happen, change nothing
//   node install.mjs --vault     also create an empty notes vault in ~/Documents/Wiki
//
// If you already have a settings.json, it is backed up first, then only the missing hooks, env values and
// deny rules are added. If you already have a CLAUDE.md, the ATLAS one is saved beside it as CLAUDE.atlas.md.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(fileURLToPath(import.meta.url));
const DEST = path.join(os.homedir(), '.claude');
const DRY = process.argv.includes('--dry-run');
const VAULT = process.argv.includes('--vault');
const STAMP = new Date().toISOString().replace(/[-:]|\..*/g, '');

// Everything the system needs at runtime. README.md is included because the count checks read it.
const SHIP = ['agents', 'atlas-kg', 'bin', 'commands', 'config', 'design-system', 'hooks', 'local-llm', 'mcp-servers', 'proposals',
  'rules', 'scheduled-tasks', 'scripts', 'skills', 'systems', 'templates', 'workflows',
  'ARCHITECTURE.md', 'INSTALLED.md', 'README.md', 'REFERENCE.md', 'SYSTEM_VERSION.md', 'package.json', '.mcp.json'];

const added = [];
const kept = [];

function copyMissing(src, dest) {
  if (fs.statSync(src).isDirectory()) {
    for (const name of fs.readdirSync(src)) {
      if (name !== 'node_modules' && name !== '__pycache__') copyMissing(path.join(src, name), path.join(dest, name));
    }
    return;
  }
  if (fs.existsSync(dest)) { kept.push(dest); return; }
  added.push(dest);
  if (DRY) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  if (process.platform !== 'win32' && (/\.sh$/.test(dest) || /^#!/.test(fs.readFileSync(dest, 'latin1').slice(0, 2)))) fs.chmodSync(dest, 0o755);
}

/** Adds what is missing from `ours` to `theirs`. Nothing the user set is changed or removed. */
function mergeSettings(theirs, ours) {
  const out = structuredClone(theirs);
  out.env = { ...ours.env, ...theirs.env };
  out.statusLine ??= ours.statusLine;
  out.permissions = { ...theirs.permissions, deny: [...new Set([...(theirs.permissions?.deny ?? []), ...ours.permissions.deny])] };
  out.hooks = { ...theirs.hooks };
  let hooks = 0;
  for (const [event, groups] of Object.entries(ours.hooks)) {
    const mine = out.hooks[event] ?? [];
    const key = (g) => JSON.stringify([g.matcher ?? '', g.hooks.map((h) => h.command)]);
    const have = new Set(mine.map(key));
    const missing = groups.filter((g) => !have.has(key(g)));
    hooks += missing.length;
    out.hooks[event] = [...mine, ...missing];
  }
  return { out, hooks };
}

function installSettings() {
  const dest = path.join(DEST, 'settings.json');
  const ours = JSON.parse(fs.readFileSync(path.join(SRC, 'settings.json'), 'utf8'));
  if (!fs.existsSync(dest)) { copyMissing(path.join(SRC, 'settings.json'), dest); return 'settings.json: created'; }
  let theirs;
  try { theirs = JSON.parse(fs.readFileSync(dest, 'utf8')); } catch {
    if (!DRY) fs.copyFileSync(path.join(SRC, 'settings.json'), path.join(DEST, 'settings.atlas.json'));
    return 'settings.json: yours is not valid JSON, so it was left alone. Ours is in settings.atlas.json; NO HOOKS ARE ACTIVE until you merge them.';
  }
  const { out, hooks } = mergeSettings(theirs, ours);
  if (!DRY) {
    fs.copyFileSync(dest, `${dest}.bak-${STAMP}`);
    fs.writeFileSync(dest, `${JSON.stringify(out, null, 2)}\n`);
  }
  return `settings.json: ${hooks} hook entries added to yours (backup: settings.json.bak-${STAMP})`;
}

function installDoctrine() {
  const dest = path.join(DEST, 'CLAUDE.md');
  const src = path.join(SRC, 'CLAUDE.md');
  if (!fs.existsSync(dest)) { copyMissing(src, dest); return 'CLAUDE.md: created'; }
  if (fs.readFileSync(dest, 'utf8') === fs.readFileSync(src, 'utf8')) return 'CLAUDE.md: already the ATLAS one';
  if (!DRY) fs.copyFileSync(src, path.join(DEST, 'CLAUDE.atlas.md'));
  return 'CLAUDE.md: yours was kept. Ours is in CLAUDE.atlas.md; to load it, add this line to your CLAUDE.md:  @~/.claude/CLAUDE.atlas.md';
}

/** Builds the files that depend on this machine. A failure here is a warning: each can be run again by hand. */
function buildIndexes() {
  const notes = [];
  for (const script of ['build-capability-index.js', 'system-snapshot.js', 'sync-counts.js']) {
    const r = spawnSync(process.execPath, [path.join(DEST, 'scripts', script)], { cwd: DEST, encoding: 'utf8', timeout: 180000 });
    if (r.status !== 0) notes.push(`scripts/${script} exited ${r.status}: ${(r.stderr || r.stdout || String(r.error)).trim().split('\n')[0]}`);
  }
  return notes;
}

if (Number(process.versions.node.split('.')[0]) < 18) { console.error('ATLAS needs Node 18 or newer.'); process.exit(1); }
for (const item of SHIP) {
  const src = path.join(SRC, item);
  if (!fs.existsSync(src)) { console.error(`This copy of the repo is incomplete: ${item} is missing.`); process.exit(1); }
}

for (const item of SHIP) copyMissing(path.join(SRC, item), path.join(DEST, item));
const report = [installDoctrine(), installSettings()];
if (VAULT) {
  const before = added.length;
  copyMissing(path.join(SRC, 'examples', 'vault'), path.join(os.homedir(), 'Documents', 'Wiki'));
  report.push(`notes vault: ${added.length - before} files created in ~/Documents/Wiki`);
}
let warnings = [];
if (!DRY) {
  fs.mkdirSync(path.join(DEST, 'logs'), { recursive: true });
  fs.writeFileSync(path.join(DEST, 'logs', `atlas-installed-${STAMP}.txt`), `${added.join('\n')}\n`);
  fs.mkdirSync(process.platform === 'win32' ? 'C:/tmp/trash' : '/tmp/trash', { recursive: true });   // where the safety hook sends deleted files
  warnings = buildIndexes();
}

console.log(`${DRY ? 'DRY RUN, nothing was changed\n' : ''}ATLAS -> ${DEST}`);
console.log(`  ${added.length} files ${DRY ? 'would be ' : ''}added, ${kept.length} already there and left alone`);
for (const line of report) console.log(`  ${line}`);
for (const w of warnings) console.log(`  WARNING ${w}`);
if (!DRY) {
  console.log(`  list of added files: logs/atlas-installed-${STAMP}.txt

Next:
  1. Read ~/.claude/CLAUDE.md and make it yours.
  2. Read ~/.claude/hooks/cleanup-config.json: those rules clean up old files in ~/.claude on a schedule.
  3. Check the install:  bash ~/.claude/scripts/smoke-test.sh
  4. Start a new Claude Code session.`);
}
