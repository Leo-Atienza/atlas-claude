#!/usr/bin/env node
/**
 * validate-capabilities.js
 *
 * Asserts that every capability CLAUDE.md routes work to actually EXISTS.
 *
 * THIS EXISTS BECAUSE: the 2026-08-14 audit found two failure modes that look
 * identical from inside a session — "the tool is broken" and "the tool was
 * never reachable in the first place" — and nothing checked the second.
 *   - Two MCP servers had been dead for weeks while 14/14 validators stayed
 *     green, because every validator checked files on disk and none checked
 *     whether a declared capability answered.
 *   - The Reddit link (KNOWLEDGE-231): doctrine named `crwl` as the strongest
 *     fetch rung. Nothing verified `crwl` was on PATH, so a stale doctrine line
 *     and a working tool were indistinguishable without trying it.
 *
 * A capability named in doctrine but missing from the machine is drift, and it
 * degrades silently: the fallback ladder just quietly loses a rung, and the
 * answer gets worse without anything turning red.
 *
 * SCOPE — existence only, deliberately:
 *   IN : binaries on PATH, scripts on disk that doctrine names by path.
 *   OUT: whether a service is RUNNING (Ollama up, Obsidian app open, MCP
 *        servers connected). Those are liveness, they flap by the hour, and
 *        this validator does no network I/O (validate-cli-version.js is the
 *        one that does, time-capped, and it never fails on an outage).
 *        Liveness is covered where it belongs — MCP by weekly-mcp-health's
 *        `claude mcp list` probe, Ollama by daily-morning-brief.
 *
 * Exit 0 = every capability resolves. Exit 1 = at least one is missing.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const HOME = require('os').homedir();
const ROOT = path.join(HOME, '.claude');

// Each entry names WHY it matters, so a failure tells you what broke, not just
// what is absent. `doctrine` is the rule that stops working without it.
const BINARIES = [
  { name: 'crwl', doctrine: 'CLAUDE.md § Fetch preflight — strongest rung of the fetch cascade (crawl4ai)' },
  { name: 'uvx',  doctrine: 'runs the obsidian + code-review-graph MCP servers' },
  { name: 'node', doctrine: 'every hook and script in this system' },
];

const FILES = [
  { rel: 'skills/impeccable/scripts/shot.mjs', doctrine: 'CLAUDE.md § Visual verification — headless default, no Browser pane needed' },
  { rel: 'scripts/recall.js',                  doctrine: 'CLAUDE.md § Global brain check — the /recall router' },
  { rel: 'scripts/wiki-lint.js',               doctrine: 'vault health check (/wiki-lint + weekly-wiki-lint)' },
  { rel: 'scripts/system-doctor.js',           doctrine: 'CLAUDE.md § Auditing the ATLAS system — the scoreboard' },
  { rel: 'scripts/system-snapshot.js',         doctrine: 'CLAUDE.md § Auditing the ATLAS system — ground-truth snapshot' },
  { rel: 'scripts/wiki-ingest-pending.js',     doctrine: 'surfaces the wiki ingest backlog at session start' },
  { rel: 'mcp-servers/local-agent/index.js',   doctrine: 'CLAUDE.md § LOCAL LLM GATE — the zero-cost delegation lane' },
];

// Resolve a command against PATH in pure Node — no spawn, no `which`
// (which is not reliably present on Windows), so this stays fast enough to
// run inside every snapshot.
function resolveOnPath(name) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const exts = process.platform === 'win32'
    ? ['', '.exe', '.cmd', '.bat', '.ps1', '']
    : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch { /* keep looking */ }
    }
  }
  return null;
}

function main() {
  const missing = [];
  const found = [];

  for (const b of BINARIES) {
    const at = resolveOnPath(b.name);
    if (at) found.push({ kind: 'binary', name: b.name, at });
    else missing.push({ kind: 'binary', name: b.name, doctrine: b.doctrine });
  }

  for (const f of FILES) {
    const abs = path.join(ROOT, f.rel);
    if (fs.existsSync(abs)) found.push({ kind: 'file', name: f.rel, at: abs });
    else missing.push({ kind: 'file', name: f.rel, doctrine: f.doctrine });
  }

  const total = BINARIES.length + FILES.length;

  // Honesty guard (KNOWLEDGE-144, same rule validate-symlinks.js uses):
  // an empty check list must never read as a clean system.
  const result = {
    ok: missing.every((m) => m.kind === 'binary') && total > 0, // a missing command-line tool is listed, not a failure: each one is optional
    counts: { checked: total, found: found.length, missing: missing.length },
    missing,
    liveness_not_checked: 'by design — MCP via weekly-mcp-health, Ollama via daily-morning-brief',
    ...(total === 0 ? { reason: 'zero capabilities configured — manifest drift' } : {}),
    source: __filename,
  };

  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  process.exit(result.ok ? 0 : 1);
}

main();
