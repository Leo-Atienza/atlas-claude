#!/usr/bin/env node
// PreToolUse Context Guard + Security Gate — merged into single process.
//
// Behavior:
//   1. Security gate (Write/Edit/MultiEdit only):
//      - Blocks sensitive file paths (.env, credentials, keys, etc.)
//      - Blocks content containing secrets (AWS keys, API tokens, private keys, etc.)
//      - Logs bypass events when BYPASS_SAFETY_HOOKS=1
//   1b. File-length speed bump (Write/Edit only — v10.14 port of cctools
//      file_length_limit_hook.py, which cost ~330 ms per edit as a separate
//      Python process): a SOURCE file that would exceed MAX_FILE_LINES is
//      denied once with a "split it, or retry if a large file is warranted" reason; the retry
//      proceeds (WP0.4, 2026-12-14: the text used to say "ask the user", which the code never enforced).
//   2. Context guard (all expensive tools):
//      - Context >= guard_block threshold: blocks expensive tools
//      - Always allows: Read, Glob, Grep, TodoWrite, ToolSearch, etc.

const fs = require('fs');
const path = require('path');
const {
  paths, loadThresholds, readJsonSafe, writeJsonSafe, appendLine, readStdin, blockTool,
  isHookEnabled, logDenial,
} = require('./lib');
const { KEY_PATTERNS, secretHits } = require('./lib/leak-patterns');

// Hook profile gate — exit early if disabled by ATLAS_HOOK_PROFILE
// v10.31: profile gate moved to the CLI entry (the router gates per module id).

const thresholds = loadThresholds();
const GUARD_THRESHOLD = thresholds.thresholds.guard_block.remaining_pct;
const STALE_SECONDS = thresholds.stale_seconds;

// Tools that skip context guard (needed for saving state, reading context)
const ALWAYS_ALLOWED = new Set([
  'Read', 'Glob', 'Grep', 'TodoWrite', 'ToolSearch',
  'AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode',
  'Skill', 'SendMessage', 'NotebookRead', 'CronList',
  'ListMcpResourcesTool', 'ReadMcpResourceTool',
]);

// Tools that get security gate checks
const SECURITY_CHECKED = new Set(['Write', 'Edit', 'MultiEdit']);

// ── Security Gate: Sensitive file path patterns ─────────────────────
const SENSITIVE_PATH_RE = /\.(env|env\..+)$|credentials|id_rsa|id_ed25519|\.pem$|\.key$|secret|\.keystore$|\.jks$|\.p12$|\.pfx$/i;

// ── Security Gate: Secret content patterns ──────────────────────────
const SECRET_CONTENT_RE = new RegExp([
  'AKIA[0-9A-Z]{16}',                                    // AWS access key
  'sk-[a-zA-Z0-9]{48}',                                  // OpenAI key
  'sk-ant-[a-zA-Z0-9-]{95}',                             // Anthropic key
  'ghp_[a-zA-Z0-9]{36}',                                 // GitHub PAT
  'gho_[a-zA-Z0-9]{36}',                                 // GitHub OAuth
  'github_pat_[a-zA-Z0-9_]{82}',                         // GitHub fine-grained PAT
  'xoxb-[0-9]{10,}-[a-zA-Z0-9-]+',                       // Slack bot token
  "password\\s*[:=]\\s*[\"'][^\"']{8,}",                  // Password assignments
  '(mongodb|postgres|mysql|redis)://[^:]+:[^@]+@',       // DB connection strings
  '-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----', // Private keys
  "(token|api_key|apikey|secret_key)\\s*[:=]\\s*[\"'][A-Za-z0-9+/=]{40,}", // Generic tokens
].join('|'), 'i');

// ── File-length speed bump (§1b) ────────────────────────────────────
const MAX_FILE_LINES = 10000;
const SOURCE_EXTS = new Set([
  '.py', '.tsx', '.ts', '.jsx', '.js', '.rs', '.c', '.cpp', '.cc', '.cxx', '.h', '.hpp',
  '.go', '.java', '.kt', '.swift', '.rb', '.php', '.cs', '.scala', '.m', '.mm', '.r', '.jl',
]);

function countLines(content) {
  if (!content) return 0;
  const parts = String(content).split(/\r\n|\r|\n/);
  if (parts[parts.length - 1] === '') parts.pop(); // python splitlines() semantics
  return parts.length;
}

// Lines the file would have AFTER the operation. Non-source targets, absent or
// unreadable files, and MultiEdit count as 0 (assume safe) — as the original did.
function resultingLineCount(toolName, toolInput) {
  const filePath = toolInput.file_path || '';
  if (!filePath || !SOURCE_EXTS.has(path.extname(filePath).toLowerCase())) return 0;
  if (toolName === 'Write') return countLines(toolInput.content || '');
  if (toolName === 'Edit') {
    let current;
    try { current = fs.readFileSync(filePath, 'utf8'); } catch (_) { return 0; }
    const oldStr = toolInput.old_string || '';
    if (!oldStr) return countLines(current);
    const newStr = toolInput.new_string || '';
    const result = toolInput.replace_all
      ? current.split(oldStr).join(newStr)
      : current.replace(oldStr, () => newStr);
    return countLines(result);
  }
  return 0;
}

function fileLengthReason(filePath, lines) {
  return [
    '',
    `**File length speed bump (${lines} lines > ${MAX_FILE_LINES} lines).**`,
    '',
    `The resulting file \`${filePath}\` would be ${lines} lines long.`,
    '',
    `To keep code modular, files should stay under ${MAX_FILE_LINES} lines.`,
    '',
    '**Prefer splitting the code into smaller modules.**',
    'This is a one-time stop, not a block: the same write to this path goes through if you retry it.',
    'Retry only when one large file is warranted (it was already this large, it is data or generated',
    'output, or the user asked for it) and say so in your reply. If you are unsure, ask the user first.',
    '',
  ].join('\n');
}

// ── Helpers ─────────────────────────────────────────────────────────
function extractContent(toolInput) {
  let content = toolInput.content || toolInput.new_string || '';
  // MultiEdit: operations[].new_string
  if (Array.isArray(toolInput.operations)) {
    content += ' ' + toolInput.operations.map(o => o.new_string || '').join(' ');
  }
  // Future-proof: scan all string values at depth 1 for secret patterns
  // This catches schema changes without knowing the exact field name
  for (const val of Object.values(toolInput)) {
    if (typeof val === 'string' && val !== content && val !== toolInput.file_path) {
      content += ' ' + val;
    }
  }
  return content;
}

function logBypass(sessionId, toolName) {
  const entry = JSON.stringify({
    ts: new Date().toISOString(),
    event: 'bypass',
    hook: 'security-gate',
    session: (sessionId || 'unknown').slice(0, 16),
    tool: toolName || 'unknown',
  });
  appendLine(path.join(paths.logs, 'security-bypass.jsonl'), entry);
}

function logBlock(toolName, remaining) {
  appendLine(
    path.join(paths.logs, 'context-guard.jsonl'),
    JSON.stringify({ ts: new Date().toISOString(), tool: toolName, remaining, action: 'blocked' })
  );
}

// ── Main ────────────────────────────────────────────────────────────
// v10.31 (audit F17): run(data) for pre-tool-router.js. Advisories no longer
// pre-empt the security / budget checks (the v10.x ponytail in §0c): every
// advisory is collected, then the gates run; a deny wins and drops the
// advisories, otherwise they all go out as one context.
// §0c2 (CHATTY COMMAND → crun advice) was removed in v10.31 (audit F29): 60+
// `crun-advised-*` stamps showed the advice was never taken; the post-tool
// router now digests any Bash output ≥ 20 KB itself.

const PS_SIGNATURE_RE = /@'\s*$|@"\s*$|-ErrorAction\b|\$env:[A-Za-z]|\b(Get-ChildItem|Get-Content|Get-Item|Select-Object|ForEach-Object|Where-Object|Out-File|Start-Process|Set-Location)\b/m;

// v10.36 (audit 2026-11-06 #13): the PowerShell tool gets the same advisories, except 0c —
// PowerShell syntax is right there.
function bashAdvisories(cmd, toolName = 'Bash') {
  const out = [];
  // 0b. Truncated-pagination advisory. A paginated API query that hits its page
  // size SUCCEEDS — no failure hook fires, the output looks complete, and a
  // "these are all the X" claim gets written from a partial list (KNOWLEDGE-237).
  try {
    const isApiFetch = /\b(curl|wget|gh\s+api|http\s)/.test(cmd) || /api\.github\.com|\/api\//.test(cmd);
    const pageArg = cmd.match(/[?&](?:per_page|page_size|pageSize|limit)=(\d+)/);
    if (isApiFetch && pageArg && Number(pageArg[1]) < 100) {
      out.push(`PAGINATION GUARD: this request caps results at ${pageArg[1]}. ` +
        `Fine for a sample — but if you are about to claim "these are all the X" / "there are no X", ` +
        `a truncated page answers a smaller question and fails SILENTLY (the call succeeds, so no error surfaces). ` +
        `For a completeness claim: raise it (per_page=100), then prove completeness TWO ways — ` +
        `returned < limit AND no 'Link: rel="next"' header (use curl -sD - to see headers). ` +
        `Getting exactly your page size back is positive evidence of truncation, not of a full list. KNOWLEDGE-237.`);
    }
  } catch (_) { /* advisory only */ }
  // 0c. PowerShell-syntax-in-Bash advisory — the #1 tool-failure cause in
  // telemetry. Skipped when the command carries a heredoc (writing a .ps1 via
  // bash heredoc legitimately contains PS syntax).
  if (toolName === 'Bash' && !cmd.includes('<<') && PS_SIGNATURE_RE.test(cmd)) {
    out.push('PS-SYNTAX GUARD: this Bash command contains PowerShell syntax (here-string, cmdlet, -ErrorAction, or $env:). ' +
      'The Bash tool runs POSIX sh — this will fail or misparse. ' +
      'Use the PowerShell tool for PS syntax, or rewrite in POSIX (ls, cat, $VAR, heredocs). ' +
      'Pick the tool to match the syntax, not vice versa (CLAUDE.md Bash preflight).');
  }
  // 0d. Stale-status-cache advisory — `claude auth status` reads the credential
  // file ON DISK and said loggedIn:true against a server-side REVOKED token
  // (2026-08-20, KNOWLEDGE-244). `claude mcp get/list` is NOT matched: it
  // health-checks live. Heredoc-exempt like 0c.
  if (!cmd.includes('<<') && /\bclaude\s+auth\s+status\b/.test(cmd)) {
    out.push('STATUS-CACHE GUARD: `claude auth status` reports the credential file ON DISK, not server-side validity — ' +
      'it says loggedIn:true even when the token has been REVOKED (KNOWLEDGE-244). ' +
      'Never use its output to contradict a live 401/revoked error already observed: the live error wins. ' +
      'Proof of a working login is an authenticated call that succeeds. ' +
      'If an error named its own remedy (e.g. "Run /login"), try that remedy first — cheap and reversible.');
  }
  return out;
}

/** pre-tool-router contract: null | { deny } | { context } */
function run(data) {
  const sessionId = data.session_id;
  const toolName = data.tool_name;
  const toolInput = data.tool_input || {};
  if (!sessionId || !toolName) return null;

  const advisories = [];
  if (toolName === 'Bash' || toolName === 'PowerShell') advisories.push(...bashAdvisories(toolInput.command || '', toolName));
  const asContext = () => (advisories.length ? { context: advisories.join('\n\n') } : null);

  // ── 1. Security Gate (Write/Edit/MultiEdit only) ────────────────
  if (SECURITY_CHECKED.has(toolName)) {
    if (process.env.BYPASS_SAFETY_HOOKS === '1') {
      logBypass(sessionId, toolName);
    } else {
      const filePath = toolInput.file_path || '';
      if (filePath && SENSITIVE_PATH_RE.test(filePath)) {
        logDenial('context-guard', toolName, `Sensitive file path detected: ${filePath}`);
        return { deny: `Sensitive file path detected: ${filePath}` };
      }
      const content = extractContent(toolInput);
      // + the shared provider-key list (lib/leak-patterns.json): this file's own list missed
      // OpenAI project, OpenRouter, Google and `_`-bearing Anthropic keys (audit 2026-11-13 #26)
      if (content && (SECRET_CONTENT_RE.test(content) || secretHits(content, KEY_PATTERNS).length)) {
        logDenial('context-guard', toolName, 'Potential secret detected in file content');
        return { deny: 'Potential secret detected in file content' };
      }
      // ── 1b. File-length speed bump ──────────────────────────────
      // State lives per file in the session-reminders JSON (which already has
      // a cleanup rule): first over-limit attempt on a path is denied, the
      // retry on that same path is let through once.
      const resulting = resultingLineCount(toolName, toolInput);
      if (resulting > MAX_FILE_LINES) {
        const statePath = path.join(paths.cache, `session-reminders-${sessionId}.json`);
        const state = readJsonSafe(statePath, {});
        const key = `file-length-ok:${filePath}`;
        if (state[key]) {
          delete state[key];
          writeJsonSafe(statePath, state);
        } else {
          state[key] = new Date().toISOString();
          writeJsonSafe(statePath, state);
          logDenial('context-guard', toolName, `File length speed bump: ${resulting} lines > ${MAX_FILE_LINES}`);
          return { deny: fileLengthReason(filePath, resulting) };
        }
      }
    }
  }

  // ── 2. Context Guard (all expensive tools) ──────────────────────
  if (ALWAYS_ALLOWED.has(toolName)) return asContext();
  const metrics = readJsonSafe(path.join(paths.tmp, `claude-ctx-${sessionId}.json`), null);
  if (!metrics) return asContext(); // No metrics = fresh session, allow everything
  const now = Math.floor(Date.now() / 1000);
  if (metrics.timestamp && (now - metrics.timestamp) > STALE_SECONDS) {
    // Stale metrics — warn but don't block
    advisories.push(`CONTEXT GUARD: Metrics stale (>${STALE_SECONDS}s old). Context usage unknown. Last reading: ${metrics.remaining_percentage || '?'}% remaining.`);
    return asContext();
  }
  const remaining = metrics.remaining_percentage;
  if (remaining > GUARD_THRESHOLD) return asContext(); // Plenty of context left

  // Context is critical — block expensive tools
  logBlock(toolName, remaining);
  return { deny:
    `CONTEXT GUARD: ${remaining}% context remaining (threshold: ${GUARD_THRESHOLD}%). ` +
    `Tool "${toolName}" blocked to prevent wasted tokens. ` +
    `SAVE STATE NOW: Write a handoff file, update todos, then inform the user. ` +
    `Allowed tools: ${[...ALWAYS_ALLOWED].join(', ')}.` };
}

module.exports = { run, countLines, resultingLineCount, extractContent };

if (require.main === module) {
  if (!isHookEnabled('context-guard')) process.exit(0);
  readStdin((data) => {
    const r = run(data || {});
    if (!r) return;
    if (r.deny) blockTool(r.deny);
    else process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: r.context } }));
  });
}