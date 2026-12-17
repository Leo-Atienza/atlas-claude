#!/usr/bin/env node
/**
 * web-project-context.js — SessionStart: ambient project-brain signpost (web + app).
 *
 * Why: the web-dev and app-dev systems' brains were opt-in — a session opened in
 * a project only got them if it happened to load a skill or recall fired. This
 * hook makes the brain AMBIENT: a ≤3-line SIGNPOST (never standing orders — the
 * brain routes, the task decides; see wiki feedback webdev-brain-routes-not-mandates).
 * v8.17 web branch; v8.18 (2026-07-05) added the app branch (Expo/RN -> app-dev brain).
 *
 * Detection: package.json in the session cwd. Expo/React-Native (without next) ->
 * app-dev signpost; Tauri -> app-dev desktop signpost; web framework dep -> web-dev
 * signpost.
 *
 * v10.5.4 (2026-08-13, app-dev upgrade loop it-4) fixed two misroutes, both found by
 * running the hook against real projects rather than reasoning about it:
 *   1. The mobile branch required `!('react-dom' in deps)` — but the default Expo
 *      Router template ships the web target (`"web": {"bundler": "metro"}`), so
 *      react-dom IS in deps. Every real Expo app was falling through to WEB_DEPS and
 *      being handed the web-dev brain; the app branch had effectively never fired.
 *      Verified against a real Expo app. `next` is still
 *      excluded, and web projects use `react-native-web` (a different package name),
 *      so dropping the react-dom exclusion does not widen this branch onto web work.
 *   2. Tauri had no branch at all, and `/new-desktop-app` scaffolds `npm create
 *      tauri-app --template react-ts` — react-dom again — so desktop apps were also
 *      routed to web-dev. The Tauri check must precede WEB_DEPS for the same reason.
 * The UI may be web tech; the SYSTEM is app-dev.
 *
 * Contract: emits the SessionStart hookSpecificOutput envelope (KNOWLEDGE-162 —
 * bare additionalContext is silently dropped). Fail-open: any error -> exit 0,
 * no output. Cost: one package.json read, no network, <20ms.
 * ponytail: single-package detection — a monorepo root without framework deps
 * won't match; extend to workspace globs if that ever bites.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const CLAUDE_DIR = path.resolve(__dirname, '..');
// Web frameworks (order = label preference). react-dom covers CRA/Vite/Remix-style react web apps.
const WEB_DEPS = ['next', 'astro', 'nuxt', '@remix-run/react', 'vue', 'svelte', '@angular/core', 'solid-js', 'react-dom', 'preact'];

/** session-start-router contract (v10.31): null | { context }. One emit path so the
 *  SessionStart envelope can't be retyped wrong (KNOWLEDGE-162). */
function run(data) {
  const cwd = (data && data.cwd) || process.cwd();
  if (path.resolve(cwd) === CLAUDE_DIR) return null; // never fire inside ~/.claude itself

  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8')); } catch { return null; }
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const verOf = (name) => (String(deps[name] || '').match(/\d+[\w.-]*/) || ['?'])[0];
  const isDir = (p) => { try { return fs.statSync(path.join(cwd, p)).isDirectory(); } catch { return false; } };
  const emit = (lines) => ({ context: lines.join('\n') });

  // Mobile (Expo/RN) -> the app-dev brain (tactile system). react-dom is NOT
  // disqualifying — Expo's web target ships it (see header note 1).
  if (('expo' in deps || 'react-native' in deps) && !('next' in deps)) {
    const base = 'expo' in deps ? 'expo' : 'react-native';
    return emit([
      `APP PROJECT (${base}@${verOf(base)}). The app-dev brain routes this task: ~/Documents/Wiki/wiki/app-dev/ (capability-map.md = which tool when; stack.md = current SDK pins + the two store-submission mandates).`,
      'Building/beautifying mobile UI -> /tactile craft. Before "done" -> node ~/.claude/skills/tactile/scripts/app-preflight.mjs --dir . (exit 1 = not ship-ready). Shipping to a store -> app-store-review (SK-135) preflight + ship-verify (SK-128).',
      'Scale to the task — a bugfix or small component needs none of this.',
    ]);
  }

  // Tauri desktop -> the app-dev brain. MUST precede WEB_DEPS (see header note).
  if (Object.keys(deps).some((d) => d.startsWith('@tauri-apps/')) || isDir('src-tauri')) {
    const tv = verOf('@tauri-apps/api') !== '?' ? verOf('@tauri-apps/api') : verOf('@tauri-apps/cli');
    return emit([
      `DESKTOP APP PROJECT (tauri@${tv}). The app-dev brain routes this task: ~/Documents/Wiki/wiki/app-dev/ (capability-map.md = which tool when; stack.md = the Tauri pin). The UI is web tech — the SYSTEM is app-dev, not web-dev.`,
      'Building/beautifying the UI -> /tactile craft. Rendered proof -> tauri-mcp (window + webview screenshot). Shipping -> ship-verify (SK-128).',
      'Scale to the task — a bugfix or small component needs none of this.',
    ]);
  }

  const hit = WEB_DEPS.find((d) => d in deps);
  if (!hit) return null;

  // v8.17.1 (the user feedback): a signpost, not standing orders — the brain routes, the task decides.
  return emit([
    `WEB PROJECT (${hit}@${verOf(hit)}). The web-dev brain routes this task: ~/Documents/Wiki/wiki/web-dev/ (capability-map.md = which tool when; stack.md = current pins).`,
    'Building/beautifying UI -> /impeccable craft (read the ledger first: skills/impeccable/scripts/rotation-ledger.mjs last). Shipping a site/page -> web-preflight receipt + perf budget + the delivery gate (reference/delivery-gate.md). Default bar for sites: high-grade professional.',
    'Scale to the task — a bugfix or small component needs none of this.',
  ]);
}

module.exports = { run };

if (require.main === module) {
  let data = {};
  try {
    const stdin = fs.readFileSync(0, 'utf8');
    if (stdin && stdin.trim()) data = JSON.parse(stdin) || {};
  } catch { /* no/bad stdin — fall back to process.cwd() */ }
  try {
    const r = run(data);
    if (r) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: r.context } }));
  } catch { /* fail-open */ }
  process.exit(0);
}
