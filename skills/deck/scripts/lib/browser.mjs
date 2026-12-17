// Headless Chromium session over one deck file: 1920x1080 viewport so the
// runtime's stage scale is exactly 1 and DOM rects are stage coordinates.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { snapshotSlide } from './snapshot.js';
import { textContrast, imageDiff } from './pixels.js';

export function loadPlaywright() {
  try { return createRequire(import.meta.url)('playwright'); } catch { /* fall through to the global root */ }
  try {
    const root = execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return createRequire(join(root, 'noop.js'))('playwright');
  } catch {
    throw Object.assign(new Error('playwright is not installed (npm i -g playwright, then npx playwright install chromium)'), { code: 'NEED_SETUP' });
  }
}

const HELPER_CSS = `
.deck-hide-text .slide.is-active, .deck-hide-text .slide.is-active * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important; }
.deck-hide-text .slide.is-active svg text { fill: transparent !important; }
.deck-isolate, .deck-isolate body, .deck-bgonly, .deck-bgonly body { background: transparent !important; }
.deck-isolate .slide.is-active, .deck-isolate .slide.is-active * { visibility: hidden !important; }
.deck-isolate .slide.is-active [data-deck-iso], .deck-isolate .slide.is-active [data-deck-iso] * { visibility: visible !important; }
.deck-iso-notext .slide.is-active [data-deck-iso], .deck-iso-notext .slide.is-active [data-deck-iso] * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }
.deck-bgonly .slide.is-active * { visibility: hidden !important; }`;

const SLIDE = { x: 0, y: 0, width: 1920, height: 1080 };
const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

export async function openDeck(file) {
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })).newPage();
  const hosts = new Set(), failed = [], errors = [];
  page.on('request', (r) => { const u = r.url(); if (!/^(file|data|blob|about):/.test(u)) hosts.add(new URL(u).host); });
  page.on('requestfailed', (r) => failed.push(r.url()));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load', timeout: 30000 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const count = await page.evaluate(() => window.deck?.count || 0);
    if (!count) {
      const why = errors.length ? ` (page errors: ${errors.slice(0, 3).join(' | ')})` : '';
      throw Object.assign(new Error(`no deck runtime or no <section class="slide"> found; start from \`deck init\`${why}`), { code: 'NO_RUNTIME' });
    }
    await page.addStyleTag({ content: HELPER_CSS });
    await page.evaluate(() => document.documentElement.classList.add('deck-static'));
    return new DeckSession(browser, page, count, { hosts, failed, errors });
  } catch (e) {
    await browser.close();
    throw e;
  }
}

class DeckSession {
  constructor(browser, page, count, net) { Object.assign(this, { browser, page, count, net }); }
  async go(i) { await this.page.evaluate((k) => window.deck.go(k, { tell: false }), i); await this.page.evaluate(frame); }
  async snapshot(i) { await this.go(i); return this.page.evaluate(snapshotSlide, i); }
  async shot(i) { await this.go(i); return (await this.page.screenshot({ clip: SLIDE })).toString('base64'); }

  async withClass(cls, fn) {
    await this.page.evaluate((c) => document.documentElement.classList.add(...c), cls);
    await this.page.evaluate(frame);
    try { return await fn(); } finally { await this.page.evaluate((c) => document.documentElement.classList.remove(...c), cls); }
  }

  /** Contrast of each text node against the slide rendered with all text transparent. */
  async contrast(snap) {
    const texts = snap.nodes.filter((n) => n.kind === 'text');
    if (!texts.length) return [];
    const png = await this.withClass(['deck-hide-text'], async () => (await this.page.screenshot({ clip: SLIDE })).toString('base64'));
    const items = texts.map((t) => ({ rect: t.content, color: t.paras[0][0].color }));
    const res = await this.page.evaluate(textContrast, { png, items });
    return texts.map((t, k) => ({ node: t, ...res[k] })).filter((r) => r.p10 != null);
  }

  /** One node captured alone (siblings hidden), transparent around it. Returns { png, rect } clipped to the slide. */
  async isolate(node, { hideText }) {
    const x = Math.max(0, node.rect.x), y = Math.max(0, node.rect.y);
    const rect = { x, y, w: Math.min(1920, node.rect.x + node.rect.w) - x, h: Math.min(1080, node.rect.y + node.rect.h) - y };
    if (rect.w < 1 || rect.h < 1) return null;
    await this.page.evaluate((id) => document.querySelector(`[data-deck-node="${id}"]`)?.setAttribute('data-deck-iso', ''), node.node);
    try {
      const cls = hideText ? ['deck-isolate', 'deck-iso-notext'] : ['deck-isolate'];
      const buf = await this.withClass(cls, () => this.page.screenshot({ clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h }, omitBackground: true }));
      return { png: buf.toString('base64'), rect };
    } finally {
      await this.page.evaluate((id) => document.querySelector(`[data-deck-node="${id}"]`)?.removeAttribute('data-deck-iso'), node.node);
    }
  }

  async background() {
    return this.withClass(['deck-bgonly'], async () => (await this.page.screenshot({ clip: SLIDE })).toString('base64'));
  }

  async diff(a, b, tol) { return this.page.evaluate(imageDiff, { a, b, tol }); }

  /** Vector PDF through the runtime's print CSS (one slide per page). */
  async pdf(out) {
    await this.page.emulateMedia({ media: 'print' });
    await this.page.pdf({ path: out, preferCSSPageSize: true, printBackground: true });
    await this.page.emulateMedia({ media: 'screen' });
  }

  /** Screenshot arbitrary HTML (contact sheets) in a scratch tab, leaving the deck tab alone. */
  async renderPng(html, width) {
    const p = await this.page.context().newPage();
    try {
      await p.setViewportSize({ width, height: 600 });
      await p.setContent(html, { waitUntil: 'load' });
      return await p.screenshot({ fullPage: true });
    } finally { await p.close(); }
  }
  async close() { await this.browser.close(); }
}
