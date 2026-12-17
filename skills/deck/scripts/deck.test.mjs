// node --test deck.test.mjs
// Unit tests for the pure layers, then end-to-end runs of the CLI on copies of
// the fixtures (skipped when Playwright is not installed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { statTokens, parseClaims, checkDeck, checkSlide, escape, overlap, fixHint, contrast, contrastNeed } from './lib/checks.mjs';
import { hex, mixOver, textBox, textRuns, parseShadow, fallbackReason } from './lib/pptx.mjs';
import { parseTheme, themeCss, unxml, paragraphs } from './lib/ooxml.mjs';
import { loadPlaywright } from './lib/browser.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const rect = (x, y, w, h) => ({ x, y, w, h });
const run = (text, size = 36) => ({ text, size, bold: false, color: [0, 0, 0, 1], font: 'Segoe UI' });
const textNode = (text, content, extra = {}) => ({
  kind: 'text', node: '0-1', rect: content, content, lines: 1, paras: [[run(text)]], align: 'left', lineHeight: 48,
  container: rect(0, 0, 1920, 1080), words: text.split(/\s+/).length, role: 'body', bleed: false, ...extra,
});
const snap = (index, nodes, extra = {}) => ({ index, id: `s${index}`, layout: null, notes: 'notes', w: 1920, h: 1080, nodes, text: nodes.map((n) => n.paras?.[0]?.[0]?.text || '').join('\n'), ...extra });

test('statTokens finds figures that need a source, not plain counts or years', () => {
  assert.deepEqual(statTokens('Growth 73% to $1.2M, 3x faster, 12,000 users, ratio 1.5'), ['73%', '$1.2M', '3x', '12,000', '1.5']);
  assert.deepEqual(statTokens('In 2026 we ran 3 steps across 4 teams'), []);
});

test('parseClaims reports bad JSON and non-arrays', () => {
  assert.equal(parseClaims('[{"claim":"5%","source":"a"}]').claims.length, 1);
  assert.match(parseClaims('{').error, /not valid JSON/);
  assert.match(parseClaims('{}').error, /JSON array/);
  assert.deepEqual(parseClaims(null), { claims: [], error: null });
});

test('geometry: escape and overlap honour the 2px tolerance', () => {
  assert.equal(escape(rect(10, 10, 100, 100), rect(0, 0, 200, 200)), 0);
  assert.equal(escape(rect(10, 150, 100, 100), rect(0, 0, 200, 200)), 50);
  assert.equal(overlap(rect(0, 0, 100, 100), rect(99, 0, 100, 100)), null);
  assert.deepEqual(overlap(rect(0, 0, 100, 100), rect(90, 90, 100, 100)), { w: 10, h: 10 });
});

test('fixHint ladder: nudge, tighten, restructure', () => {
  assert.match(fixHint(12), /^nudge/);
  assert.match(fixHint(80), /^tighten/);
  assert.match(fixHint(300), /^restructure/);
});

test('contrast maths matches WCAG anchors', () => {
  assert.equal(Math.round(contrast([0, 0, 0], [255, 255, 255])), 21);
  assert.equal(contrastNeed(36, false), 4.5);
  assert.equal(contrastNeed(72, false), 3);
});

test('checkSlide flags escape, overlap, small type, placeholders and density', () => {
  const card = { kind: 'box', node: '0-9', rect: rect(100, 100, 400, 100) };
  const nodes = [
    textNode('Too long for its card', rect(110, 110, 300, 160), { container: card.rect }),
    textNode('Heading one', rect(600, 100, 300, 60)), textNode('Heading two', rect(650, 120, 300, 60)),
    { ...textNode('tiny', rect(600, 600, 100, 20)), paras: [[run('tiny', 14)]] },
    textNode('Lorem ipsum here', rect(600, 800, 400, 50)),
  ];
  const codes = checkSlide(snap(0, nodes)).issues.map((i) => i.code);
  for (const c of ['TEXT_ESCAPES_BOX', 'TEXT_OVERLAP', 'FONT_TOO_SMALL', 'PLACEHOLDER']) assert.ok(codes.includes(c), c);
  const words = textNode(Array(100).fill('word').join(' '), rect(200, 200, 1400, 600));
  assert.ok(checkSlide(snap(0, [words])).issues.some((i) => i.code === 'TOO_DENSE'));
  assert.ok(!checkSlide(snap(0, [words]), { density: 'reading' }).issues.some((i) => i.code === 'TOO_DENSE'));
});

test('checkDeck: claims ledger, ids, layout rhythm and talk time', () => {
  const s = [0, 1, 2].map((i) => snap(i, [textNode(i ? 'Plain words' : 'Up 40% and 7%', rect(200, 200, 600, 60))], { layout: 'list' }));
  s[2].id = 's1';
  const r = checkDeck(s, { claimsRaw: '[{"claim":"40%","source":"Q3 report p.2"},{"claim":"9x","source":""}]', minutes: 30 });
  const codes = r.issues.map((i) => `${i.code}:${i.slide ?? ''}`);
  assert.ok(codes.includes('UNSOURCED_FIGURE:1'), 'unsourced 7%');
  assert.ok(!r.issues.some((i) => i.msg.includes('"40%"')), '40% is sourced');
  for (const c of ['CLAIM_NO_SOURCE:', 'DUPLICATE_ID:3', 'LAYOUT_REPEAT:3', 'UNDER_TIME:']) assert.ok(codes.includes(c), c);
  assert.equal(r.ok, false);
});

test('pptx helpers: colour, headroom, runs, shadow, fallback', () => {
  assert.equal(hex([255, 128, 0, 1]), 'FF8000');
  assert.deepEqual(mixOver([255, 255, 255, 0.5], [0, 0, 0, 1]), [128, 128, 128, 1]);
  const n = textNode('Hi', rect(100, 100, 1000, 50), { align: 'center' });
  const b = textBox({ ...n, rect: rect(100, 100, 1000, 50) });
  assert.equal(b.w, 1020); assert.equal(b.x, 90);
  const multi = { ...n, list: 'ol', listStart: 3, paras: [[run('a')], [run('b')]] };
  const { runs, indentPx } = textRuns(multi);
  assert.equal(runs[0].options.breakLine, true); assert.equal(runs[1].options.breakLine, undefined);
  assert.deepEqual(runs[0].options.bullet, { type: 'number', startAt: 3, indent: indentPx / 2 });
  assert.deepEqual(parseShadow('rgba(0, 0, 0, 0.25) 0px 10px 30px 0px'), { type: 'outer', color: '000000', opacity: 0.25, blur: 15, offset: 5, angle: 90 });
  assert.equal(parseShadow('none'), null);
  const raster = { kind: 'raster', rect: rect(0, 0, 1920, 800) };
  assert.match(fallbackReason(snap(0, [raster, n]), false), /raster/);
  assert.equal(fallbackReason(snap(0, [n]), false), null);
  assert.equal(fallbackReason(snap(0, [n]), true), 'data-pptx="image"');
});

test('ooxml: theme tokens, entities, paragraphs', () => {
  const xml = `<a:theme name="Brand"><a:clrScheme><a:dk1><a:sysClr val="windowText" lastClr="111111"/></a:dk1><a:lt1><a:srgbClr val="FAFAFA"/></a:lt1><a:accent1><a:srgbClr val="C2410C"/></a:accent1></a:clrScheme><a:majorFont><a:latin typeface="Georgia"/></a:majorFont><a:minorFont><a:latin typeface="Segoe UI"/></a:minorFont></a:theme>`;
  const t = parseTheme(xml);
  assert.deepEqual(t.colors, { dk1: '#111111', lt1: '#fafafa', accent1: '#c2410c' });
  assert.equal(t.fonts.major, 'Georgia');
  assert.match(themeCss(t), /--chart-1: var\(--accent-1\);/);
  assert.equal(unxml('a &amp; b &#8217; &lt;c&gt;'), 'a & b ’ <c>');
  assert.deepEqual(paragraphs('<a:p><a:r><a:t>One </a:t></a:r><a:r><a:t>line</a:t></a:r></a:p><a:p></a:p>'), ['One line']);
});

// ---- end to end
let hasBrowser = true;
try { loadPlaywright(); } catch { hasBrowser = false; }
const work = mkdtempSync(join(tmpdir(), 'deck-test-'));
cpSync(join(HERE, '..', 'fixtures'), join(work, 'fixtures'), { recursive: true });
cpSync(join(HERE, '..', 'assets'), join(work, 'assets'), { recursive: true });
const cli = (...args) => {
  const r = spawnSync(process.execPath, [join(HERE, 'deck.mjs'), ...args], { encoding: 'utf8', timeout: 300000 });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test('e2e: bad.html raises every expected code on its slide', { skip: !hasBrowser }, () => {
  const file = join(work, 'fixtures', 'bad.html');
  const r = cli('check', file, '--json');
  assert.equal(r.code, 1, r.err);
  const report = JSON.parse(r.out);
  const html = readFileSync(file, 'utf8');
  const expects = [...html.matchAll(/data-slide-id="[^"]*"[^>]*data-expect="([^"]+)"/g)].map((m) => m[1].split(' '));
  expects.forEach((codes, i) => {
    for (const code of codes) assert.ok(report.issues.some((x) => x.code === code && x.slide === i + 1), `slide ${i + 1} ${code}`);
  });
});

test('e2e: runtime keys, deep link, and presenter window stay in sync', { skip: !hasBrowser }, async () => {
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    await page.goto(`${pathToFileURL(join(work, 'fixtures', 'demo.html')).href}#3`);
    assert.equal(await page.evaluate(() => window.deck.index), 2, 'deep link #3');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => location.hash), '#4');
    const scale = await page.evaluate(() => document.querySelector('.deck').style.transform);
    assert.match(scale, /scale\(0\.66/, 'stage letterboxed to 1280x720');
    const [presenter] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('p')]);
    await presenter.waitForSelector('.deck-presenter .p-notes');
    assert.match(await presenter.textContent('.p-notes'), /icons and templates/);
    await presenter.keyboard.press('ArrowRight');
    await page.waitForFunction(() => window.deck.index === 4);
    assert.match(await presenter.textContent('.p-next'), /Popularity is not a verdict/);
  } finally { await browser.close(); }
});

test('e2e: builds start only on the open slide and replay on every visit', { skip: !hasBrowser }, async () => {
  const file = join(work, 'fixtures', 'builds.html');
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    await page.goto(pathToFileURL(file).href);
    // CSSAnimation only: the slide fade is a CSSTransition and belongs to the runtime.
    const builds = () => page.evaluate(() => document.getAnimations().filter((a) => a instanceof CSSAnimation)
      .map((a) => ({ slide: window.deck.slides.indexOf(a.effect.target.closest('.slide')), state: a.playState })));
    assert.deepEqual([...new Set((await builds()).map((b) => b.slide))], [0], 'at load only the open slide animates');
    await page.keyboard.press('ArrowRight');
    const first = await builds();
    assert.equal(first.length, 3, 'the three list builds start when their slide opens');
    assert.ok(first.every((b) => b.slide === 1 && b.state === 'running'));
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.s-list li:nth-child(3)')).opacity), '0', 'a delayed build holds its from-state');
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a instanceof CSSAnimation).map((a) => a.finished)));
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    const again = await builds();
    assert.ok(again.length === 3 && again.every((b) => b.slide === 1 && b.state === 'running'), 'builds replay on a second visit');
  } finally { await browser.close(); }
  const check = cli('check', file);
  assert.equal(check.code, 0, `check measures the finished look: ${check.out}${check.err}`);
});

test('e2e: demo passes, exports gated PDF and PPTX, and the PPTX reads back', { skip: !hasBrowser }, () => {
  const file = join(work, 'fixtures', 'demo.html');
  assert.equal(cli('pptx', file, '--no-verify').code, 3, 'export refused before a check');
  const check = cli('check', file);
  assert.equal(check.code, 0, check.out + check.err);
  const pdf = JSON.parse(cli('pdf', file).out);
  assert.ok(existsSync(pdf.pdf));
  if (pdf.pages != null) assert.equal(pdf.pages, 8);
  const built = JSON.parse(cli('pptx', file, '--no-verify').out);
  assert.equal(built.gate, 'passed');
  assert.deepEqual(built.fallbackSlides, []);
  assert.ok(built.loss.some((l) => l.slide === 5 && l.kind === 'raster'));
  const imported = JSON.parse(cli('import', built.pptx).out);
  const outline = JSON.parse(readFileSync(imported.outline, 'utf8'));
  assert.equal(outline.slides.length, 8);
  assert.ok(outline.slides[0].paragraphs.some((p) => p.includes('One HTML file')));
  assert.match(outline.slides[0].notes, /Open with the promise/);
  assert.equal(cli('theme', built.pptx).code, 0);
});
