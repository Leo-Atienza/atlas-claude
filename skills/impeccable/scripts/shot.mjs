#!/usr/bin/env node
/**
 * shot.mjs — headless screenshot + mechanical-render gate.
 *
 * The persisted fallback for visual verification. Use it whenever the in-app
 * Browser pane can't serve (see the two failure modes below) — and by default
 * for any autonomous run, because headless works with no pane open at all.
 *
 * WHY THIS EXISTS (diagnosed 2026-07-23). The Browser pane fails two distinct
 * ways that read as one flaky tool:
 *   1. "No site is open in this tab" — the target is OUTSIDE the project
 *      folder, so the pane inlines it as a `data:` static snapshot. A snapshot
 *      has no live page to capture. (Tell: tabs_context shows `(data:)`
 *      instead of `(file:)`.) Fix: move the file into the project folder, or
 *      use this script.
 *   2. "Screenshot timed out after 5s: the Browser pane is not displayed" —
 *      the pane is closed in the desktop UI, so it composites no frames.
 *      Only the user can fix that, by opening the pane. This script doesn't care.
 * Neither is flakiness, and neither is fixed by retrying.
 *
 * Usage:
 *   node shot.mjs <url-or-path> <out.png> [--viewport 1280x900] [--wait 300]
 *                                          [--clip-viewport] [--json <file>]
 *                                          [--diff <baseline.png>] [--diff-threshold 1]
 *                                          [--diff-out <diff.png>]
 *                                          [--selector <css>] [--wait-for <css>]
 *                                          [--dark] [--mobile] [--scroll]
 *
 * CAPTURE OPTIONS (v10.4, ideas from brijr/iris):
 *   --selector <css>  capture only the first matching element (exit 2 if none).
 *   --wait-for <css>  wait (≤15s) for a selector before capturing; late SPAs.
 *   --dark            emulate prefers-color-scheme: dark (check both themes).
 *   --mobile          iPhone 15 emulation: 393x852 @3x, touch, mobile UA.
 *                     An explicit --viewport still overrides the size.
 *   --scroll          scroll to the bottom and back before capture, so lazy
 *                     images and IntersectionObserver reveals are in the shot.
 *
 * SETTLE AND CHECKS (v10.20, harvest #23; ported code is credited in ../NOTICE.md):
 *   always           after --wait: fonts and the images within two screens, then
 *                    until three checks in a row (~1.2 s) stay within 1 % of the
 *                    frame that began the run, 6 s at most. settledMs null = it
 *                    never settled (a live shader or a runaway intro).
 *   always           advisory lint: headingSpacing (a heading closer to the block
 *                    above than to its own content), stuck (first-screen content
 *                    left at opacity 0), grayOnColor (grey text on a coloured fill).
 *   --mask           text glyphs transparent, boxes kept: composition-only frames.
 *   --compare <png>  this build against a design or reference image. Writes
 *                    <out>-compare.png (reference · build / 50 % overlay · heatmap)
 *                    and reports colour and layout difference per 3x3 cell, worst
 *                    three named. Layout compares edge density, so colour is ignored.
 *   --hover          hovers up to 12 varied links and buttons and reports what each
 *                    one changes: moves, color, pixels or none (noHoverChange,
 *                    colorOnly for primary targets, covered).
 *   --gpu            real-GPU WebGL (installed Chrome, ANGLE d3d11), the renderer
 *                    string, and five scroll stops (0-100 %) with a screenshot
 *                    <out>-stop-N.png and the frame rate at each.
 * All of these are advisory: they never change the exit code.
 *
 * Exit 0 = rendered clean. Exit 1 = MECHANICALLY BROKEN (navigation failure,
 * page error, console error, or a failed subresource) — matching craft.md
 * step 4's gate: a build that fails this isn't ready to be judged on design.
 * Advisory findings (horizontal overflow, dead in-page anchors) are reported
 * but never fail the run — they are design questions, not render failures.
 *
 * VISUAL REGRESSION (--diff, v10.3.0): compares the fresh screenshot against a
 * baseline PNG pixel-by-pixel inside the already-open Chromium (no image deps).
 * First run with a missing baseline SEEDS it (exit 0, `seeded: true`). Later
 * runs exit 1 when changed-pixel % exceeds --diff-threshold (default 1%) or
 * the dimensions changed. --diff-out writes a red-overlay diff PNG for eyes.
 * Per-channel tolerance of 12/255 absorbs antialiasing jitter; renders are
 * same-machine/same-viewport so anything above that is a real change.
 * Intentional redesign? Delete or overwrite the baseline to re-seed.
 */
'use strict';

import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const die = (m) => { console.error(`shot: ${m}`); process.exit(2); };

// Playwright commonly lives at the GLOBAL npm root on this machine, which no
// amount of cwd-relative importing will find. Try local first, then global.
function loadPlaywright() {
  try { return createRequire(import.meta.url)('playwright'); } catch { /* fall through */ }
  let root;
  try { root = execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { die('playwright not resolvable and `npm root -g` failed. Install: npm i -g playwright'); }
  try { return createRequire(join(root, 'noop.js'))('playwright'); }
  catch { die(`playwright not found locally or at ${root}. Install: npm i -g playwright && npx playwright install chromium`); }
}

const ARGS = process.argv.slice(2);
const BOOL_FLAGS = new Set(['--clip-viewport', '--dark', '--mobile', '--scroll', '--mask', '--hover', '--gpu']);
const flag = (f, d = null) => { const i = ARGS.indexOf(f); return i !== -1 && ARGS[i + 1] ? ARGS[i + 1] : d; };
const positional = ARGS.filter((a, i) => !a.startsWith('--') && !(i > 0 && ARGS[i - 1].startsWith('--') && !BOOL_FLAGS.has(ARGS[i - 1])));

const [target, out] = positional;
if (!target || !out) die('usage: shot.mjs <url-or-path> <out.png> [--viewport 1280x900] [--wait 300] [--clip-viewport] [--json <file>] [--mask] [--compare <png>] [--hover] [--gpu]');

// A bare path is the common case — accept it and convert.
const url = /^[a-z]+:\/\//i.test(target) || target.startsWith('data:')
  ? target
  : (existsSync(resolve(target)) ? pathToFileURL(resolve(target)).href : die(`no such file: ${target}`));

const mobile = ARGS.includes('--mobile');
const [vw, vh] = (flag('--viewport', mobile ? '393x852' : '1280x900')).split('x').map(Number);
if (!vw || !vh) die('--viewport must look like 1280x900');
const waitMs = Number(flag('--wait', '300'));
const selector = flag('--selector');
const waitFor = flag('--wait-for');

const { chromium, devices } = loadPlaywright();
// --gpu: the bundled headless shell renders WebGL in software; installed Chrome with ANGLE on
// Direct3D 11 uses the real GPU (this machine is Windows).
const gpuMode = ARGS.includes('--gpu');
const browser = await chromium.launch(gpuMode ? { channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] } : {});
const page = await browser.newPage({
  ...(mobile && devices['iPhone 15']),
  viewport: { width: vw, height: vh },
  colorScheme: ARGS.includes('--dark') ? 'dark' : 'light',
});

const consoleErrors = [], pageErrors = [], failedRequests = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('requestfailed', (r) => failedRequests.push(`${r.url()} — ${r.failure()?.errorText ?? 'failed'}`));
page.on('response', (r) => r.status() >= 400 && failedRequests.push(`${r.url()} — HTTP ${r.status()}`));

// ── Pixel helpers: pxDiff + settle from juliobsz/skills jury/scripts/shoot.mjs (MIT) ──
// pxDiff: share of pixels whose RGB moved by more than 40 in total. It runs on a scratch page, so
// the target's CSP never applies.
let scratch = null;
async function pxDiff(a, b, r = null) {
  scratch ??= await browser.newPage();
  return scratch.evaluate(async ([a, b, r]) => {
    const read = async (s) => {
      const img = new Image();
      img.src = `data:image/png;base64,${s}`;
      await img.decode();
      const x = new OffscreenCanvas(img.width, img.height).getContext('2d');
      x.drawImage(img, 0, 0);
      const box = r || { x: 0, y: 0, width: img.width, height: img.height };
      return x.getImageData(box.x, box.y, Math.max(1, box.width), Math.max(1, box.height)).data;
    };
    const [A, B] = await Promise.all([read(a), read(b)]);
    if (A.length !== B.length) return 1;
    let n = 0;
    for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) > 40) n++;
    return n / (A.length / 4);
  }, [a.toString('base64'), b.toString('base64'), r]);
}

// Fonts and the images within two screens first; then still means three checks in a row (~1.2 s)
// within 1 % of the frame that began the run, because intros pause between steps and one still
// pair mistakes a pause for the end. Returns ms after --wait, or null if never still within `max`.
async function settle(max = 6000) {
  await page.evaluate(() => Promise.race([
    Promise.all([document.fonts.ready, ...[...document.images]
      .filter((i) => !i.complete && i.getBoundingClientRect().top < innerHeight * 2)
      .map((i) => i.decode().catch(() => null))]),
    new Promise((r) => setTimeout(r, 5000)),
  ]));
  const t0 = Date.now();
  let base = await page.screenshot(), since = t0, still = 0;
  while (Date.now() - t0 < max) {
    await page.waitForTimeout(400);
    const next = await page.screenshot();
    if (await pxDiff(base, next) < 0.01) {
      if (++still >= 3) return since - t0;
    } else {
      still = 0; base = next; since = Date.now();
    }
  }
  return null;
}

// --mask, from oil-oil/oil-ui scripts/shoot.mjs MASK_CSS (MIT): glyphs go transparent but colour
// stays, because SVG icons and CSS decorations may use currentColor.
const MASK_CSS = '*,*::before,*::after{text-shadow:none!important;-webkit-text-fill-color:transparent!important;caret-color:transparent!important}'
  + '::placeholder{color:transparent!important}svg text,svg tspan{fill:transparent!important;stroke:transparent!important}';

let navError = null, settledMs = null, maskError = null;
try {
  // 'load', never 'networkidle' — analytics beacons never idle.
  await page.goto(url, { waitUntil: 'load', timeout: 30_000 });
  if (waitFor) await page.waitForSelector(waitFor, { timeout: 15_000 });
  if (ARGS.includes('--scroll')) {
    await page.evaluate(async () => {
      const step = Math.max(200, Math.floor(innerHeight * 0.8));
      for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
        scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
      scrollTo(0, 0);
    });
  }
  await page.waitForTimeout(waitMs);
  settledMs = await settle().catch(() => null);
  if (ARGS.includes('--mask')) await page.addStyleTag({ content: MASK_CSS }).catch((e) => { maskError = String(e).split('\n')[0]; });
  if (selector) {
    const el = page.locator(selector).first();
    if (!(await el.count())) { await browser.close(); die(`--selector matched nothing: ${selector}`); }
    await el.screenshot({ path: resolve(out) });
  } else {
    await page.screenshot({ path: resolve(out), fullPage: !ARGS.includes('--clip-viewport') });
  }
} catch (e) {
  navError = String(e).split('\n')[0];
}

const advisory = navError ? {} : await page.evaluate(() => {
  const de = document.documentElement;
  const dead = [...document.querySelectorAll('a[href^="#"]')]
    .map((a) => a.getAttribute('href'))
    .filter((h) => h && h !== '#' && !document.getElementById(h.slice(1)));
  return {
    title: document.title || null,
    horizontalOverflow: de.scrollWidth > de.clientWidth,
    deadAnchors: [...new Set(dead)],
  };
});

// ── Runtime lint: three rules of oil-oil/oil-ui scripts/shoot.mjs lintPage() (MIT) ──
// Runs inside the page (serialized by page.evaluate), so it stays self-contained.
function lintPage() {
  const css = (el) => getComputedStyle(el);
  const shown = (el) => { const r = el.getBoundingClientRect(), s = css(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
  const out = { headingSpacing: [], stuck: [], grayOnColor: [] };
  const add = (k, el, note) => {
    if (out[k].length >= 8) return;
    const text = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    out[k].push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${text}"${note ? ` (${note})` : ''}`);
  };

  // A heading belongs to the content after it, so it sits closer to that than to the block above.
  for (const h of document.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    if (!shown(h) || !h.parentElement) continue;
    const p = css(h.parentElement);
    if (p.display.includes('grid') || (p.display.includes('flex') && !p.flexDirection.startsWith('column'))) continue;
    let prev = h.previousElementSibling, next = h.nextElementSibling;
    while (prev && !shown(prev)) prev = prev.previousElementSibling;
    while (next && !shown(next)) next = next.nextElementSibling;
    if (!prev || !next) continue;
    const r = h.getBoundingClientRect();
    const above = r.top - prev.getBoundingClientRect().bottom, below = next.getBoundingClientRect().top - r.bottom;
    if (above >= 0 && below >= 12 && above + 4 < below) add('headingSpacing', h, `${Math.round(above)}px above, ${Math.round(below)}px below`);
  }

  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (v) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = 'rgba(0,0,0,0)'; ctx.fillStyle = v; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const chroma = ({ r, g, b }) => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  const over = (t, b) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 });
  // The fill behind the text: ancestor fills stacked upward; a background image means unknown.
  const backdrop = (el) => {
    const layers = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = css(n);
      if (s.backgroundImage !== 'none') return null;
      const c = rgba(s.backgroundColor);
      if (c.a > 0) { layers.push(c); if (c.a >= 0.99) break; }
    }
    return layers.reverse().reduce((base, c) => over(c, base), { r: 255, g: 255, b: 255, a: 1 });
  };

  for (const el of [...document.body.querySelectorAll('*')].slice(0, 8000)) {
    const text = ownText(el), img = el.tagName === 'IMG' && el.complete;
    if ((!text && !img) || !shown(el)) continue;
    let alpha = 1, hider = null;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const o = parseFloat(css(n).opacity);
      if (o < 0.5 && !hider) hider = n;
      alpha *= o;
    }
    // Content in the first screen left at opacity 0: the entrance never fired (runtime AR-73).
    const r = el.getBoundingClientRect();
    if (alpha < 0.05 && hider && (text.length >= 4 || img) && r.top < innerHeight && r.bottom > 0 && r.width >= 40 && r.height >= 16
      && !el.closest("[role='dialog'], [role='tooltip'], [role='menu'], [hidden], dialog:not([open]), details:not([open])")
      && !/absolute|fixed/.test(css(hider).position) && css(hider).pointerEvents !== 'none') add('stuck', el);
    if (alpha < 0.05 || !text) continue;
    const bg = backdrop(el), fg = rgba(css(el).color);
    if (!bg || fg.a === 0) continue;
    const color = over({ ...fg, a: fg.a * alpha }, bg);
    if (chroma(bg) >= 0.25 && chroma(color) < 0.06 && lum(color) > 0.08 && lum(color) < 0.6) add('grayOnColor', el);
  }
  return out;
}
if (!navError) advisory.lint = await page.evaluate(lintPage).catch((e) => ({ error: String(e).split('\n')[0] }));

// ── --hover: juliobsz/skills jury/scripts/shoot.mjs hover() (MIT), without its saved image ──
// pairs and idle-motion probe. One target per class signature; the pointer lands off-centre
// (magnetic pull is zero at the exact centre) after elementFromPoint confirms nothing covers the
// target. Style changes tell movement from a colour swap; pixels catch a shader hover.
const COLOR_PROPS = new Set(['color', 'backgroundColor', 'borderColor', 'textDecorationLine', 'textDecorationColor']);
async function hoverCheck(max = 12) {
  const targets = await page.evaluate((max) => {
    const rank = (e) => (e.matches('button, [role="button"]') ? 0 : e.closest('main') ? 1 : 2);
    // Utility links (legal, cookie, social, small footer text) may answer with colour alone.
    const utility = (e) => {
      const href = e.getAttribute('href') || '';
      return /privacy|legal|cookie|terms|imprint|impressum/i.test(href)
        || /\/\/(www\.)?(instagram|twitter|x|linkedin|github|dribbble|behance|youtube|tiktok|threads|bsky|facebook)\.com\b/i.test(href)
        || (!!e.closest('footer') && parseFloat(getComputedStyle(e).fontSize) < 16);
    };
    const seen = new Set(), picked = [];
    const all = [...document.querySelectorAll('a[href], button, [role="button"]')].filter((e) => {
      if (e.closest('[aria-hidden="true"], [hidden]')) return false;
      const r = e.getBoundingClientRect();
      return r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden';
    }).sort((a, b) => rank(a) - rank(b));
    for (const e of all) {
      const sig = `${e.tagName}.${[...e.classList].sort().join('.')}|${e.closest('header, nav, footer, main')?.tagName || ''}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      e.setAttribute('data-qa-hover', picked.length);
      picked.push({ i: picked.length, primary: !utility(e), label: `${e.tagName.toLowerCase()} "${(e.innerText || e.getAttribute('aria-label') || e.getAttribute('href') || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"` });
      if (picked.length >= max) break;
    }
    const props = ['color', 'backgroundColor', 'borderColor', 'textDecorationLine', 'textDecorationColor', 'backgroundSize', 'backgroundPosition', 'opacity', 'transform', 'translate', 'scale', 'rotate', 'clipPath', 'filter', 'letterSpacing', 'boxShadow', 'fontVariationSettings'];
    window.__hoverSnap = (e) => {
      const snap = {};
      const add = (key, el, pseudo) => { const cs = getComputedStyle(el, pseudo); for (const p of props) snap[`${key}:${p}`] = cs[p]; };
      add('self', e);
      add('before', e, '::before');
      add('after', e, '::after');
      [...e.querySelectorAll('*')].slice(0, 24).forEach((c, i) => add(`child${i}`, c));
      return snap;
    };
    return picked;
  }, max);

  const vp = page.viewportSize();
  const results = [], covered = [];
  for (const t of targets) {
    const loc = page.locator(`[data-qa-hover="${t.i}"]`);
    await loc.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(500);
    const box = await loc.boundingBox();
    if (!box || box.y + box.height < 0 || box.y > vp.height) continue;
    const at = { x: box.x + box.width * 0.35, y: box.y + box.height * 0.4 };
    if (!(await loc.evaluate((e, p) => { const h = document.elementFromPoint(p.x, p.y); return !!h && (h === e || e.contains(h)); }, at))) { covered.push(t.label); continue; }
    await page.mouse.move(box.x > vp.width / 2 ? 2 : vp.width - 2, vp.height / 2);
    await page.waitForTimeout(400);
    const clip = { x: Math.max(0, box.x), y: Math.max(0, box.y), width: Math.max(1, Math.min(box.width, vp.width - box.x)), height: Math.max(1, Math.min(box.height, vp.height - box.y)) };
    const restStyle = await loc.evaluate((e) => window.__hoverSnap(e));
    const rest1 = await page.screenshot({ clip });
    await page.waitForTimeout(500);
    const rest2 = await page.screenshot({ clip });
    await page.mouse.move(at.x, at.y, { steps: 8 });
    await page.waitForTimeout(600);
    const hoverStyle = await loc.evaluate((e) => window.__hoverSnap(e));
    const noise = await pxDiff(rest1, rest2);
    const pixels = (await pxDiff(rest2, await page.screenshot({ clip }))) > Math.max(0.01, noise * 2);
    const changed = [...new Set(Object.keys(restStyle).filter((k) => restStyle[k] !== hoverStyle[k]).map((k) => k.split(':')[1]))];
    // masked: the area moves at rest (a live shader) and no style changed, so pixels cannot tell.
    const react = changed.length ? (changed.every((p) => COLOR_PROPS.has(p)) ? 'color' : 'moves') : pixels ? 'pixels' : noise > 0.05 ? 'masked' : 'none';
    results.push({ label: t.label, primary: t.primary, react, changed });
  }
  await page.mouse.move(0, 0);
  return {
    targets: results,
    noHoverChange: results.filter((r) => r.react === 'none').map((r) => r.label),
    colorOnly: results.filter((r) => r.primary && r.react === 'color').map((r) => r.label),
    covered,
  };
}

// ── --gpu stops: real-GPU headless review from blendi-remade/dioramas scripts/shot.mjs (MIT, idea) ──
// The renderer string exposes a software fallback (SwiftShader). Lenis pages scroll through
// window.__lenis so its state follows; the frame rate is counted with requestAnimationFrame.
async function gpuStops() {
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  });
  const room = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const stops = [];
  for (const [n, f] of [0, 0.25, 0.5, 0.75, 1].entries()) {
    await page.evaluate((y) => (window.__lenis ? window.__lenis.scrollTo(y, { immediate: true }) : scrollTo(0, y)), Math.round(room * f));
    await page.waitForTimeout(800);
    const file = resolve(`${out.replace(/\.png$/i, '')}-stop-${n}.png`);
    await page.screenshot({ path: file });
    const rate = await page.evaluate(() => new Promise((res) => {
      let n = 0, worst = 0;
      const t0 = performance.now();
      let last = t0;
      const tick = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < 1000) requestAnimationFrame(tick); else res({ fps: Math.round((n * 1000) / (t - t0)), worstFrameMs: Math.round(worst) }); };
      requestAnimationFrame(tick);
    }));
    stops.push({ at: `${f * 100}%`, file, ...rate });
  }
  return { renderer, software: /swiftshader|llvmpipe|software/i.test(renderer || ''), stops };
}

// ── --compare: oil-oil/oil-ui scripts/shoot.mjs compare() (MIT) + a layout half re-expressed from ──
// Jakeschincariol/replica-skill replica-diff/imgdiff.py layout mode (MIT): grey edge maps, so a
// colour change alone does not count. Both run at 480 px wide on the scratch page.
// shortcut: panels stop at 3000 px of height; raise the cap when tall pages need a full compare.
const CELLS = ['top-left', 'top', 'top-right', 'left', 'centre', 'right', 'bottom-left', 'bottom', 'bottom-right'];
async function compareTo(refPath) {
  const type = /\.jpe?g$/i.test(refPath) ? 'image/jpeg' : /\.webp$/i.test(refPath) ? 'image/webp' : 'image/png';
  scratch ??= await browser.newPage();
  const r = await scratch.evaluate(async ([ref, build]) => {
    const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('reference image did not decode')); i.src = src; });
    const [a, b] = await Promise.all([load(ref), load(build)]);
    const W = b.naturalWidth, refH = Math.round((a.naturalHeight * W) / a.naturalWidth), H = Math.min(refH, b.naturalHeight, 3000);
    const sw = 480, sh = Math.max(1, Math.round((H * sw) / W));
    const sample = (img) => { const x = new OffscreenCanvas(sw, sh).getContext('2d'); const k = img.naturalWidth / W; x.drawImage(img, 0, 0, img.naturalWidth, H * k, 0, 0, sw, sh); return x.getImageData(0, 0, sw, sh).data; };
    const A = sample(a), B = sample(b);
    const gray = (d) => { const g = new Float32Array(sw * sh); for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; return g; };
    const edges = (g) => { const e = new Uint8Array(g.length); for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { const i = y * sw + x, right = x + 1 < sw ? g[i + 1] : g[i], below = y + 1 < sh ? g[i + sw] : g[i]; e[i] = Math.abs(right - g[i]) + Math.abs(below - g[i]) > 40 ? 1 : 0; } return e; };
    const [ea, eb] = [edges(gray(A)), edges(gray(B))];
    const cell = (x, y) => Math.min(2, Math.floor((y * 3) / sh)) * 3 + Math.min(2, Math.floor((x * 3) / sw));
    const hits = Array(9).fill(0), counts = Array(9).fill(0), edA = Array(9).fill(0), edB = Array(9).fill(0);
    const heat = new ImageData(sw, sh);
    let total = 0;
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const i = y * sw + x, p = i * 4, c = cell(x, y);
      const hit = Math.max(Math.abs(A[p] - B[p]), Math.abs(A[p + 1] - B[p + 1]), Math.abs(A[p + 2] - B[p + 2])) / 255 > 0.1;
      total += hit; hits[c] += hit; counts[c]++; edA[c] += ea[i]; edB[c] += eb[i];
      const g = (0.2126 * B[p] + 0.7152 * B[p + 1] + 0.0722 * B[p + 2]) * 0.35 + 150;
      heat.data.set(hit ? [225, 40, 60, 255] : [g, g, g, 255], p);
    }
    const colour = hits.map((h, c) => +((100 * h) / Math.max(1, counts[c])).toFixed(1));
    // Layout: per cell, edge density in each image; a cell empty in both says nothing.
    const layout = edA.map((da, c) => { const top = Math.max(da, edB[c]) / Math.max(1, counts[c]); return top < 0.01 ? null : +((100 * Math.abs(da - edB[c])) / Math.max(da, edB[c])).toFixed(1); });
    const known = layout.filter((v) => v != null);
    // Four panels: reference | build, overlay (build at 50 % on the reference) | heatmap with cell %.
    const canvas = document.createElement('canvas');
    canvas.width = W * 2; canvas.height = H * 2;
    const x = canvas.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, W * 2, H * 2);
    x.drawImage(a, 0, 0, W, refH);
    x.drawImage(b, W, 0);
    x.clearRect(0, H, W * 2, H); x.fillRect(0, H, W * 2, H);
    x.drawImage(a, 0, H, W, refH); x.globalAlpha = 0.5; x.drawImage(b, 0, H); x.globalAlpha = 1;
    const small = new OffscreenCanvas(sw, sh); small.getContext('2d').putImageData(heat, 0, 0);
    x.drawImage(small, W, H, W, H);
    x.strokeStyle = '#0006'; x.lineWidth = Math.max(1, W / 420); x.fillStyle = '#111'; x.font = `600 ${Math.round(W / 22)}px sans-serif`;
    for (let c = 0; c < 9; c++) { const cx = W + ((c % 3) * W) / 3, cy = H + (Math.floor(c / 3) * H) / 3; x.strokeRect(cx, cy, W / 3, H / 3); x.fillText(`${colour[c]}%`, cx + W / 60, cy + W / 18); }
    x.fillStyle = '#ececea'; x.fillRect(0, H - 1, W * 2, 2); x.fillRect(W - 1, 0, 2, H * 2);
    return { colour, layout, overall: +((100 * total) / (sw * sh)).toFixed(1), layoutMatch: known.length ? +(100 - known.reduce((s, v) => s + v, 0) / known.length).toFixed(1) : 100, refHeight: refH, buildHeight: b.naturalHeight, comparedHeight: H, png: canvas.toDataURL('image/png') };
  }, [`data:${type};base64,${readFileSync(refPath).toString('base64')}`, `data:image/png;base64,${readFileSync(resolve(out)).toString('base64')}`]);
  const file = resolve(`${out.replace(/\.png$/i, '')}-compare.png`);
  writeFileSync(file, Buffer.from(r.png.split(',')[1], 'base64'));
  const worst = (cells) => cells.map((v, i) => ({ v, i })).filter((c) => c.v != null).sort((p, q) => q.v - p.v).slice(0, 3).map((c) => `${CELLS[c.i]} ${c.v}%`);
  return {
    file, reference: refPath, comparedHeight: r.comparedHeight, refHeight: r.refHeight, buildHeight: r.buildHeight,
    colour: { overallPct: r.overall, cells: Object.fromEntries(CELLS.map((c, i) => [c, r.colour[i]])), worst: worst(r.colour) },
    layout: { matchPct: r.layoutMatch, cells: Object.fromEntries(CELLS.map((c, i) => [c, r.layout[i]])), worst: worst(r.layout) },
  };
}

const hover = ARGS.includes('--hover') && !navError ? await hoverCheck().catch((e) => ({ error: String(e).split('\n')[0] })) : null;
const gpu = gpuMode && !navError ? await gpuStops().catch((e) => ({ error: String(e).split('\n')[0] })) : null;
const compareRef = flag('--compare');
const compare = compareRef && !navError ? await compareTo(resolve(compareRef)).catch((e) => ({ error: String(e).split('\n')[0] })) : null;

// ── Visual regression (--diff) ──────────────────────────────────────
// Runs on a fresh about:blank page (never the target page — its CSP could
// block data: images). Pure-Chromium pixel compare: no pngjs/pixelmatch dep.
const diffBaseline = flag('--diff');
const diffThreshold = Number(flag('--diff-threshold', '1'));
let diff = null;
if (diffBaseline && !navError) {
  const basePath = resolve(diffBaseline);
  if (!existsSync(basePath)) {
    copyFileSync(resolve(out), basePath);
    diff = { baseline: basePath, seeded: true, changedPct: 0 };
  } else {
    const b64 = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;
    const dpage = await browser.newPage();
    const r = await dpage.evaluate(async ([a, b]) => {
      const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('decode failed')); i.src = src; });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      if (ia.width !== ib.width || ia.height !== ib.height) {
        return { sizeMismatch: true, baselineSize: `${ia.width}x${ia.height}`, currentSize: `${ib.width}x${ib.height}` };
      }
      const ctx = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0); return x; };
      const da = ctx(ia).getImageData(0, 0, ia.width, ia.height).data;
      const xb = ctx(ib);
      const cur = xb.getImageData(0, 0, ib.width, ib.height);
      const db = cur.data;
      const TOL = 12; // per-channel; absorbs antialiasing jitter on same-machine renders
      let changed = 0;
      for (let i = 0; i < da.length; i += 4) {
        const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
        if (d > TOL) { changed++; db[i] = 255; db[i + 1] = 0; db[i + 2] = 0; db[i + 3] = 255; }
        else { db[i + 3] = 70; } // dim unchanged pixels so the overlay reads at a glance
      }
      const oc = document.createElement('canvas'); oc.width = ib.width; oc.height = ib.height;
      oc.getContext('2d').putImageData(cur, 0, 0);
      return { changed, total: da.length / 4, overlay: oc.toDataURL('image/png') };
    }, [b64(basePath), b64(resolve(out))]).catch((e) => ({ error: String(e).split('\n')[0] }));

    if (r.error) diff = { baseline: basePath, error: r.error };
    else if (r.sizeMismatch) diff = { baseline: basePath, sizeMismatch: true, baselineSize: r.baselineSize, currentSize: r.currentSize, changedPct: 100 };
    else {
      const changedPct = Math.round((r.changed / r.total) * 10000) / 100;
      diff = { baseline: basePath, changedPct, changedPixels: r.changed, totalPixels: r.total, threshold: diffThreshold };
      const diffOut = flag('--diff-out');
      if (diffOut && r.overlay) writeFileSync(resolve(diffOut), Buffer.from(r.overlay.split(',')[1], 'base64'));
    }
  }
}

await browser.close();

const broken = Boolean(navError) || pageErrors.length || consoleErrors.length || failedRequests.length;
const regression = Boolean(diff && !diff.seeded && !diff.error && (diff.sizeMismatch || diff.changedPct > diffThreshold));
const report = {
  url,
  screenshot: broken && navError ? null : resolve(out),
  verdict: broken ? 'BROKEN' : regression ? 'VISUAL-REGRESSION' : 'CLEAN',
  settledMs,
  ...(ARGS.includes('--mask') && { masked: maskError || true }),
  ...advisory,
  ...(hover && { hover }),
  ...(gpu && { gpu }),
  ...(compare && { compare }),
  ...(diff && { diff }),
  navError,
  pageErrors,
  consoleErrors,
  failedRequests,
};

console.log(JSON.stringify(report, null, 2));
const jsonOut = flag('--json');
if (jsonOut) writeFileSync(resolve(jsonOut), JSON.stringify(report, null, 2) + '\n');

if (broken) {
  console.error('\nshot: MECHANICALLY BROKEN — fix the render before judging the design (craft.md step 4).');
  process.exit(1);
}
if (regression) {
  console.error(`\nshot: VISUAL REGRESSION — ${diff.sizeMismatch ? `dimensions changed ${diff.baselineSize} → ${diff.currentSize}` : `${diff.changedPct}% of pixels changed (threshold ${diffThreshold}%)`} vs ${diff.baseline}. Intentional redesign? Re-seed by deleting the baseline.`);
  process.exit(1);
}
