#!/usr/bin/env node
'use strict';
/**
 * memory-home.js — where a project folder's memory lives in the shared vault (v10.74).
 *
 * One rule, used by the SessionStart hook and by every other AI (Codex, Antigravity, Cursor):
 *   <Documents>\School\...\X  -> <Vault>\School\...\X   (a folder named "<COURSE>-..." nests under <COURSE>, e.g. ABC117-lab05-dev -> ABC117\ABC117-lab05-dev)
 *   <Documents>\...\X         -> <Vault>\Projects\...\X
 *   ~/.claude (ATLAS)         -> <Vault>\ATLAS
 *   anything else             -> no project memory (ATLAS + global wiki only)
 * The memory chain read order is leaf -> each parent level -> School|Projects -> ATLAS -> wiki\ (global).
 *
 * CLI:
 *   node memory-home.js where  [folder]   vault folder for this project (or "none")
 *   node memory-home.js chain  [folder]   every MEMORY.md to read, nearest first (existing files only, unless --all)
 *   node memory-home.js index  [folder]   the merged, capped index of that chain: what any AI reads at session start
 *   node memory-home.js ensure [folder] --project-dir <~/.claude/projects/slug>   Claude Code: point <project-dir>/memory at the vault folder
 * Module: run(data) is the session-start-router entry. Off until 'memory-home' is in ATLAS_ENABLED_HOOKS (hooks/lib.js). Windows only.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const HOME = process.env.MEMORY_HOME_USERPROFILE || os.homedir();
const norm = (p) => path.win32.resolve(String(p || '').replace(/\//g, '\\')).replace(/\\+$/, '');

const VAULT = norm(process.env.MEMORY_HOME_VAULT || path.join(require('os').homedir(), 'Documents', 'Wiki'));
const DOCS = process.env.MEMORY_HOME_DOCS || path.win32.join(HOME, 'Documents');
const ATLAS = process.env.MEMORY_HOME_ATLAS || path.win32.join(HOME, '.claude');
const SCHOOL = path.win32.join(DOCS, 'School');
const COURSE = /^([A-Z]{3}\d{3})[-_ ].+/;

const under = (p, root) => p.toLowerCase().startsWith(root.toLowerCase() + '\\');
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

const inside = (p, root) => same(p, root) || under(p, root);

/** Vault folder for a real project folder, or null when the folder has no project memory. */
function where(folder) {
  const p = norm(folder);
  // ATLAS, and the vault itself (D: path or its Documents\Wiki alias): the vault is ATLAS's memory, never a project inside it.
  if (inside(p, norm(ATLAS)) || inside(p, VAULT) || inside(p, norm(path.win32.join(DOCS, 'Wiki')))) return path.win32.join(VAULT, 'ATLAS');
  if (same(p, SCHOOL)) return path.win32.join(VAULT, 'School');
  if (under(p, SCHOOL)) {
    const segs = [];
    for (const s of p.slice(SCHOOL.length + 1).split('\\')) {
      const m = COURSE.exec(s);
      if (m && !segs.some((x) => same(x, m[1]))) segs.push(m[1]);
      segs.push(s);
    }
    return path.win32.join(VAULT, 'School', ...segs);
  }
  if (under(p, norm(DOCS))) return path.win32.join(VAULT, 'Projects', p.slice(norm(DOCS).length + 1));
  return null;
}

/** MEMORY.md files to read, nearest first: leaf, its parents up to the sub-vault root, then ATLAS. */
function chain(folder, { all = false } = {}) {
  const leaf = where(folder);
  const out = [];
  const atlas = path.win32.join(VAULT, 'ATLAS');
  if (leaf && !same(leaf, atlas)) {
    for (let d = leaf; under(d, VAULT); d = path.win32.dirname(d)) out.push(path.win32.join(d, 'MEMORY.md'));
  }
  out.push(path.win32.join(atlas, 'MEMORY.md'));
  return all ? out : out.filter((f) => fs.existsSync(f));
}

/**
 * One merged index for any AI: the pointer lines ("- ...") of every MEMORY.md in the chain,
 * nearest level first, each block tagged with its vault-relative level. Capped (default
 * 6000 chars, about 1.5k tokens) because long context files cost more without helping;
 * a cut block ends with a line naming the file that holds the rest.
 * Outside ATLAS the ATLAS index (harness notes) is not merged in: one fixed line, outside the cap,
 * points to ATLAS's skills, its learnings search and its index instead.
 */
function index(folder, { cap = 6000 } = {}) {
  const atlasIndex = path.win32.join(VAULT, 'ATLAS', 'MEMORY.md');
  const isAtlas = same(where(folder) || '', path.win32.dirname(atlasIndex));
  const out = [];
  let used = 0;
  for (const f of chain(folder)) {
    if (!isAtlas && same(f, atlasIndex)) continue;
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => /^\s*-\s+\S/.test(l));
    if (!lines.length) continue;
    const head = `[${path.win32.relative(VAULT, path.win32.dirname(f)) || '.'}] ${f}`;
    if (used + head.length > cap) { out.push(`(cap reached; more levels: read ${f} and above)`); break; }
    out.push(head); used += head.length + 1;
    let shown = 0;
    for (const l of lines) {
      if (used + l.length > cap) break;
      out.push(l); used += l.length + 1; shown++;
    }
    if (shown < lines.length) { out.push(`  (${lines.length - shown} more lines in ${f})`); break; }
  }
  if (!isAtlas) {
    if (!out.length) out.push('(no memory yet for this folder)');
    out.push(`[ATLAS] skills: ${path.win32.join(ATLAS, 'skills', 'ACTIVE-DIRECTORY.md')} · learnings: node ${path.win32.join(ATLAS, 'scripts', 'recall.js')} "<topic>" · ATLAS index: ${atlasIndex}`);
  }
  return out.join('\n');
}

/**
 * Point a Claude Code project's memory folder at its vault folder.
 * Returns { action, target } where action is one of:
 *   none (no project memory for this folder) · ok (already linked) · linked (new junction) ·
 *   moved (existing files copied to the vault, old folder renamed aside, junction made) · conflict (left alone)
 */
function ensure(folder, projectDir) {
  const target = where(folder);
  if (!target || !projectDir) return { action: 'none', target };
  const link = path.win32.join(norm(projectDir), 'memory');
  const linked = () => {
    let real = '';
    try { real = fs.readlinkSync(link); } catch { /* unreadable */ }
    return same(norm(real), target) ? { action: 'ok', target } : { action: 'conflict', target, reason: `memory already links to ${real}` };
  };
  let st = null;
  try { st = fs.lstatSync(link); } catch { /* missing */ }
  if (st && st.isSymbolicLink()) return linked();
  fs.mkdirSync(target, { recursive: true });
  let action = 'linked';
  if (st) {
    if (!st.isDirectory()) return { action: 'conflict', target, reason: 'memory is a file' };
    const entries = listEntries(link);
    const odd = entries.find((e) => e.link);
    if (odd) return { action: 'conflict', target, reason: `${odd.rel} is a link inside memory` };
    for (const { rel } of entries) {
      const to = path.win32.join(target, rel);
      // A file already in the vault with the same bytes was copied by an earlier call that failed later: not a conflict.
      if (fs.existsSync(to) && !fs.readFileSync(to).equals(fs.readFileSync(path.win32.join(link, rel)))) {
        return { action: 'conflict', target, reason: `${rel} exists in both places with different content` };
      }
    }
    for (const { rel } of entries) {
      const to = path.win32.join(target, rel);
      if (fs.existsSync(to)) continue;
      fs.mkdirSync(path.win32.dirname(to), { recursive: true });
      fs.copyFileSync(path.win32.join(link, rel), to, fs.constants.COPYFILE_EXCL);
    }
    fs.renameSync(link, `${link}.pre-junction-${Date.now()}`);
    action = entries.length ? 'moved' : 'linked';
  }
  fs.mkdirSync(norm(projectDir), { recursive: true });
  try {
    fs.symlinkSync(target, link, 'junction');
  } catch (err) {
    if (err.code === 'EEXIST') return linked();   // another session linked it between our check and now
    throw err;
  }
  return { action, target };
}

function listEntries(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.win32.join(dir, e.name);
    if (e.isSymbolicLink()) return [{ rel: path.win32.relative(base, p), link: true }];
    return e.isDirectory() ? listEntries(p, base) : [{ rel: path.win32.relative(base, p), link: false }];
  });
}

/** session-start-router module: link this session's memory, then name the chain to read. */
function run(data) {
  const cwd = data && data.cwd;
  const transcript = data && data.transcript_path;
  if (!cwd || process.platform !== 'win32') return null;   // paths and junctions below are Windows only
  let res;
  try {
    res = transcript ? ensure(cwd, path.win32.dirname(norm(transcript))) : { action: 'none', target: where(cwd) };
  } catch (err) {
    res = { action: 'conflict', target: where(cwd), reason: err.message };
  }
  const lines = [];
  if (res.action === 'moved' || res.action === 'linked') lines.push(`PROJECT MEMORY: linked this project's memory folder to ${res.target} (${res.action}).`);
  if (res.action === 'conflict') lines.push(`PROJECT MEMORY: not linked (${res.reason}); target would be ${res.target}.`);
  const parents = chain(cwd).filter((f) => !res.target || !same(path.win32.dirname(f), res.target));
  if (res.target && parents.length) {
    lines.push(`MEMORY CHAIN (read when the task needs context beyond this project): ${parents.join(' -> ')}. Save a fact at the highest level it is true for; rules: ${path.win32.join(VAULT, 'MEMORY-PROTOCOL.md')}`);
  }
  return lines.length ? { context: lines.join('\n') } : null;
}

module.exports = { where, chain, index, ensure, run, VAULT };

if (require.main === module) {
  const [cmd = 'where', ...rest] = process.argv.slice(2);
  const flag = (n) => { const i = rest.indexOf(n); return i >= 0 ? rest.splice(i, 2)[1] : undefined; };
  const projectDir = flag('--project-dir');
  const all = rest.includes('--all');
  const folder = rest.filter((a) => a !== '--all')[0] || process.cwd();
  if (cmd === 'where') console.log(where(folder) || 'none');
  else if (cmd === 'chain') console.log(chain(folder, { all }).join('\n'));
  else if (cmd === 'index') console.log(index(folder) || '(no memory yet for this folder)');
  else if (cmd === 'ensure' && !projectDir) { console.error('ensure needs --project-dir <~/.claude/projects/slug>'); process.exit(2); }
  else if (cmd === 'ensure') console.log(JSON.stringify(ensure(folder, projectDir)));
  else { console.error('usage: memory-home.js where|chain|index|ensure [folder] [--all] [--project-dir <dir>]'); process.exit(2); }
}
