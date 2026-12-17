#!/usr/bin/env node
/**
 * bash-safety-gate.js — PreToolUse hook for Bash: the unified bash safety gate.
 *
 * Node port (v10.15, 2026-09-02) of the vendored cctools `bash_hook.py` and the
 * five modules it imported (`command_utils`, `rm_block_hook`,
 * `env_file_protection_hook`, `git_add_block_hook`, `git_checkout_safety_hook`,
 * `git_commit_block_hook`). The Python files stay in hooks/cctools-safety-hooks/
 * as the reference implementation — unwired — and
 * `node hooks/bash-safety-gate.test.js --diff` runs BOTH gates on the same
 * command corpus in the same sandbox and asserts identical decisions, reasons
 * and counter bumps. Edit this file only with that differential green.
 *
 * Why a port: this hook runs on EVERY Bash call, and a Python process costs
 * ~2x a Node process to create here (v10.14 measured 106–150 ms per call for
 * the Python gate; see SYSTEM_CHANGELOG [10.15.0] for the after-numbers).
 *
 * Semantics are byte-for-byte with the Python, quirks included, with FIVE declared
 * divergences. (1) v10.15.2: a NEWLINE separates commands exactly like `;`. The Python
 * never split on one, so a second-line `rm` / `git add -A` / `git checkout -f` was
 * never seen and `git status<newline>anything` read as routine git. The differential
 * hands the reference the same command with `;` for every `\n`. (2) v10.19: the rm
 * check resolves the program a command runs (see isRmCommand): wrappers such as
 * `sudo`, `env`, `timeout`, `xargs`, leading `VAR=x`, quoted or escaped or path
 * forms of `rm`, `sh -c` / `eval` scripts, `find -delete` and `find -exec rm` are
 * blocked. The differential hands the reference the bare `rm` form. (3) v10.31 (F18):
 * a `.env` hit must be path-shaped (see checkEnvFileAccess). (4) 2026-11-06: inline code
 * that deletes — `node -e`, `python -c`, `deno eval`, `bun -e` calling rmSync, unlinkSync,
 * fs.rm, shutil.rmtree, os.remove … — is denied (see checkInlineDelete); the reference
 * approves it, so the differential asserts node=deny / py=approve. (5) 2026-11-06: program
 * resolution also looks past shell keywords and group openers — `do rm "$f"`, `then rm x`,
 * `(rm x)`, `{ rm x; }`, `! rm x` (see COMMAND_PREFIX); the reference approves these, and the
 * differential asserts node=deny / py=approve. Otherwise:
 *   - the checks are QUOTE-BLIND: `grep "a|rm b"` is split on `|` and the
 *     `rm b` half is blocked, while `echo 'do not rm this'` passes (no operator);
 *     a newline inside quotes or a heredoc body splits the same way;
 *   - `RM foo` passes (the name match is case-sensitive), and so does a wrapper
 *     option that takes a value but is not in WRAPPER_OPTIONS;
 *   - Python `re` semantics are reproduced by py() below (Unicode \b \w \s,
 *     `.` = anything but \n, `$` = end or before a final newline) rather than
 *     hand-translated, so every pattern here is the Python source verbatim.
 *
 * Decision protocol (same as the Python): block > ask > allow. Deny and ask use
 * the hookSpecificOutput envelope; allow prints the top-level
 * {"decision":"approve"} the Python printed. Counters in
 * logs/safety-hook-counts.json keep the Python function names as keys
 * (`check_rm_command` … `git_routine_allowlist`) so /observe §2 is unchanged.
 * Node-only additions: denials also land in logs/user-rejections.jsonl,
 * lib.js writes a hook-health row per call (the Python had no telemetry), and
 * divergence #4 counts under its own key, `check_inline_delete`.
 *
 *   BYPASS_SAFETY_HOOKS=1          approve everything, row in logs/security-bypass.jsonl
 *   ATLAS_DISABLE_GIT_ALLOWLIST=1  routine-git fast path off (git checks always run)
 *   NOT gated by ATLAS_HOOK_PROFILE / isHookEnabled — safety checks always run.
 *
 * Wired (v10.31) through hooks/pre-tool-router.js, which calls decide() in-process as an
 * `always: true` module (v10.36, audit 2026-11-06 #14 — before that the router profile-gated it).
 * v10.36 (#13): the PowerShell tool goes through the same checks — its command text is read the
 * Bash way, so `rm` (a PowerShell alias), `cat .env` and the git rules hold there too.
 * `Remove-Item` and the other Windows-only forms are hooks/shell-policy.js (2026-11-13), which
 * runs right after this gate and holds every rule the Python reference never had.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { paths, logDenial, notePayload, skipsLog } = require('./lib');

// ── Python-regex fidelity layer ───────────────────────────────────────
// Every pattern below is the Python source pattern, verbatim. py() rewrites the
// escapes whose meaning differs between Python `re` (str patterns) and JS so the
// compiled RegExp matches exactly what the Python matched:
//   \s \S    Python's str.isspace() set (has \x1c-\x1f \x85; lacks \ufeff)
//   \w \W    Unicode letters / digits / underscore, not ASCII-only
//   \b       Unicode word boundary (lookarounds over that class)
//   \d \D    Unicode decimal digits
//   .        any character except \n (JS `.` also excludes \r \u2028 \u2029)
//   $        end of string OR just before a final \n
//   \' \" \` Python identity escapes that JS unicode mode rejects → bare char
// Everything compiles with the u flag so classes and case folding are Unicode
// (Python's IGNORECASE [a-z] matches U+212A KELVIN SIGN; so does /[a-z]/iu).
//
// Two builds per pattern, picked per INPUT. The Unicode \b/\w rewrite needs
// \p{L}\p{N} property classes, and V8 spends ~1.2 ms compiling each such regex
// on its first execution — 60+ of them per hook call cost ~80 ms, more than the
// Python it replaces. On pure-ASCII input (every real command) Python's \b \w
// \d ARE the ASCII ones, so an ASCII-escape build of the same pattern is
// exactly equivalent and compiles in microseconds; the property-class build is
// compiled lazily, only when a command contains a non-ASCII character. The
// test suite sweeps every registered pattern over an ASCII corpus and asserts
// the two builds agree.
const PY_WS = '\\t\\n\\v\\f\\r \\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const PY_W_UNICODE = '\\p{L}\\p{N}_';
const PY_W_ASCII = 'A-Za-z0-9_';
const boundary = (w) => `(?:(?<![${w}])(?=[${w}])|(?<=[${w}])(?![${w}]))`;
const JS_SYNTAX = new Set(['^', '$', '\\', '.', '*', '+', '?', '(', ')', '[', ']', '{', '}', '|', '/']);

function transpile(src, unicode) {
  const W = unicode ? PY_W_UNICODE : PY_W_ASCII;
  const D = unicode ? '\\p{Nd}' : '0-9';
  let out = '';
  let inClass = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') {
      const n = src[++i];
      if (n === undefined) throw new Error(`py(): trailing backslash in /${src}/`);
      if (n === 's') out += inClass ? PY_WS : `[${PY_WS}]`;
      else if (n === 'w') out += inClass ? W : `[${W}]`;
      else if (n === 'd') out += inClass ? D : `[${D}]`;
      else if (n === 'b') out += inClass ? '\\x08' : (unicode ? boundary(W) : '\\b');
      else if (n === 'S' || n === 'W' || n === 'D' || n === 'B') {
        if (inClass) throw new Error(`py(): \\${n} inside a class is unsupported in /${src}/`);
        if (n === 'S') out += `[^${PY_WS}]`;
        else if (n === 'W') out += `[^${W}]`;
        else if (n === 'D') out += `[^${D}]`;
        else out += unicode ? `(?!${boundary(W)})` : '\\B';
      } else if ('ntrfvxu'.includes(n)) out += '\\' + n;           // same escape in both engines
      else if (/[A-Za-z0-9]/u.test(n)) throw new Error(`py(): unsupported escape \\${n} in /${src}/`);
      else if (JS_SYNTAX.has(n) || (inClass && n === '-')) out += '\\' + n;
      else out += n;                                              // \' \" \` … → literal
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      out += c;
      continue;
    }
    if (c === '[') {
      inClass = true;
      out += c;
      if (src[i + 1] === '^') { out += '^'; i++; }
      if (src[i + 1] === ']') throw new Error(`py(): leading ] in a class is unsupported in /${src}/`);
      continue;
    }
    if (c === '.') { out += '[^\\n]'; continue; }
    if (c === '$') { out += '(?=\\n?$)'; continue; }
    out += c;
  }
  if (inClass) throw new Error(`py(): unterminated class in /${src}/`);
  return out;
}

const ASCII_ONLY = /^[\x00-\x7f]*$/;
let lastInput = null;
let lastAscii = true;
function isAsciiOnly(s) {
  if (s !== lastInput) { lastInput = s; lastAscii = ASCII_ONLY.test(s); }
  return lastAscii;
}

const PATTERNS = [];   // every py() call as [src, flags] — the test suite's tier-equivalence sweep reads it
function pyTiers(src, flags = '') {
  return { fast: new RegExp(transpile(src, false), flags + 'u'), slow: new RegExp(transpile(src, true), flags + 'u') };
}

// Returns a RegExp when the pattern has no input-dependent escape, else a
// { test } object that routes each input to the right build.
function py(src, flags = '') {
  const fastSrc = transpile(src, false);
  const slowSrc = transpile(src, true);
  const fast = new RegExp(fastSrc, flags + 'u');
  PATTERNS.push([src, flags]);
  if (fastSrc === slowSrc) return fast;
  let slow = null;
  return {
    test: (s) => (isAsciiOnly(s) ? fast : (slow || (slow = new RegExp(slowSrc, flags + 'u')))).test(s),
  };
}

// For split() / matchAll() call sites, which need a real RegExp.
function pyRe(src, flags = '') {
  const re = py(src, flags);
  if (!(re instanceof RegExp)) throw new Error(`pyRe(): /${src}/ has input-dependent escapes; use py() and .test()`);
  return re;
}

// Python str.strip() / str.split() / str.split(None, 1) over the same whitespace set.
const WS_LEAD = new RegExp(`^[${PY_WS}]+`, 'u');
const WS_TRAIL = new RegExp(`[${PY_WS}]+$`, 'u');
const WS_RUN = new RegExp(`[${PY_WS}]+`, 'u');
const pyStrip = (s) => s.replace(WS_LEAD, '').replace(WS_TRAIL, '');
function pySplit(s) {
  const t = pyStrip(s);
  return t ? t.split(WS_RUN) : [];
}
const pyNormalize = (s) => pySplit(s).join(' ');   // ' '.join(s.strip().split())
function pySplitOnce(s) {
  const t = s.replace(WS_LEAD, '');
  if (!t) return [];
  const m = WS_RUN.exec(t);
  if (!m) return [t];
  const head = t.slice(0, m.index);
  const tail = t.slice(m.index + m[0].length);
  return pyStrip(tail) ? [head, tail] : [head];
}

// ── command_utils.py ──────────────────────────────────────────────────

// v10.15.2: a newline is a command separator, exactly like `;` — the one declared
// divergence from the Python, which splits on `\s*(?:&&|\|\||[;&|])\s*` only, so a
// second-line `rm`, `git add -A` or `git checkout -f` never started a subcommand and
// `git status<newline>anything` read as ONE routine git command. Quote-blind like the
// other operators: a newline inside quotes or a heredoc body splits too. The differential
// compares this gate's reading of `\n` with the reference's reading of `;`.
const OPERATOR_SPLIT = pyRe('\\s*(?:&&|\\|\\||[;&|\\n])\\s*');
const OPERATOR_SPLIT_KEEP = pyRe('(\\s*(?:&&|\\|\\||[;&|\\n])\\s*)');
const OPERATOR_AT_START = pyRe('^\\s*(?:&&|\\|\\||[;&|\\n])\\s*');
const BACKTICK_SUBSHELL = pyRe('`([^`]+)`', 'g');
const ALIAS_SKIP = new Set(['git', 'rm', 'cat', 'less', 'nano', 'vim']);

// Alias table: `$SHELL -c 'source ~/.bashrc; alias'`, loaded lazily at most
// once per process, exactly like the Python (a fresh spawn per hook call —
// ~45 ms here; no on-disk cache, because the Python had none and an alias
// defined a second ago must be seen). Empty on any failure.
//
// Static short-circuit (v10.15.1): the spawn is skipped only when its result
// is provable without it — $SHELL is bash, BASH_ENV is unset (a non-interactive
// bash sources it before `-c`), and ~/.bashrc is absent or *inert*: nothing but
// blank lines, comments and plain `[export] NAME=value` assignments whose value
// has no whitespace, operator, paren or backtick. Such a file can neither define
// an alias nor write a line to stdout (the loader parses ALL of the shell's
// stdout, so an rc that echoes `X=y` would turn that into an alias), so `alias`
// prints nothing and the table is {} either way. Everything else — source / `.`,
// eval, exec, command substitution, a quoted value with spaces, zsh/sh, an
// unreadable rc, a HOME that Node cannot map to what bash resolves `~` to —
// keeps the spawn: an allowlist of provably-silent lines, not a blocklist of
// dangerous ones. Nothing is cached, so nothing can go stale.
const INERT_RC_LINE = /^\s*(?:#.*|(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*=[^\s;&|`()<>]*(?:\s+#.*)?)?$/u;
function rcIsInert(text) {
  return text.replace(/^\uFEFF/u, '').split(/\r?\n/u).every((line) => INERT_RC_LINE.test(line));
}
// The directory bash resolves `~` to in `$SHELL -c`: $HOME when set — MSYS bash
// always exports it and converts it to C:\… form for a native child such as this
// one; the /c/… form is mapped too. With HOME unset, bash on POSIX falls back to
// passwd exactly as os.homedir() does; on Windows the fallback is the MSYS
// install's nsswitch `db_home` choice, so it is declared unmappable there, like
// an MSYS-root-relative /home/x — null keeps the spawn.
function bashHomeDir(env) {
  const home = env.HOME;
  if (!home) {
    if (process.platform === 'win32') return null;
    try { return os.homedir(); } catch (_) { return null; }
  }
  if (process.platform !== 'win32') return home;
  const drive = /^\/([A-Za-z])(?=\/|$)/u.exec(home);
  if (drive) return `${drive[1].toUpperCase()}:${home.slice(2) || '/'}`;
  return /^[A-Za-z]:/u.test(home) ? home : null;
}
function aliasSpawnNeeded(env) {
  const shell = env.SHELL || '/bin/bash';
  if (!/(?:^|[\\/])bash(?:\.exe)?$/iu.test(shell)) return true;
  if (env.BASH_ENV) return true;
  const home = bashHomeDir(env);
  if (home === null) return true;
  let rc;
  try { rc = fs.readFileSync(path.join(home, '.bashrc'), 'utf8'); }
  catch (e) { return e.code !== 'ENOENT'; }                        // absent → `source` fails silently → {}
  return !rcIsInert(rc);
}
let aliasCache = null;
function loadAliasCache() {
  if (aliasCache !== null) return aliasCache;
  aliasCache = {};
  if (!aliasSpawnNeeded(process.env)) return aliasCache;
  const shell = process.env.SHELL || '/bin/bash';
  try {
    const script = shell.includes('zsh') ? 'source ~/.zshrc 2>/dev/null; alias' : 'source ~/.bashrc 2>/dev/null; alias';
    const r = spawnSync(shell, ['-c', script], {
      encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'],
      env: Object.assign({}, process.env, { PS1: '', TERM: 'dumb' }),
    });
    if (r.error) return aliasCache;                             // ENOENT / timeout → {} (Python: exception → pass)
    let output = (r.stdout || '').replace(/\r\n?/gu, '\n');     // text=True universal newlines
    output = output.replace(/\x1b\][^\x07]*\x07/gu, '').replace(/\x1b\[[0-9;]*[a-zA-Z]/gu, '');
    for (let line of pyStrip(output).split('\n')) {
      line = pyStrip(line);
      if (!line) continue;
      if (line.startsWith('alias ')) line = line.slice(6);
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const name = pyStrip(line.slice(0, eq));
      let value = pyStrip(line.slice(eq + 1));
      if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) value = value.slice(1, -1);
      if (name) aliasCache[name] = value;
    }
  } catch (_) { /* fail silently, empty cache */ }
  return aliasCache;
}

function expandAlias(command) {
  const parts = pySplitOnce(command);
  if (!parts.length) return command;
  const first = parts[0];
  const rest = parts.length > 1 ? parts[1] : '';
  if (ALIAS_SKIP.has(first) || first.includes('/')) return command;
  const cache = loadAliasCache();
  if (Object.prototype.hasOwnProperty.call(cache, first)) return pyStrip(`${cache[first]} ${rest}`);
  return command;
}

function expandCommandAliases(command) {
  if (!command) return command;
  const result = [];
  for (const part of command.split(OPERATOR_SPLIT_KEEP)) {
    if (OPERATOR_AT_START.test(part)) result.push(part);
    else if (pyStrip(part)) result.push(expandAlias(pyStrip(part)));
    else result.push(part);
  }
  return result.join('');
}

function extractSubcommands(command) {
  if (!command) return [];
  return command.split(OPERATOR_SPLIT).map(pyStrip).filter(Boolean);
}

// Balanced-paren scan over code points (Python indexes code points, JS strings
// index UTF-16 units — an emoji inside a subshell would otherwise shift the skip).
function extractBalancedParenContent(cps, startIdx) {
  if (startIdx >= cps.length || cps[startIdx] !== '(') return null;
  let depth = 0;
  for (let i = startIdx; i < cps.length; i++) {
    if (cps[i] === '(') depth++;
    else if (cps[i] === ')') {
      depth--;
      if (depth === 0) return cps.slice(startIdx + 1, i).join('');
    }
  }
  return null;
}

function extractSubshellCommands(command) {
  if (!command) return [];
  const found = [];
  const cps = Array.from(command);
  let i = 0;
  while (i < cps.length - 1) {
    if (cps[i] === '$' && cps[i + 1] === '(') {
      let inner = extractBalancedParenContent(cps, i + 1);
      if (inner !== null) {
        inner = pyStrip(inner);
        if (inner) found.push(inner);
        i += 2 + Array.from(inner).length + 1;   // Python quirk kept: skips by the STRIPPED length
        continue;
      }
    }
    i++;
  }
  for (const m of command.matchAll(BACKTICK_SUBSHELL)) {
    const inner = pyStrip(m[1]);
    if (inner) found.push(inner);
  }
  return found;
}

function extractAllCommands(command) {
  if (!command) return [];
  const all = extractSubcommands(command);
  for (const sub of extractSubshellCommands(command)) all.push(...extractAllCommands(sub));
  return all;
}

// ── rm_block_hook.py ──────────────────────────────────────────────────

const RM_ABSOLUTE_PATH = py('^/\\S*/rm\\b');
const RM_REASON =
  "Instead of using 'rm':\n " +
  '- MOVE files using `mv` to the TRASH directory in the CURRENT folder (create it if needed), \n' +
  "- Add an entry in a markdown file called 'TRASH-FILES.md' in the current directory, " +
  '  where you show a one-liner with the file name, where it moved, and the reason to trash it, e.g.:\n\n' +
  '```\n' +
  'test_script.py - moved to TRASH/ - temporary test script\n' +
  "data/junk.txt - moved to TRASH/ - data file we don't need\n" +
  '```';

// Declared divergence #2 (v10.19): resolve the program a command runs. The Python matched
// only a first token of `rm` or `/…/rm`, so `sudo rm`, `xargs rm`, `"rm" x`, `\rm`,
// `FOO=1 rm`, `bash -c "rm x"`, `eval "rm x"`, `find -delete` and `find -exec rm` passed.
// The Node gate peels wrappers before it compares the program name. Wrapper option arities
// are from OpenHands software-agent-sdk policy_rails.py _WRAPPER_OPTIONS (MIT), plus doas and
// xargs. Still token-level and quote-blind: no shell parser. The Python rule runs first, so
// this only adds blocks. The differential hands the reference the bare `rm` form.
const WRAPPER_OPTIONS = {
  env: { '-i': 0, '--ignore-environment': 0, '-u': 1, '--unset': 1, '-C': 1, '--chdir': 1 },
  sudo: { '-E': 0, '-H': 0, '-i': 0, '-n': 0, '-S': 0, '-u': 1, '--user': 1, '-g': 1, '--group': 1, '-D': 1, '--chdir': 1 },
  doas: { '-n': 0, '-s': 0, '-u': 1, '-C': 1 },
  builtin: {},
  command: { '-p': 0, '-v': 0, '-V': 0 },
  time: { '-p': 0 },
  timeout: { '--foreground': 0, '--preserve-status': 0, '--verbose': 0, '-k': 1, '--kill-after': 1, '-s': 1, '--signal': 1 },
  exec: { '-a': 1, '-c': 0, '-l': 0 },
  nice: { '-n': 1, '--adjustment': 1 },
  nohup: {},
  chroot: { '--userspec': 1, '--groups': 1, '--skip-chdir': 0 },
  busybox: {},
  toybox: {},
  setsid: { '-f': 0, '--fork': 0, '-c': 0, '--ctty': 0, '-w': 0, '--wait': 0 },
  stdbuf: { '-i': 1, '--input': 1, '-o': 1, '--output': 1, '-e': 1, '--error': 1 },
  strace: { '-f': 0, '-o': 1, '-e': 1, '-p': 1, '-s': 1 },
  xargs: { '-I': 1, '-L': 1, '-n': 1, '-P': 1, '-d': 1, '-E': 1, '-s': 1, '-a': 1, '--max-args': 1,
    '--max-procs': 1, '--delimiter': 1, '--arg-file': 1, '--max-lines': 1, '--max-chars': 1 },
};
const ASSIGNMENT_WRAPPERS = new Set(['env', 'sudo', 'doas']);
const PREFIX_OPERAND_WRAPPERS = { timeout: 1, chroot: 1 };   // DURATION / NEWROOT before the program
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/u;
const MAX_NEST = 8;
// Declared divergence #5 (2026-11-06): keywords and group openers that start a piece without being
// its program — a loop body (`do rm "$f"`), `then` / `else` / `elif` / `if` / `while` / `until`,
// `!`, `{ rm x; }`, and a `(` subshell opener, standalone or glued on (`(rm x)`). The Python matched
// none of them, so `for f in *; do rm "$f"; done` passed. Quote-blind like the rest: `grep -n "do rm"
// x` passes (no operator), while an operator inside quotes still splits (`echo "a; do rm b"`).
const COMMAND_PREFIX = new Set(['!', '{', 'if', 'then', 'else', 'elif', 'do', 'while', 'until']);

// `"rm"`, `\rm`, `/usr/bin/rm` and `rm.exe` all run rm. Case is kept: `RM` stays a parity quirk.
const programName = (token) => token.replace(/["'\\]/gu, '').split('/').pop().replace(/\.exe$/iu, '');

// { name, args } of the program the tokens run, or null (no program, or `command -v` lookup).
function resolveProgram(tokens) {
  let i = 0;
  let atStart = true;   // assignments lead a command only: `FOO=1 rm`, `do FOO=1 rm`
  while (i < tokens.length) {
    const token = tokens[i].replace(/^\(+/u, '');
    if (!token || COMMAND_PREFIX.has(token) || (atStart && ASSIGNMENT.test(token))) { i++; continue; }
    atStart = false;
    const name = programName(token);
    const opts = WRAPPER_OPTIONS[name];
    if (!opts) return { name, args: tokens.slice(i + 1) };
    i++;
    while (i < tokens.length) {
      const t = tokens[i];
      if (t === '--') { i++; break; }
      if (ASSIGNMENT_WRAPPERS.has(name) && ASSIGNMENT.test(t)) { i++; continue; }
      if (!t.startsWith('-') || t === '-') break;
      if (name === 'command' && (t === '-v' || t === '-V')) return null;
      i += 1 + (t.includes('=') ? 0 : (opts[t] || 0));
    }
    i += PREFIX_OPERAND_WRAPPERS[name] || 0;
  }
  return null;
}

function findDeletes(args) {
  for (let i = 0; i < args.length; i++) {
    const t = args[i].replace(/["'\\]/gu, '');
    if (t === '-delete') return true;
    if (/^-(?:exec|execdir|ok|okdir)$/u.test(t)) {
      const inner = resolveProgram(args.slice(i + 1));
      if (inner && inner.name === 'rm') return true;
    }
  }
  return false;
}

// The script that `sh -c` / `bash -lc` / `eval` runs, or null.
function nestedScript(resolved) {
  if (resolved.name === 'eval') return resolved.args.join(' ');
  if (!SHELLS.has(resolved.name)) return null;
  const at = resolved.args.findIndex((t) => /^-[A-Za-z]*c[A-Za-z]*$/u.test(t));
  return at < 0 ? null : resolved.args.slice(at + 1).join(' ');
}
const unquote = (s) => { const t = pyStrip(s); return /^(["']).*\1$/su.test(t) ? t.slice(1, -1) : t; };

function isRmCommand(singleCmd) {
  const normalized = pyNormalize(singleCmd);
  if (!normalized) return false;
  if (normalized === 'rm' || normalized.startsWith('rm ') || RM_ABSOLUTE_PATH.test(normalized)) return true;   // the Python rule
  const r = resolveProgram(pySplit(singleCmd));
  return !!r && (r.name === 'rm' || (r.name === 'find' && findDeletes(r.args)));
}

function rmIn(command, depth) {
  for (const cmd of extractAllCommands(command)) {
    if (isRmCommand(cmd)) return true;
    if (depth < MAX_NEST) {
      const r = resolveProgram(pySplit(cmd));
      const script = r && nestedScript(r);
      if (script && rmIn(unquote(script), depth + 1)) return true;
    }
  }
  return false;
}

function checkRmCommand(command) {
  return rmIn(command, 0) ? [true, RM_REASON] : [false, null];
}
checkRmCommand.counterKey = 'check_rm_command';

// ── inline-code delete (Node-only, declared divergence #4) ────────────

// 2026-11-06: `rm` was denied while `node -e "require('fs').rmSync(…)"` and
// `python -c "import shutil; shutil.rmtree(…)"` passed, although CLAUDE.md § Filesystem says
// NEVER delete — mv to /c/tmp/trash/. The Python reference has no such check and approves all of
// these; the differential asserts node=deny / py=approve for every INLINE_DELETE_ONLY payload.
// The command pieces are the rm check's — the quote-blind operator split, $()/backtick subshells,
// `sh -c` / `eval` scripts, wrappers / keywords / group openers peeled by resolveProgram — but a
// launcher's arguments are read as shell WORDS (quotes and escapes resolved) from the original
// text, because the quote-blind split has cut the inline code at every `;`, `|`, `&` or newline
// inside its quotes.
// Only the code word is scanned, so a script file run by name (`node scripts/x.js`), arguments
// after the code, and text that merely names a delete call (`grep -n "unlinkSync" x.js`,
// `rg rmtree`) pass. Token-level, not a JS/Python parser: `fs['rm' + 'Sync']`, an interpreter fed
// by a heredoc or a pipe, and `execSync('rm …')` are not seen, while a delete call quoted inside
// the code's own string literals (a gate test's fixture list) counts — run such a test from a
// file. A 90-day transcript replay (7,762 unique commands) fired on 8: 3 real deletes, 5 of those.
const INLINE_DELETE_CALL = new RegExp([
  '\\b(?:rm|rmdir|unlink)Sync\\b',                 // fs.rmSync(…), const { unlinkSync } = …, forEach(fs.rmdirSync)
  '\\b(?:rm|rmdir|unlink)\\s*\\(',                 // fs.rm( fsp.rm( promises.unlink( Path(p).unlink() os.rmdir( rm(
  '\\brmtree\\b',                                  // shutil.rmtree(…), from shutil import rmtree
  '\\bos\\.(?:remove|unlink|rmdir|removedirs)\\b', // os.remove(…), map(os.remove, files)
  '\\bDeno\\.remove(?:Sync)?\\b',                  // deno eval's own delete API
].join('|'), 'u');
const INLINE_DELETE_REASON =
  'Blocked: inline code that deletes files (`node -e`, `python -c`, `deno eval` or `bun -e` calling ' +
  'rmSync / unlinkSync / fs.rm / shutil.rmtree / os.remove / Path.unlink ...).\n\n' +
  'Never delete. MOVE the path to the trash with `mv` instead:\n' +
  `  mv <path> ${process.platform === 'win32' ? '/c' : ''}/tmp/trash/$(basename <path>)-$(date +%s)\n\n` +
  'Inline code that only reads, writes or renames is not blocked.';

// node / nodejs / bun take -e --eval -p --print -pe (or --eval=CODE); python* / py take -c, also
// in a cluster (-Ic) or glued (-cCODE); deno takes every word after `eval`. Names are matched
// case-insensitively and by basename (`/usr/bin/node`, `node.exe`, `C:\nodejs\node.exe`).
const LAUNCHERS = [[/^(?:node(?:js)?|bun)$/u, 'node'], [/^(?:python[\d.]*|py)$/u, 'python'], [/^deno$/u, 'deno']];
const NODE_EVAL_FLAG = /^(?:-e|--eval|-p|--print|-pe)$/u;
const NODE_EVAL_GLUED = /^--(?:eval|print)=/u;
const PY_CODE_FLAG = /^-[bBdEiIOPqRsSuvx]*c/u;
function launcherKind(word) {
  const name = word.replace(/["']/gu, '').split(/[\\/]/u).pop().replace(/\.exe$/iu, '').toLowerCase();
  const hit = LAUNCHERS.find(([re]) => re.test(name));
  return hit ? hit[1] : null;
}

// One shell word at s[i], quotes and escapes resolved by bash's rules, or word=null where the
// command ends there (end of text, `;` `&` `|` `(` `)`, a newline, or a `#` comment).
const WS_CHAR = new RegExp(`[${PY_WS}]`, 'u');
const NON_WS_RUN = new RegExp(`[^${PY_WS}]+`, 'gu');   // pySplit()'s tokens, with their offsets
const WORD_END = new RegExp(`[${PY_WS};&|()<>]`, 'u');
const COMMAND_END = new Set([';', '&', '|', '(', ')', '\n', '#']);
const DQ_ESCAPABLE = new Set(['$', '`', '"', '\\', '\n']);
function readWord(s, i) {
  while (i < s.length) {
    if (s[i] === '\\' && s[i + 1] === '\n') i += 2;                    // line continuation
    else if (s[i] === '<' || s[i] === '>') i += s[i + 1] === '&' ? 2 : 1;   // redirections: < > >> >& (2>&1)
    else if (s[i] !== '\n' && WS_CHAR.test(s[i])) i++;
    else break;
  }
  if (i >= s.length || COMMAND_END.has(s[i])) return { word: null, end: i };
  let word = '';
  while (i < s.length && !WORD_END.test(s[i])) {
    const c = s[i++];
    if (c === "'") {
      const close = s.indexOf("'", i);
      const stop = close < 0 ? s.length : close;
      word += s.slice(i, stop);
      i = stop + 1;
    } else if (c === '"') {
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && DQ_ESCAPABLE.has(s[i + 1])) i++;
        word += s[i++];
      }
      i++;
    } else if (c === '\\') {
      if (i < s.length && s[i] !== '\n') word += s[i];
      i++;
    } else word += c;
  }
  return { word, end: Math.min(i, s.length) };
}

// The inline code words of a launcher's command, read from s[i] to the end of that command.
function inlineCodes(kind, s, i) {
  const codes = [];
  let sawEval = false;
  for (let w = readWord(s, i); w.word !== null; w = readWord(s, i)) {
    i = w.end;
    const a = w.word;
    if (kind === 'deno') {
      if (sawEval) { if (!a.startsWith('-')) codes.push(a); }
      else if (a === 'eval') sawEval = true;
      else if (!a.startsWith('-')) break;                                 // deno run / task / …
      continue;
    }
    if (kind === 'node' && NODE_EVAL_GLUED.test(a)) { codes.push(a.slice(a.indexOf('=') + 1)); continue; }
    const py = kind === 'python' ? PY_CODE_FLAG.exec(a) : null;
    if (py && py[0] !== a) { codes.push(a.slice(py[0].length)); break; }   // -cCODE
    if (py || (kind === 'node' && NODE_EVAL_FLAG.test(a))) {
      const code = readWord(s, i);
      if (code.word === null) break;
      codes.push(code.word);
      i = code.end;
      if (py) break;                                                      // the rest is sys.argv
    } else if (kind === 'python' && (a === '-' || a === '--' || a.startsWith('-m'))) break;   // stdin / module run
  }
  return { codes, end: i };
}

// The script that `sh -c` / `bash -lc` / `eval` runs, read from s[i] as shell words — rmIn's
// nestedScript() with the quotes resolved, so `bash -c "node -e \"…\""` hands on `node -e "…"`.
function shellScript(name, s, i) {
  const words = [];
  for (let w = readWord(s, i); w.word !== null; w = readWord(s, w.end)) words.push(w);
  if (!words.length) return null;
  const end = words[words.length - 1].end;
  if (name === 'eval') return { script: words.map((w) => w.word).join(' '), end };
  const at = words.findIndex((w) => /^-[A-Za-z]*c[A-Za-z]*$/u.test(w.word));
  return at < 0 || at + 1 >= words.length ? null : { script: words[at + 1].word, end };
}

function inlineDeleteIn(text, depth) {
  const parts = text.split(OPERATOR_SPLIT_KEEP);   // [piece, operator, piece, …]; joined, they are `text`
  let consumed = 0;                                 // where the last command read as words ended: pieces before it are inside it
  for (let k = 0, start = 0; k < parts.length; start += parts[k].length, k++) {
    if (k % 2 || start < consumed) continue;
    const toks = [...parts[k].matchAll(NON_WS_RUN)];
    const r = resolveProgram(toks.map((m) => m[0]));
    if (!r) continue;
    const prog = toks[toks.length - r.args.length - 1];
    const lead = /^\(*/u.exec(prog[0])[0].length;                         // `(node -e …)`: past the group opener
    const word = readWord(text, start + prog.index + lead);
    if (word.word === null) continue;                                     // a `#` comment
    const kind = launcherKind(prog[0].slice(lead)) || launcherKind(word.word);
    if (kind) {
      const { codes, end } = inlineCodes(kind, text, word.end);
      if (codes.some((code) => INLINE_DELETE_CALL.test(code))) return true;
      consumed = end;
    } else if (depth < MAX_NEST && (r.name === 'eval' || SHELLS.has(r.name))) {
      const nested = shellScript(r.name, text, word.end);
      if (nested && inlineDeleteIn(nested.script, depth + 1)) return true;
      if (nested) consumed = nested.end;
    }
  }
  if (depth < MAX_NEST) for (const sub of extractSubshellCommands(text)) if (inlineDeleteIn(sub, depth + 1)) return true;
  return false;
}

function checkInlineDelete(command) {
  return inlineDeleteIn(command, 0) ? [true, INLINE_DELETE_REASON] : [false, null];
}
checkInlineDelete.counterKey = 'check_inline_delete';

// ── env_file_protection_hook.py ───────────────────────────────────────

const ENV_SAFE_COMMANDS = [
  '^git\\s+commit\\b',
  '^git\\s+tag\\b',
  '^gh\\s+pr\\s+create\\b',
  '^gh\\s+issue\\s+create\\b',
  '^gh\\s+release\\s+create\\b',
].map((p) => py(p, 'i'));

const ENV_PATTERNS = [
  // Direct file reading
  '\\bcat\\s+.*\\.env\\b',
  '\\bless\\s+.*\\.env\\b',
  '\\bmore\\s+.*\\.env\\b',
  '\\bhead\\s+.*\\.env\\b',
  '\\btail\\s+.*\\.env\\b',
  // Editors - both reading and writing
  '\\bnano\\s+.*\\.env\\b',
  '\\bvi\\s+.*\\.env\\b',
  '\\bvim\\s+.*\\.env\\b',
  '\\bemacs\\s+.*\\.env\\b',
  '\\bcode\\s+.*\\.env\\b',
  '\\bsubl\\s+.*\\.env\\b',
  '\\batom\\s+.*\\.env\\b',
  '\\bgedit\\s+.*\\.env\\b',
  // Writing/modifying .env files
  '>\\s*\\.env\\b',
  '>>\\s*\\.env\\b',
  '\\becho\\s+.*>\\s*\\.env\\b',
  '\\becho\\s+.*>>\\s*\\.env\\b',
  '\\bprintf\\s+.*>\\s*\\.env\\b',
  '\\bprintf\\s+.*>>\\s*\\.env\\b',
  '\\bsed\\s+.*-i.*\\.env\\b',
  '\\bawk\\s+.*>\\s*\\.env\\b',
  '\\btee\\s+.*\\.env\\b',
  '\\bcp\\s+.*\\.env\\b',
  '\\bmv\\s+.*\\.env\\b',
  '\\btouch\\s+.*\\.env\\b',
  // Searching/grepping .env files
  '\\bgrep\\s+.*\\.env\\b',
  '\\bgrep\\s+.*\\s+\\.env\\b',
  '\\brg\\s+.*\\.env\\b',
  '\\brg\\s+.*\\s+\\.env\\b',
  '\\bag\\s+.*\\.env\\b',
  '\\back\\s+.*\\.env\\b',
  '\\bfind\\s+.*-name\\s+["\\\']?\\.env',
  // Other ways to expose .env contents
  '\\becho\\s+.*\\$\\(.*cat\\s+.*\\.env.*\\)',
  '\\bprintf\\s+.*\\$\\(.*cat\\s+.*\\.env.*\\)',
  // Also check for patterns without the dot (like "env" file)
  '\\bcat\\s+["\\\']?env["\\\']?\\s*$',
  '\\bcat\\s+["\\\']?env["\\\']?\\s*[;&|]',
  '\\bless\\s+["\\\']?env["\\\']?\\s*$',
  '\\bless\\s+["\\\']?env["\\\']?\\s*[;&|]',
  '>\\s*["\\\']?env["\\\']?\\s*$',
  '>>\\s*["\\\']?env["\\\']?\\s*$',
].map((p) => ({ re: py(p, 'i'), dotEnv: p.includes('\\.env') })); // dotEnv → needs a path-shaped `.env` (F18)

const ENV_REASON =
  'Blocked: Direct access to .env files is not allowed for security reasons.\n\n' +
  '• Reading .env files could expose sensitive values\n' +
  '• Writing/editing .env files should be done manually outside Claude Code\n\n' +
  'For safe inspection, use the `env-safe` command:\n' +
  '  • `env-safe list` - List all environment variable keys\n' +
  '  • `env-safe list --status` - Show keys with defined/empty status\n' +
  '  • `env-safe check KEY_NAME` - Check if a specific key exists\n' +
  '  • `env-safe count` - Count variables in the file\n' +
  '  • `env-safe validate` - Check .env file syntax\n' +
  '  • `env-safe shape` - Lengths, PEM lines, keys sharing a value (catches bad pastes)\n' +
  '  • `--dir app --variant local` reads app/.env.local without naming it\n' +
  '  • `env-safe --help` - See all options\n\n' +
  'To modify .env files, please edit them manually outside of Claude Code.';

// v10.31 (audit F18) — declared divergence #3 from the Python reference, which is quote-blind
// and token-blind: `grep -n "process.env" hooks/lib.js` was denied as ".env file access"
// (the reference's `\bgrep\s+.*\.env\b` sees `.env` inside `process.env`). Two filters,
// borrowed from how secret scanners separate PATH rules from CONTENT rules (gitleaks `path:`
// vs `regex:`; cctools' own safe_command_patterns idea applied to argument classes):
//   1. the quoted PATTERN argument of a text tool (grep/rg/sed/awk/perl) and the quoted
//      PROGRAM of node -e / python -c is text, not a path — it is dropped before matching;
//   2. a `.env` hit only counts when it is PATH-SHAPED: its own token (`.env`, `app/.env`,
//      `.env.local`, `".env"`), never glued to a word (`process.env`, `foo.envrc`).
// The bare-`env` patterns (cat env, > env) carry no `.env` and are unchanged.
const QUOTED_ARG = `(?:"[^"]*"|'[^']*')`;
const TEXT_TOOL_PATTERN_ARG = new RegExp(`\\b(?:grep|egrep|fgrep|rg|ag|ack|sed|awk|perl)\\b(?:\\s+-{1,2}[\\w-]+(?:=\\S+)?)*\\s+${QUOTED_ARG}`, 'giu');
const EVAL_PROGRAM_ARG = new RegExp(`\\b(?:node\\s+(?:-e|--eval|-p|--print)|python[23]?\\s+-c|ruby\\s+-e|perl\\s+-e)\\s+${QUOTED_ARG}`, 'giu');
const TRAILING_QUOTED = new RegExp(`\\s+${QUOTED_ARG}$`, 'u');
const ENV_PATH_SHAPED = /(?:^|[\s'"=/\\(])\.env(?:\.[\w-]+)?(?=$|[\s'"|;&<>)/\\])/iu; // `.env.d/x` counts: a .env* directory component
const stripTextArgs = (s) => s.replace(TEXT_TOOL_PATTERN_ARG, (m) => m.replace(TRAILING_QUOTED, '')).replace(EVAL_PROGRAM_ARG, (m) => m.replace(TRAILING_QUOTED, ''));

function checkEnvFileAccess(command) {
  const normalized = pyNormalize(command);
  for (const re of ENV_SAFE_COMMANDS) if (re.test(normalized)) return [false, null];
  const scanned = stripTextArgs(normalized);
  const pathShaped = ENV_PATH_SHAPED.test(scanned);
  for (const { re, dotEnv } of ENV_PATTERNS) if (re.test(scanned) && (pathShaped || !dotEnv)) return [true, ENV_REASON];
  return [false, null];
}
checkEnvFileAccess.counterKey = 'check_env_file_access';

// ── bash_hook.py: secret patterns ─────────────────────────────────────

const PRIVATE_KEY_HEADER = py('-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----');
const SECRET_PATTERNS = [
  ['AKIA[0-9A-Z]{16}', 'AWS access key'],
  ['sk-[a-zA-Z0-9]{48}', 'OpenAI API key'],
  ['sk-ant-[a-zA-Z0-9\\-]{95}', 'Anthropic API key'],
  ['ghp_[a-zA-Z0-9]{36}', 'GitHub personal access token'],
  ['gho_[a-zA-Z0-9]{36}', 'GitHub OAuth token'],
  ['github_pat_[a-zA-Z0-9_]{82}', 'GitHub fine-grained PAT'],
  ['xoxb-[0-9]{10,}-[a-zA-Z0-9\\-]+', 'Slack bot token'],
  ['password\\s*[:=]\\s*["\\\'][^\\\'"]{8,}', 'plaintext password'],
  ['(mongodb|postgres|mysql|redis)://[^:]+:[^@]+@', 'database connection string with credentials'],
  ['(token|api_key|apikey|secret_key)\\s*[:=]\\s*["\\\'][a-zA-Z0-9+/=]{40,}', 'generic token/API key'],
].map(([p, label]) => [py(p), label]);
const WRITE_INDICATORS = ['echo ', 'printf ', 'cat <<', "cat <<'", 'cat <<"',
  'tee ', '> ', '>> ', 'curl ', 'wget ',
  'base64', 'openssl', 'gpg', 'python3 -c', 'python -c',
  'node -e', '| tee', '| sudo tee'];
const SECRET_ADVICE = '\n\nSecrets should never be hardcoded in commands. Use environment variables instead.';

function checkSecretPatterns(command) {
  if (PRIVATE_KEY_HEADER.test(command)) {
    return [true, 'Blocked: Bash command contains a private key header.' + SECRET_ADVICE];
  }
  if (!WRITE_INDICATORS.some((ind) => command.includes(ind))) return [false, null];
  for (const [re, label] of SECRET_PATTERNS) {
    if (re.test(command)) return [true, `Blocked: Bash command contains what appears to be a ${label}.` + SECRET_ADVICE];
  }
  return [false, null];
}
checkSecretPatterns.counterKey = 'check_secret_patterns';

// ── bash_hook.py: routine-git allowlist ───────────────────────────────

const GIT_READ_ONLY_PATTERNS = [
  '^\\s*git\\s+status\\b',
  '^\\s*git\\s+diff\\b',
  '^\\s*git\\s+log\\b',
  '^\\s*git\\s+show\\b',
  '^\\s*git\\s+blame\\b',
  '^\\s*git\\s+grep\\b',
  '^\\s*git\\s+rev-(?:parse|list)\\b',
  '^\\s*git\\s+ls-(?:files|remote|tree)\\b',
  '^\\s*git\\s+config\\s+(?:--get|--list|-l)\\b',
  '^\\s*git\\s+remote\\s+(?:-v|show|get-url)\\b',
  '^\\s*git\\s+remote\\s*$',
  '^\\s*git\\s+(?:describe|reflog|fsck|cat-file|symbolic-ref)\\b',
  '^\\s*git\\s+stash\\s+(?:list|show)\\b',
  '^\\s*git\\s+branch\\s*$',
  '^\\s*git\\s+branch\\s+-(?:l|a|r|v|vv)\\b',
  '^\\s*git\\s+tag\\s*$',
  '^\\s*git\\s+tag\\s+-l\\b',
  '^\\s*git\\s+fetch\\b',
  '^\\s*git\\s+(?:worktree\\s+list|submodule\\s+(?:status|summary))\\b',
].map((p) => py(p));

const GIT_SAFE_WRITE_PATTERNS = [
  // `git add <explicit files>` — rejects -A, --all, -a, bare `.`, bare `*`.
  '^\\s*git\\s+add\\s+(?!-A\\b|--all\\b|-a\\b|\\.(?:\\s|$)|\\*(?:\\s|$))[^\\s]',
  // `git commit -m "..."` with explicit message (optionally `-S -m` for signed).
  '^\\s*git\\s+commit\\s+(?:-S\\s+)?-m\\s+["\\\']',
].map((p) => py(p));

// NB: `\b--force\b` / `\b--no-verify\b` / `checkout\s+--\b` need a WORD char next
// to the dashes, so ` --force` never matches — a Python quirk kept on purpose:
// `git fetch --force` is routine in both implementations.
const GIT_DANGEROUS_PATTERNS = [
  '\\b--force\\b',
  '\\b--no-verify\\b',
  '\\bgit\\s+push\\b',
  '\\bgit\\s+reset\\s+(?:--hard|--mixed)\\b',
  '\\bgit\\s+rebase\\b',
  '\\bgit\\s+clean\\s+-[fF]',
  '\\bgit\\s+checkout\\s+--\\b',
  '\\bgit\\s+restore\\b',
  '\\bgit\\s+commit\\b[^;|&]*--amend\\b',
  '\\bgit\\s+branch\\s+(?:-D|--delete\\s+--force)\\b',
  '\\bgit\\s+(?:update-ref|filter-branch|filter-repo)\\b',
  '\\bgit\\s+remote\\s+(?:add|remove|rename|set-url|rm)\\b',
].map((p) => py(p));

const SHELL_CHAIN_OPERATORS = py('[;|&\\n]|\\$\\(|\\`');   // \n: v10.15.2 newline rule
const GIT_LEADING = py('^\\s*git\\b');

function isSingleRoutineGit(cmd) {
  cmd = pyStrip(cmd);
  if (!cmd) return false;
  if (SHELL_CHAIN_OPERATORS.test(cmd)) return false;
  if (GIT_DANGEROUS_PATTERNS.some((re) => re.test(cmd))) return false;
  if (!GIT_LEADING.test(cmd)) return false;
  return GIT_READ_ONLY_PATTERNS.some((re) => re.test(cmd)) || GIT_SAFE_WRITE_PATTERNS.some((re) => re.test(cmd));
}

function splitSimpleChain(cmd) {
  if (cmd.includes('$(') || cmd.includes('`')) return null;
  if (cmd.includes('|')) return null;                          // rejects both `|` and `||`
  if (cmd.replaceAll('&&', '').includes('&')) return null;     // a background `&`
  const segments = [];
  for (const ampSeg of cmd.split('&&')) segments.push(...ampSeg.split(/[;\n]/u));   // \n: v10.15.2 newline rule
  return segments.map(pyStrip).filter(Boolean);
}

function isRoutineGitCommand(command) {
  if (!command) return false;
  if (process.env.ATLAS_DISABLE_GIT_ALLOWLIST === '1') return false;
  const cmd = pyStrip(command);
  if (!SHELL_CHAIN_OPERATORS.test(cmd)) return isSingleRoutineGit(cmd);
  const parts = splitSimpleChain(cmd);
  if (!parts || !parts.length) return false;
  return parts.every(isSingleRoutineGit);
}

// ── shared git plumbing ───────────────────────────────────────────────

// Session allow-flags written by allow-git-toggle.js (prompt-router module).
// `/tmp/claude` resolves against the current drive on Windows (C:\tmp\claude)
// for Node and Python alike — keep this a literal so the protocol stays shared.
const flagDir = () => path.resolve('/tmp/claude');
function isAllowed(flagName, sessionId) {
  if (!sessionId) return false;
  return fs.existsSync(path.join(flagDir(), `allow-git-${flagName}.${sessionId}`));
}

// subprocess.run(['git', …], capture_output=True, text=True): stdout with
// universal newlines; a spawn failure (git missing) raises like Python's did.
function runGit(args) {
  const r = spawnSync('git', args, { encoding: 'utf8', cwd: process.cwd() });
  if (r.error) throw r.error;
  return (r.stdout || '').replace(/\r\n?/gu, '\n');
}

function fileList(files) {
  let s = files.slice(0, 5).join(', ');
  if (files.length > 5) s += ` (+${files.length - 5} more)`;
  return s;
}

// ── git_add_block_hook.py ─────────────────────────────────────────────

const GIT_ADD_DANGEROUS = py(
  '^git\\s+add\\s+(?:.*\\s+)?(' +
  '-[a-zA-Z]*[Aa][a-zA-Z]*(\\s|$)|' +   // Flags containing 'A' or 'a'
  '--all(\\s|$)|' +                      // Long form --all
  '\\.(\\s|$)|' +                        // git add . (current directory)
  '\\.\\./[\\.\\w/]*(\\s|$)' +           // git add ../ or ../.. patterns
  ')', 'i');
const GIT_ADD_DIRECTORY = py('^git\\s+add\\s+(?!-)[^\\s]+/$');
const GIT_COMMIT_PREFIX = py('^git\\s+commit\\s+');
const FLAG_HAS_A = py('-[a-zA-Z]*a[a-zA-Z]*');
const FLAG_HAS_M = py('-[a-zA-Z]*m[a-zA-Z]*');

const GIT_ADD_WILDCARD_REASON = `BLOCKED: Wildcard patterns are not allowed in git add!

DO NOT use wildcards like 'git add *.py' or 'git add *'

Instead, use:
- 'git add <specific-files>' to stage specific files
- 'git ls-files -m "*.py" | xargs git add' if you really need pattern matching

This restriction prevents accidentally staging unwanted files.`;

const GIT_ADD_DANGEROUS_REASON = `BLOCKED: Dangerous git add pattern detected!

DO NOT use:
- 'git add -A', 'git add -a', 'git add --all' (adds ALL files)
- 'git add .' (adds entire current directory)
- 'git add ../' or similar parent directory patterns
- 'git add *' (wildcard patterns)

Instead, use:
- 'git add <specific-files>' to stage specific files
- 'git add <specific-directory>/' to stage a specific directory (with confirmation)
- 'git add -u' to stage all modified/deleted files (but not untracked)

This restriction prevents accidentally staging unwanted files.`;

const GIT_COMMIT_A_REASON = 'Avoid \'git commit -a\' without a message flag. Use \'gcam "message"\' instead, which is an alias for \'git commit -a -m\'.';

function getModifiedFilesBeingStaged(command) {
  const parts = pySplit(command);
  if (parts.length < 3 || parts[0] !== 'git' || parts[1] !== 'add') return [];
  const files = parts.slice(2).filter((p) => !p.startsWith('-'));
  if (!files.length) return [];
  const modified = [];
  for (const f of files) {
    try {
      const status = pyStrip(runGit(['status', '--porcelain', f]));
      // ?? = untracked; anything else = modified/staged
      if (status && !status.slice(0, 2).includes('?')) modified.push(f);
    } catch (_) { /* Python: pass */ }
  }
  return modified;
}

function checkSingleGitAddCommand(command, sessionId) {
  const normalized = pyNormalize(command);

  // Always allow --dry-run (used internally to detect what would be staged)
  if (normalized.includes('--dry-run') || pySplit(normalized).includes('-n')) return [false, null];

  if (normalized.includes('*') && normalized.startsWith('git add')) return [true, GIT_ADD_WILDCARD_REASON];

  if (GIT_ADD_DANGEROUS.test(normalized)) return [true, GIT_ADD_DANGEROUS_REASON];

  // git add <dirname>/ — dry-run to see what would be staged
  if (GIT_ADD_DIRECTORY.test(normalized)) {
    const parts = pySplit(normalized);
    let dirPath = null;
    for (let i = 0; i < parts.length; i++) {
      if (i > 0 && parts[i - 1] === 'add' && parts[i].endsWith('/')) {
        dirPath = parts[i].replace(/\/+$/u, '');
        break;
      }
    }
    if (dirPath) {
      try {
        const files = [];
        for (const line of pyStrip(runGit(['add', '--dry-run', dirPath + '/'])).split('\n')) {
          if (line.startsWith('add ')) files.push(pyStrip(line.slice(4)).replace(/^'+|'+$/gu, ''));
        }
        if (!files.length) return [false, null];
        const modified = [];
        for (const f of files) {
          const status = pyStrip(runGit(['status', '--porcelain', f]));
          if (status && !status.slice(0, 2).includes('?')) modified.push(f);
        }
        if (!modified.length) return [false, null];
        if (isAllowed('staging', sessionId)) return [false, null];
        return ['ask', `Staging directory ${dirPath}/ with modified files: ${fileList(modified)}`];
      } catch (_) {
        return ['ask', `Staging directory ${dirPath}/ (couldn't verify file status)`];
      }
    }
  }

  // git commit -a without -m would open an editor
  if (GIT_COMMIT_PREFIX.test(normalized) && FLAG_HAS_A.test(normalized) && !FLAG_HAS_M.test(normalized)) {
    return [true, GIT_COMMIT_A_REASON];
  }

  // Staging modified (not new/untracked) files requires permission
  if (normalized.startsWith('git add')) {
    const modified = getModifiedFilesBeingStaged(normalized);
    if (modified.length) {
      if (isAllowed('staging', sessionId)) return [false, null];
      return ['ask', `Staging modified files: ${fileList(modified)}`];
    }
  }

  return [false, null];
}

function checkGitAddCommand(command, sessionId = '') {
  let firstAsk = null;
  for (const sub of extractSubcommands(command)) {
    const result = checkSingleGitAddCommand(sub, sessionId);
    const decision = result[0];
    if (decision === true || decision === 'block') return result;   // hard blocks win over asks
    if (decision === 'ask' && firstAsk === null) firstAsk = result;
  }
  return firstAsk || [false, null];
}
checkGitAddCommand.counterKey = 'check_git_add_command';

// ── git_checkout_safety_hook.py ───────────────────────────────────────

// Standalone flags only (v8.14 audit fix in the Python): `-b`, `-B`, `--help`, `-h`.
const CHECKOUT_SAFE_FLAGS = py('(^|\\s)(-b|-B|--help|-h)(\\s|$)');
const CHECKOUT_DANGEROUS = [
  ['\\bgit\\s+checkout\\s+(-f|--force)\\b', "'git checkout -f' FORCES checkout and DISCARDS all uncommitted changes!"],
  ['\\bgit\\s+checkout\\s+\\.', "'git checkout .' will DISCARD ALL changes in current directory!"],
  ['\\bgit\\s+checkout\\s+.*\\s+--\\s+\\.', 'This will DISCARD ALL changes in current directory!'],
  ['\\bgit\\s+checkout\\s+.*\\s+--\\s+', 'This will overwrite your local file with version from another branch/commit!'],
].map(([p, message]) => [py(p), message]);

function checkSingleGitCheckoutCommand(command) {
  if (!pyStrip(command).startsWith('git checkout')) return [false, null];
  if (CHECKOUT_SAFE_FLAGS.test(command)) return [false, null];

  for (const [re, message] of CHECKOUT_DANGEROUS) {
    if (re.test(command)) {
      return [true, `⚠️  DANGEROUS COMMAND DETECTED!\n\n${message}\n\nThis command will destroy uncommitted work without warning.\n\n` +
        "Safer alternatives:\n- Use 'git stash' to save changes temporarily\n- Use 'git diff' to see what would be lost\n- Use 'git restore' for clearer syntax"];
    }
  }

  try {
    // The Python also ran `git diff --name-only [HEAD]` twice here and never
    // read either result — two spawns dropped, decision unchanged.
    const status = pyStrip(runGit(['status', '--porcelain']));
    if (status) {
      const modifiedFiles = status.split('\n').filter((f) => pyStrip(f));
      const numChanges = modifiedFiles.length;
      let warning = `WARNING: You have ${numChanges} uncommitted change(s) that may be lost!\n\n`;
      if (modifiedFiles.length) {
        warning += 'Modified files:\n';
        for (const change of modifiedFiles.slice(0, 10)) warning += `  ${change}\n`;
        if (numChanges > 10) warning += `  ... and ${numChanges - 10} more\n`;
      }
      warning += '\nOptions:\n';
      warning += '1. Stash changes: git stash\n';
      warning += "2. Commit changes: git commit -am 'your message'\n";
      warning += '3. Discard changes: git restore <files>\n';
      warning += "4. Use 'git switch' instead for safer branch switching\n";
      if (command.includes('checkout .') || command.includes('checkout -- .')) {
        warning += "\n⚠️  DANGER: 'git checkout .' will DISCARD ALL local changes!";
      }
      return [true, warning];
    }
  } catch (e) {
    return [true, `Could not verify repository status: ${e.message}\nPlease manually check 'git status' before proceeding.`];
  }

  return [false, null];
}

function checkGitCheckoutCommand(command) {
  for (const sub of extractSubcommands(command)) {
    const result = checkSingleGitCheckoutCommand(sub);
    if (result[0]) return result;
  }
  return [false, null];
}
checkGitCheckoutCommand.counterKey = 'check_git_checkout_command';

// ── git_commit_block_hook.py ──────────────────────────────────────────

function checkGitCommitCommand(command, sessionId = '') {
  for (const sub of extractSubcommands(command)) {
    if (pyNormalize(sub).startsWith('git commit')) {
      if (sessionId && fs.existsSync(path.join(flagDir(), `allow-git-commit.${sessionId}`))) return ['allow', null];
      return ['ask', 'Git commit requires your approval.'];
    }
  }
  return ['allow', null];
}
checkGitCommitCommand.counterKey = 'check_git_commit_command';

// ── bash_hook.py: main ────────────────────────────────────────────────

const APPROVE = { decision: 'approve' };   // the Python's top-level allow shape, kept as-is
const envelope = (permissionDecision, permissionDecisionReason) => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason },
});

function normalizeCheckResult([decision, reason]) {
  if (typeof decision === 'boolean') return [decision ? 'block' : 'allow', reason];
  return [decision, reason];
}

// Pure: returns { output, bumps } — no I/O — so the unit tests need no sandbox.
function decide(data) {
  const sessionId = data.session_id ? String(data.session_id) : '';
  if (data.tool_name !== 'Bash' && data.tool_name !== 'PowerShell') return { output: APPROVE, bumps: [] };

  const toolInput = data.tool_input && typeof data.tool_input === 'object' ? data.tool_input : {};
  let command = typeof toolInput.command === 'string' ? toolInput.command : '';
  command = expandCommandAliases(command);

  const bumps = [];
  const routineGit = isRoutineGitCommand(command);
  if (routineGit) bumps.push(['git_routine_allowlist', 'allow']);

  const checks = [checkRmCommand, checkInlineDelete, checkEnvFileAccess, checkSecretPatterns];
  if (!routineGit) checks.push(checkGitAddCommand, checkGitCheckoutCommand, checkGitCommitCommand);

  const blockReasons = [];
  const askReasons = [];
  for (const check of checks) {
    const [decision, reason] = normalizeCheckResult(check(command, sessionId));
    if (decision === 'block') { blockReasons.push(reason); bumps.push([check.counterKey, 'block']); }
    else if (decision === 'ask') { askReasons.push(reason); bumps.push([check.counterKey, 'ask']); }
  }

  if (blockReasons.length) {
    let combined = blockReasons[0];
    if (blockReasons.length > 1) {
      combined = 'Multiple safety checks failed:\n\n';
      blockReasons.forEach((reason, i) => { combined += `${i + 1}. ${reason}\n\n`; });
    }
    return { output: envelope('deny', combined), bumps };
  }
  if (askReasons.length) {
    const combined = askReasons.length === 1 ? askReasons[0] : 'Approval required: ' + askReasons.join('; ');
    return { output: envelope('ask', combined), bumps };
  }
  return { output: APPROVE, bumps };
}

// Blocker counter — logs/safety-hook-counts.json, keys = Python check names.
// Fail-open, atomic write (tmp + rename), never throws.
const COUNTS_PATH = path.join(paths.logs, 'safety-hook-counts.json');
const utcStamp = () => new Date().toISOString().replace(/\.\d{3}Z$/u, 'Z');

function bumpCounter(checkName, decision) {
  try {
    if (skipsLog(COUNTS_PATH)) return; // a probe (WP0.5): the verdict stands, only the count is dropped
    fs.mkdirSync(path.dirname(COUNTS_PATH), { recursive: true });
    let counts;
    try {
      counts = JSON.parse(fs.readFileSync(COUNTS_PATH, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e;
      counts = {};
    }
    if (!counts || typeof counts !== 'object' || Array.isArray(counts)) throw new TypeError('counts file is not an object');
    if (!Object.prototype.hasOwnProperty.call(counts, checkName)) counts[checkName] = { block: 0, ask: 0, last: null };
    const bucket = counts[checkName];
    if (!bucket || typeof bucket !== 'object') throw new TypeError('counter bucket is not an object');
    const current = Object.prototype.hasOwnProperty.call(bucket, decision) ? bucket[decision] : 0;
    if (typeof current !== 'number') throw new TypeError('counter is not a number');
    bucket[decision] = current + 1;
    bucket.last = utcStamp();
    counts._meta = { last_updated: bucket.last };
    const tmp = COUNTS_PATH + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(counts));
    fs.renameSync(tmp, COUNTS_PATH);
  } catch (_) { /* telemetry must never break the hook */ }
}

function logBypass(data) {
  const toolInput = data && data.tool_input && typeof data.tool_input === 'object' ? data.tool_input : {};
  const entry = {
    ts: utcStamp(),
    event: 'bypass',
    hook: 'bash-safety-gate',
    session: String(data && data.session_id !== undefined ? data.session_id : 'unknown').slice(0, 16),
    command: String(toolInput.command !== undefined ? toolInput.command : '').slice(0, 200),
  };
  fs.mkdirSync(paths.logs, { recursive: true });
  fs.appendFileSync(path.join(paths.logs, 'security-bypass.jsonl'), JSON.stringify(entry) + '\n');
}

const emit = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');

function main() {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => { input += chunk; });
  process.stdin.on('end', () => {
    if (process.env.BYPASS_SAFETY_HOOKS === '1') {
      try { logBypass(JSON.parse(input)); } catch (_) { /* audit trail is best-effort */ }
      emit(APPROVE);
      return;
    }
    let data;
    try { data = JSON.parse(input); } catch (err) { data = null; }
    if (!data || typeof data !== 'object') {
      // The Python crashed here (exit 1) — non-blocking for the harness, tool proceeds.
      process.stderr.write('[bash-safety-gate] stdin is not a JSON object; no decision emitted\n');
      process.exitCode = 1;
      return;
    }
    notePayload(data);
    const { output, bumps } = decide(data);
    for (const [name, decision] of bumps) bumpCounter(name, decision);
    const hso = output.hookSpecificOutput;
    if (hso && hso.permissionDecision === 'deny') {
      const cmd = data.tool_input && typeof data.tool_input.command === 'string' ? data.tool_input.command : '';
      logDenial('bash-safety-gate', data.tool_name || 'Bash', hso.permissionDecisionReason, { command: cmd, session_id: data.session_id });
    }
    emit(output);
  });
}

module.exports = {
  py, pyRe, pyTiers, PATTERNS, pyStrip, pySplit, pyNormalize, pySplitOnce,
  expandAlias, expandCommandAliases, extractSubcommands, extractSubshellCommands, extractAllCommands,
  rcIsInert, bashHomeDir, aliasSpawnNeeded,
  isRmCommand, checkRmCommand, resolveProgram, checkInlineDelete, checkEnvFileAccess, checkSecretPatterns,
  stripTextArgs,   // shell-policy.js reads `.env` tokens the same way
  isRoutineGitCommand, checkGitAddCommand, checkGitCheckoutCommand, checkGitCommitCommand,
  decide, bumpCounter, COUNTS_PATH, flagDir,
  setAliasCacheForTests: (table) => { aliasCache = table; },
};

if (require.main === module) main();
