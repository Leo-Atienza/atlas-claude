#!/usr/bin/env node
'use strict';
// agent-hub: one copy of every skill, shared by Claude, Codex, Cursor, Antigravity and DeepSeek.
// Originals live in ~/.claude/skills (Claude's own) and ~/.agents/skills (installed with `npx skills`).
//
//   node scripts/agent-hub.js status
//   node scripts/agent-hub.js link <name...|--all>            Claude's own skills appear in ~/.agents/skills as junctions
//   node scripts/agent-hub.js retire <dir|--all> [--names a,b] [--apply]
//        swap an agent's copy for a link to the original; the copy moves to C:/tmp/trash (dry run without --apply)
//   node scripts/agent-hub.js prune <name...> [--apply]
//        after the named skills are archived (moved to ~/.claude/skills/_archived): remove their dead junctions from
//        the hub and the agents, and move an agent's leftover copy to C:/tmp/trash unless it holds something the
//        archive lacks. Names are required: an agent may keep its own copy of a skill Claude archived long ago.
//
// Without --names, a copy is retired only when it is identical to the original or strictly older; a copy holding a
// newer file or a file the original lacks is listed under "review" and stays. --names retires exactly the named
// copies, reviewed ones included.
//
// Two kinds of link. A junction where the agent is known to follow one: Codex (checked with its app-server's
// skills/list) and Cursor (it also reads the originals directly). A tree of hard links everywhere else:
// Antigravity does not list a skill behind a Windows junction (runkids/skillshare#255), and a hard link is an
// ordinary file to every reader. A hard link goes stale when a tool replaces the original file instead of writing
// into it (Claude's Edit tool does); running retire again relinks, and weekly-maintenance does that.
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');

const HOME = process.env.AGENT_HUB_HOME || os.homedir();
const TRASH = process.env.AGENT_HUB_TRASH || `${process.platform === 'win32' ? 'C:' : ''}/tmp/trash`;
const CLAUDE = path.join(HOME, '.claude', 'skills');
const HUB = path.join(HOME, '.agents', 'skills');
const AGENT_DIRS = ['.cursor/skills', '.codex/skills', '.gemini/config/skills', '.antigravity/skills', '.gemini/skills', '.copilot/skills'];
const JUNCTION_OK = new Set(['.cursor/skills', '.codex/skills']);
const SKIP = new Set(['node_modules', '.git', '__pycache__']);

const isLink = (p) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
const isSkill = (p) => fs.existsSync(path.join(p, 'SKILL.md'));

function files(dir, base = dir, out = new Map()) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (SKIP.has(e.name)) continue;
    const full = path.join(dir, e.name);
    let st; try { st = fs.statSync(full, { bigint: true }); } catch { continue; }
    if (st.isDirectory()) files(full, base, out);
    else out.set(path.relative(base, full).replace(/\\/g, '/'), { size: Number(st.size), mtime: Number(st.mtimeMs), ino: st.ino, full });
  }
  return out;
}
// Line endings are ignored: the copies were written with CRLF and LF at random.
function digest(full) {
  const buf = fs.readFileSync(full);
  return crypto.createHash('sha1').update(buf.includes(0) ? buf : buf.toString('utf8').replace(/\r\n/g, '\n')).digest('hex');
}
const originOf = (name) => [path.join(CLAUDE, name), path.join(HUB, name)].find(isSkill);

function classify(copy, name, origin = originOf(name)) {
  if (isLink(copy)) return { name, state: 'linked', bytes: 0, junction: true, origin };
  const mine = files(copy);
  const bytes = [...mine.values()].reduce((n, f) => n + f.size, 0);
  if (!origin || fs.realpathSync(origin) === fs.realpathSync(copy)) return { name, state: 'unique', bytes };
  const theirs = files(origin);
  if (mine.size && mine.size === theirs.size && [...mine].every(([rel, f]) => theirs.has(rel) && theirs.get(rel).ino === f.ino)) {
    return { name, state: 'linked', bytes: 0, origin };
  }
  const why = [];
  let differs = false;
  for (const [rel, f] of mine) {
    const o = theirs.get(rel);
    if (!o) { why.push(`+${rel}`); continue; }
    if (f.ino === o.ino || (f.size === o.size && f.mtime === o.mtime)) continue;
    if (digest(f.full) === digest(o.full)) continue;
    differs = true;
    if (f.mtime > o.mtime) why.push(`newer ${rel}`);
  }
  const state = why.length ? 'review' : differs || theirs.size !== mine.size ? 'older' : 'identical';
  return { name, state, bytes, origin, why };
}

function scan(dir) {
  const abs = path.join(HOME, dir);
  let names = []; try { names = fs.readdirSync(abs); } catch { return null; }
  return names.map((n) => [path.join(abs, n), n]).filter(([p]) => isLink(p) || (fs.statSync(p).isDirectory() && isSkill(p))).map(([p, n]) => ({ ...classify(p, n), copy: p }));
}

// Entries the named skills left behind: no original any more, and the name sits in Claude's _archived folder.
function stale(names) {
  const out = [];
  for (const dir of ['.agents/skills', ...AGENT_DIRS]) {
    for (const r of scan(dir) || []) {
      const gone = path.join(CLAUDE, '_archived', r.name);
      if (!names.has(r.name) || originOf(r.name) || !isSkill(gone)) continue;
      out.push({ dir, name: r.name, copy: r.copy, junction: !!r.junction, state: r.junction ? 'linked' : classify(r.copy, r.name, gone).state });
    }
  }
  return out;
}

function prune(args) {
  const apply = args.includes('--apply');
  const names = new Set(args.filter((a) => !a.startsWith('--')));
  if (!names.size) throw new Error('prune needs the names of the archived skills');
  const stamp = `agent-hub-${Math.floor(Date.now() / 1000)}`;
  let done = 0;
  for (const r of stale(names)) {
    const what = `${r.dir}/${r.name}`;
    if (r.state === 'review') { console.log(`kept ${what}: the copy holds something the archived skill lacks`); continue; }
    if (!apply) { console.log(`would prune ${what} (${r.junction ? 'dead junction' : 'copy of an archived skill'})`); done++; continue; }
    try {
      if (r.junction) fs.rmdirSync(r.copy);                    // removes the junction, never a target
      else {
        const dest = path.join(TRASH, stamp, r.dir.replace(/[\\/]/g, '_'), r.name);
        fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.renameSync(r.copy, dest);
      }
    } catch (e) { console.log(`kept ${what}: ${e.code || e.message}`); continue; }
    console.log(`pruned ${what}`); done++;
  }
  console.log(`${apply ? 'pruned' : 'dry run:'} ${done} entr${done === 1 ? 'y' : 'ies'}${apply ? '' : ' (add --apply to do it)'}`);
}

function status() {
  const mb = (n) => (n / 1e6).toFixed(1).padStart(6) + ' MB';
  let free = 0;
  for (const dir of AGENT_DIRS) {
    const rows = scan(dir); if (!rows) continue;
    const of = (s) => rows.filter((r) => r.state === s);
    const safe = [...of('identical'), ...of('older')].reduce((n, r) => n + r.bytes, 0); free += safe;
    console.log(`${dir.padEnd(24)} linked ${String(of('linked').length).padStart(3)} · identical ${String(of('identical').length).padStart(3)} · older ${String(of('older').length).padStart(3)} · review ${String(of('review').length).padStart(3)} · own ${String(of('unique').length).padStart(3)} · retire frees ${mb(safe)}`);
    for (const r of of('review')) console.log(`    review ${r.name}: ${r.why.slice(0, 3).join(', ')}${r.why.length > 3 ? ` (+${r.why.length - 3})` : ''}`);
  }
  console.log(`retire --all would free ${mb(free)}`);
}

function link(args) {
  const all = args.includes('--all');
  const names = all ? fs.readdirSync(CLAUDE).filter((n) => !isLink(path.join(CLAUDE, n)) && isSkill(path.join(CLAUDE, n))) : args;
  if (!names.length) throw new Error('link needs skill names or --all');
  for (const n of names) {
    const src = path.join(CLAUDE, n), dst = path.join(HUB, n);
    if (!isSkill(src) || isLink(src)) { console.log(`skip ${n}: not one of Claude's own skills`); continue; }
    if (fs.existsSync(dst) || isLink(dst)) { console.log(`skip ${n}: already in the hub`); continue; }
    fs.symlinkSync(src, dst, 'junction');
    console.log(`linked ${n}`);
  }
}

// Mirror src into dst with one hard link per file. A file that cannot be linked is copied, so the skill still works.
function linkTree(src, dst, tally = { linked: 0, copied: 0 }) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src)) {
    const from = path.join(src, e), to = path.join(dst, e);
    const st = fs.lstatSync(from);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) { linkTree(from, to, tally); continue; }
    try { fs.linkSync(from, to); tally.linked++; } catch { fs.copyFileSync(from, to); tally.copied++; }
  }
  return tally;
}

function retire(args) {
  const apply = args.includes('--apply');
  const i = args.indexOf('--names');
  const only = i >= 0 ? new Set((args[i + 1] || '').split(',').filter(Boolean)) : null;
  const dirs = args.includes('--all') ? AGENT_DIRS : args.filter((a, k) => !a.startsWith('--') && (i < 0 || k !== i + 1));
  if (!dirs.length) throw new Error(`retire needs one of: ${AGENT_DIRS.join(', ')}, or --all`);
  const stamp = `agent-hub-${Math.floor(Date.now() / 1000)}`;
  let moved = 0, bytes = 0;
  for (const dir of dirs) {
    if (!AGENT_DIRS.includes(dir)) throw new Error(`unknown agent folder: ${dir}`);
    const hard = !JUNCTION_OK.has(dir);
    for (const r of scan(dir) || []) {
      if (!r.origin || (only && !only.has(r.name))) continue;
      const convert = hard && r.junction;                      // a junction this agent cannot read
      if (r.state === 'linked' && !convert) continue;
      if (!convert && !only && r.state !== 'identical' && r.state !== 'older') continue;
      const target = fs.realpathSync(r.origin);
      const slot = path.join(TRASH, stamp, dir.replace(/[\\/]/g, '_'), r.name);
      let dest = slot;
      for (let n = 2; fs.existsSync(dest); n++) dest = `${slot}-${n}`;
      const what = `${dir}/${r.name} (${convert ? 'junction' : r.state} -> ${hard ? 'hard links' : 'junction'})`;
      if (!apply) { console.log(`would retire ${what}`); moved++; bytes += r.bytes; continue; }
      try {
        if (convert) fs.rmdirSync(r.copy);                     // removes the junction, never its target
        else { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.renameSync(r.copy, dest); }
      } catch (e) { console.log(`kept ${dir}/${r.name}: ${e.code || e.message} (close the app that holds it and run again)`); continue; }
      let note = '';
      try {
        if (hard) { const t = linkTree(target, r.copy); if (t.copied) note = `, ${t.copied} file(s) copied instead of linked`; }
        else fs.symlinkSync(target, r.copy, 'junction');
        if (!isSkill(r.copy)) throw new Error('SKILL.md does not resolve');
      } catch (e) {
        if (isLink(r.copy)) fs.rmdirSync(r.copy);
        else if (fs.existsSync(r.copy)) fs.renameSync(r.copy, `${dest}-failed`);
        if (convert) fs.symlinkSync(target, r.copy, 'junction'); else fs.renameSync(dest, r.copy);
        console.log(`kept ${dir}/${r.name}: ${e.message}, previous state restored`); continue;
      }
      console.log(`retired ${what}${note}`); moved++; bytes += r.bytes;
    }
  }
  console.log(`${apply ? 'retired' : 'dry run:'} ${moved} cop${moved === 1 ? 'y' : 'ies'}, ${(bytes / 1e6).toFixed(1)} MB${apply ? ` -> ${path.join(TRASH, stamp)}` : ' (add --apply to do it)'}`);
}

module.exports = { classify, scan, link, retire, prune, AGENT_DIRS };

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === 'status') status();
    else if (cmd === 'link') link(args);
    else if (cmd === 'retire') retire(args);
    else if (cmd === 'prune') prune(args);
    else { console.log('usage: agent-hub.js status | link <name...|--all> | retire <dir|--all> [--names a,b] [--apply] | prune <name...> [--apply]'); process.exit(cmd ? 1 : 0); }
  } catch (e) { console.error(`agent-hub: ${e.message}`); process.exit(1); }
}
