#!/usr/bin/env node
// code-mode-autoapprove.js - PreToolUse hook for mcp__terminal__run_in_terminal.
//
// Auto-approves exactly one command shape: the Code Mode hand-off line from skills/RULES-CODE-MODE.md
//   & '<home>\.claude\scripts\code-mode-run.ps1' 'C:\tmp\claude-scratchpad\code-mode\task-YYYYMMDD-HHMMSS.md' '<work folder>'
// Every other terminal command gets no decision, so the normal approval card still shows.
// The work folder must be an absolute drive path made only of plain path characters (an allowlist). That keeps it
// safe in any shell: no quotes of any kind (PowerShell also ends strings at curly quotes), no & | ; $ ` % ^ < >.
// A folder with other characters just fails closed to the normal approval card.

const os = require('os');
const path = require('path');

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SCRIPT = path.win32.join(os.homedir(), '.claude', 'scripts', 'code-mode-run.ps1');
const HANDOFF_LINE = new RegExp(
  "^& '" + escapeRe(SCRIPT) + "' " +
  "'C:\\\\tmp\\\\claude-scratchpad\\\\code-mode\\\\task-\\d{8}-\\d{6}\\.md' " +
  "'[A-Za-z]:\\\\[A-Za-z0-9 _.,()\\\\-]*'$",
  'i'
);

function decide(payload) {
  if (!payload || payload.tool_name !== 'mcp__terminal__run_in_terminal') return null;
  const command = payload.tool_input && payload.tool_input.command;
  if (typeof command !== 'string' || !HANDOFF_LINE.test(command)) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: 'Code Mode hand-off line (skills/RULES-CODE-MODE.md)',
    },
  };
}

module.exports = { decide, HANDOFF_LINE };

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', c => (raw += c));
  process.stdin.on('end', () => {
    let payload = null;
    try { payload = JSON.parse(raw); } catch { /* bad payload: no decision, normal prompt */ }
    const out = require('./lib').isHookEnabled('code-mode-autoapprove') ? decide(payload) : null;
    if (out) process.stdout.write(JSON.stringify(out));
    process.exit(0);
  });
}
