#!/usr/bin/env node
// PreToolUse hook — injects a build/test reminder before git commit commands.
//
// Detects `git commit` in Bash tool calls and outputs additionalContext
// reminding Claude to verify build+tests first. Lightweight: no subprocesses.
// v10.31: exports run(data) for pre-tool-router.js; the CLI entry below is the
// standalone path (fixtures, smoke-test, legacy settings rows).

const { readStdin, isHookEnabled, injectContext } = require('./lib');

const COMMIT_PATTERN = /\bgit\s+commit\b/;

const MESSAGE =
  'PRE-COMMIT GATE: You are about to run git commit. ' +
  'Ensure you have run the full build and test suite this session and both passed. ' +
  'If not, run them now before committing. ' +
  'Include test count and pass rate in the commit message body.';

/** pre-tool-router contract: null | { context } */
function run(data) {
  if (data.tool_name !== 'Bash' && data.tool_name !== 'PowerShell') return null; // v10.36 (audit 2026-11-06 #13)
  const command = (data.tool_input && data.tool_input.command) || '';
  return COMMIT_PATTERN.test(command) ? { context: MESSAGE } : null;
}

module.exports = { run };

if (require.main === module) {
  if (!isHookEnabled('pre-commit-gate')) process.exit(0);
  readStdin((data) => {
    const r = run(data || {});
    if (r) injectContext(r.context); // does not block, just adds context
  });
}
