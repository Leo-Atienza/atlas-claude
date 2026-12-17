#!/usr/bin/env node
/**
 * app-intent-router.js — UserPromptSubmit module (runs inside prompt-router.js
 * since v10.14; standalone entry kept for direct invocation and tests).
 *
 * The app-dev mirror of web-intent-router.js. Fires when the user ASKS for an app in
 * plain language — "build me an app", "make an iPhone app", "improve this app" —
 * and injects a short signpost naming the right door + the brain that routes the
 * tools. Without it, "build me an app" depends on Claude remembering that
 * `commands/new-mobile-app.md`, the tactile skill, and the app-dev brain exist;
 * the web side stopped depending on memory in v8.17 and app-dev never got the
 * equivalent (upgrade-ledger M4).
 *
 * Why alongside a SessionStart project detector: same two gaps the web router
 * closes — a NEW app in an empty folder has no app.json for SessionStart to find,
 * and an ask that arrives ten turns in gets nothing from a once-per-session hook.
 *
 * SIGNPOST, NOT ORDERS. Per the standing feedback
 * (wiki/personal/feedback/webdev-brain-routes-not-mandates.md, the user 2026-07-04):
 * hooks may POINT (a <=3-line signpost to the brain), never PRESCRIBE. Keep this
 * short; do not grow it into a pipeline.
 *
 * FALSE POSITIVES are the real risk, and "app" is a far more overloaded noun than
 * "website" — so this router carries two veto layers the web one does not need:
 *   1. WEB_VETO — "web app", "webapp", Next.js/Vercel/Tailwind. Those belong to
 *      web-intent-router; `web app` is literally a noun in ITS site list, so
 *      without this veto both routers fire on the same prompt.
 *   2. META_VETO — talk ABOUT the machinery (the app-dev system, this skill, the
 *      ledger, Claude Code itself) rather than an app to build.
 *
 * Fail-open: any error -> silent exit 0. Non-blocking: only injects context.
 * ponytail: regex intent-matching, not a classifier — if it misfires, tighten the
 * veto lists first; a wrong signpost costs a few tokens, a missed one costs a build.
 */

'use strict';

const { readStdin, isHookEnabled, injectContext } = require('./lib');

// The deliverable. Specific forms first — JS alternation is leftmost-first, and
// bare `app` must be the last resort so "mobile app" never matches as just "app".
const APP = String.raw`(?:mobile\s+app|ios\s+app|android\s+app|iphone\s+app|ipad\s+app|phone\s+app|native\s+app|desktop\s+app|mac(?:os)?\s+app|windows\s+app|linux\s+app|tauri\s+app|electron\s+app|expo\s+app|react[-\s]?native\s+app|app)`;

// Door 1 — a NEW app gets built.
const BUILD = String.raw`(?:create|make|build|scaffold|start|spin\s+up|set\s+up|design|need|want)`;

// Door 2 — an EXISTING app gets better.
const IMPROVE = String.raw`(?:upgrade|improve|revamp|redesign|restyle|polish|beautify|refresh|moderni[sz]e|enhance|clean\s+up|fix\s+up|touch\s+up|overhaul)`;

// Verb and noun must sit within a short window; [^.!?]{0,32} keeps them in one
// clause so "make sure the app-dev system ... app" cannot bridge the gap.
const BUILD_RE = new RegExp(`\\b${BUILD}\\b[^.!?]{0,32}?\\b${APP}\\b`, 'i');
const IMPROVE_RE = new RegExp(`\\b${IMPROVE}\\b[^.!?]{0,32}?\\b${APP}\\b`, 'i');

// This is web work — web-intent-router owns it. Checked before anything else.
const WEB_VETO = [
  /\bweb\s?app\b|\bwebapp\b|\bweb\s?site\b|\bwebsite\b|\bweb\s?page\b|\bwebpage\b/i,
  /\blanding\s?page\b|\bhome\s?page\b|\bportfolio\s+site\b/i,
  /\b(next\.?js|nextjs|vercel|astro|remix|sveltekit|tailwind|shadcn)\b/i,
];

// Plainly about the machinery, not an app to build. Vetoes everything.
const META_VETO = [
  /\bapp[-\s]?dev\s+system\b/i,
  /\b(the|this|our|my)\s+(system|brain|hook|hooks|validator|catalog|skill|skills|config|settings|script|ledger|loop|registry)\b/i,
  /\bcapability[-\s]?map\b/i,
  /\b(claude\.?md|settings\.json|tactile|impeccable|atlas)\b/i,
  /\bclaude\s+(code|desktop)\b/i,
  /\b(scan|read|look at|check|analy[sz]e)\b[^.!?]{0,20}\b(this|that|the)\s+app\b/i,
];

// An indefinite article after the build verb means an app that does not exist yet.
// Checked BEFORE EXISTING_HINT: "build me an app for my recipes" names the subject
// with a possessive, which must not read as "improve my existing app".
const NEW_HINT = new RegExp(`\\b${BUILD}\\b\\s+(?:me\\s+)?(?:a|an|another|new)\\b[^.!?]{0,24}?\\b${APP}\\b`, 'i');

// Points at an EXISTING app rather than a new one.
const EXISTING_HINT = new RegExp(`\\b(?:this|that|the|existing|current)\\s+(?:\\w+\\s+){0,2}${APP}\\b`, 'i');

// Platform tells. Mobile is checked first and wins ties — it is the primary path
// (wiki/app-dev/stack.md: "the user's primary mobile path is Expo managed + EAS").
const MOBILE_TELL = /\b(?:mobile|ios|android|iphone|ipad|phone|expo|react[-\s]?native|app\s?store|play\s?store|swiftui|jetpack\s+compose|flutter)\b/i;
// `mac`/`windows`/`linux` only count adjacent to an app noun — the user develops ON
// Windows, so a bare "windows" is about the host machine, not the target.
const DESKTOP_TELL = /\b(?:desktop|tauri|electron|menu\s?bar|system\s?tray)\b|\b(?:mac|macos|windows|linux)\s+(?:app|desktop|native)\b/i;

function classify(prompt) {
  if (!prompt || prompt.length < 6) return null;
  if (WEB_VETO.some((p) => p.test(prompt))) return null;
  if (META_VETO.some((p) => p.test(prompt))) return null;

  const improve = IMPROVE_RE.test(prompt);
  const build = BUILD_RE.test(prompt);
  if (!improve && !build) return null;

  const platform = MOBILE_TELL.test(prompt) ? 'mobile' : DESKTOP_TELL.test(prompt) ? 'desktop' : 'mobile';

  if (improve) return 'existing';           // an improve-verb is decisive
  if (NEW_HINT.test(prompt)) return `new-${platform}`;
  if (EXISTING_HINT.test(prompt)) return 'existing';
  return `new-${platform}`;
}

const SIGNPOST = {
  'new-mobile': [
    'APP BUILD (new mobile app). Door: `commands/new-mobile-app.md` — scaffold + `skills/tactile/starter-tokens.ts` + EAS, then `/tactile craft <screen>` (`/tactile teach` first if `.tactile.md` is unset).',
    'Brain routes the rest: `~/Documents/Wiki/wiki/app-dev/capability-map.md` (which tool when) + `stack.md` (current pins + the store mandates). Gate before "done": `node ~/.claude/skills/tactile/scripts/app-preflight.mjs --dir <project>`.',
    'Scale to the task — the brain and the ask decide how much of this fires.',
  ].join('\n'),
  'new-desktop': [
    'APP BUILD (new desktop app). Door: `commands/new-desktop-app.md` — Tauri scaffold, then `/tactile craft` for the UI.',
    'Brain routes the rest: `~/Documents/Wiki/wiki/app-dev/capability-map.md` (which tool when) + `stack.md` (Tauri pin). `tauri-mcp` drives the window/webview for rendered proof.',
    'Scale to the task — the brain and the ask decide how much of this fires.',
  ].join('\n'),
  existing: [
    'APP BUILD (existing app). Door: read `.tactile.md` + `wiki/app-dev/cook-log.md` first, then classify the ask (visual / feature / platform-feel) and retrofit any missing gate baseline proportionally.',
    'Brain routes the rest: `~/Documents/Wiki/wiki/app-dev/capability-map.md` (which tool when). Gate: `node ~/.claude/skills/tactile/scripts/app-preflight.mjs --dir <project>` reports what a shippable app is still missing.',
    'Scale to the task — the brain and the ask decide how much of this fires.',
  ].join('\n'),
};

/** prompt-router contract: { context: signpost } when a door matches, else null. */
function run(data) {
  const door = classify(data?.prompt || data?.message || '');
  return door ? { context: SIGNPOST[door] } : null;
}

function main() {
  if (!isHookEnabled('app-intent-router')) process.exit(0);
  readStdin((data) => {
    const result = run(data);
    if (!result) process.exit(0);
    injectContext(result.context, 'UserPromptSubmit');
  });
}

// Side effects only when run as a hook — so the matcher stays unit-testable
// (a bare require() would otherwise block forever on readStdin).
if (require.main === module) {
  try { main(); } catch { process.exit(0); }
}

module.exports = { classify, run, SIGNPOST };
