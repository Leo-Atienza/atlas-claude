#!/usr/bin/env node
// lib/skills-sh.js — skills.sh lookups for hooks/skill-gap.js (v10.33, 2026-11-06).
//
// Two public sources, nothing else leaves the machine:
//   1. The sitemap (https://www.skills.sh/sitemap.xml → sitemap-skills-N.xml, ~20K skill URLs in
//      popularity order; robots.txt allows and advertises it). buildVocab() turns it into
//      cache/skills-sh-vocab.json: stem → [surface word, skills whose name carries it, best rank, names it leads].
//      This is the privacy gate: a prompt word can only ever be sent to skills.sh when it is already a
//      public skill-name token. Rebuilt weekly in the background (refreshVocabInBackground).
//   2. The search endpoint the official CLI uses (`npx skills find` → GET /api/search?q=), one word per
//      call, cached SEARCH_TTL_MS in cache/skills-sh-search.json. robots.txt disallows /api/ for
//      crawlers; this is the CLI's own interactive use (one cached word per the user prompt, a per-session cap
//      in skill-gap.js), never a crawl.
// Every result name is reduced to a slug (SLUG_RE) before it can reach Claude's context.
//
// CLI: node hooks/lib/skills-sh.js --build-vocab | --search <word> | --status

'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { paths, readJsonSafe, writeJsonSafe } = require('../lib');
const { stem, tokenize, STOPWORDS } = require('./capability-text');

const ORIGIN = 'https://www.skills.sh';
const SEARCH_URL = 'https://skills.sh/api/search';
const VOCAB_FILE = path.join(paths.cache, 'skills-sh-vocab.json');
const SEARCH_CACHE = path.join(paths.cache, 'skills-sh-search.json');
const LOCK_FILE = path.join(paths.cache, 'skills-sh-vocab.lock');
const PLUGINS_DIR = path.join(paths.claude, 'plugins');
const INDEX_FILE = path.join(paths.claude, 'config', 'capability-index.json');

const VOCAB_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
const SEARCH_TTL_MS = 7 * 24 * 3600 * 1000;
const SEARCH_CACHE_MAX = 300;
const LOCK_MS = 3600 * 1000;           // one background rebuild per hour at most
const MIN_VOCAB_SKILLS = 2;            // a token carried by one skill name is noise, not a domain
const FETCH_MS = 20000;                // sitemap files are ~0.9 MB each
const SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/i;
const HEADERS = { 'user-agent': 'atlas-skill-gap/1 (Claude Code hook; same calls as the skills CLI)' };

async function fetchText(url, ms) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

const locs = (xml) => (xml.match(/<loc>([^<]+)<\/loc>/g) || []).map((l) => l.slice(5, -6).trim());

/**
 * What the capability index cannot see: plugin skills and plugin MCP servers (plugins/, installed or
 * merely cached), claude.ai skills synced to disk (skills/synced/), and user-scope MCP servers
 * (~/.claude.json). Names + description stems.
 */
function scanOutsideIndex() {
  const names = new Set();
  const stems = new Set();
  const addServers = (obj) => {
    for (const k of Object.keys((obj && (obj.mcpServers || obj)) || {})) for (const t of tokenize(k)) stems.add(t);
  };
  const walk = (dir, depth) => {
    if (depth > 7) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') walk(p, depth + 1); continue; }
      if (e.name === '.mcp.json') { addServers(readJsonSafe(p, {})); continue; }
      if (e.name !== 'SKILL.md') continue;
      names.add(path.basename(dir).toLowerCase());
      let head = '';
      try { head = fs.readFileSync(p, 'utf8').slice(0, 1500); } catch { /* unreadable: name only */ }
      const m = head.match(/^description:\s*(.+)$/m);
      for (const t of tokenize(`${path.basename(dir)} ${m ? m[1] : ''}`)) stems.add(t);
    }
  };
  walk(PLUGINS_DIR, 0);
  walk(path.join(paths.claude, 'skills', 'synced'), 0);
  addServers(readJsonSafe(path.join(paths.claude, '..', '.claude.json'), {}));
  return { names: [...names].sort(), stems: [...stems].sort() };
}

/** Sitemap → vocab file. Returns the summary written. */
async function buildVocab() {
  const index = await fetchText(`${ORIGIN}/sitemap.xml`, FETCH_MS);
  const skillMaps = locs(index).filter((u) => /sitemap-skills-\d+\.xml$/.test(u));
  if (!skillMaps.length) throw new Error('sitemap index lists no sitemap-skills-N.xml');
  const tokens = {};
  let rank = 0;
  for (const url of skillMaps) {
    for (const loc of locs(await fetchText(url, FETCH_MS))) {
      const parts = loc.replace(/^https?:\/\/[^/]+\//, '').split('/');
      if (parts.length !== 3) continue;
      rank += 1;
      const seen = new Set();
      const raws = parts[2].toLowerCase().split(/[^a-z0-9]+/).filter((raw) => raw.length >= 3 && !/^\d+$/.test(raw) && !STOPWORDS.has(raw));
      raws.forEach((raw, i) => {
        const s = stem(raw);
        if (seen.has(s)) return;
        seen.add(s);
        // [surface word, names carrying it, best rank, names it LEADS] — a topic leads its skill names
        // (`roblox-scripting`), a modifier trails them (`make-it-easy`); skill-gap.js uses the ratio.
        const t = tokens[s] || (tokens[s] = [raw, 0, rank, 0]);
        t[1] += 1;
        if (i === 0) t[3] += 1;
      });
    }
  }
  for (const s of Object.keys(tokens)) if (tokens[s][1] < MIN_VOCAB_SKILLS) delete tokens[s];
  const plugins = scanOutsideIndex();
  const vocab = {
    _description: 'skills.sh skill-name vocabulary for hooks/skill-gap.js — generated by hooks/lib/skills-sh.js --build-vocab; DO NOT HAND-EDIT',
    built_at: new Date().toISOString(),
    sources: skillMaps,
    skills: rank,
    tokens,
    plugin_names: plugins.names,
    plugin_stems: plugins.stems,
  };
  writeJsonSafe(VOCAB_FILE, vocab, 0);
  return { skills: rank, tokens: Object.keys(tokens).length, plugin_skills: plugins.names.length, sources: skillMaps.length };
}

let _vocab = null;
let _vocabMtime = 0;
function loadVocab() {
  try {
    const m = fs.statSync(VOCAB_FILE).mtimeMs;
    if (_vocab && m === _vocabMtime) return _vocab;
    const v = JSON.parse(fs.readFileSync(VOCAB_FILE, 'utf8'));
    _vocab = v && v.tokens && typeof v.tokens === 'object' ? v : null;
    _vocabMtime = m;
  } catch { _vocab = null; }
  return _vocab;
}

function vocabStale(now = Date.now()) {
  try { return now - fs.statSync(VOCAB_FILE).mtimeMs > VOCAB_MAX_AGE_MS; } catch { return true; }
}

/** Detached `--build-vocab` when the vocab is missing or a week old; at most one attempt per hour. */
function refreshVocabInBackground() {
  if (process.env.ATLAS_HOOK_FIXTURE === '1' || !vocabStale()) return false;
  try { if (Date.now() - fs.statSync(LOCK_FILE).mtimeMs < LOCK_MS) return false; } catch { /* no lock yet */ }
  try {
    fs.writeFileSync(LOCK_FILE, new Date().toISOString());
    const child = spawn(process.execPath, [__filename, '--build-vocab'], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    return true;
  } catch { return false; }
}

/** Stems ATLAS already covers: capability names, descriptions and triggers, plus every plugin skill. */
function atlasCoverage(rows, vocab) {
  const covered = new Set((vocab && vocab.plugin_stems) || []);
  const installed = new Set((vocab && vocab.plugin_names) || []);
  for (const r of rows || []) {
    for (const t of tokenize(`${r.name || ''} ${r.when || ''}`)) covered.add(t);
    // Triggers are already canonical stems (re-stemming `releas` would give `relea`); hand-tuned
    // phrase triggers are raw words, so add both the parts as-is and their tokenized form.
    for (const trig of r.triggers || []) {
      for (const part of String(trig).split(' ')) if (part) covered.add(part);
      for (const t of tokenize(trig)) covered.add(t);
    }
    if (r.kind === 'skill' || r.kind === 'archived') installed.add(String(r.name || '').toLowerCase().replace(/^.*:/, ''));
  }
  return { covered, installed };
}

let _rows = null;
let _rowsMtime = 0;
function loadIndexRows() {
  try {
    const m = fs.statSync(INDEX_FILE).mtimeMs;
    if (_rows && m === _rowsMtime) return _rows;
    const idx = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
    _rows = Array.isArray(idx.rows) ? idx.rows : null;
    _rowsMtime = m;
  } catch { _rows = null; }
  return _rows;
}

/** Validated, slug-only results; anything shaped differently is dropped, not cleaned. */
function cleanResults(json) {
  const out = [];
  for (const s of (json && Array.isArray(json.skills) ? json.skills : [])) {
    const name = String(s.name || s.skillId || '');
    const source = String(s.source || '');
    const [owner, repo, extra] = source.split('/');
    if (!SLUG_RE.test(name) || !owner || !repo || extra !== undefined || !SLUG_RE.test(owner) || !SLUG_RE.test(repo)) continue;
    const installs = Number(s.installs);
    out.push({ name, source, installs: Number.isFinite(installs) ? installs : 0 });
  }
  return out;
}

/**
 * One cached search. → { results, cached, ms } ; results null on timeout/HTTP/parse failure.
 * opts.fetchImpl replaces fetch and opts.cacheFile the cache path (tests); opts.noNetwork returns
 * cache hits only.
 */
async function search(word, opts = {}) {
  const key = String(word || '').toLowerCase();
  const now = opts.now || Date.now();
  const cacheFile = opts.cacheFile || SEARCH_CACHE;
  const cache = readJsonSafe(cacheFile, {});
  const hit = cache[key];
  if (hit && now - hit.ts < SEARCH_TTL_MS && Array.isArray(hit.results)) return { results: hit.results, cached: true, ms: 0 };
  if (opts.noNetwork) return { results: null, cached: false, ms: 0 };
  const t0 = Date.now();
  let results = null;
  try {
    const res = await (opts.fetchImpl || fetch)(`${SEARCH_URL}?${new URLSearchParams({ q: key })}`, {
      headers: HEADERS, signal: AbortSignal.timeout(opts.timeoutMs || 1500),
    });
    if (res.ok) results = cleanResults(await res.json());
  } catch { results = null; }
  const ms = Date.now() - t0;
  if (results) {
    cache[key] = { ts: now, results: results.slice(0, 20) };
    const keys = Object.keys(cache);
    if (keys.length > SEARCH_CACHE_MAX) {
      keys.sort((a, b) => (cache[a].ts || 0) - (cache[b].ts || 0));
      for (const k of keys.slice(0, keys.length - SEARCH_CACHE_MAX)) delete cache[k];
    }
    writeJsonSafe(cacheFile, cache, 0);
  }
  return { results, cached: false, ms };
}

module.exports = {
  buildVocab, loadVocab, vocabStale, refreshVocabInBackground, atlasCoverage, loadIndexRows, search, cleanResults,
  VOCAB_FILE, SEARCH_CACHE, SLUG_RE,
};

if (require.main === module) {
  const [flag, ...rest] = process.argv.slice(2);
  (async () => {
    if (flag === '--build-vocab') {
      try {
        console.log(JSON.stringify(await buildVocab()));
        // Released only on success: a failed build (skills.sh unreachable) keeps the lock, so its mtime gives the
        // one-attempt-per-hour backoff instead of a new failing rebuild at every session start (audit 2026-11-06 #34).
        try { fs.unlinkSync(LOCK_FILE); } catch { /* lock already gone */ }
      } catch (e) {
        console.error(`build-vocab failed: ${e.message}`);
        process.exitCode = 1;
      }
    } else if (flag === '--search' && rest.length) {
      const r = await search(rest.join(' '), { timeoutMs: 5000 });
      console.log(JSON.stringify(r, null, 1));
    } else if (flag === '--status') {
      const v = loadVocab();
      console.log(v ? `vocab: ${v.skills} skills, ${Object.keys(v.tokens).length} tokens, ${v.plugin_names.length} plugin skills, built ${v.built_at}${vocabStale() ? ' (STALE)' : ''}` : 'vocab: missing — run --build-vocab');
    } else {
      console.log('usage: node hooks/lib/skills-sh.js --build-vocab | --search <word> | --status');
    }
  })();
}
