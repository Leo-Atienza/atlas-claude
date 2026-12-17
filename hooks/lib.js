// Shared hook utilities — single source of truth for common operations.
// All hooks import from here instead of defining their own copies.

const fs = require('fs');
const os = require('os');
const path = require('path');

// ── Standard paths ─────────────────────────────────────────────────
const HOOKS_DIR = __dirname;
const CLAUDE_DIR = path.join(os.homedir(), '.claude');
// v10.31 (audit F25): the vault location is resolved in lib/paths.js — one function
// honouring ATLAS_VAULT → WIKI_LINT_VAULT → ATLAS_WIKI_ROOT → KNOWLEDGE_VAULT_DIR →
// ~/Documents/Wiki/wiki (first set wins; the order and depths are documented there).
// It is a separate module so plain scripts can require it without this file's IIFE.
const { vaultRoot, wikiParent, engineeringDir } = require('./lib/paths');

const paths = {
  hooks: HOOKS_DIR,
  claude: CLAUDE_DIR,
  logs: path.join(CLAUDE_DIR, 'logs'),
  cache: path.join(CLAUDE_DIR, 'cache'),
  tmp: os.tmpdir(),
  vaultRoot,       // () => …/Documents/Wiki/wiki
  wikiParent,      // () => …/Documents/Wiki
  engineeringDir,  // () => …/wiki/engineering
};

// ── Bootstrap: ensure critical directories exist at module load ────
// All hooks depend on logs/ and cache/ — create once here, not per-hook.
try { fs.mkdirSync(paths.logs, { recursive: true }); } catch (_) {}
try { fs.mkdirSync(paths.cache, { recursive: true }); } catch (_) {}

// ── Hook Profiles ──────────────────────────────────────────────────
// ATLAS_HOOK_PROFILE=minimal|medium|standard (default: standard)
// ATLAS_DISABLED_HOOKS=comma-separated hook identifiers to skip
// ATLAS_ENABLED_HOOKS=comma-separated identifiers from OFF_BY_DEFAULT to switch on
//
// Profiles control which hooks fire:
//   minimal  — context-guard only (fastest, for trivial tasks)
//   medium   — all hooks EXCEPT tsc-check (skip TS compile overhead in hot loops)
//   standard — all current hooks (default behavior)
// Profile gates: Only JS hooks calling isHookEnabled() respect profiles.
// Bash hooks (session-start/stop, precompact-reflect, auto-formatter, claudio)
// and bash-safety-gate (a safety check that deliberately never calls it; Node
// port of the cctools Python gate, v10.15) always run regardless of profile.
// v10.16: 'local-llm-pre-reader' removed (hook archived to _archived/hooks/ — the
// background digest worker replaced it); 'intent-classifier' added (runs inside
// prompt-router.js after the regex routers). v10.20: 'compact-checkpoint' and 'output-compress' added.
// v10.21: 'turn-end-check' and 'harness-event-log' added.
// v10.22: 'sql-guard' and 'dep-audit' added.
// v10.31: the dispatchers 'pre-tool-router', 'post-tool-router', 'stop-router',
// 'session-start-router' (always on; they gate their modules by these ids).
// v10.32: 'capability-router' (prompt-router module, CAPABILITIES: line) and 'capability-pack'
// (session-start-router module, DOMAIN PACK line + index regen) — both in hooks/capability-router.js.
// v10.66: 'read-doc-guard' (pre-tool-router module) added.
const ALL_HOOKS = ['context-guard', 'post-tool-monitor', 'tool-failure-handler', 'tsc-check', 'pre-commit-gate', 'session-start', 'session-stop', 'precompact-reflect', 'auto-formatter', 'statusline', 'bash-safety-gate', 'claudio', 'atlas-action-graph', 'path-validator', 'user-rejection-log', 'session-reminders', 'open-ended-scope-guard', 'preview-health-gate', 'system-detect', 'deletion-guard', 'archived-skill-offer', 'web-intent-router', 'app-intent-router', 'fetch-cascade-router', 'local-llm-gate', 'intent-classifier', 'compact-checkpoint', 'output-compress', 'turn-end-check', 'harness-event-log', 'sql-guard', 'dep-audit', 'pre-tool-router', 'post-tool-router', 'stop-router', 'session-start-router', 'firecrawl-402-gate', 'capability-router', 'capability-pack', 'skill-gap', 'project-trash', 'lesson-advisory', 'idle-wrap', 'self-check-gate', 'read-doc-guard', 'memory-home', 'ensure-frontend-mcp', 'auto-continue', 'code-mode-autoapprove'];
// These reach outside ~/.claude (move files, start a session, go online), so each is off until its id is in ATLAS_ENABLED_HOOKS:
//   memory-home          moves a project's memory folder into the notes vault (Windows only)
//   ensure-frontend-mcp  adds five UI servers to the .mcp.json of a frontend project, once per project
//   auto-continue        at 70% context, starts a headless `claude -p` that goes on from the handoff
//   skill-gap            looks up a word of your prompt on skills.sh, only if it is already part of a public skill name
//   code-mode-autoapprove  allows the one command that opens another Claude session in a terminal tab, without a prompt
const OFF_BY_DEFAULT = new Set(['memory-home', 'ensure-frontend-mcp', 'auto-continue', 'skill-gap', 'code-mode-autoapprove']);
const HOOK_PROFILES = {
  minimal: new Set(['context-guard']),
  medium: new Set(ALL_HOOKS.filter(h => h !== 'tsc-check')),
  standard: new Set(ALL_HOOKS),
};

function getActiveProfile() {
  return (process.env.ATLAS_HOOK_PROFILE || 'standard').toLowerCase();
}

function isHookEnabled(hookId) {
  const profile = getActiveProfile();
  const allowed = HOOK_PROFILES[profile] || HOOK_PROFILES.standard;
  if (!allowed.has(hookId)) return false;

  const ids = (name) => (process.env[name] || '').split(',').map(s => s.trim()).filter(Boolean);
  if (OFF_BY_DEFAULT.has(hookId) && !ids('ATLAS_ENABLED_HOOKS').includes(hookId)) return false;
  const disabled = ids('ATLAS_DISABLED_HOOKS');
  return !disabled.includes(hookId);
}

// ── Thresholds (cached) ────────────────────────────────────────────
let _thresholdsCache = null;

function loadThresholds() {
  if (!_thresholdsCache) {
    _thresholdsCache = JSON.parse(
      fs.readFileSync(path.join(HOOKS_DIR, 'context-thresholds.json'), 'utf8')
    );
  }
  return _thresholdsCache;
}

// ── File operations ────────────────────────────────────────────────
function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    // Permission or disk errors — stderr is the last-resort channel
    process.stderr.write(`[ATLAS] ensureDir failed: ${dir} — ${err.code || err.message}\n`);
  }
}

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

// v10.31 (audit F23): write-beside-then-rename with a PID-suffixed temp name.
// Two hook processes of the same session writing the same state file used a
// fixed `.tmp` name and left 34 `*.corrupt.*` files behind (torn JSON). Pattern
// after npm/write-file-atomic (temp = target + pid + counter, rename over).
let _tmpSeq = 0;
function writeFileAtomic(filePath, text) {
  const tmp = `${filePath}.tmp.${process.pid}.${++_tmpSeq}`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch (_) { /* already gone */ }
    throw err;
  }
}

function writeJsonSafe(filePath, data, indent) {
  try {
    if (skipsLog(filePath)) return;
    writeFileAtomic(filePath, JSON.stringify(data, null, indent));
  } catch (err) {
    // Fail-open: don't crash. Log to stderr (not to logs dir — avoids circular failure)
    process.stderr.write(`[ATLAS] writeJsonSafe failed: ${filePath} — ${err.code || err.message}\n`);
  }
}

function appendLine(filePath, line) {
  try {
    if (skipsLog(filePath)) return;
    fs.appendFileSync(filePath, line + '\n');
  } catch (err) {
    process.stderr.write(`[ATLAS] appendLine failed: ${filePath} — ${err.code || err.message}\n`);
  }
}

function rotateIfLarge(filePath, maxBytes = 2_000_000) {
  try {
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > maxBytes) {
      fs.renameSync(filePath, filePath + '.bak');
    }
  } catch (err) {
    // Windows EBUSY (file locked) or permission errors — log and continue
    process.stderr.write(`[ATLAS] rotateIfLarge failed: ${filePath} — ${err.code || err.message}\n`);
  }
}

// ── Stdin reader ───────────────────────────────────────────────────
// All hooks read JSON from stdin. This helper collects it and parses.
// Captures hook_event_name so the output helpers below can emit the
// correct hookSpecificOutput envelope without every caller passing it.
let _hookEventName = null;
let _payload = {};
/** Remember whose payload this process is handling. readStdin does it; an entry point that parses stdin itself calls it. */
function notePayload(data) { _payload = data || {}; }
function readStdin(callback) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => input += chunk);
  process.stdin.on('end', () => {
    try {
      const data = JSON.parse(input);
      _hookEventName = data.hook_event_name || null;
      notePayload(data);
      callback(data);
    } catch (err) {
      // Fail open — never block on parse errors, but leave a trace for debugging
      process.stderr.write(`[ATLAS] readStdin JSON parse failed: ${err.message} (${input.length} bytes)\n`);
      process.exit(0);
    }
  });
}

// ── Output helpers ─────────────────────────────────────────────────
// v8.14.0 audit fix: both helpers previously emitted shapes the harness
// silently drops — blockTool nested `decision`/`reason` inside
// hookSpecificOutput (only `permissionDecision`/`permissionDecisionReason`
// are recognized there), and injectContext used a bare top-level
// {additionalContext} (unrecognized key). Every block/context message routed
// through them was a no-op. Shapes below match the current hooks reference.

// PreToolUse: deny a tool call
function blockTool(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: _hookEventName || 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
}

// Any context-capable event (PreToolUse, PostToolUse, PostToolUseFailure,
// UserPromptSubmit, SessionStart, Stop): inject context for the agent.
// Event name is taken from the stdin payload; optional 2nd arg overrides.
function injectContext(message, hookEventName) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: hookEventName || _hookEventName || 'PostToolUse',
      additionalContext: message,
    },
  }));
}

// ── Hook health + denial telemetry ─────────────────────────────────
// instrumentHook: call ONCE at the top of a JS hook. Registers a process-exit
// handler that appends a timing record to hook-health.jsonl — works no matter
// how the hook exits (process.exit() inside a stdin callback, or natural
// event-loop drain). This gives per-hook health for every instrumented hook,
// not just post-tool-monitor.
// v10.31 (audit F23): hook-health.jsonl rotates DAILY, keeping 7 dated files
// (hook-health-YYYY-MM-DD.jsonl), so /observe can answer a 14-day latency
// question instead of seeing <1 day. One stat per process; the rename happens
// in the first process of a new day, fail-open under a concurrent writer.
const HEALTH_KEEP_DAYS = 7;
function rotateHealthDaily(file) {
  let st;
  try { st = fs.statSync(file); } catch (_) { return; }
  const day = (d) => new Date(d).toISOString().slice(0, 10);
  const fileDay = day(st.mtimeMs);
  if (fileDay === day(Date.now())) return;
  try { fs.renameSync(file, file.replace(/\.jsonl$/, `-${fileDay}.jsonl`)); } catch (_) { return; }
  try {
    const dir = path.dirname(file);
    const dated = fs.readdirSync(dir).filter((n) => /^hook-health-\d{4}-\d{2}-\d{2}\.jsonl$/.test(n)).sort();
    for (const old of dated.slice(0, Math.max(0, dated.length - HEALTH_KEEP_DAYS))) {
      fs.renameSync(path.join(dir, old), path.join(os.tmpdir(), `${old}.${Date.now()}`)); // never delete: parked in tmp
    }
  } catch (_) { /* non-critical */ }
}

function instrumentHook(hookId) {
  const start = Date.now();
  process.on('exit', () => {
    try {
      const file = path.join(paths.logs, 'hook-health.jsonl');
      if (skipsLog(file)) return;
      rotateHealthDaily(file);
      fs.appendFileSync(
        file,
        JSON.stringify({
          ts: new Date().toISOString(),
          hook: hookId,
          duration_ms: Date.now() - start,
          exit_code: process.exitCode || 0,
        }) + '\n'
      );
    } catch (_) { /* non-critical */ }
  });
}

// Auto-instrument: any hook that requires this module gets per-hook health
// timing emitted on exit, keyed by the entry script's basename — zero per-hook
// wiring. post-tool-monitor self-logs with richer per-tool data, so skip it.
(function autoInstrumentHook() {
  try {
    const entry = process.argv[1] || '';
    if (!entry) return;
    // `node -e '<script>' <arg>` puts the ARG in argv[1], not a script path —
    // that wrote junk hook names (session ids, file paths) into hook-health.jsonl.
    // Only instrument real .js entry scripts (v10.2 audit, 2026-07-24).
    if (!entry.endsWith('.js')) return;
    // v10.36 (audit 2026-11-06 #16): only a HOOK run is hook health. A self-test run
    // (ATLAS_HOOK_FIXTURE=1), a *.test.js file and a script outside hooks/ (build-capability-index,
    // scratch replays) wrote rows no reader could tell from real ones — the rows carry no session.
    if (process.env.ATLAS_HOOK_FIXTURE === '1' || entry.endsWith('.test.js')) return;
    const rel = path.relative(HOOKS_DIR, path.resolve(entry));
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return;
    const hookId = path.basename(entry, '.js');
    if (hookId === 'post-tool-monitor' || hookId === 'lib') return;
    instrumentHook(hookId);
  } catch (_) { /* non-critical */ }
})();

// isFixtureSession: a hook self-test run (scripts/hook-fixtures.js, scripts/smoke-test.sh,
// the *.test.js harnesses). Their denials are rehearsals, not the user's decisions, and they
// were 34% of user-rejections.jsonl on 2026-11-05 (audit F32) — /observe and
// drift-proposer.js read that log. The fixtures set ATLAS_HOOK_FIXTURE=1; the session-id
// prefixes cover older runners that only set a fixture session id. v10.36 (audit 2026-11-06
// #16): + `smoke` without the dash, `test-smoke*` (smoke-test.sh's payloads) and `probe-*`
// (one-off audit probes) — none of them can collide with a real session id, which is a UUID.
// cleanup-config.json `session-reminders-*` rules use the same prefixes.
function isFixtureSession(sessionId) {
  if (process.env.ATLAS_HOOK_FIXTURE === '1') return true;
  return /^(fixture|smoke|test-smoke|probe-)/i.test(String(sessionId || process.env.CLAUDE_SESSION_ID || ''));
}

// Probe hygiene (WP0.5, v10.76): a headless probe or canary must leave nothing in the telemetry ATLAS measures
// itself with, while its hooks behave exactly as they do live. isFixtureSession cannot carry that alone: under it
// project-trash, proposals-surface and idle-wrap return null. So for a session whose cwd is in ~/atlas-runs only the log
// writes are dropped, in appendLine and writeJsonSafe, by file name. Three of those files are also read back, so a probe
// differs there: a failure count (error-patterns, tool-health) does not grow during it, and with no session-end row a
// second session end writes a second handoff. Test those two in a temporary home.
// Per-call hooks go by the cwd in their own payload (the plan's rule), so a session that changes folder changes sides with
// it; session-end and idle-wrap go by the folder it started in. A probe therefore stays in its run folder.
// Opt-in on purpose: a name that is not listed is always written. The unlisted ones are state or a record of something
// that really happened (security-bypass, hook-errors, cleanup, project-trash, idle-wrap). A new telemetry log goes here.
const PROBE_ROOT = path.join(os.homedir(), 'atlas-runs');
const PROBE_SKIPS = new Set([
  'harness-events.jsonl', 'lesson-hits.jsonl', 'tool-failures.jsonl', 'user-rejections.jsonl', 'skill-usage.jsonl',
  'subagent-stats.jsonl', 'scheduled-outcomes.jsonl', 'session-end.jsonl', 'delegations.jsonl',
  'hook-health.jsonl', 'action-graph-stats.jsonl', 'local-llm-candidates.jsonl', 'digest-hits.jsonl',
  'output-compress.jsonl', 'capability-suggestions.jsonl', 'skill-gap.jsonl', 'self-check-gate.jsonl',
  'self-check-observe.jsonl', 'turn-end-check.jsonl', 'preview-health-gate.jsonl', 'context-guard.jsonl',
  'intent-classifier.jsonl', 'tool-health.json', 'tool-call-counts.json', 'error-patterns.json', 'safety-hook-counts.json',
]);

/** True for ~/atlas-runs and anything under it: either slash, Git Bash's /c/ spelling, any case. */
function inRunFolder(cwd) {
  if (!cwd) return false;
  const rel = path.relative(PROBE_ROOT.toLowerCase(), path.resolve(String(cwd).replace(/^\/([a-z])(?=\/)/i, '$1:')).toLowerCase());
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** Is this process working for a probe? No payload (task-outcome, crun, the action-graph CLI) → the folder it runs in. */
function isProbeRun() {
  return isFixtureSession(_payload.session_id) || inRunFolder(_payload.cwd || process.cwd());
}

function skipsLog(filePath) {
  return PROBE_SKIPS.has(path.basename(filePath)) && path.dirname(path.resolve(filePath)) === paths.logs && isProbeRun();
}

// redactCommand: the first `max` chars of a shell command with credential-shaped values
// masked — the leak-patterns classes, then the value of every KEY=value token — so a
// denial row can say WHAT was denied without the log becoming a secret store.
function redactCommand(command, max = 80) {
  let s = String(command || '').replace(/\s+/g, ' ').trim();
  try {
    for (const [, re] of require('./lib/leak-patterns').WRITE_PATTERNS) {   // incl. Bearer / Basic headers and URL passwords
      s = s.replace(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'), '***');
    }
  } catch (_) { /* leak-patterns absent → the KEY=value mask below still applies */ }
  s = s.replace(/(^|[\s"'])([A-Za-z_][\w-]*)=(["']?)[^\s"']*\3/g, '$1$2=***');
  return s.slice(0, max);
}

// logDenial: record a permission denial to user-rejections.jsonl. Called by
// PreToolUse guard hooks at their block branch — captures denials that never
// reach the PostToolUseFailure path (because the tool never runs).
// `extra.command` → redacted 80-char prefix; `extra.session_id` → the payload's id
// (CLAUDE_SESSION_ID is not set for every hook process). Fixture runs are not logged.
function logDenial(hookId, tool, reason, extra = {}) {
  const sessionId = extra.session_id || process.env.CLAUDE_SESSION_ID || null;
  if (isFixtureSession(sessionId)) return;
  appendLine(
    path.join(paths.logs, 'user-rejections.jsonl'),
    JSON.stringify({
      ts: new Date().toISOString(),
      tool: tool || '?',
      session: sessionId ? String(sessionId).slice(0, 16) : null,
      session_id: sessionId,
      signal: 'pre-hook-deny',
      hook: hookId,
      reason: String(reason || '').slice(0, 200),
      command: extra.command ? redactCommand(extra.command) : undefined,
    })
  );
}

// firstTimeThisSession: true the first time `key` is asked in a session, false afterwards — for
// advisories whose text is worth its tokens once (audit 2026-11-13 #16 #17: two hooks re-injected
// 1.3-1.4 KB on every match). State lives in cache/session-reminders-<session>.json, which already
// has a cleanup rule. Fail-open: no session id, or an unwritable cache → true.
function firstTimeThisSession(sessionId, key) {
  if (!sessionId) return true;
  const file = path.join(paths.cache, `session-reminders-${sessionId}.json`);
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { /* no state yet */ }
  if (state[key]) return false;
  state[key] = new Date().toISOString();
  try { fs.writeFileSync(file, JSON.stringify(state)); } catch (_) { /* fail-open */ }
  return true;
}

// logModuleError: a router module that throws (at require or at run time) used to vanish —
// the router caught it silently and the hook-health row still said exit 0 (audit 2026-11-13 #14).
// One line per failure in logs/hook-errors.log; never throws.
function logModuleError(router, moduleId, err) {
  appendLine(
    path.join(paths.logs, 'hook-errors.log'),
    `[${new Date().toISOString()}] ${router}/${moduleId}: ${String((err && err.stack) || err).split('\n').slice(0, 3).join(' | ').slice(0, 400)}`
  );
}

module.exports = {
  paths,
  vaultRoot,
  logModuleError,
  firstTimeThisSession,
  loadThresholds,
  ensureDir,
  readJsonSafe,
  writeJsonSafe,
  writeFileAtomic,
  appendLine,
  rotateIfLarge,
  readStdin,
  blockTool,
  injectContext,
  getActiveProfile,
  isHookEnabled,
  HOOK_PROFILES,
  logDenial,
  isFixtureSession,
  notePayload,
  isProbeRun,
  skipsLog,
  inRunFolder,
  PROBE_ROOT,
  redactCommand,
};
