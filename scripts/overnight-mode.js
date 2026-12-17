#!/usr/bin/env node
/**
 * overnight-mode.js — permission switch for unattended loops (v10.69.0, 2026-11-26).
 *
 *   node overnight-mode.js on [--hours N]          safe mode: permissions.denyInsteadOfPrompting = true
 *                                                  in settings.json, so a prompt becomes a denial and the
 *                                                  loop keeps going. Ask rules and hook asks stay.
 *   node overnight-mode.js on --full [--hours N]   full bypass: safe mode + every permissions.ask rule in
 *                                                  settings.json and .claude/settings.local.json is moved
 *                                                  into the state file, and pre-tool-router drops hook
 *                                                  "ask" decisions. Hook DENIES stay. The user runs this one
 *                                                  themselves: it refuses inside a Claude Code shell (CLAUDECODE).
 *   node overnight-mode.js off                     puts every moved rule and the old denyInsteadOfPrompting
 *                                                  value back; the state file is renamed to *.last.json.
 *   node overnight-mode.js status
 *
 * Expiry (default 12 h): pre-tool-router stops honouring an expired full bypass at once, and the next
 * session start runs `off` by itself (sessionStart below, wired in hooks/session-start-router.js).
 *
 * `off` merges into the CURRENT files instead of copying a backup over them, so settings edited during
 * the night survive. Both files are written as JSON.stringify(_, null, 2) + "\n" — their existing format,
 * so an on/off round trip is byte-identical (scripts/overnight-mode.test.js).
 *
 * OVERNIGHT_CLAUDE_DIR overrides ~/.claude (tests only).
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_HOURS = 12;

function claudeDir() { return process.env.OVERNIGHT_CLAUDE_DIR || path.join(os.homedir(), '.claude'); }
function statePath() { return path.join(claudeDir(), 'state', 'overnight-mode.json'); }
function logPath() { return path.join(claudeDir(), 'logs', 'overnight-mode.log'); }
function settingsFiles() {
  return { user: path.join(claudeDir(), 'settings.json'), local: path.join(claudeDir(), '.claude', 'settings.local.json') };
}

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  fs.renameSync(tmp, file); // atomic on the same volume: a crash never leaves half a settings file
}

// null only when the file is absent: a corrupt state must stop on/off, or the stashed ask rules are lost.
function readState() {
  try { return readJson(statePath()); } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw new Error(`state file ${statePath()} is unreadable (${err.message}). Fix or restore it by hand; the stashed ask rules are in it.`);
  }
}

function log(line) {
  try {
    fs.mkdirSync(path.dirname(logPath()), { recursive: true });
    fs.appendFileSync(logPath(), `${new Date().toISOString()} ${line}\n`);
  } catch (_) { /* logging never breaks the switch */ }
}

/** True while a full bypass is on and not expired. Read by hooks/pre-tool-router.js on every call;
 *  the first call after expiry runs off() so the ask rules come back inside the running session. */
function isFullBypass(now = Date.now()) {
  const s = readState();
  if (!s) return false;
  if (now >= Date.parse(s.expiresAt)) { off('expired'); return false; }
  return s.mode === 'full';
}

const STATE_FILE_RE = /state[\\/]+overnight-mode(\.last)?\.json/i;
/** pre-tool-router module: Claude may run on (safe), off and status, never turn the full bypass on itself. */
function run(data) {
  const input = (data && data.tool_input) || {};
  const tool = data && data.tool_name;
  const why = 'Turning on full bypass is the user\'s action, run from their own PowerShell window (commands/loop-prompt.md).';
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool) && STATE_FILE_RE.test(String(input.file_path || input.notebook_path || ''))) return { deny: why };
  if (/^(Bash|PowerShell)$/.test(tool)) {
    const cmd = String(input.command || '');
    if (/overnight-mode(\.js)?\b[^\n]*--full/i.test(cmd) || STATE_FILE_RE.test(cmd)) return { deny: why };
  }
  return null;
}

function on({ full, hours }) {
  if (readState()) throw new Error(`overnight mode is already on (${readState().mode}). Run "off" first.`);
  if (full && ('CLAUDECODE' in process.env || 'CLAUDE_CODE_ENTRYPOINT' in process.env)) {
    throw new Error('"on --full" turns off your ask rules, so it only runs from your own PowerShell window, not from a Claude Code shell.');
  }
  if (!(hours > 0 && hours <= 72)) throw new Error('--hours must be between 0 and 72.');

  const files = settingsFiles();
  const user = readJson(files.user);
  const hadPermissions = 'permissions' in user;
  user.permissions = user.permissions || {};
  const state = {
    hadPermissions,
    mode: full ? 'full' : 'safe',
    startedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + hours * 3600e3).toISOString(),
    // undefined (key absent) is stored as null and restored as "delete the key"
    prevDenyInsteadOfPrompting: 'denyInsteadOfPrompting' in user.permissions ? user.permissions.denyInsteadOfPrompting : null,
    stashedAsk: {},
  };
  user.permissions.denyInsteadOfPrompting = true;

  const local = full && fs.existsSync(files.local) ? readJson(files.local) : null;
  state.keyOrder = { user: Object.keys(user.permissions) };
  if (full) {
    for (const [name, obj] of [['user', user], ['local', local]]) {
      if (obj && obj.permissions && Array.isArray(obj.permissions.ask)) {
        if (name === 'local') state.keyOrder.local = Object.keys(obj.permissions);
        state.stashedAsk[name] = obj.permissions.ask;
        delete obj.permissions.ask;
      }
    }
  }

  // State first: if a settings write fails afterwards, "off" can still put everything back.
  writeJson(statePath(), state);
  writeJson(files.user, user);
  if (local) writeJson(files.local, local);

  const moved = Object.values(state.stashedAsk).reduce((n, a) => n + a.length, 0);
  log(`on mode=${state.mode} expires=${state.expiresAt} askRulesMoved=${moved}`);
  return `Overnight mode ON (${state.mode}) until ${state.expiresAt}.` +
    (full ? ` ${moved} ask rules moved aside; hook asks are skipped; hook denies still apply.` : ' Prompts become denials; ask rules unchanged.') +
    ' Start the loop in a NEW session. End it with: node ~/.claude/scripts/overnight-mode.js off';
}

function off(reason = 'manual') {
  const state = readState();
  if (!state) return 'Overnight mode is already off.';
  const files = settingsFiles();

  const user = readJson(files.user);
  user.permissions = user.permissions || {};
  if (state.prevDenyInsteadOfPrompting === null) delete user.permissions.denyInsteadOfPrompting;
  else user.permissions.denyInsteadOfPrompting = state.prevDenyInsteadOfPrompting;

  // Deleted overnight → recreated with its ask rules, so the safeguards come back either way.
  const local = state.stashedAsk.local ? (fs.existsSync(files.local) ? readJson(files.local) : {}) : null;
  for (const [name, obj] of [['user', user], ['local', local]]) {
    const stashed = state.stashedAsk[name];
    if (!stashed || !obj) continue;
    obj.permissions = obj.permissions || {};
    const addedTonight = (obj.permissions.ask || []).filter((r) => !stashed.includes(r));
    obj.permissions.ask = [...stashed, ...addedTonight];
  }
  // Put "ask" back where it was, so an untouched file comes back byte-identical; keys added tonight go last.
  for (const [name, obj] of [['user', user], ['local', local]]) {
    const order = state.keyOrder && state.keyOrder[name];
    if (!obj || !order) continue;
    const p = obj.permissions;
    obj.permissions = Object.fromEntries([...order.filter((k) => k in p), ...Object.keys(p).filter((k) => !order.includes(k))].map((k) => [k, p[k]]));
  }
  if (state.hadPermissions === false && Object.keys(user.permissions).length === 0) delete user.permissions;

  writeJson(files.user, user);
  if (local) writeJson(files.local, local);
  fs.renameSync(statePath(), statePath().replace(/\.json$/, '.last.json')); // kept for the morning, never deleted
  log(`off reason=${reason} mode=${state.mode}`);
  return `Overnight mode OFF (${reason}). Ask rules and denyInsteadOfPrompting restored.`;
}

function status() {
  const s = readState();
  if (!s) return 'Overnight mode: off.';
  const expired = Date.now() >= Date.parse(s.expiresAt);
  return `Overnight mode: ${s.mode}, started ${s.startedAt}, ${expired ? 'EXPIRED at' : 'expires'} ${s.expiresAt}.`;
}

/** session-start-router module: restore an expired switch; tell an overnight session which mode it is in. */
function sessionStart() {
  const s = readState();
  if (!s) return null;
  if (Date.now() >= Date.parse(s.expiresAt)) return { context: `OVERNIGHT MODE: ${off('expired')}` };
  return {
    context: `OVERNIGHT MODE ${s.mode.toUpperCase()} is on until ${s.expiresAt}. Follow the autonomous decision policy in ` +
      `~/.claude/commands/loop-prompt.md (never ask the user; decide on evidence; log decisions). Never run "on --full".`,
  };
}

module.exports = { isFullBypass, run, sessionStart, on, off, status, log };

if (require.main === module) {
  const args = process.argv.slice(2);
  const hoursAt = args.indexOf('--hours');
  const hours = hoursAt >= 0 ? Number(args[hoursAt + 1]) : DEFAULT_HOURS;
  try {
    const cmd = args[0];
    if (cmd === 'on') console.log(on({ full: args.includes('--full'), hours }));
    else if (cmd === 'off') console.log(off());
    else if (cmd === 'status' || !cmd) console.log(status());
    else throw new Error(`unknown command "${cmd}". Use: on [--full] [--hours N] | off | status`);
  } catch (err) {
    console.error(`overnight-mode: ${err.message}`);
    process.exit(1);
  }
}
