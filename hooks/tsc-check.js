#!/usr/bin/env node
// Deferred TypeScript / Dart analysis (audit F24, v10.31).
//
// History: this ran `npx tsc --noEmit` on every Write/Edit of a .ts file (whole project,
// 15 s timeout), beside a settings row that ran `flutter analyze` on every edit in a Flutter
// project. Both are whole-project checks that cost seconds per edit and repeat the same
// answer within a turn.
//
// Now two halves, both `run(data)`:
//   PostToolUse (post-tool-router): a Write/Edit of a .ts/.tsx/.mts/.cts or .dart file
//     marks that project PENDING in cache/turn-checks-<session>.json. No process is spawned.
//   Stop (stop-router): if anything is pending for this session, run `npx tsc --noEmit`
//     (project has tsconfig.json) and/or `flutter analyze` (project has pubspec.yaml) ONCE,
//     inside one 22 s budget, clear what ran only after it returned, and return the first 20
//     error lines (or "timed out") as Stop context. Nothing pending → nothing spawned, ~0 ms.
// Standalone CLI (stdin payload) keeps the old behaviour: tsc right away for a .ts edit.

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { readStdin, isHookEnabled, paths, readJsonSafe, writeJsonSafe } = require('./lib');

const TS_EXT = /\.(ts|tsx|mts|cts)$/;
const DART_EXT = /\.dart$/;
const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit']);

const pendingFile = (sid) => path.join(paths.cache, `turn-checks-${String(sid || 'nosession').replace(/[^A-Za-z0-9_-]/g, '')}.json`);

// v10.36 (audit 2026-11-06 #21): the Stop router's hook timeout is 30 s (settings.json) and
// turn-end-check runs before this module, so every check here shares one budget well under it.
// Before, flutter alone had 30 s: a slow analyze was cancelled by the harness and its result lost.
// A check that would start with less than MIN_CHECK_MS left stays pending for the next turn.
const STOP_BUDGET_MS = 22000;
const TSC_TIMEOUT_MS = 15000;
const FLUTTER_TIMEOUT_MS = 20000;
const MIN_CHECK_MS = 5000;

// A check killed at its timeout has printed nothing yet: report that instead of reading the empty
// output as "no errors" (execSync sets err.code to ETIMEDOUT).
const timedOut = (label, ms, manual) => `${label}: timed out after ${Math.round(ms / 1000)} s, so nothing was checked this turn. Run \`${manual}\` yourself before calling the project clean.`;

function runTsc(cwd, timeout = TSC_TIMEOUT_MS) {
  if (!fs.existsSync(path.join(cwd, 'tsconfig.json'))) return null;
  try {
    execSync('npx tsc --noEmit 2>&1', { cwd, timeout, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    return null; // exit 0 — no type errors
  } catch (err) {
    if (err.code === 'ETIMEDOUT') return timedOut('TSC', timeout, 'npx tsc --noEmit');
    const stdout = (err.stdout || '').trim();
    return stdout ? 'TSC TYPE ERRORS:\n' + stdout.split('\n').slice(0, 20).join('\n') : null;
  }
}

function runFlutterAnalyze(cwd, timeout = FLUTTER_TIMEOUT_MS) {
  if (!fs.existsSync(path.join(cwd, 'pubspec.yaml'))) return null;
  try {
    const out = execSync('flutter analyze --no-fatal-infos --no-fatal-warnings 2>&1', { cwd, timeout, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    return /error/i.test(out) ? 'FLUTTER ANALYZE:\n' + out.trim().split('\n').slice(-10).join('\n') : null;
  } catch (err) {
    if (err.code === 'ETIMEDOUT') return timedOut('FLUTTER ANALYZE', timeout, 'flutter analyze');
    const out = String(err.stdout || '').trim();
    if (!out || /not found|not recognized|ENOENT/i.test(String(err.message))) return null; // flutter absent
    return 'FLUTTER ANALYZE:\n' + out.split('\n').slice(-10).join('\n');
  }
}

/** Router contract. PostToolUse → mark pending (null). Stop → run pending checks → null | { context }. */
function run(data) {
  const sid = data.session_id || '';
  if (data.hook_event_name === 'Stop') {
    const pending = readJsonSafe(pendingFile(sid), null);
    if (!pending || !pending.projects) return null;
    const started = Date.now();
    const out = [];
    const done = []; // [cwd, kind] — consumed only once its check has returned
    const deferred = [];
    for (const [cwd, kinds] of Object.entries(pending.projects)) {
      for (const [kind, label, runner, cap] of [['ts', 'tsc', runTsc, TSC_TIMEOUT_MS], ['dart', 'flutter analyze', runFlutterAnalyze, FLUTTER_TIMEOUT_MS]]) {
        if (!kinds[kind]) continue;
        const left = STOP_BUDGET_MS - (Date.now() - started);
        if (left < MIN_CHECK_MS) { deferred.push(`${label} (${cwd})`); continue; }
        const r = runner(cwd, Math.min(cap, left));
        if (r) out.push(r);
        done.push([cwd, kind]);
      }
    }
    // Clear what ran, re-reading the file: an edit marked after the checks started (its mark is a
    // newer timestamp) stays pending. A pre-v10.36 mark is `true`, which compares as 1.
    const now = readJsonSafe(pendingFile(sid), { projects: {} });
    for (const [cwd, kind] of done) {
      if (now.projects && now.projects[cwd] && Number(now.projects[cwd][kind]) <= started) delete now.projects[cwd][kind];
      if (now.projects && now.projects[cwd] && !Object.keys(now.projects[cwd]).length) delete now.projects[cwd];
    }
    if (!now.projects || !Object.keys(now.projects).length) { try { fs.unlinkSync(pendingFile(sid)); } catch (_) { /* consumed */ } }
    else writeJsonSafe(pendingFile(sid), now, 0);
    if (deferred.length) out.push(`Deferred to the next turn (time budget): ${deferred.join(', ')}.`);
    return out.length ? { context: out.join('\n\n') } : null;
  }
  if (!EDIT_TOOLS.has(data.tool_name)) return null;
  const filePath = String((data.tool_input && data.tool_input.file_path) || '');
  const kind = TS_EXT.test(filePath) ? 'ts' : DART_EXT.test(filePath) ? 'dart' : null;
  if (!kind) return null;
  const cwd = data.cwd || process.cwd();
  if (kind === 'ts' && !fs.existsSync(path.join(cwd, 'tsconfig.json'))) return null;
  if (kind === 'dart' && !fs.existsSync(path.join(cwd, 'pubspec.yaml'))) return null;
  const pending = readJsonSafe(pendingFile(sid), { projects: {} });
  pending.projects[cwd] = { ...(pending.projects[cwd] || {}), [kind]: Date.now() }; // when marked (see the Stop half)
  writeJsonSafe(pendingFile(sid), pending, 0);
  return null;
}

module.exports = { run, runTsc, runFlutterAnalyze };

if (require.main === module) {
  if (!isHookEnabled('tsc-check')) process.exit(0);
  readStdin((data) => {
    const filePath = data.tool_input?.file_path || '';
    if (!filePath || !TS_EXT.test(filePath)) process.exit(0); // skip non-TypeScript files entirely
    const r = runTsc(data.cwd || process.cwd());
    if (r) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: r } }));
  });
}
