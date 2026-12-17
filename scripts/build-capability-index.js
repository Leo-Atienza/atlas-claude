#!/usr/bin/env node
/**
 * build-capability-index.js — one row per ATLAS capability → config/capability-index.json (v10.32).
 *
 * Kinds and their sources:
 *   skill     skills/<dir>/SKILL.md (symlinks followed; `source` names the target)
 *   command   commands/** /*.md   (name = dir:base, invoked as /<name>)
 *   system    systems/registry.json (a domain pack: its SYSTEM.md `skills:` list)
 *   mcp       ~/.claude.json mcpServers (described by config/capability-extras.json `mcp`)
 *   agent     agents/** /*.md with frontmatter `name`
 *   script    config/capability-extras.json `scripts` (hand-listed power scripts)
 *   archived  skills/archived-skills-manifest.json (`detect_keywords` → triggers, invoke = restore hint)
 *
 * Triggers = short utterance fragments (the semantic-router idea: a route is a list of example
 * utterances, decided deterministically). Auto-extracted from each description — content unigrams
 * and adjacent bigrams after the shared stopword list in hooks/lib/capability-text.js — plus
 * frontmatter `keywords` / `trigger` / `triggers` / `argument-hint`, plus the hand-tuned extras.
 * Unigrams that occur in more than IDF_PRUNE_RATIO of all rows are dropped (they discriminate
 * nothing — opencode-triage's IDF down-weighting, taken as a hard cut). Hand-tuned and name
 * triggers are never pruned.
 *
 * `listed` is true for skills and commands: Claude Code already lists those from their frontmatter
 * description (200 chars/entry, capped at 1.5 % of context), so the router nudges them by name only.
 * Exception: a skill with `disable-model-invocation: true` is NOT in Claude's listing and the Skill
 * tool cannot run it, so its row is unlisted and its invoke is the slash command the user types (audit
 * 2026-11-06 F8: the router used to say "teach (skill)", a Skill call that fails).
 *
 * CLI:  node scripts/build-capability-index.js            # write the index, print a kind summary
 *       node scripts/build-capability-index.js --check    # exit 1 when a source is newer than the index
 *       node scripts/build-capability-index.js --explain "<prompt>"   # every row's score for a prompt
 *       node scripts/build-capability-index.js --report [--days 30]   # suggestion → usage conversion
 * Library: { buildIndex, writeIndex, isStale, INDEX_FILE } — hooks/capability-router.js regenerates
 * inline at session start when isStale() (bounded: stats every file and dir the build reads, ~200).
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(os.homedir(), '.claude');
const CLAUDE_JSON = path.join(os.homedir(), '.claude.json');
const INDEX_FILE = path.join(ROOT, 'config', 'capability-index.json');
const EXTRAS_FILE = path.join(ROOT, 'config', 'capability-extras.json');
const REGISTRY_FILE = path.join(ROOT, 'systems', 'registry.json');
const ARCHIVED_MANIFEST = path.join(ROOT, 'skills', 'archived-skills-manifest.json');
const ACTIVE_DIRECTORY = path.join(ROOT, 'skills', 'ACTIVE-DIRECTORY.md');
const USAGE_LOG = path.join(ROOT, 'logs', 'skill-usage.jsonl');
const SUGGEST_LOG = path.join(ROOT, 'logs', 'capability-suggestions.jsonl');

const { parseFrontmatter } = require(path.join(ROOT, 'hooks', 'lib', 'frontmatter.js'));
const { tokenize, bigrams, canonPhrase } = require(path.join(ROOT, 'hooks', 'lib', 'capability-text.js'));

const WHEN_MAX = 120;
const TRIGGER_CAP = 48;
const IDF_PRUNE_RATIO = 0.12;
const USAGE_WINDOW_DAYS = 30;
const SKIP_SKILL_DIRS = new Set(['_archived', '_external', 'synced', 'templates']);

const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; } };
const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };

/** First sentence of a description, ≤ WHEN_MAX chars, quotes and newlines flattened. */
function firstSentence(text) {
  const flat = String(text || '').replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
  const m = /^(.{12,}?[.!?])(\s|$)/.exec(flat);
  let s = (m ? m[1] : flat).trim();
  if (s.length > WHEN_MAX) s = s.slice(0, WHEN_MAX - 1).replace(/\s+\S*$/, '') + '…';
  return s;
}

function walkMd(dir, prefix, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkMd(p, prefix ? `${prefix}:${e.name}` : e.name, out);
    else if (e.name.endsWith('.md')) out.push({ file: p, name: prefix ? `${prefix}:${e.name.slice(0, -3)}` : e.name.slice(0, -3) });
  }
  return out;
}

/** `a, b | c` or a folded YAML list (`- a - b`, how lib/frontmatter.js flattens block lists) → ['a','b','c']. */
function splitList(v) {
  if (Array.isArray(v)) return v.map(String);
  return String(v || '').split(/[,|\n]|(?:^|\s)-\s+/).map((s) => s.trim()).filter(Boolean);
}

/** Auto triggers from free text: content unigrams + adjacent bigrams, deduped, in order. */
function autoTriggers(text) {
  const toks = tokenize(text);
  return [...new Set([...toks, ...bigrams(toks)])];
}

function nameTriggers(name) {
  const parts = String(name || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const out = new Set([parts.join(' ')]);
  for (const p of parts) if (p.length >= 4) out.add(p);
  return [...out].map(canonPhrase).filter(Boolean);
}

// ── usage prior ──────────────────────────────────────────────────────
function usageCounts(days = USAGE_WINDOW_DAYS) {
  const since = Date.now() - days * 86400e3;
  const counts = new Map();
  const text = readText(USAGE_LOG) || '';
  for (const line of text.split('\n')) {
    if (!line) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    const t = Date.parse(r.ts || '');
    if (!t || t < since) continue;
    const key = r.skill ? `skill:${r.skill}` : r.kind === 'slash' && r.name ? `command:${r.name}` : null;
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

// ── SK-id → skills/<dir> ─────────────────────────────────────────────
function skIdMap(skillRows, extras) {
  const map = new Map(Object.entries(extras.sk_map || {}));
  const dirText = readText(ACTIVE_DIRECTORY) || '';
  for (const m of dirText.matchAll(/\|\s*(SK-\d+)\s*\|[^\n]*`skills\/([^/`]+)\/SKILL\.md`/g)) map.set(m[1], m[2]);
  for (const r of skillRows) if (r.sk_id) map.set(r.sk_id, r.dir);
  return map;
}

// ── collectors ───────────────────────────────────────────────────────
function collectSkills() {
  const rows = [];
  const skillsDir = path.join(ROOT, 'skills');
  let entries = [];
  try { entries = fs.readdirSync(skillsDir); } catch { return rows; }
  for (const dir of entries.sort()) {
    if (SKIP_SKILL_DIRS.has(dir)) continue;
    const skillFile = path.join(skillsDir, dir, 'SKILL.md');
    const text = readText(skillFile);
    if (text == null) continue;
    let source = 'local';
    try {
      const real = fs.realpathSync(path.join(skillsDir, dir));
      if (path.resolve(real) !== path.resolve(skillsDir, dir)) source = `symlink:${real.replace(/\\/g, '/')}`;
    } catch { /* keep local */ }
    const { data } = parseFrontmatter(text);
    const name = data.name || dir;
    const description = data.description || '';
    const skm = /sk_id:\s*(SK-\d+)/.exec(data.metadata || '');
    const fmTriggers = [...splitList(data.keywords), ...splitList(data.trigger), ...splitList(data.triggers),
      ...String(data['argument-hint'] || '').replace(/[[\]<>]/g, ' ').split(/[|,\s]+/).filter((w) => w.length >= 4)];
    const userOnly = /^true$/i.test(String(data['disable-model-invocation'] || '').trim());
    rows.push({
      id: `skill:${dir}`, kind: 'skill', name, dir, sk_id: skm ? skm[1] : null,
      when: firstSentence(description) || `Skill ${name}`,
      invoke: userOnly ? `/${name} (the user types it; the Skill tool cannot run it)` : `Skill: ${name}`,
      source, listed: !userOnly,
      _text: description, _fm: fmTriggers,
    });
  }
  return rows;
}

function collectCommands() {
  return walkMd(path.join(ROOT, 'commands'), '', []).map(({ file, name }) => {
    const { data } = parseFrontmatter(readText(file) || '');
    const description = data.description || '';
    const hint = String(data['argument-hint'] || '').replace(/[[\]<>]/g, ' ').split(/[|,\s]+/).filter((w) => w.length >= 4);
    return {
      id: `command:${name}`, kind: 'command', name,
      when: firstSentence(description) || `Slash command /${name}`,
      invoke: `/${name}`, listed: true,
      _text: description, _fm: [...splitList(data.keywords), ...splitList(data.triggers), ...hint],
    };
  });
}

function collectAgents() {
  const rows = [];
  for (const { file } of walkMd(path.join(ROOT, 'agents'), '', [])) {
    const { found, data } = parseFrontmatter(readText(file) || '');
    if (!found || !data.name) continue;
    rows.push({
      id: `agent:${data.name}`, kind: 'agent', name: data.name,
      when: firstSentence(data.description) || `Agent ${data.name}`,
      invoke: `Agent: subagent_type=${data.name}`, listed: false,
      _text: data.description || '', _fm: [],
    });
  }
  return rows;
}

function collectSystems(registry) {
  return Object.entries((registry && registry.systems) || {}).map(([id, s]) => ({
    id: `system:${id}`, kind: 'system', name: s.name, system_id: id,
    when: firstSentence(s.when_to_use) || `Capability System ${s.name}`,
    invoke: `/system:activate ${s.name}`, domain: s.domain || 'general', listed: false,
    status: s.status, priority: s.priority || 0,
    _text: s.when_to_use || '', _fm: [s.name, s.domain || ''],
  }));
}

function collectMcp(extras) {
  const cfg = readJson(CLAUDE_JSON, {});
  const servers = Object.keys((cfg && cfg.mcpServers) || {});
  return servers.sort().map((name) => {
    const x = (extras.mcp || {})[name] || {};
    return {
      id: `mcp:${name}`, kind: 'mcp', name,
      when: firstSentence(x.when) || `MCP server ${name}`,
      invoke: x.invoke || `mcp__${name}__*`, listed: false,
      _text: x.when || '', _fm: x.triggers || [], _hand: true,
    };
  });
}

function collectScripts(extras) {
  return (extras.scripts || []).map((s) => ({
    id: s.id, kind: 'script', name: s.name,
    when: firstSentence(s.when), invoke: s.invoke, domain: s.domain || 'general', listed: false,
    _text: s.when || '', _fm: s.triggers || [], _hand: true,
  }));
}

function collectArchived() {
  const m = readJson(ARCHIVED_MANIFEST, {});
  return Object.entries((m && m.skills) || {}).map(([key, a]) => ({
    id: `archived:${key}`, kind: 'archived', name: a.name || key,
    // `location` = a read-target inside a live bundle (manifest schema 2026-11-06), not an archive.
    when: a.location
      ? `Bundled skill ${a.name || key} (${a.category || 'misc'}) — read its SKILL.md, nothing to restore`
      : `Archived skill ${a.name || key} (${a.category || 'misc'}) — restore before use`,
    invoke: a.restore_hint || `restore from skills/_archived/ (manifest key ${key})`, listed: false,
    _text: '', _fm: (a.detect_keywords || []).map(String), _hand: true,
  }));
}

// ── domain mapping from systems' skills lists ────────────────────────
function assignDomains(rows, extras) {
  let systems = [];
  try { systems = require(path.join(ROOT, 'scripts', 'lib', 'system-manifest.js')).loadSystems().systems; } catch { /* no domains */ }
  systems.sort((a, b) => (b.fm.priority || 0) - (a.fm.priority || 0));
  const skills = rows.filter((r) => r.kind === 'skill');
  const skMap = skIdMap(skills, extras);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const setDomain = (id, domain) => { const r = byId.get(id); if (r && !r.domain) r.domain = domain; };
  for (const s of systems) {
    const domain = s.fm.domain || 'general';
    for (const ref of s.fm.skills || []) {
      const key = String(ref).trim();
      const dir = /^SK-\d+$/.test(key) ? skMap.get(key) : key;
      if (dir) setDomain(`skill:${dir}`, domain);
    }
    for (const c of s.fm.commands || []) setDomain(`command:${String(c).trim()}`, domain);
    for (const a of s.fm.agents || []) setDomain(`agent:${String(a).trim()}`, domain);
    for (const m of s.fm.preferred_mcp || []) setDomain(`mcp:${String(m).trim()}`, domain);
  }
  for (const r of rows) if (!r.domain) r.domain = 'general';
}

// ── triggers ─────────────────────────────────────────────────────────
function assignTriggers(rows, extras) {
  const overrides = extras.overrides || {};
  for (const r of rows) {
    const handRaw = [...(r._fm || []), ...((overrides[r.id] || {}).triggers || [])].map((t) => String(t).toLowerCase().trim());
    // v10.32.1: a hand-tuned multi-word phrase ("what did i decide") is kept verbatim as well as
    // stemmed — the router matches phrases as raw substrings, since the tokenizer drops stopwords.
    const hand = [...handRaw.map(canonPhrase), ...handRaw.filter((t) => t.includes(' '))].filter(Boolean);
    const named = nameTriggers(r.name);
    r._protected = new Set([...hand, ...named]);
    r._auto = autoTriggers(r._text);
    const ow = overrides[r.id] || {};
    if (ow.when) r.when = firstSentence(ow.when);
    if (ow.invoke) r.invoke = ow.invoke;
  }
  // IDF prune: unigram auto-triggers present in > IDF_PRUNE_RATIO of rows carry no signal.
  const df = new Map();
  for (const r of rows) for (const t of new Set(r._auto)) if (!t.includes(' ')) df.set(t, (df.get(t) || 0) + 1);
  const limit = Math.max(3, Math.floor(rows.length * IDF_PRUNE_RATIO));
  for (const r of rows) {
    const kept = r._auto.filter((t) => t.includes(' ') || (df.get(t) || 0) <= limit);
    const ordered = [...r._protected, ...kept.filter((t) => !t.includes(' ')), ...kept.filter((t) => t.includes(' '))];
    r.triggers = [...new Set(ordered)].slice(0, TRIGGER_CAP);
  }
  // A pack whose long descriptions stem into generic words (the 24 AWS skills: find / sav / plan /
  // request / api) was suggested on prompts that never name its subject (audit 2026-11-13 #10).
  // extras.requires = [{ ids: <regex over row ids>, any: [substrings] }]: such a row is only
  // scored when the prompt contains one of the substrings.
  for (const rule of extras.requires || []) {
    const re = new RegExp(rule.ids);
    for (const r of rows) if (re.test(r.id)) r.requires = rule.any;
  }
}

// ── build ────────────────────────────────────────────────────────────
function buildIndex() {
  const extras = readJson(EXTRAS_FILE, {});
  const registry = readJson(REGISTRY_FILE, { systems: {} });
  const rows = [
    ...collectSkills(), ...collectCommands(), ...collectSystems(registry), ...collectMcp(extras),
    ...collectAgents(), ...collectScripts(extras), ...collectArchived(),
  ];
  assignDomains(rows, extras);
  assignTriggers(rows, extras);
  const uses = usageCounts();
  const out = rows.map((r) => ({
    id: r.id, kind: r.kind, name: r.name, when: r.when, invoke: r.invoke, domain: r.domain,
    triggers: r.triggers, uses_30d: uses.get(r.id) || 0, listed: !!r.listed,
    ...(r.source ? { source: r.source } : {}),
    ...(r.requires ? { requires: r.requires } : {}),
    ...(r.system_id ? { system_id: r.system_id, status: r.status, priority: r.priority } : {}),
  }));
  out.sort((a, b) => a.id.localeCompare(b.id));
  const kinds = {};
  for (const r of out) kinds[r.kind] = (kinds[r.kind] || 0) + 1;
  return {
    _description: 'DO NOT HAND-EDIT. Generated by scripts/build-capability-index.js from skills/*/SKILL.md, commands/, agents/, systems/registry.json, ~/.claude.json mcpServers, skills/archived-skills-manifest.json and the hand-tuned config/capability-extras.json. Consumers: hooks/capability-router.js (prompt line + session-start domain pack). Regenerated inline at session start when any source is newer.',
    _generated: new Date().toISOString(),
    _kinds: kinds,
    _mcp_servers: out.filter((r) => r.kind === 'mcp').map((r) => r.name).sort(),
    rows: out,
  };
}

function writeIndex(index) {
  const idx = index || buildIndex();
  fs.mkdirSync(path.dirname(INDEX_FILE), { recursive: true });
  const tmp = `${INDEX_FILE}.tmp.${process.pid}`;
  // One row per line: diffable, and a third smaller than pretty-printed JSON (loaded on every prompt).
  const head = { _description: idx._description, _generated: idx._generated, _kinds: idx._kinds, _mcp_servers: idx._mcp_servers };
  const text = `${JSON.stringify(head, null, 1).replace(/\n}$/, ',\n "rows": [\n')}${idx.rows.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n ]\n}\n`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, INDEX_FILE);
  return idx;
}

/**
 * Bounded staleness check (the system-detect registry pattern): the index is stale when it is
 * missing or any source is newer. "Source" = everything buildIndex() reads: every
 * skills/<dir>/SKILL.md (symlinks resolve) and the skills/ dir itself (a skill moved out), the
 * config files, ACTIVE-DIRECTORY.md (SK-id map), systems/<dir>/SYSTEM.md (domains), every .md and dir
 * under commands/ and agents/ (a dir mtime catches an added or removed file), and the code that
 * shapes rows: this builder, the stemmer, the frontmatter reader and the systems loader. ~200
 * stats. `--check` runs this same function. (Audit 2026-11-06 F5: commands/, agents/, SYSTEM.md,
 * ACTIVE-DIRECTORY and the stemmer were unchecked, and the comment claimed `--check` covered them.)
 */
function isStale() {
  let idxM;
  try { idxM = fs.statSync(INDEX_FILE).mtimeMs; } catch { return true; }
  const newer = (p) => { try { return fs.statSync(p).mtimeMs > idxM; } catch { return false; } };
  const fixed = [EXTRAS_FILE, REGISTRY_FILE, ARCHIVED_MANIFEST, ACTIVE_DIRECTORY, __filename,
    path.join(ROOT, 'hooks', 'lib', 'capability-text.js'), path.join(ROOT, 'hooks', 'lib', 'frontmatter.js'),
    path.join(ROOT, 'scripts', 'lib', 'system-manifest.js'), path.join(ROOT, 'skills')];
  for (const f of fixed) if (newer(f)) return true;
  const treeNewer = (dir) => {
    if (newer(dir)) return true;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
    return ents.some((e) => (e.isDirectory() ? treeNewer(path.join(dir, e.name)) : e.name.endsWith('.md') && newer(path.join(dir, e.name))));
  };
  if (treeNewer(path.join(ROOT, 'commands')) || treeNewer(path.join(ROOT, 'agents'))) return true;
  let systems = [];
  try { systems = fs.readdirSync(path.join(ROOT, 'systems')); } catch { /* no systems */ }
  for (const s of systems) if (newer(path.join(ROOT, 'systems', s, 'SYSTEM.md'))) return true;
  // ~/.claude.json is rewritten by Claude Code constantly (history, counters) — its mtime says nothing about
  // the server set, so compare the mcpServers names recorded at build time instead (126 KB parse, ~1 ms).
  try {
    const cur = Object.keys((readJson(CLAUDE_JSON, {}) || {}).mcpServers || {}).sort().join(',');
    const was = (readJson(INDEX_FILE, {})._mcp_servers || []).join(',');
    if (cur !== was) return true;
  } catch { /* unreadable → not stale on this account */ }
  let dirs = [];
  try { dirs = fs.readdirSync(path.join(ROOT, 'skills')); } catch { return false; }
  for (const d of dirs) if (!SKIP_SKILL_DIRS.has(d) && newer(path.join(ROOT, 'skills', d, 'SKILL.md'))) return true;
  return false;
}

// ── conversion report ────────────────────────────────────────────────
function report(days) {
  const since = Date.now() - days * 86400e3;
  const parse = (file) => (readText(file) || '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((r) => r && Date.parse(r.ts || '') >= since);
  const suggestions = parse(SUGGEST_LOG);
  const usage = parse(USAGE_LOG).map((r) => ({
    ts: Date.parse(r.ts), session_id: r.session_id || null,
    id: r.skill ? `skill:${r.skill}` : r.kind === 'slash' && r.name ? `command:${r.name}` : null,
  })).filter((u) => u.id);
  const WINDOW_MS = 10 * 60e3;
  const stats = new Map();
  const get = (id) => { if (!stats.has(id)) stats.set(id, { suggested: 0, used_after: 0, used_unprompted: 0 }); return stats.get(id); };
  const claimed = new Set();
  for (const s of suggestions) {
    const t0 = Date.parse(s.ts);
    for (const id of s.suggested || []) {
      const st = get(id);
      st.suggested++;
      const hit = usage.findIndex((u, i) => !claimed.has(i) && u.id === id && u.session_id === s.session_id && u.ts >= t0 && u.ts - t0 <= WINDOW_MS);
      if (hit >= 0) { st.used_after++; claimed.add(hit); }
    }
  }
  usage.forEach((u, i) => { if (!claimed.has(i)) get(u.id).used_unprompted++; });
  const rows = [...stats.entries()].map(([id, s]) => ({ id, ...s, never_used: s.suggested > 0 && s.used_after + s.used_unprompted === 0 }))
    .sort((a, b) => b.suggested - a.suggested || b.used_after - a.used_after || a.id.localeCompare(b.id));
  const lines = [
    `Capability conversion — last ${days} d · ${suggestions.length} suggestion rows · ${usage.length} usage rows · "used after" = same session, within ${WINDOW_MS / 60e3} min of the suggestion`,
    'capability | suggested | used-after-suggestion | used-unprompted | never-used',
    '--- | --- | --- | --- | ---',
    ...rows.map((r) => `${r.id} | ${r.suggested} | ${r.used_after} | ${r.used_unprompted} | ${r.never_used ? 'yes' : ''}`),
  ];
  if (!rows.length) lines.push('(no rows — nothing suggested or used in the window)');
  return lines.join('\n');
}

module.exports = { buildIndex, writeIndex, isStale, report, INDEX_FILE, EXTRAS_FILE, SUGGEST_LOG, USAGE_LOG };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const flag = (f) => argv.includes(f);
  const val = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] != null ? argv[i + 1] : d; };
  try {
    if (flag('--report')) {
      process.stdout.write(report(Number(val('--days', 30)) || 30) + '\n');
    } else if (flag('--explain')) {
      const prompt = val('--explain', '');
      const { explain } = require(path.join(ROOT, 'hooks', 'capability-router.js'));
      process.stdout.write(explain(prompt) + '\n');
    } else if (flag('--check')) {
      const stale = isStale();
      process.stdout.write(stale ? 'STALE: a source is newer than config/capability-index.json\n' : 'fresh\n');
      process.exit(stale ? 1 : 0);
    } else {
      const idx = writeIndex();
      const size = fs.statSync(INDEX_FILE).size;
      process.stdout.write(`wrote ${path.relative(ROOT, INDEX_FILE)} — ${idx.rows.length} rows (${Object.entries(idx._kinds).map(([k, n]) => `${k} ${n}`).join(', ')}), ${(size / 1024).toFixed(1)} KB\n`);
      // Hand-tuning that matches no row is dead (audit 2026-11-06 F13: sk_map SK-116/117 → fullstack-dev).
      const ids = new Set(idx.rows.map((r) => r.id));
      const extras = readJson(EXTRAS_FILE, {});
      const dead = [
        ...Object.keys(extras.overrides || {}).filter((id) => !ids.has(id)).map((id) => `overrides ${id}`),
        ...Object.keys(extras.mcp || {}).filter((n) => !ids.has(`mcp:${n}`)).map((n) => `mcp ${n}`),
        ...Object.entries(extras.sk_map || {}).filter(([, dir]) => !ids.has(`skill:${dir}`)).map(([sk, dir]) => `sk_map ${sk} → ${dir}`),
      ];
      if (dead.length) process.stderr.write(`warning: ${dead.length} capability-extras key(s) match no index row: ${dead.join(', ')}\n`);
    }
  } catch (err) {
    process.stderr.write(`build-capability-index: ${err.message}\n`);
    process.exit(1);
  }
}
