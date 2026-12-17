#!/usr/bin/env node
/**
 * dream-memory.js — the dream pass for the harness memory dirs
 * (~/.claude/projects/<slug>/memory/). dream-consolidate.js covers the vault; nothing
 * covered these (46 project folders, up to 36 fact files each, on 2026-11-14).
 *
 * Checks, per memory dir (pure file reads — no model, no network, 0 tokens):
 *   index-over-limit  MEMORY.md past 200 lines / 25KB: Claude Code loads only that much
 *                     (code.claude.com/docs/en/memory#auto-memory)
 *   index-line-long   an index line over 200 chars: detail belongs in the fact file
 *   dangling-pointer  the index links a file that is not on disk        → op index-remove
 *   orphan-file       a fact file the index never links (never recalled) → op index-add
 *   no-frontmatter    a fact file without name/description
 *   relative-date     "last week", "yesterday" … in a fact body
 *   dead-path         an absolute path named in a fact that is not on disk
 *   near-duplicate    two facts sharing most of their words
 *
 * Evidence policy (idea: timoncool/dream-skill, MIT; anthropics/claude-code#38493): a
 * finding is `verified` only when a disk check proves it. Everything else is `unverified`,
 * is listed for a person, and never becomes an operation.
 *
 * Operations, not prose (idea: OpenClaw dreaming docs; Managed Agents Dreams never
 * mutates its input): this script changes no memory file. It writes a report to
 * wiki/personal/_dream/memory-YYYY-MM-DD.md, the operations to
 * cache/dream/ops-YYYY-MM-DD.json and one proposal. scripts/dream-apply.js applies
 * approved operations.
 *
 * Gates (--gate; Claude Code auto-dream's shape): 24 h since the last run AND 5 session
 * transcripts changed since. The stamp is written when a run STARTS, so two sessions
 * ending together cannot both pass (community reports: 4 runs in 7 minutes when the
 * stamp was written at the end). The run-lock is loop-guard's.
 *
 * Usage: node scripts/dream-memory.js [--dry] [--gate] [--force]
 *   --dry    print the report; write nothing, stamp nothing
 *   --gate   exit quietly unless both gates pass (what /done calls)
 *   --force  with --gate: run anyway
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseFrontmatter, normalizeNewlines } = require('../hooks/lib/frontmatter');

const HOME = os.homedir();
const PROJECTS = process.env.DREAM_PROJECTS_DIR || path.join(HOME, '.claude', 'projects');
const STAMP = process.env.DREAM_STAMP || path.join(HOME, '.claude', 'cache', 'dream-last-run');
const OPS_DIR = process.env.DREAM_OPS_DIR || path.join(HOME, '.claude', 'cache', 'dream');
const DREAM_DIR = process.env.DREAM_DIR || path.join(HOME, 'Documents', 'Wiki', 'wiki', 'personal', '_dream');
const TODAY = process.env.BASELINE_DATE || new Date().toISOString().slice(0, 10);

const INDEX = 'MEMORY.md';
const MAX_LINES = 200, MAX_BYTES = 25 * 1024, LONG_LINE = 200, HOOK_LINE = 150;
const MIN_HOURS = 24, MIN_SESSIONS = 5;
const DUP_JACCARD = 0.6, DUP_MIN_WORDS = 12;
const LINK = /\[[^\]]*\]\(([^)\s]+\.md)\)/g;
// Same phrases dream-consolidate.js flags in the vault.
const REL_DATE = /(?<!["'\-\w])(last (week|month|year)|next (week|month)|yesterday|tomorrow|recently|a few days ago|\d+ (days?|weeks?|months?) ago)(?![\w-])/i;
// A drive letter must not follow a letter or be followed by a second slash: "https://" is not drive "s:".
const ABS_PATH = /(?<![\w/~])(?:[A-Za-z]:[\\/](?![\\/])|~\/|\/c\/Users\/)[^\s`"'<>()\[\]*,;|{}$]+/g;

function linkedFiles(indexText) {
  const out = new Set();
  for (const m of indexText.matchAll(LINK)) if (!/^[a-z]+:\/\//i.test(m[1])) out.add(m[1].replace(/^\.\//, ''));
  return out;
}

function toLocal(p) {
  let s = p.replace(/[.:]+$/, '');
  if (s.startsWith('~/')) s = path.join(HOME, s.slice(2));
  else if (/^\/c\/Users\//.test(s)) s = 'C:' + s.slice(2);
  return s;
}

// A path cut at a space ("…/Notes/Part 1") is not a dead path: its parent holds
// an entry that starts with the cut name.
function pathIsDead(p) {
  const local = toLocal(p);
  if (!local || fs.existsSync(local)) return false;
  try {
    const base = path.basename(local).toLowerCase();
    return !fs.readdirSync(path.dirname(local)).some((e) => e.toLowerCase().startsWith(base));
  } catch { return true; }
}

function words(text) {
  return new Set(text.toLowerCase().match(/[a-z][a-z0-9_-]{3,}/g) || []);
}
function jaccard(a, b) {
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter || 1);
}

function indexLineFor(file, data) {
  const title = (data.name || file.replace(/\.md$/, '')).replace(/[\[\]]/g, '');
  const head = `- [${title}](${file})`;
  const hook = (data.description || '').replace(/\s+/g, ' ').trim();
  if (!hook) return head;
  const room = HOOK_LINE - head.length - 3;
  return room < 20 ? head : `${head} — ${hook.length > room ? hook.slice(0, room - 1).trimEnd() + '…' : hook}`;
}

/** Every finding for one memory dir. Reads only; `slug` labels the findings. */
function scanDir(dir, slug) {
  const findings = [];
  const add = (kind, file, detail, evidence, op = null) => findings.push({ id: `${slug}:${kind}:${file}`, slug, kind, file, detail, evidence, op });
  let indexRaw;
  try { indexRaw = fs.readFileSync(path.join(dir, INDEX), 'utf8'); } catch { return findings; }
  const index = normalizeNewlines(indexRaw);
  const lines = index.split('\n');
  const bytes = Buffer.byteLength(indexRaw);
  if (lines.length > MAX_LINES || bytes > MAX_BYTES) add('index-over-limit', INDEX, `${lines.length} lines, ${bytes} bytes (loads first ${MAX_LINES} lines / ${MAX_BYTES} bytes)`, 'verified');
  const long = lines.filter((l) => l.length > LONG_LINE).length;
  if (long) add('index-line-long', INDEX, `${long} index line(s) over ${LONG_LINE} chars; move the detail into the fact file`, 'verified');

  const linked = linkedFiles(index);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== INDEX);
  for (const target of linked) {
    if (fs.existsSync(path.join(dir, target))) continue;
    for (const line of lines.filter((l) => l.includes(`(${target})`) || l.includes(`(./${target})`))) {
      add('dangling-pointer', target, 'index links a file that is not on disk', 'verified', { type: 'index-remove', line });
    }
  }

  const facts = [];
  for (const f of files) {
    const { found, data, body } = parseFrontmatter(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (!linked.has(f)) add('orphan-file', f, 'fact file is not in the index, so it is never recalled', 'verified', { type: 'index-add', line: indexLineFor(f, data) });
    if (!found || !data.name || !data.description) add('no-frontmatter', f, 'missing name/description frontmatter', 'verified');
    const rel = body.match(REL_DATE);
    if (rel) add('relative-date', f, `"${rel[0]}"${data.modified ? ` (file modified ${String(data.modified).slice(0, 10)})` : ''}`, 'unverified');
    const dead = [...new Set((body.match(ABS_PATH) || []).filter((p) => !p.includes('...')).map((p) => p.replace(/[\\/.:]+$/, '')))].filter(pathIsDead);
    if (dead.length) add('dead-path', f, `not on disk: ${dead.slice(0, 3).join(', ')}${dead.length > 3 ? ` (+${dead.length - 3})` : ''}`, 'verified');
    facts.push({ f, w: words(body) });
  }
  for (let i = 0; i < facts.length; i++) for (let j = i + 1; j < facts.length; j++) {
    if (facts[i].w.size < DUP_MIN_WORDS || facts[j].w.size < DUP_MIN_WORDS) continue;
    const sim = jaccard(facts[i].w, facts[j].w);
    if (sim >= DUP_JACCARD) add('near-duplicate', facts[i].f, `shares ${Math.round(sim * 100)}% of its words with ${facts[j].f}; read both before merging`, 'unverified');
  }
  return findings;
}

function memoryDirs(root = PROJECTS) {
  let slugs = [];
  try { slugs = fs.readdirSync(root); } catch { return []; }
  return slugs.map((slug) => ({ slug, dir: path.join(root, slug, 'memory') })).filter((d) => fs.existsSync(path.join(d.dir, INDEX)));
}

function readStamp(file = STAMP) {
  try {
    const raw = fs.readFileSync(file, 'utf8').trim();
    const ms = /^\d+$/.test(raw) ? Number(raw) * 1000 : Date.parse(raw); // the archived skill wrote epoch seconds
    return Number.isNaN(ms) ? 0 : ms;
  } catch { return 0; }
}

function sessionsSince(ms, root = PROJECTS) {
  let n = 0;
  let slugs = [];
  try { slugs = fs.readdirSync(root); } catch { return 0; }
  for (const slug of slugs) {
    let entries = [];
    try { entries = fs.readdirSync(path.join(root, slug)); } catch { continue; }
    for (const e of entries) {
      if (!e.endsWith('.jsonl')) continue;
      try { if (fs.statSync(path.join(root, slug, e)).mtimeMs > ms) n++; } catch { /* gone */ }
    }
  }
  return n;
}

/** @returns {{due: boolean, reason: string}} */
function gate({ lastMs, sessions, nowMs = Date.now() }) {
  const hours = (nowMs - lastMs) / 3600000;
  if (hours < MIN_HOURS) return { due: false, reason: `last dream ${hours.toFixed(1)} h ago (needs ${MIN_HOURS})` };
  if (sessions < MIN_SESSIONS) return { due: false, reason: `${sessions} session(s) since the last dream (needs ${MIN_SESSIONS})` };
  return { due: true, reason: `${Math.round(hours)} h and ${sessions} sessions since the last dream` };
}

const KIND_TITLES = {
  'index-over-limit': 'Index past its read limit', 'index-line-long': 'Long index lines',
  'dangling-pointer': 'Index points at a missing file', 'orphan-file': 'Fact files missing from the index',
  'no-frontmatter': 'Fact files without name/description', 'relative-date': 'Relative dates to make absolute',
  'dead-path': 'Paths that are no longer on disk', 'near-duplicate': 'Possible duplicates',
};

function renderReport(findings, dirCount) {
  const ops = findings.filter((f) => f.op).length;
  const sections = Object.keys(KIND_TITLES).map((kind) => {
    const rows = findings.filter((f) => f.kind === kind);
    if (!rows.length) return '';
    return `## ${KIND_TITLES[kind]} — ${rows.length}\n${rows.slice(0, 40).map((r) => `- \`${r.slug}\` · \`${r.file}\` — ${r.detail}${r.evidence === 'unverified' ? ' **[UNVERIFIED]**' : ''}${r.op ? ` _(op: ${r.op.type})_` : ''}`).join('\n')}${rows.length > 40 ? `\n- … ${rows.length - 40} more in the ops file` : ''}\n`;
  }).filter(Boolean).join('\n');
  return `---
title: "Memory dream — ${TODAY}"
type: dream-report
created: ${TODAY}
tags: [dream, consolidation, memory, proposal]
---

# Memory dream ${TODAY}

Scan of ${dirCount} harness memory dirs (\`~/.claude/projects/*/memory/\`). **Nothing here is applied.** ${findings.length} findings, ${ops} with a ready operation.

- Operations (index add / remove only): preview with \`node ~/.claude/scripts/dream-apply.js ${TODAY}\`, apply with \`--apply\`. The apply snapshots each index first and refuses a change that would unlink a fact.
- **[UNVERIFIED]** items had no disk check to prove them: read the files, fix by hand.

${sections || '_(nothing to consolidate)_'}`;
}

async function main() {
  const DRY = process.argv.includes('--dry');
  const GATED = process.argv.includes('--gate') && !process.argv.includes('--force');
  const { runLoop } = require('./lib/loop-guard');
  const res = await runLoop({
    name: 'dream-memory', costClass: 'zero',
    run: async (ctx) => {
      if (GATED) { // read inside the lock: a run that waited on another sees that run's stamp
        const lastMs = readStamp();
        const g = gate({ lastMs, sessions: sessionsSince(lastMs) });
        if (!g.due) { ctx.report({ outcome: `not due: ${g.reason}` }); console.log(`dream-memory: not due — ${g.reason}`); return; }
      }
      if (!DRY) { fs.mkdirSync(path.dirname(STAMP), { recursive: true }); fs.writeFileSync(STAMP, new Date().toISOString()); } // claim the slot first
      const dirs = memoryDirs();
      const findings = dirs.flatMap((d) => scanDir(d.dir, d.slug));
      const ops = findings.filter((f) => f.op);
      const report = renderReport(findings, dirs.length);
      if (DRY) { console.log(report); return; }
      if (!findings.length) { ctx.report({ checked: dirs.length, found: 0, outcome: 'memory dream: nothing to do' }); console.log('dream-memory: nothing to consolidate'); return; }
      fs.mkdirSync(DREAM_DIR, { recursive: true });
      fs.writeFileSync(path.join(DREAM_DIR, `memory-${TODAY}.md`), report);
      fs.mkdirSync(OPS_DIR, { recursive: true });
      fs.writeFileSync(path.join(OPS_DIR, `ops-${TODAY}.json`), JSON.stringify({ created: TODAY, projects: PROJECTS, ops: ops.map(({ id, slug, file, kind, op }) => ({ id, slug, file, kind, ...op })) }, null, 2));
      // One open memory-dream proposal at a time: the gate can pass daily and the queue holds 5.
      let surfaced = 0;
      try {
        const proposals = require('./proposals');
        if (!proposals.list().some((p) => /^## Proposal: Memory dream /m.test(p.raw))) {
          const r = proposals.addProposal('consolidation', `Memory dream ${TODAY}: ${findings.length} items`,
            `A scan of ${dirs.length} harness memory dirs found ${findings.length} items, ${ops.length} with a ready index operation. See personal/_dream/memory-${TODAY}.md. Preview: \`node ~/.claude/scripts/dream-apply.js ${TODAY}\`; apply with \`--apply\`.`,
            { evidence: `${findings.length} items`, rollback: 'copy the snapshot dream-apply.js names back over MEMORY.md' });
          surfaced = r.ok ? 1 : 0;
        }
      } catch { /* proposals optional */ }
      ctx.report({ checked: dirs.length, found: findings.length, surfaced, outcome: `memory dream: ${findings.length} findings, ${ops.length} ops` });
      console.log(`dream-memory: ${findings.length} findings (${ops.length} ops) across ${dirs.length} dirs → personal/_dream/memory-${TODAY}.md`);
    },
  });
  process.exitCode = res.status === 'error' ? 1 : 0;
}

module.exports = { scanDir, memoryDirs, linkedFiles, gate, readStamp, sessionsSince, indexLineFor, INDEX, MAX_LINES, MAX_BYTES, PROJECTS, OPS_DIR };
if (require.main === module) main();
