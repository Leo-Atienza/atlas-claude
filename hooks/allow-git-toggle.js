#!/usr/bin/env node
/**
 * allow-git-toggle.js — UserPromptSubmit module (runs inside prompt-router.js).
 *
 * Node port of cctools `allow_git_hook.py` (v10.14, 2026-09-02). Same prompt
 * trigger, same flag-file protocol: the git safety checks in bash-safety-gate.js
 * (v10.15 Node port of git_add_block_hook / git_commit_block_hook) read
 * `/tmp/claude/allow-git-<name>.<session_id>`, resolved against the current
 * drive (`C:\tmp\claude` on Windows, `/tmp/claude` on POSIX) exactly as the
 * Python did — so the flags written here are the flags they read. Ported so the prompt path is one
 * Node process: the Python hook was the slowest spawn on EVERY prompt (~250 ms
 * through the WindowsApps `python3` shim) for a toggle used once in the whole
 * transcript history.
 *
 * Triggers (whole prompt or prefix, case-insensitive):
 *   >allow-git            allow staging + commit for this session
 *   >allow-git staging    allow staging only
 *   >allow-git commit     allow commit only
 *   >allow-git off        restore approval prompts
 *   >allow-git status     show which flags are active
 * The prompt is BLOCKED (never reaches the model) and the status message is the
 * block reason, exactly as the Python original behaved.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const TRIGGER = '>allow-git';
const FLAG_DIR = path.resolve('/tmp/claude'); // C:\tmp\claude on Windows — parity with the Python readers
const FLAG_NAMES = ['staging', 'commit'];

const BLUE = '\x1b[94m';
const GREEN = '\x1b[92m';
const YELLOW = '\x1b[93m';
const RESET = '\x1b[0m';

const flagPath = (name, sessionId) => path.join(FLAG_DIR, `allow-git-${name}.${sessionId}`);

function setFlags(names, sessionId) {
  fs.mkdirSync(FLAG_DIR, { recursive: true });
  for (const name of names) fs.writeFileSync(flagPath(name, sessionId), sessionId);
  return `${GREEN}Git ${names.join(' and ')} allowed for this session.${RESET}\n` +
    `${BLUE}Use >allow-git off to restore approval prompts.${RESET}`;
}

function clearFlags(sessionId) {
  for (const name of FLAG_NAMES) {
    try { fs.unlinkSync(flagPath(name, sessionId)); } catch (_) { /* absent is fine */ }
  }
  return `${YELLOW}Git approval prompts restored.${RESET}`;
}

function status(sessionId) {
  const active = FLAG_NAMES.filter((name) => fs.existsSync(flagPath(name, sessionId)));
  if (active.length) {
    return `${GREEN}Active: ${active.join(', ')}${RESET}\n${BLUE}Use >allow-git off to restore prompts.${RESET}`;
  }
  return `${BLUE}All git operations require approval.${RESET}`;
}

/** prompt-router contract: null (not ours) | { block: message }. */
function run(data) {
  const prompt = typeof data?.prompt === 'string' ? data.prompt.trim().toLowerCase() : '';
  if (!prompt) return null;
  if (prompt !== TRIGGER && !prompt.startsWith(TRIGGER + ' ')) return null;

  const sessionId = data.session_id || '';
  if (!sessionId) return { block: 'No session ID available.' };

  const arg = prompt.slice(TRIGGER.length).trim();
  let message;
  if (arg === 'off') message = clearFlags(sessionId);
  else if (arg === 'staging') message = setFlags(['staging'], sessionId);
  else if (arg === 'commit') message = setFlags(['commit'], sessionId);
  else if (arg === 'status') message = status(sessionId);
  else message = setFlags(FLAG_NAMES, sessionId); // no arg / unrecognized → allow both
  return { block: message };
}

module.exports = { run, FLAG_DIR };

if (require.main === module) {
  const { readStdin } = require('./lib');
  readStdin((data) => {
    let result = null;
    try { result = run(data); } catch (_) { /* fail-open */ }
    if (result && result.block) {
      process.stdout.write(JSON.stringify({ decision: 'block', reason: result.block }));
    }
  });
}
