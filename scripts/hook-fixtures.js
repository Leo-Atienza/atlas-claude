#!/usr/bin/env node
/**
 * hook-fixtures.js — standing regression check for hook emission contracts.
 * ==========================================================================
 * Born from KNOWLEDGE-162 (v8.14 audit): the harness parses hook stdout as
 * JSON and SILENTLY DROPS unrecognized keys — a wrong emission shape turns a
 * whole hook layer into no-ops with zero errors anywhere. The pre-v8.15 smoke
 * test grepped for loose words ("block|sensitive") that matched broken and
 * fixed shapes alike, so the regression class was invisible to it.
 *
 * This harness pipes canonical payloads through the DETERMINISTIC emitter
 * hooks and asserts the exact hookSpecificOutput envelope the current hooks
 * reference recognizes:
 *   PreToolUse deny:   {hookSpecificOutput:{hookEventName,permissionDecision:"deny",permissionDecisionReason}}
 *   context inject:    {hookSpecificOutput:{hookEventName,additionalContext}}
 * plus negative fixtures (non-matching input MUST stay silent — the opposite
 * regression is context spam), plus two static lints:
 *   - hooks/*.js non-comment lines with bare `additionalContext` / `decision:`
 *     outside a hookSpecificOutput envelope (the exact pre-v8.14 bug shapes;
 *     the cctools *python* hooks used their own top-level protocol and were never
 *     scanned — their Node port, bash-safety-gate.js, keeps the top-level
 *     {"decision":"approve"} allow shape on purpose and is pinned by fixtures 11–13)
 *   - inline hook `command` strings in settings.json / .claude/settings.local.json
 *     that emit additionalContext without a hookSpecificOutput wrapper
 *     (the v8.14 sweep missed exactly this — found by the 8.14.1 triple-check).
 *   - v10.36 (audit 2026-11-06): every script a settings hook command names (.js/.sh/.py,
 *     not only hooks/*.js), and the settings matchers of pre-/post-tool-router checked against
 *     the tool sets their modules handle (a module whose tools the matcher excludes never runs).
 *
 * Stateful hooks (session-reminders, user-rejection-log, tsc-check) are not
 * fixtured — their output depends on session state / compiler presence; they
 * share lib.js injectContext, whose shape IS pinned here via pre-commit-gate.
 *
 * Runs: weekly via smoke-test.sh §11b; on CLI version change via
 * session-start.sh §2 (a harness update is when the contract could move);
 * manually after editing any emitter. Exit 0 = all pass. --summary = one line.
 * Fixture child procs run with ATLAS_HOOK_FIXTURE=1 and CLAUDE_SESSION_ID=fixture: lib.js
 * then writes no hook-health row, and the denial / failure / classifier logs skip them
 * (v10.36, audit 2026-11-06 #16). Per-session state they create is named session-reminders-
 * fixture-* and kept out of the real sessions' keep-last-10 (cleanup-config.json).
 */

'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
// ATLAS_FIXTURES_HOOKS_DIR: self-test override — point at a sabotaged COPY of
// hooks/ to prove the harness actually fails on the bug shapes (never sabotage
// live hooks). Used by the v8.15 adversarial verification.
const HOOKS_DIR = process.env.ATLAS_FIXTURES_HOOKS_DIR || path.join(CLAUDE_DIR, 'hooks');
const SUMMARY = process.argv.includes('--summary');
// A settings.json hook as one command line. Shell form is `command` alone; exec form (v10.58:
// `command: "node"` + `args`, no shell, so no `~`) carries the script as an absolute path in
// `args`, shown here in the `~/.claude/` spelling the checks below match on.
const hookCommandLine = (h) => [h.command || '', ...(Array.isArray(h.args) ? h.args : [])].join(' ')
  .split(CLAUDE_DIR.replace(/\\/g, '/')).join('~/.claude');

const results = [];
const check = (name, ok, detail) => results.push({ name, ok, detail: detail || '' });

function runHook(file, payload, extraEnv = {}) {
  const env = {
    ...process.env,
    ATLAS_HOOK_PROFILE: 'standard',
    ATLAS_DISABLED_HOOKS: '',
    CLAUDE_SESSION_ID: 'fixture',
    ATLAS_HOOK_FIXTURE: '1',   // v10.31 (audit F32): denial logger skips synthetic runs
    ...extraEnv,
  };
  const r = spawnSync(process.execPath, [path.join(HOOKS_DIR, file)], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env,
    timeout: 10000,
  });
  return { code: r.status, out: (r.stdout || '').trim() };
}

const envelope = (out) => {
  try { return JSON.parse(out).hookSpecificOutput || null; } catch { return null; }
};

// ── Runtime fixtures ─────────────────────────────────────────────────

// 1. context-guard: sensitive-path Write → exact deny envelope
{
  const r = runHook('context-guard.js', {
    hook_event_name: 'PreToolUse', session_id: 'fixture', tool_name: 'Write',
    tool_input: { file_path: 'C:/Users/someone/project/.env', content: 'X=1' },
  });
  const h = envelope(r.out);
  check('context-guard .env write → PreToolUse permissionDecision:deny + reason',
    !!h && h.hookEventName === 'PreToolUse' && h.permissionDecision === 'deny'
      && typeof h.permissionDecisionReason === 'string' && h.permissionDecisionReason.length > 0,
    r.out.slice(0, 100));
}

// 2. context-guard negative: benign Write → no deny
{
  const r = runHook('context-guard.js', {
    hook_event_name: 'PreToolUse', session_id: 'fixture', tool_name: 'Write',
    tool_input: { file_path: 'C:/tmp/fixture-benign.md', content: 'hello' },
  });
  const h = envelope(r.out);
  check('context-guard benign write → no deny emitted',
    r.code === 0 && (!h || h.permissionDecision !== 'deny'), r.out.slice(0, 100));
}

// 3. pre-commit-gate: git commit command → exact context envelope
{
  const r = runHook('pre-commit-gate.js', {
    hook_event_name: 'PreToolUse', session_id: 'fixture', tool_name: 'Bash',
    tool_input: { command: 'git commit -m test' },
  });
  const h = envelope(r.out);
  check('pre-commit-gate git commit → PreToolUse additionalContext',
    !!h && h.hookEventName === 'PreToolUse'
      && typeof h.additionalContext === 'string' && h.additionalContext.length > 0,
    r.out.slice(0, 100));
}

// 4. pre-commit-gate negative: non-commit command → silence
{
  const r = runHook('pre-commit-gate.js', {
    hook_event_name: 'PreToolUse', session_id: 'fixture', tool_name: 'Bash',
    tool_input: { command: 'echo hello world' },
  });
  check('pre-commit-gate non-commit command → silent', r.code === 0 && r.out === '', r.out.slice(0, 100));
}

// 5. open-ended-scope-guard: vague prompt → exact UserPromptSubmit envelope
{
  const r = runHook('open-ended-scope-guard.js', {
    hook_event_name: 'UserPromptSubmit', session_id: 'fixture',
    prompt: 'finish the app and wrap everything up',
  });
  const h = envelope(r.out);
  check('scope-guard open-ended prompt → UserPromptSubmit additionalContext',
    !!h && h.hookEventName === 'UserPromptSubmit'
      && typeof h.additionalContext === 'string' && h.additionalContext.length > 0,
    r.out.slice(0, 100));
}

// 6. open-ended-scope-guard negative: bounded prompt → silence
{
  const r = runHook('open-ended-scope-guard.js', {
    hook_event_name: 'UserPromptSubmit', session_id: 'fixture',
    prompt: 'fix the typo on line 3 of README.md',
  });
  check('scope-guard bounded prompt → silent', r.code === 0 && r.out === '', r.out.slice(0, 100));
}

// 7. prompt-router (v10.14): URL + delegation prompt → ONE merged UserPromptSubmit envelope
{
  const r = runHook('prompt-router.js', {
    // v10.29: verify reminder is once-per-session → fresh id so it fires here.
    hook_event_name: 'UserPromptSubmit', session_id: `fixture-router-${Date.now()}`,
    prompt: 'summarize this file from https://example.com/readme',
  });
  const h = envelope(r.out);
  const ctx = (h && h.additionalContext) || '';
  check('prompt-router merges modules → one UserPromptSubmit additionalContext (verify + fetch + gate)',
    !!h && h.hookEventName === 'UserPromptSubmit'
      && /VERIFY-BEFORE-ASSERT/.test(ctx) && /FETCH PREFLIGHT/.test(ctx) && /LOCAL LLM GATE/.test(ctx),
    r.out.slice(0, 100));
}

// 8. prompt-router: >allow-git status → top-level decision:block (prompt refused, message shown)
{
  const r = runHook('prompt-router.js', {
    hook_event_name: 'UserPromptSubmit', session_id: 'fixture', prompt: '>allow-git status',
  });
  let parsed = null;
  try { parsed = JSON.parse(r.out); } catch { /* handled by the check */ }
  check('prompt-router >allow-git → top-level decision:block with status reason',
    !!parsed && parsed.decision === 'block' && /git operations|Active/.test(parsed.reason || ''),
    r.out.slice(0, 100));
}

// 9. path-validator: .env Read → exact deny envelope (ported from read_env_protection_hook.py)
{
  const r = runHook('path-validator.js', {
    hook_event_name: 'PreToolUse', session_id: 'fixture', tool_name: 'Read',
    tool_input: { file_path: 'C:/Users/someone/project/.env.local' },
  });
  const h = envelope(r.out);
  check('path-validator .env read → PreToolUse permissionDecision:deny + reason',
    !!h && h.hookEventName === 'PreToolUse' && h.permissionDecision === 'deny'
      && /\.env/.test(h.permissionDecisionReason || ''),
    r.out.slice(0, 100));
}

// 10. context-guard: 10001-line source Write → deny once (speed bump), retry allowed
{
  const payload = {
    hook_event_name: 'PreToolUse', session_id: 'fixture-len', tool_name: 'Write',
    tool_input: { file_path: 'C:/tmp/fixture-huge.js', content: Array(10001).fill('x = 1').join('\n') },
  };
  // Start from no deny-once mark: a run stopped between the two calls left the mark set, and
  // every later run then saw "allowed, then denied" and failed (found 2026-10-19).
  try { fs.unlinkSync(path.join(CLAUDE_DIR, 'cache', 'session-reminders-fixture-len.json')); } catch { /* absent */ }
  const first = envelope(runHook('context-guard.js', payload).out);
  const second = envelope(runHook('context-guard.js', payload).out);
  check('context-guard oversized source Write → deny once, then allowed (ported file_length speed bump)',
    !!first && first.permissionDecision === 'deny' && (!second || second.permissionDecision !== 'deny'),
    JSON.stringify({ first: first && first.permissionDecision, second: second && second.permissionDecision }));
}

// 11–13. bash-safety-gate (v10.15 Node port of cctools bash_hook.py): rm deny envelope,
// legacy top-level approve on a benign command, ask on a non-routine git commit.
// USERPROFILE is pointed at a scratch home so the synthetic denial does not land in
// logs/safety-hook-counts.json (the gate resolves its log dir from the home directory).
{
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fixture-gate-'));
  const gate = (command) => runHook('bash-safety-gate.js', {
    hook_event_name: 'PreToolUse', session_id: 'fixture', tool_name: 'Bash', tool_input: { command },
  }, { USERPROFILE: home });
  const deny = gate('rm foo');
  const h = envelope(deny.out);
  check('bash-safety-gate rm foo → PreToolUse permissionDecision:deny + TRASH guidance',
    deny.code === 0 && !!h && h.hookEventName === 'PreToolUse' && h.permissionDecision === 'deny'
      && /TRASH-FILES\.md/.test(h.permissionDecisionReason || ''),
    deny.out.slice(0, 100));
  const ok = gate('ls -la');
  let okParsed = null;
  try { okParsed = JSON.parse(ok.out); } catch { okParsed = null; }
  check('bash-safety-gate ls -la → top-level {"decision":"approve"} (the shape the Python emitted)',
    ok.code === 0 && !!okParsed && okParsed.decision === 'approve' && !okParsed.hookSpecificOutput,
    ok.out.slice(0, 100));
  const ask = envelope(gate('git commit -am "x"').out);
  check('bash-safety-gate non-routine git commit → PreToolUse permissionDecision:ask',
    !!ask && ask.permissionDecision === 'ask' && /approval/.test(ask.permissionDecisionReason || ''),
    JSON.stringify(ask).slice(0, 100));
  const nl = envelope(gate('echo x\nrm f').out);
  check('bash-safety-gate rm on a second line → deny (v10.15.2 newline rule)',
    !!nl && nl.permissionDecision === 'deny' && /TRASH-FILES\.md/.test(nl.permissionDecisionReason || ''),
    JSON.stringify(nl).slice(0, 100));
  fs.rmSync(home, { recursive: true, force: true });   // scratch home only — created above
}

// 14–15. post-tool-monitor §2c (v10.15.5): a Write naming an engineering page whose entry
// has no metadata line → PostToolUse additionalContext naming the id; a well-formed page
// must not raise it. Scratch vault via KNOWLEDGE_VAULT_DIR — the real vault is never read.
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fixture-vault-'));
  const vault = path.join(root, 'wiki', 'engineering');
  fs.mkdirSync(vault, { recursive: true });
  const page = path.join(vault, 'errors.md');
  const run = (text) => {
    fs.writeFileSync(page, text);
    return envelope(runHook('post-tool-monitor.js', {
      hook_event_name: 'PostToolUse', session_id: 'fixture', tool_name: 'Write',
      tool_input: { file_path: page, content: text }, tool_response: { success: true },
    }, { KNOWLEDGE_VAULT_DIR: vault }).out);
  };
  const bad = run('## KNOWLEDGE-9: no metadata line\n\nbody\n\n---\n');
  check('post-tool-monitor vault page with a header-less entry → additionalContext names KNOWLEDGE-9 (v10.15.5 §2c)',
    !!bad && /METADATA LINE/.test(bad.additionalContext || '') && /KNOWLEDGE-9 in errors\.md/.test(bad.additionalContext || ''),
    JSON.stringify(bad).slice(0, 120));
  const good = run('## KNOWLEDGE-9: fine\n**Date**: 2026-01-01 | **Type**: error | **Tags**: #x\n\nbody\n\n---\n');
  check('post-tool-monitor vault page with the metadata line → no vault advisory',
    !good || !/METADATA LINE/.test(good.additionalContext || ''),
    JSON.stringify(good).slice(0, 120));
  fs.rmSync(root, { recursive: true, force: true });   // scratch vault only — created above
}

// 16–20. Routers (v10.31, audit F17): one process per event, modules merged.
{
  const sid = `fixture-router-${Date.now()}`;
  const cwd = 'C:/tmp/claude-scratchpad/hook-bench';
  // 16. pre-tool-router: deny wins — a sensitive Write is refused even though the
  //     context-guard advisories / other modules would have had something to say.
  const deny = envelope(runHook('pre-tool-router.js', {
    hook_event_name: 'PreToolUse', session_id: sid, cwd, tool_name: 'Write',
    tool_input: { file_path: 'C:/Users/someone/project/.env', content: 'X=1' },
  }).out);
  check('pre-tool-router sensitive Write → deny wins (permissionDecision:deny, no additionalContext)',
    !!deny && deny.permissionDecision === 'deny' && /Sensitive file path/.test(deny.permissionDecisionReason || '') && !deny.additionalContext,
    JSON.stringify(deny).slice(0, 120));
  // 17. pre-tool-router: contexts concatenate — PS-syntax advisory (context-guard) AND the
  //     pre-commit gate ride in ONE additionalContext; the gate's non-routine commit → ask.
  const multi = envelope(runHook('pre-tool-router.js', {
    hook_event_name: 'PreToolUse', session_id: sid, cwd, tool_name: 'Bash',
    tool_input: { command: 'Get-ChildItem; git commit -m x' },
  }, { USERPROFILE: fs.mkdtempSync(path.join(os.tmpdir(), 'fixture-router-')) }).out);
  check('pre-tool-router Bash → contexts concatenate (PS-SYNTAX + PRE-COMMIT) alongside the gate ask',
    !!multi && multi.permissionDecision === 'ask' && /PS-SYNTAX GUARD/.test(multi.additionalContext || '') && /PRE-COMMIT GATE/.test(multi.additionalContext || ''),
    JSON.stringify(multi).slice(0, 160));
  // 18. pre-tool-router negative: benign ls → silent.
  const quiet = runHook('pre-tool-router.js', {
    hook_event_name: 'PreToolUse', session_id: sid, cwd, tool_name: 'Bash', tool_input: { command: 'ls -la' },
  });
  check('pre-tool-router benign Bash → silent', quiet.code === 0 && quiet.out === '', quiet.out.slice(0, 100));
  // 19. post-tool-router: a ≥20 KB Bash output → deterministic digest as updatedToolOutput
  //     with the archive pointer (audit F29), no crun advice.
  const big = ('line of output ' + 'x'.repeat(60) + '\n').repeat(400);
  const dig = envelope(runHook('post-tool-router.js', {
    hook_event_name: 'PostToolUse', session_id: sid, cwd, tool_name: 'Bash',
    tool_input: { command: 'npm test' }, tool_response: { stdout: big, stderr: '', exitCode: 0 },
  }).out);
  const digOut = dig && dig.updatedToolOutput && dig.updatedToolOutput.stdout || '';
  check('post-tool-router 20 KB Bash → updatedToolOutput digest (header + full-output pointer, < 5 KB)',
    !!dig && /^## output digest/.test(digOut) && /cache\/digests\/out-/.test(digOut) && digOut.length < 5000,
    JSON.stringify(dig).slice(0, 160));
  // 20. post-tool-router: a plan-update MCP call is outside the monitored set (audit F20) → silent.
  const mcp = runHook('post-tool-router.js', {
    hook_event_name: 'PostToolUse', session_id: sid, cwd, tool_name: 'mcp__ccd_turn__update_plan',
    tool_input: { advance: true }, tool_response: { content: [] },
  });
  check('post-tool-router mcp update_plan → silent (F20 narrowed monitor set)', mcp.code === 0 && mcp.out === '', mcp.out.slice(0, 100));
  // 21. session-start-router: one SessionStart envelope, or silence — never a bare line.
  const start = runHook('session-start-router.js', { hook_event_name: 'SessionStart', session_id: sid, cwd, source: 'startup' });
  const startEnv = envelope(start.out);
  check('session-start-router → silent or ONE SessionStart hookSpecificOutput.additionalContext',
    start.code === 0 && (start.out === '' || (!!startEnv && startEnv.hookEventName === 'SessionStart' && typeof startEnv.additionalContext === 'string')),
    start.out.slice(0, 120));
}

// ── v10.32 capability router (prompt-router module + session-start pack) ──
{
  const sid = `fixture-cap-${Date.now()}`;
  const cwd = 'C:/tmp/claude-scratchpad/hook-bench';
  // 22. a matching prompt → the CAPABILITIES: line rides in the merged envelope (no logs row: ATLAS_HOOK_FIXTURE).
  const hit = envelope(runHook('prompt-router.js', {
    hook_event_name: 'UserPromptSubmit', session_id: sid, cwd,
    prompt: 'scrape this site into markdown for me please',
  }).out);
  check('capability-router matching prompt → CAPABILITIES: line names scrapepipe',
    !!hit && /CAPABILITIES: [^\n]*scrapepipe/.test(hit.additionalContext || ''), JSON.stringify(hit).slice(0, 160));
  // 23. a conversational prompt → no CAPABILITIES: line (the once-per-session verify reminder already fired above).
  const quiet = envelope(runHook('prompt-router.js', {
    hook_event_name: 'UserPromptSubmit', session_id: sid, cwd, prompt: 'ok thanks, that looks good to me now',
  }).out);
  check('capability-router conversational prompt → no CAPABILITIES: line',
    !quiet || !/CAPABILITIES:/.test(quiet.additionalContext || ''), JSON.stringify(quiet).slice(0, 120));
  // 24. session-start pack: a temp cwd that system-detect scores as full-stack (two detect files) → DOMAIN PACK line.
  const tmpCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'fixture-cap-cwd-'));
  fs.writeFileSync(path.join(tmpCwd, 'next.config.js'), 'module.exports = {};\n');
  fs.writeFileSync(path.join(tmpCwd, 'vercel.json'), '{}\n');
  const pack = envelope(runHook('session-start-router.js', { hook_event_name: 'SessionStart', session_id: sid, cwd: tmpCwd, source: 'startup' }).out);
  check('capability-pack: detected full-stack cwd → DOMAIN PACK (full-stack) line at session start',
    !!pack && /DOMAIN PACK \(full-stack\): /.test(pack.additionalContext || ''), JSON.stringify(pack).slice(0, 200));
  // That run leaves per-cwd throttle files in the live cache/ (archived-offer-*, system-detect-*) and
  // the temp cwd itself: 789 of 983 cache entries on 2026-11-14. Clear what this run created.
  const suffix = path.basename(tmpCwd).split('-').pop();
  const cacheDir = path.join(CLAUDE_DIR, 'cache');
  let made = [];
  try { made = fs.readdirSync(cacheDir).filter((f) => /^(archived-offer|system-detect)-.*fixture[-_]cap[-_]cwd[-_]/.test(f) && f.endsWith(`${suffix}.json`)); } catch { /* no cache dir */ }
  for (const p of [...made.map((f) => path.join(cacheDir, f)), tmpCwd]) {
    try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* best-effort: a locked file stays for the next prune */ }
  }
}

// ── v10.36 (audit 2026-11-06 #4/#13/#15/#39): settings matchers vs the routers' module tool sets ──
// The Firecrawl 402 gate, the PowerShell tool and most Claude_Browser tools each had a module
// waiting for them that never ran: the settings.json matcher (a case-sensitive, unanchored regex,
// per code.claude.com/docs/en/hooks § Matcher patterns) did not start the router for them, and
// the fixtures above pipe payloads straight into a router, past the matcher. For each sample
// name: a module that handles it ⇒ the matcher reaches it; no module handles it ⇒ the matcher
// does not start a router process for nothing.
{
  const compileMatcher = (m) => {
    if (m === undefined || m === '' || m === '*') return () => true;
    if (/^[A-Za-z0-9_\-\s,|]+$/.test(m)) { const names = new Set(m.split(/[|,]/).map((s) => s.trim())); return (t) => names.has(t); }
    const re = new RegExp(m);
    return (t) => re.test(t);
  };
  let settings = { hooks: {} };
  try { settings = JSON.parse(fs.readFileSync(path.join(CLAUDE_DIR, 'settings.json'), 'utf8')); } catch { /* every check below fails */ }
  const SAMPLE_TOOLS = [
    'Read', 'Write', 'Edit', 'MultiEdit', 'Bash', 'PowerShell', 'Agent', 'Skill', 'Glob', 'Grep', 'WebFetch',
    'TodoWrite', 'NotebookEdit', 'ReadMcpResourceTool', 'ListSkills', 'SearchSkills',
    'mcp__11111111-1111-4111-8111-111111111111__firecrawl_scrape', 'mcp__11111111-1111-4111-8111-111111111111__firecrawl_search',
    'mcp__claude_ai_Firecrawl__firecrawl_search', 'mcp__MCP_DOCKER__run_sql', 'mcp__MCP_DOCKER__get_connection_string',
    'mcp__22222222-2222-4222-8222-222222222222__read_doc', 'mcp__claude_ai_Google_Docs__read_doc', 'mcp__22222222-2222-4222-8222-222222222222__update_doc',
    'mcp__vercel__get_project_env', 'mcp__aws-mcp__aws___run_script', 'mcp__Claude_Browser__read_page',
    'mcp__Claude_Browser__navigate', 'mcp__claude-in-chrome__get_page_text', 'mcp__ccd_turn__update_plan',
  ];
  for (const [event, file] of [['PreToolUse', 'pre-tool-router.js'], ['PostToolUse', 'post-tool-router.js']]) {
    const group = (settings.hooks[event] || []).find((g) => (g.hooks || []).some((h) => hookCommandLine(h).includes(file)));
    const reaches = group ? compileMatcher(group.matcher) : () => false;
    const { MODULES } = require(path.join(HOOKS_DIR, file));
    // A module without its own `tools` filters inside run(): post-tool-monitor exports that set as MONITORED.
    const handled = MODULES.map((m) => m.tools || require(path.join(HOOKS_DIR, m.file)).MONITORED || /[\s\S]*/);
    const unreached = SAMPLE_TOOLS.filter((t) => handled.some((re) => re.test(t)) && !reaches(t));
    const idle = SAMPLE_TOOLS.filter((t) => reaches(t) && !handled.some((re) => re.test(t)));
    check(`${event} settings matcher starts ${file} for every tool a module handles, and only those`,
      !!group && unreached.length === 0 && idle.length === 0,
      `unreached: ${unreached.join(', ') || '-'} | idle spawn: ${idle.join(', ') || '-'}`);
  }
}

// 25–27. The newly reached tools, end to end. A scratch home (USERPROFILE) takes every state
// write — gate counters, the 402 flag, the secret-warning state — so no live file is touched.
{
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fixture-reach-'));
  fs.mkdirSync(path.join(home, '.claude', 'cache'), { recursive: true });
  const env = { USERPROFILE: home, HOME: home };
  const sid = `fixture-reach-${Date.now()}`;
  // 25. PowerShell `rm` (an alias of Remove-Item) → the safety gate denies it through the router (#13).
  const ps = envelope(runHook('pre-tool-router.js', {
    hook_event_name: 'PreToolUse', session_id: sid, cwd: home, tool_name: 'PowerShell', tool_input: { command: 'rm notes.txt' },
  }, env).out);
  check('pre-tool-router PowerShell rm → deny with the TRASH guidance (bash-safety-gate covers PowerShell)',
    !!ps && ps.permissionDecision === 'deny' && /TRASH-FILES\.md/.test(ps.permissionDecisionReason || ''), JSON.stringify(ps).slice(0, 120));
  // 26. A Firecrawl call after this session's 402 flag → denied by firecrawl-402-gate (#4).
  fs.writeFileSync(path.join(home, '.claude', 'cache', `firecrawl-402-${sid}.flag`), JSON.stringify({ ts: new Date().toISOString() }));
  const fc = envelope(runHook('pre-tool-router.js', {
    hook_event_name: 'PreToolUse', session_id: sid, cwd: home,
    tool_name: 'mcp__11111111-1111-4111-8111-111111111111__firecrawl_scrape', tool_input: { url: 'https://example.com' },
  }, env).out);
  check('pre-tool-router Firecrawl call after a 402 this session → deny (firecrawl-402-gate)',
    !!fc && fc.permissionDecision === 'deny' && /402/.test(fc.permissionDecisionReason || ''), JSON.stringify(fc).slice(0, 120));
  // 26b. Out of credits in ANOTHER session less than 24 h ago → a new session is denied up front (v10.58).
  fs.writeFileSync(path.join(home, '.claude', 'cache', 'firecrawl-down.json'), JSON.stringify({ ts: new Date().toISOString(), kind: 'credits' }));
  const fcNew = envelope(runHook('pre-tool-router.js', {
    hook_event_name: 'PreToolUse', session_id: `${sid}-other`, cwd: home,
    tool_name: 'mcp__11111111-1111-4111-8111-111111111111__firecrawl_search', tool_input: { query: 'x' },
  }, env).out);
  check('pre-tool-router Firecrawl call in a new session while credits are out → deny, names crwl and WebSearch',
    !!fcNew && fcNew.permissionDecision === 'deny' && /crwl .*WebSearch/.test(fcNew.permissionDecisionReason || ''), JSON.stringify(fcNew).slice(0, 120));
  // 26c. Google Docs read_doc while the transcript is over 25 MB → denied by read-doc-guard (v10.66).
  //      truncate sizes the scratch transcript without writing 26 MB, and empties it afterwards.
  //      READ_DOC_GUARD_MB is blanked (= the guard's default 25) so a limit set in the parent shell can't flip it.
  const bloated = path.join(home, 'bloated.jsonl');
  fs.writeFileSync(bloated, '');
  fs.truncateSync(bloated, 26 * 1024 * 1024);
  const rd = envelope(runHook('pre-tool-router.js', {
    hook_event_name: 'PreToolUse', session_id: sid, cwd: home, transcript_path: bloated,
    tool_name: 'mcp__22222222-2222-4222-8222-222222222222__read_doc', tool_input: { documentId: 'x' },
  }, { ...env, READ_DOC_GUARD_MB: '' }).out);
  fs.truncateSync(bloated, 0);
  check('pre-tool-router read_doc with a transcript over 25 MB → deny, names read_file_content (read-doc-guard)',
    !!rd && rd.permissionDecision === 'deny' && /read_file_content/.test(rd.permissionDecisionReason || ''), JSON.stringify(rd).slice(0, 120));
  // 27. A Vercel env read carrying a database URL with its password → SECRET EXPOSURE WARNING (#15).
  //     Built at run time so this file's own text never matches the scanner.
  const leak = ['postgres', '://', 'fixture_user', ':', 'not-a-real-pass', '@db.example.com/app'].join('');
  const sec = envelope(runHook('post-tool-router.js', {
    hook_event_name: 'PostToolUse', session_id: sid, cwd: home, tool_name: 'mcp__vercel__get_project_env',
    tool_input: { key: 'DATABASE_URL' }, tool_response: JSON.stringify({ value: leak }),
  }, env).out);
  check('post-tool-router Vercel env read with a database password → SECRET EXPOSURE WARNING',
    !!sec && /SECRET EXPOSURE WARNING/.test(sec.additionalContext || ''), JSON.stringify(sec).slice(0, 120));
  fs.rmSync(home, { recursive: true, force: true });   // scratch home only — created above
}

// ── Static lint: hooks/*.js dropped shapes ───────────────────────────
{
  const offenders = [];
  for (const f of fs.readdirSync(HOOKS_DIR).filter((n) => n.endsWith('.js'))) {
    const lines = fs.readFileSync(path.join(HOOKS_DIR, f), 'utf8').split('\n');
    lines.forEach((line, i) => {
      const t = line.trim();
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return; // comments OK
      if (/["']?additionalContext["']?\s*:/.test(line) && !/hookSpecificOutput/.test(line)) {
        // Envelope-style multi-line objects put additionalContext on its own line
        // UNDER a hookSpecificOutput wrapper — accept if the wrapper appears within
        // the 4 preceding non-empty lines; flag otherwise (the pre-v8.14 bare shape).
        const context = lines.slice(Math.max(0, i - 4), i).join('\n');
        if (!/hookSpecificOutput/.test(context)) offenders.push(`${f}:${i + 1} bare additionalContext`);
      }
      if (/^\s*decision\s*:\s*['"]/.test(line)) offenders.push(`${f}:${i + 1} nested decision: key`);
    });
  }
  check('hooks/*.js: no pre-v8.14 dropped shapes (bare additionalContext / decision:)',
    offenders.length === 0, offenders.slice(0, 3).join('; '));
}

// ── Static lint: every script a settings.json hook command runs (v10.36, audit 2026-11-06 #20) ──
// The lint above reads hooks/*.js only, so scripts/progressive-learning/precompact-reflect.sh
// printed a bare {additionalContext} — a shape no event accepts — without a check ever seeing it.
{
  const offenders = [];
  const scripts = new Set();
  for (const file of [path.join(CLAUDE_DIR, 'settings.json'), path.join(CLAUDE_DIR, '.claude', 'settings.local.json')]) {
    let cfg;
    try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    for (const groups of Object.values(cfg.hooks || {})) {
      for (const g of groups || []) {
        for (const h of g.hooks || []) {
          for (const m of hookCommandLine(h).matchAll(/~\/\.claude\/([\w./-]+\.(?:js|sh|py))\b/g)) scripts.add(m[1]);
        }
      }
    }
  }
  for (const rel of scripts) {
    let lines;
    try { lines = fs.readFileSync(path.join(CLAUDE_DIR, rel), 'utf8').split('\n'); } catch { continue; }
    const comment = rel.endsWith('.js') ? /^\s*(\/\/|\*|\/\*)/ : /^\s*#/;
    lines.forEach((line, i) => {
      if (comment.test(line) || !/["']?additionalContext["']?\s*:/.test(line) || /hookSpecificOutput/.test(line)) return;
      if (!/hookSpecificOutput/.test(lines.slice(Math.max(0, i - 4), i).join('\n'))) offenders.push(`${rel}:${i + 1} bare additionalContext`);
    });
  }
  check(`settings hook scripts (${scripts.size}): no bare additionalContext outside hookSpecificOutput`,
    scripts.size > 0 && offenders.length === 0, offenders.slice(0, 3).join('; '));
}

// ── Static lint: inline settings.json hook commands ──────────────────
{
  const offenders = [];
  for (const file of [path.join(CLAUDE_DIR, 'settings.json'), path.join(CLAUDE_DIR, '.claude', 'settings.local.json')]) {
    let cfg;
    try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    for (const [event, groups] of Object.entries(cfg.hooks || {})) {
      for (const g of groups || []) {
        for (const h of g.hooks || []) {
          const cmd = hookCommandLine(h);
          if (/additionalContext/.test(cmd) && !/hookSpecificOutput/.test(cmd)) {
            offenders.push(`${path.basename(file)} ${event}(${g.matcher || '*'})`);
          }
        }
      }
    }
  }
  check('settings inline commands: additionalContext always inside hookSpecificOutput',
    offenders.length === 0, offenders.slice(0, 3).join('; '));
}

// ── Report ───────────────────────────────────────────────────────────
const failed = results.filter((r) => !r.ok);
if (SUMMARY) {
  console.log(failed.length === 0
    ? `${results.length}/${results.length} emission-contract checks PASS`
    : `${results.length - failed.length}/${results.length} PASS — FAILING: ${failed.map((f) => f.name).join(' | ')}`);
} else {
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}: ${r.name}${r.ok || !r.detail ? '' : `\n      got: ${r.detail}`}`);
  }
  console.log(failed.length === 0 ? `\nALL ${results.length} CHECKS PASS` : `\n${failed.length} CHECK(S) FAILING`);
}
process.exit(failed.length === 0 ? 0 : 1);
