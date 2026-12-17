#!/usr/bin/env node
/**
 * instincts.js — A3 (ATLAS v9 Wave 3). Manage + render the capped, decaying
 * behavioral micro-rules in wiki/engineering/instincts.md.
 *
 *   render  — print the top-6 instincts with confidence >= 0.70 as injection lines
 *             (EMPTY when none — so SessionStart footprint is 0 until a rule earns
 *             its place; keeps net context flat vs the F1a baseline).
 *   sync    — (1) pull A2 MEDIUM inferred prefs into the table (add at 0.50, or reinforce
 *             an existing row), then weekly time-decay untouched rows; (2) v10.53: add what
 *             The user stated EXPLICITLY in two or more places (see below). Rejects any rule that
 *             contradicts a CLAUDE.md invariant (safety/never-delete/etc).
 *   list    — every row, injected or not, with its evidence and sources; then the retired rules
 *   why "<text>"                       — the rows matching <text>, each source on its own line
 *   retire "<text>" [--reason "..."]   — move the one matching row to the Retired table. A retired
 *             rule is never re-added, and an inferred source page gets `status: retired`.
 *
 * Rules are ROUTES not ORDERS: injected as informational one-liners, never as
 * imperatives that could override CLAUDE.md.
 *
 * Explicit evidence (v10.53). Measured 2026-11-14: the inferred pipeline had promoted two rows,
 * both restating CLAUDE.md, while a rule the user had stated outright sat in several
 * projects' harness memories and a vault feedback page, each written after it was said again,
 * and reached no other project. So sync also reads what the user said outright: harness memories of
 * `type: feedback` (projects/<project>/memory), vault personal/feedback pages and
 * engineering/preferences.md entries. Statements are clustered on local embeddings (single
 * linkage, cosine >= 0.74: on the 75 live statements that threshold merged no two different
 * rules). A cluster stated in 3+ places enters at 0.80 (injected), in 2 places at 0.60 (a
 * candidate, listed, not injected); one statement in one place is not a cross-project rule and
 * stays where it is. Every row names its sources. Thresholds after everything-claude-code's
 * instinct promotion ("2+ projects"), re-implemented; no code copied.
 *
 * Usage: node scripts/instincts.js render|sync|list|why|retire
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const VAULT = path.join(HOME, 'Documents', 'Wiki', 'wiki');
const INSTINCTS = process.env.INSTINCTS_FILE || path.join(VAULT, 'engineering', 'instincts.md');
const INFERRED_DIR = process.env.INFERRED_DIR || path.join(VAULT, 'personal', 'preferences', 'inferred');
const MEMORY_ROOT = process.env.INSTINCT_MEMORY_ROOT || path.join(HOME, '.claude', 'projects');
const FEEDBACK_DIR = process.env.INSTINCT_FEEDBACK_DIR || path.join(VAULT, 'personal', 'feedback');
const PREFS_FILE = process.env.INSTINCT_PREFS_FILE || path.join(VAULT, 'engineering', 'preferences.md');
const INJECT_FLOOR = 0.70, ADD_AT = 0.50, DROP_BELOW = 0.30, DECAY = 0.93, CAP = 6;
const EXPLICIT_SIM = 0.74, EXPLICIT_INJECT = 0.80, EXPLICIT_CANDIDATE = 0.60, EXPLICIT_INJECT_PLACES = 3;
const TODAY = process.env.BASELINE_DATE || new Date().toISOString().slice(0, 10);

// A rule is rejected if it appears to negate a CLAUDE.md invariant.
const CONTRADICTS_CLAUDE_MD = /\b(delete without|rm -rf|skip (validation|security|accessibility)|push the vault|add a remote|auto-?send|hardcod)/i;

const cell = (s) => String(s || '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const keyOf = (rule) => String(rule).toLowerCase().slice(0, 40);

function readRows() {
  let raw = ''; try { raw = fs.readFileSync(INSTINCTS, 'utf8'); } catch { return { raw: '', rows: [], retired: [] }; }
  const rows = [], retired = [];
  let inRetired = false;
  for (const line of raw.replace(/\r\n/g, '\n').split('\n')) {
    if (/^## Retired/.test(line)) inRetired = true; else if (/^## /.test(line)) inRetired = false;
    if (inRetired) {
      const r = line.match(/^\|\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(.+?)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*$/);
      if (r) retired.push({ date: r[1], rule: r[2], reason: r[3], source: r[4] });
      continue;
    }
    // 4 columns before v10.53, 5 (with `source`) since.
    const m = line.match(/^\|\s*([0-9.]+)\s*\|\s*(\d+)\s*\|\s*([0-9-]+)\s*\|\s*(.+?)\s*\|(?:\s*(.*?)\s*\|)?\s*$/);
    if (m) rows.push({ confidence: Number(m[1]), evidence: Number(m[2]), last_confirmed: m[3], rule: m[4], source: m[5] || '' });
  }
  return { raw, rows, retired };
}

function writeRows(raw, rows, retired = []) {
  const sorted = rows.filter((r) => r.confidence >= DROP_BELOW).sort((a, b) => b.confidence - a.confidence);
  const table = ['| confidence | evidence | last_confirmed | rule | source |', '|---|---|---|---|---|',
    ...sorted.map((r) => `| ${r.confidence.toFixed(2)} | ${r.evidence} | ${r.last_confirmed} | ${cell(r.rule)} | ${cell(r.source)} |`)].join('\n');
  const placeholder = sorted.length ? '' : '\n\n_(none yet — the sous-chef seeds these as it learns the user\'s patterns from real corrections. Starts empty ⇒ zero session-start footprint until a preference earns its place.)_';
  const retiredBlock = retired.length
    ? `\n\n## Retired\n\nA retired rule is never re-added by \`instincts.js sync\`. Retire with \`node ~/.claude/scripts/instincts.js retire "<text>" --reason "<why>"\`; to bring one back, remove its line here.\n\n| retired | rule | reason | source |\n|---|---|---|---|\n${retired.map((r) => `| ${r.date} | ${cell(r.rule)} | ${cell(r.reason)} | ${cell(r.source)} |`).join('\n')}`
    : '';
  // the managed block: from the marker comment to "## See also" (the Active table, then Retired)
  const out = raw.replace(/\r\n/g, '\n').replace(/(<!-- Managed by scripts\/instincts\.js[^>]*>\n)[\s\S]*?(\n## See also)/,
    (_, a, b) => `${a}\n${table}${placeholder}${retiredBlock}\n${b}`);
  fs.writeFileSync(INSTINCTS, out);
}

function loadMediumPrefs() {
  const prefs = [];
  let files = []; try { files = fs.readdirSync(INFERRED_DIR).filter((f) => f.endsWith('.md')); } catch { return prefs; }
  for (const f of files) {
    try {
      const raw = fs.readFileSync(path.join(INFERRED_DIR, f), 'utf8');
      const conf = (raw.match(/^confidence:\s*(\w+)/m) || [])[1];
      const status = (raw.match(/^status:\s*(\w+)/m) || [])[1];
      const pref = (raw.match(/^preference:\s*"?(.+?)"?\s*$/m) || [])[1];
      const ev = Number((raw.match(/^evidence_count:\s*(\d+)/m) || [])[1] || 0);
      if (conf === 'MEDIUM' && pref && status !== 'retired') prefs.push({ rule: pref, evidence: ev, source: `inferred:${f.replace(/\.md$/, '')}` });
    } catch {}
  }
  return prefs;
}

// ── explicit statements ─────────────────────────────────────────────
// { text, place, ref }: `place` is where the user said it (one project, or the vault), `ref` the file.
function loadExplicit() {
  const items = [];
  let projects = []; try { projects = fs.readdirSync(MEMORY_ROOT); } catch {}
  for (const proj of projects) {
    const dir = path.join(MEMORY_ROOT, proj, 'memory');
    let files = []; try { files = fs.readdirSync(dir); } catch { continue; }
    for (const f of files) {
      if (!f.endsWith('.md') || f === 'MEMORY.md') continue;
      let raw; try { raw = fs.readFileSync(path.join(dir, f), 'utf8'); } catch { continue; }
      if (!/^\s*type:\s*feedback\s*$/m.test(raw.slice(0, 800))) continue;
      const desc = (raw.match(/^description:\s*"?(.+?)"?\s*$/m) || [])[1];
      if (desc) items.push({ text: desc.replace(/\\"/g, '"'), place: `project:${proj}`, ref: `memory/${proj.replace(/^C--Users-[^-]+-+/, '')}/${f}` });
    }
  }
  let fb = []; try { fb = fs.readdirSync(FEEDBACK_DIR); } catch {}
  for (const f of fb) {
    if (!f.endsWith('.md') || f.startsWith('_')) continue;
    let raw; try { raw = fs.readFileSync(path.join(FEEDBACK_DIR, f), 'utf8'); } catch { continue; }
    const text = (raw.match(/^summary:\s*"?(.+?)"?\s*$/m) || raw.match(/^title:\s*"?(.+?)"?\s*$/m) || [])[1];
    if (text) items.push({ text, place: 'vault', ref: `personal/feedback/${f}`, preferred: true });
  }
  try {
    for (const m of fs.readFileSync(PREFS_FILE, 'utf8').matchAll(/^## (KNOWLEDGE-\d+):\s*(.+?)\s*$/gm)) items.push({ text: m[2], place: 'vault', ref: `engineering/preferences.md#${m[1]}` });
  } catch {}
  return items;
}

/** Single-linkage clusters of items whose vectors reach `sim`. Pure: the caller supplies the vectors. */
function clusterExplicit(items, vectors, cosine, sim = EXPLICIT_SIM) {
  const parent = items.map((_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (cosine(vectors[i], vectors[j]) >= sim) parent[find(i)] = find(j);
  const groups = new Map();
  items.forEach((it, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(it); });
  return [...groups.values()].filter((g) => g.length >= 2).map((g) => {
    const places = new Set(g.map((x) => x.place)).size;
    // the wording to inject: a vault feedback page (written to be general) before a project memory, then the shortest
    const best = [...g].sort((a, b) => (b.preferred ? 1 : 0) - (a.preferred ? 1 : 0) || a.text.length - b.text.length)[0];
    return { rule: best.text, evidence: g.length, places, refs: g.map((x) => x.ref).sort() };
  }).filter((c) => c.places >= 2).sort((a, b) => b.places - a.places || b.evidence - a.evidence);
}

/** The refs written in a source cell. ponytail: the cell keeps the first three refs of a cluster, so a
 *  reworded cluster that shares only a later ref is matched by its rule text or not at all; store every
 *  ref if clusters ever grow past a handful of places. */
function refsOf(source) {
  return String(source || '').replace(/^explicit:\s*/, '').split(/;\s*/).filter((r) => r && !/^\+\d+ more$/.test(r));
}

function sourceCell(refs) {
  return `explicit: ${refs.slice(0, 3).join('; ')}${refs.length > 3 ? `; +${refs.length - 3} more` : ''}`;
}

/** Merge explicit clusters into the rows. Returns counts. Pure apart from its arguments. */
function mergeExplicit(rows, retired, clusters) {
  let added = 0, confirmed = 0, skipped = 0;
  const retiredKeys = new Set(retired.map((r) => keyOf(r.rule)));
  const retiredRefs = new Set(retired.flatMap((r) => refsOf(r.source)));
  for (const c of clusters) {
    if (CONTRADICTS_CLAUDE_MD.test(c.rule) || retiredKeys.has(keyOf(c.rule)) || c.refs.some((r) => retiredRefs.has(r))) { skipped++; continue; }
    const conf = c.places >= EXPLICIT_INJECT_PLACES ? EXPLICIT_INJECT : EXPLICIT_CANDIDATE;
    const existing = rows.find((r) => keyOf(r.rule) === keyOf(c.rule) || refsOf(r.source).some((ref) => c.refs.includes(ref)));
    if (existing) {
      existing.confidence = Math.max(existing.confidence, conf); existing.evidence = c.evidence; existing.last_confirmed = TODAY; existing.source = sourceCell(c.refs);
      confirmed++;
    } else { rows.push({ confidence: conf, evidence: c.evidence, last_confirmed: TODAY, rule: c.rule, source: sourceCell(c.refs) }); added++; }
  }
  return { added, confirmed, skipped };
}

async function explicitClusters() {
  const items = loadExplicit();
  if (items.length < 2) return { clusters: [], items: items.length };
  const { ollamaEmbed } = require('../hooks/lib/ollama');
  const { cosine } = require('../hooks/lib/vec');
  const vectors = [];
  for (let i = 0; i < items.length; i += 16) {
    const v = await ollamaEmbed({ input: items.slice(i, i + 16).map((x) => x.text), timeoutMs: 60000 });
    if (!v) return { clusters: null, items: items.length }; // embed model down: skip, never guess
    vectors.push(...v);
  }
  return { clusters: clusterExplicit(items, vectors, cosine), items: items.length };
}

function cmdRender() {
  const { rows } = readRows();
  const top = rows.filter((r) => r.confidence >= INJECT_FLOOR).sort((a, b) => b.confidence - a.confidence).slice(0, CAP);
  if (!top.length) return; // empty → zero footprint
  console.log('USER INSTINCTS (learned routes, not orders — top ' + top.length + '):');
  for (const r of top) console.log(`  · ${r.rule}  (${r.confidence.toFixed(2)})`);
}

async function cmdSync() {
  const { raw, rows, retired } = readRows();
  if (!raw) { console.error('instincts.md not found'); process.exit(1); }
  const retiredKeys = new Set(retired.map((r) => keyOf(r.rule)));
  const byRule = new Map(rows.map((r) => [keyOf(r.rule), r]));
  let added = 0, reinforced = 0, rejected = 0;
  for (const p of loadMediumPrefs()) {
    if (CONTRADICTS_CLAUDE_MD.test(p.rule) || retiredKeys.has(keyOf(p.rule))) { rejected++; continue; }
    const existing = byRule.get(keyOf(p.rule));
    if (existing) {
      existing.source = existing.source || p.source;
      // v10.53: reinforce only on NEW evidence. Before, a MEDIUM page reinforced its row on every
      // weekly sync, so the row climbed to 1.00 and the decay below never ran: a wrong inferred
      // rule could not fade. Now a row whose page gained no correction since last time decays.
      if (p.evidence > existing.evidence) { existing.confidence = Math.min(1, existing.confidence + 0.10); existing.evidence = p.evidence; existing.last_confirmed = TODAY; reinforced++; }
    }
    else { const r = { confidence: ADD_AT, evidence: p.evidence, last_confirmed: TODAY, rule: p.rule, source: p.source }; rows.push(r); byRule.set(keyOf(p.rule), r); added++; }
  }
  let explicitLine = 'explicit: skipped (--no-explicit)';
  if (!process.argv.includes('--no-explicit')) {
    const { clusters, items } = await explicitClusters();
    if (clusters === null) explicitLine = `explicit: skipped (embed model down; ${items} statements not clustered)`;
    else { const m = mergeExplicit(rows, retired, clusters); explicitLine = `explicit: ${items} statements, ${clusters.length} stated in 2+ places → +${m.added} new, ${m.confirmed} confirmed, ${m.skipped} skipped(retired/CLAUDE.md)`; }
  }
  // weekly time-decay for rows not confirmed today
  for (const r of rows) if (r.last_confirmed !== TODAY) r.confidence = Number((r.confidence * DECAY).toFixed(3));
  writeRows(raw, rows, retired);
  console.log(`instincts sync: +${added} new, ${reinforced} reinforced, ${rejected} rejected(CLAUDE.md/retired), ${rows.filter((r) => r.confidence >= INJECT_FLOOR).length} injectable(>=${INJECT_FLOOR})`);
  console.log(`  ${explicitLine}`);
}

function cmdList() {
  const { rows, retired } = readRows();
  const sorted = rows.sort((a, b) => b.confidence - a.confidence);
  console.log(`INSTINCTS: ${sorted.filter((r) => r.confidence >= INJECT_FLOOR).length} injected (>= ${INJECT_FLOOR}, cap ${CAP}), ${sorted.filter((r) => r.confidence < INJECT_FLOOR).length} candidate(s), ${retired.length} retired`);
  for (const r of sorted) console.log(`  ${r.confidence >= INJECT_FLOOR ? 'INJECTED ' : 'candidate'} ${r.confidence.toFixed(2)}  evidence ${r.evidence}  ${r.last_confirmed}  ${r.rule}\n            source: ${r.source || '(none recorded: row predates v10.53)'}`);
  for (const r of retired) console.log(`  retired   ${r.date}  ${r.rule}\n            reason: ${r.reason || '(none)'}`);
}

function matching(rows, text) {
  const q = String(text || '').toLowerCase();
  return q ? rows.filter((r) => r.rule.toLowerCase().includes(q)) : [];
}

function cmdWhy(text) {
  const { rows } = readRows();
  const hits = matching(rows, text);
  if (!hits.length) { console.log(`no instinct matches "${text || ''}" — run \`instincts.js list\``); return; }
  for (const r of hits) {
    console.log(`${r.rule}\n  confidence ${r.confidence.toFixed(2)}, evidence ${r.evidence}, last confirmed ${r.last_confirmed}`);
    for (const s of (r.source || '(no source recorded)').replace(/^explicit:\s*/, '').split(/;\s*/)) console.log(`  source: ${s}`);
  }
}

function cmdRetire(text, reason) {
  const { raw, rows, retired } = readRows();
  const hits = matching(rows, text);
  if (hits.length !== 1) { console.error(hits.length ? `"${text}" matches ${hits.length} rows — be more specific:\n${hits.map((r) => `  ${r.rule}`).join('\n')}` : `no instinct matches "${text || ''}"`); process.exit(1); }
  const r = hits[0];
  retired.push({ date: TODAY, rule: r.rule, reason: reason || 'retired by hand', source: r.source });
  writeRows(raw, rows.filter((x) => x !== r), retired);
  const inferred = /^inferred:(.+)$/.exec(r.source || '');
  if (inferred) {
    const page = path.join(INFERRED_DIR, `${inferred[1]}.md`);
    try { const t = fs.readFileSync(page, 'utf8'); if (/^status:\s*\w+/m.test(t)) fs.writeFileSync(page, t.replace(/^status:\s*\w+/m, 'status: retired')); } catch { /* page gone: the Retired row is enough */ }
  }
  console.log(`retired: ${r.rule}`);
}

module.exports = { clusterExplicit, mergeExplicit, readRows, writeRows, loadExplicit, loadMediumPrefs };

if (require.main === module) {
  const cmd = process.argv[2];
  const flag = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; };
  if (cmd === 'render') cmdRender();
  else if (cmd === 'sync') cmdSync().catch((e) => { console.error(`instincts sync failed: ${e.message}`); process.exit(1); });
  else if (cmd === 'list') cmdList();
  else if (cmd === 'why') cmdWhy(process.argv[3]);
  else if (cmd === 'retire') cmdRetire(process.argv[3], flag('--reason'));
  else { console.error('usage: instincts.js render|sync [--no-explicit]|list|why "<text>"|retire "<text>" [--reason "..."]'); process.exit(1); }
}
