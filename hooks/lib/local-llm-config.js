// lib/local-llm-config.js — the one loader for the local-LLM pipeline's config.
//
// Global defaults live in ~/.claude/config/local-llm.default.json (num_ctx,
// keep_alive, model roles, warm list, digest command/glob lists). A project may
// drop an optional .claude/local-llm.json in its root to override any top-level
// key (shallow merge; `digest` merges one level deeper so a project can add
// commands without restating the globals; arrays replace). Projects without the
// file get the defaults unchanged — that is what makes the pipeline apply to
// every project, current or future, with nothing to set up (ATLAS v10.16 item 13).
//
// Also exports the digest-command matcher used by context-guard (advisory) and
// crun (the wrapper), so the two can never disagree on what "chatty" means.
//
// Fail-open: an unreadable or malformed file yields the built-in FALLBACK below
// (the same values as the shipped default file) and never throws.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_FILE = path.join(os.homedir(), '.claude', 'config', 'local-llm.default.json');
const PROJECT_REL = path.join('.claude', 'local-llm.json');

const FALLBACK = {
  num_ctx: 16384,
  max_num_ctx: 32768,
  keep_alive: '60m',
  models: { classifier: 'qwen3.5:2b', worker: 'qwen2.5:7b', long_doc: 'qwen3.5:4b', coder: 'qwen2.5-coder:7b', vision: 'qwen3.5:4b', embed: 'embeddinggemma:300m' }, // long_doc = config/local-llm.default.json since 10.31 F30 (audit 2026-11-06 F15)
  warm: ['qwen2.5:7b'],
  files_max_bytes: 204800,
  digest: { min_lines: 40, min_bytes: 6144, commands: [], globs: [] },
};

const { readJson } = require('./jsonl'); // v10.31 F25: shared reader (null when unreadable)

// Walk up from cwd looking for .claude/local-llm.json (a project root may be
// a parent of the session cwd). Bounded to 8 levels.
function findProjectFile(cwd) {
  let dir = path.resolve(cwd || process.cwd());
  for (let i = 0; i < 8; i++) {
    const candidate = path.join(dir, PROJECT_REL);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function merge(base, over) {
  if (!over || typeof over !== 'object') return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (k.startsWith('_')) continue;
    if (k === 'digest' || k === 'models') out[k] = { ...(base[k] || {}), ...(v && typeof v === 'object' ? v : {}) };
    else out[k] = v;
  }
  return out;
}

let _cache = null;
/**
 * @param {string} [cwd]  project directory to look for .claude/local-llm.json in
 * @returns {object} merged config; `.source` names the files that contributed
 */
function loadLocalLlmConfig(cwd) {
  const key = path.resolve(cwd || process.cwd());
  if (_cache && _cache.key === key) return _cache.cfg;
  const globalCfg = readJson(DEFAULT_FILE);
  let cfg = merge(FALLBACK, globalCfg);
  const sources = [globalCfg ? DEFAULT_FILE : '(built-in fallback)'];
  const projectFile = findProjectFile(key);
  if (projectFile) {
    const projectCfg = readJson(projectFile);
    if (projectCfg) { cfg = merge(cfg, projectCfg); sources.push(projectFile); }
  }
  cfg.source = sources;
  _cache = { key, cfg };
  return cfg;
}

// Does this shell command start with (or contain, as a pipeline stage) one of
// the configured chatty commands? Matched against each `;`/`&&`/`|`-separated
// segment's leading words so `cd x && npm test` and `npm test 2>&1` both hit.
function matchDigestCommand(command, cfg) {
  if (!command || typeof command !== 'string') return null;
  const list = ((cfg || loadLocalLlmConfig()).digest || {}).commands || [];
  if (!list.length) return null;
  const segments = command.split(/\s*(?:&&|\|\||;|\|)\s*/);
  for (const seg of segments) {
    const s = seg.trim().replace(/^(?:cd\s+\S+\s*)?/, '').replace(/^(?:crun|time|timeout\s+\S+|env\s+\S+=\S+)\s+/, '');
    for (const c of list) {
      if (s === c || s.startsWith(c + ' ')) return c;
    }
  }
  return null;
}

module.exports = { loadLocalLlmConfig, matchDigestCommand, DEFAULT_FILE, PROJECT_REL, FALLBACK };
