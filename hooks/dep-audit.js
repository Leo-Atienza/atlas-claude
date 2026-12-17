#!/usr/bin/env node
/**
 * dep-audit.js — PostToolUse (v10.22, harvest finding 40). After a dependency
 * change (Write/Edit of package.json or a lockfile, or a Bash npm/pnpm/yarn/bun
 * install, add or update), runs `npm audit` (or `pnpm audit` beside a pnpm lockfile) in
 * that project and tells Claude on the next turn, only when it finds HIGH or CRITICAL
 * advisories. Idea from claude-howto's 06-hooks/dependency-check.sh (luongnv89/
 * claude-howto, MIT); re-implemented in Node. Silent with no lockfile, no network, or
 * nothing high.
 *
 * v10.31 (audit F17): runs inside post-tool-router.js, which has a short timeout, so the
 * audit itself is DETACHED: run(data) spawns `node dep-audit.js --audit <dir> <session>`
 * and returns; that child writes cache/dep-audit-<session>.json; the next router run in
 * the same session injects the result and consumes the file. Standalone CLI (stdin
 * payload) still audits synchronously as before.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync, spawn } = require('child_process');
const { readStdin, isHookEnabled, paths, readJsonSafe, writeJsonSafe } = require('./lib');

const MANIFEST = /(^|[\\/])(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/;
const INSTALL = /(^|[\s;&|(])(npm|pnpm|yarn|bun)\s+(i|install|add|update|up|upgrade)\b/;

function projectDir(data) {
  const input = data.tool_input || {};
  if (data.tool_name === 'Bash') return INSTALL.test(String(input.command || '')) ? (data.cwd || process.cwd()) : null;
  const file = String(input.file_path || '');
  return MANIFEST.test(file) ? path.dirname(file) : null;
}

/** Run the audit in `dir`; returns the advisory text or null (nothing high / offline / no lockfile). */
function audit(dir) {
  const pnpm = fs.existsSync(path.join(dir, 'pnpm-lock.yaml'));
  if (!pnpm && !fs.existsSync(path.join(dir, 'package-lock.json'))) return null; // npm audit needs a lockfile
  const tool = pnpm ? 'pnpm' : 'npm';
  const r = spawnSync(`${tool} audit --json`, { cwd: dir, shell: true, encoding: 'utf8', timeout: 60000, windowsHide: true });
  let v;
  try { v = JSON.parse(r.stdout).metadata.vulnerabilities; } catch { return null; } // offline or no JSON
  const critical = v.critical || 0, high = v.high || 0;
  if (!critical && !high) return null;
  return `DEPENDENCY AUDIT (${tool} audit in ${dir}): ${critical} critical, ${high} high. Run \`${tool} audit\` there for the advisories; fix them or name them before shipping.`;
}

const resultFile = (sid) => path.join(paths.cache, `dep-audit-${String(sid || 'nosession').replace(/[^A-Za-z0-9_-]/g, '')}.json`);

/** post-tool-router contract: null | { context } — never blocks on the audit itself. */
function run(data) {
  const sid = data.session_id || '';
  let context = null;
  const pending = readJsonSafe(resultFile(sid), null);
  if (pending && pending.text) {
    context = pending.text;
    try { fs.unlinkSync(resultFile(sid)); } catch (_) { /* consumed */ }
  }
  const dir = projectDir(data);
  if (dir && (fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) || fs.existsSync(path.join(dir, 'package-lock.json')))) {
    try {
      spawn(process.execPath, [__filename, '--audit', dir, sid], { detached: true, stdio: 'ignore' }).unref();
    } catch (_) { /* fail-open */ }
  }
  return context ? { context } : null;
}

module.exports = { run, audit, projectDir };

if (require.main === module) {
  if (process.argv[2] === '--audit') {
    // Detached worker: audit, leave the result for the next router run.
    const text = audit(process.argv[3]);
    if (text) writeJsonSafe(resultFile(process.argv[4]), { ts: new Date().toISOString(), text });
  } else {
    if (!isHookEnabled('dep-audit')) process.exit(0);
    readStdin((data) => {
      const dir = projectDir(data || {});
      if (!dir) return;
      const text = audit(dir);
      if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } }));
    });
  }
}
