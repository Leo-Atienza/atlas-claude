#!/usr/bin/env node
/**
 * ATLAS skill/command usage logger (v7.0 Wave B; extended v10 U1-2).
 *
 * Two registrations, one ledger (logs/skill-usage.jsonl):
 *   - PreToolUse matching `Skill`   → {ts, skill, cwd, session_id}
 *     (direct settings.json wiring — this file's standalone entry)
 *   - UserPromptSubmit              → {ts, kind:"slash", name, cwd, session_id}
 *     when the prompt starts with /<known-command> (known = commands/**\/*.md
 *     basenames; subdirs join with ':' — commands/<dir>/<name>.md → dir:name).
 *     Since v10.14 this channel runs in-process inside prompt-router.js.
 *
 * The slash channel closes the v10 capture gap: slash-expansions never hit the
 * Skill tool, so zero-telemetry looked like zero-use (drift-thresholds note
 * 2026-05-28). Consumed by scripts/usage-report.js + observability.js.
 *
 * Fail-open: any error exits 0 without blocking.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { paths, appendLine, notePayload } = require('./lib');

const CLAUDE_DIR = path.resolve(__dirname, '..');
const LOG_PATH = path.join(paths.logs, 'skill-usage.jsonl');
const COMMANDS_DIR = path.join(CLAUDE_DIR, 'commands');

function knownCommands() {
  const names = new Set();
  const walk = (dir, prefix) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      if (e.isDirectory()) walk(path.join(dir, e.name), prefix ? `${prefix}:${e.name}` : e.name);
      else if (e.name.endsWith('.md')) {
        const base = e.name.slice(0, -3);
        names.add(prefix ? `${prefix}:${base}` : base);
      }
    }
  };
  walk(COMMANDS_DIR, '');
  return names;
}

function append(record) {
  appendLine(LOG_PATH, JSON.stringify(record));
}

/** prompt-router contract: telemetry only — never contributes context. */
function run(payload) {
  try {
    // Channel 1: explicit Skill-tool invocation (PreToolUse).
    if (payload.tool_name === 'Skill') {
      append({
        ts: new Date().toISOString(),
        skill: (payload.tool_input && payload.tool_input.skill) || 'unknown',
        cwd: payload.cwd || process.cwd(),
        session_id: payload.session_id || null,
      });
      return null;
    }

    // Channel 2: slash-command prompt (UserPromptSubmit).
    const prompt = typeof payload.prompt === 'string' ? payload.prompt : '';
    const m = prompt.match(/^\/([A-Za-z0-9][\w:-]*)/);
    if (!m) return null;
    if (!knownCommands().has(m[1])) return null; // unknown slash → not ours to log
    append({
      ts: new Date().toISOString(),
      kind: 'slash',
      name: m[1],
      cwd: payload.cwd || process.cwd(),
      session_id: payload.session_id || null,
    });
  } catch { /* fail-open */ }
  return null;
}

module.exports = { run };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', chunk => { raw += chunk; });
  process.stdin.on('end', () => {
    let payload = {};
    try { payload = raw ? JSON.parse(raw) : {}; } catch { return; }
    notePayload(payload);
    run(payload);
  });
  process.stdin.on('error', () => { /* fail-open */ });
}
