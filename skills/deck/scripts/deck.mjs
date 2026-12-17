#!/usr/bin/env node
// deck: build-check-export CLI for single-file HTML slide decks.
//   init <out.html> [--title T] [--force]        starter deck with the runtime inlined
//   check <deck.html> [--json]                   render every slide, measure, write <deck>.deck-report.json
//   shots <deck.html> [--out dir]                slide PNGs + sheet.png contact sheet
//   pdf <deck.html> [--out file] [--force]       vector PDF, one slide per page
//   pptx <deck.html> [--out file] [--force] [--no-verify] [--drift 8]   editable PPTX + loss report + render diff
//   verify <deck.html> <deck.pptx> [--drift 8]   render the PPTX in PowerPoint/LibreOffice, diff against the HTML
//   theme <file.pptx|.potx>                      brand colours + fonts as CSS tokens
//   import <file.pptx> [--out dir]               outline.json (titles, text, notes) + media, for conversions
// Exit: 0 ok · 1 errors found / failed · 2 bad input · 3 gate refused (stale or failing check) · 4 setup missing
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDeck } from './lib/browser.mjs';
import { checkDeck, contrastNeed } from './lib/checks.mjs';
import { buildPptx, fallbackReason } from './lib/pptx.mjs';
import { readDeck, readTheme, themeCss } from './lib/ooxml.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ASSETS = join(HERE, '..', 'assets');
const CONVERTER = resolve(HERE, '..', '..', '..', 'scripts', 'convert-pptx-to-pdf.py');
const fail = (code, msg, exit) => { throw Object.assign(new Error(msg), { code, exit }); };
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const stem = (file) => join(dirname(file), basename(file, extname(file)));
const reportPath = (file) => `${stem(file)}.deck-report.json`;
const readReport = (file) => (existsSync(reportPath(file)) ? JSON.parse(readFileSync(reportPath(file), 'utf8')) : null);
const writeReport = (file, r) => writeFileSync(reportPath(file), `${JSON.stringify(r, null, 2)}\n`);
const pad = (n) => String(n).padStart(2, '0');

function deckFile(p) {
  if (!p) fail('BAD_INPUT', 'missing deck path', 2);
  const f = resolve(p);
  if (!existsSync(f)) fail('BAD_INPUT', `no such file: ${f}`, 2);
  return f;
}

// ---- init
function cmdInit(out, { title = 'Untitled deck', force }) {
  if (!out) fail('BAD_INPUT', 'usage: deck init <out.html> [--title T]', 2);
  const f = resolve(out);
  if (existsSync(f) && !force) fail('BAD_INPUT', `${f} exists (pass --force to overwrite)`, 2);
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const html = readFileSync(join(ASSETS, 'starter.html'), 'utf8')
    .replace('/*@deck-runtime-css*/', () => readFileSync(join(ASSETS, 'runtime.css'), 'utf8'))
    .replace('/*@deck-runtime-js*/', () => readFileSync(join(ASSETS, 'runtime.js'), 'utf8'))
    .replaceAll('{{TITLE}}', esc(title));
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, html);
  return { ok: true, file: f };
}

// ---- check
async function cmdCheck(file) {
  const s = await openDeck(file);
  try {
    const meta = await s.page.evaluate(() => ({
      density: document.querySelector('meta[name="deck-density"]')?.content || 'speaker',
      minutes: Number(document.querySelector('meta[name="deck-minutes"]')?.content) || null,
      title: document.title,
    }));
    const snaps = [], contrastIssues = [];
    for (let i = 0; i < s.count; i++) {
      const snap = await s.snapshot(i);
      snaps.push(snap);
      for (const r of await s.contrast(snap)) {
        const run = r.node.paras[0][0], need = contrastNeed(run.size, run.bold);
        if (r.p10 < need) {
          const text = r.node.paras.flat().map((x) => x.text).join('').slice(0, 50);
          contrastIssues.push({ level: 'error', code: 'LOW_CONTRAST', slide: i + 1, id: snap.id, node: r.node.node,
            msg: `"${text}" contrast ${r.p10}:1 on its rendered backdrop (needs ${need}:1); add a solid panel or scrim, or change the colour` });
        }
      }
    }
    const result = checkDeck(snaps, { ...meta, claimsRaw: snaps[0]?.claims ?? null });
    result.issues.push(...contrastIssues, ...netIssues(s.net));
    const errors = result.issues.filter((i) => i.level === 'error').length;
    const report = {
      tool: 'deck', checkedAt: new Date().toISOString(), html: { path: file, sha256: sha(readFileSync(file)) }, title: meta.title,
      density: meta.density, minutes: meta.minutes, slides: s.count, ok: errors === 0, errors,
      warnings: result.issues.filter((i) => i.level === 'warn').length, claims: result.claims,
      fonts: [...new Set(snaps.flatMap((x) => x.fonts))], issues: result.issues,
    };
    writeReport(file, report);
    return report;
  } finally { await s.close(); }
}

function netIssues({ hosts, failed, errors }) {
  const out = [];
  failed.forEach((u) => out.push({ level: 'error', code: 'BROKEN_ASSET', slide: null, msg: `failed to load ${u}` }));
  if (hosts.size) out.push({ level: 'warn', code: 'EXTERNAL', slide: null, msg: `loads from ${[...hosts].join(', ')}: not offline-safe; vendor fonts and images next to the deck` });
  errors.slice(0, 5).forEach((e) => out.push({ level: 'warn', code: 'PAGE_ERROR', slide: null, msg: e.slice(0, 200) }));
  return out;
}

/** Exports require a passing check of the exact bytes being exported (PPTAgent / ppt-master gate idea). */
function gate(file, force) {
  if (force) return 'forced';
  const r = readReport(file);
  if (!r) fail('NO_CHECK', 'no check report: run `deck check` first', 3);
  if (r.html.sha256 !== sha(readFileSync(file))) fail('STALE_CHECK', 'the deck changed since the last `deck check`: run it again', 3);
  if (!r.ok) fail('CHECK_FAILED', `last check found ${r.errors} error(s): fix them, re-run \`deck check\`, or pass --force`, 3);
  return 'passed';
}

// ---- shots
async function cmdShots(file, { out }) {
  const dir = resolve(out || `${stem(file)}.shots`);
  mkdirSync(dir, { recursive: true });
  const s = await openDeck(file);
  try {
    const files = [];
    for (let i = 0; i < s.count; i++) {
      const p = join(dir, `slide-${pad(i + 1)}.png`);
      writeFileSync(p, Buffer.from(await s.shot(i), 'base64'));
      files.push(p);
    }
    const ids = await s.page.evaluate(() => window.deck.slides.map((x) => x.dataset.slideId || ''));
    const sheet = join(dir, 'sheet.png');
    writeFileSync(sheet, await s.renderPng(sheetHtml(files, ids), 1960));
    return { ok: true, dir, slides: files, sheet };
  } finally { await s.close(); }
}

function sheetHtml(files, ids) {
  const cells = files.map((f, i) => `<figure><img src="data:image/png;base64,${readFileSync(f).toString('base64')}"><figcaption>${i + 1} · ${ids[i] || ''}</figcaption></figure>`).join('');
  return `<style>body{margin:0;padding:20px;background:#222;font:16px system-ui;color:#ddd;display:grid;grid-template-columns:repeat(4,470px);gap:20px}
figure{margin:0}img{width:470px;height:264px;display:block;outline:1px solid #444}figcaption{padding-top:6px}</style>${cells}`;
}

// ---- pdf
async function cmdPdf(file, { out, force }) {
  const gated = gate(file, force);
  const dest = resolve(out || `${stem(file)}.pdf`);
  const s = await openDeck(file);
  try { await s.pdf(dest); } finally { await s.close(); }
  const pages = pdfPages(dest);
  const r = readReport(file);
  if (pages != null && r && pages !== r.slides) fail('PDF_PAGES', `PDF has ${pages} pages for ${r.slides} slides`, 1);
  return { ok: true, pdf: dest, pages, gate: gated };
}

function pdfPages(pdf) {
  try { return Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [pdf], { encoding: 'utf8' }))?.[1]) || null; } catch { return null; }
}

// ---- pptx
async function cmdPptx(file, { out, force, verify, drift }) {
  const gated = gate(file, force);
  const dest = resolve(out || `${stem(file)}.pptx`);
  const s = await openDeck(file);
  let built;
  try {
    const slides = [];
    for (let i = 0; i < s.count; i++) slides.push(await captureSlide(s, i));
    built = await buildPptx(slides, { out: dest, title: await s.page.title() });
  } finally { await s.close(); }
  const result = { ok: true, pptx: dest, gate: gated, ...built };
  if (verify) result.verify = await cmdVerify(file, dest, { drift });
  const r = readReport(file);
  if (r) writeReport(file, { ...r, pptx: { path: dest, sha256: sha(readFileSync(dest)), builtAt: new Date().toISOString(), gate: gated, loss: built.loss, fonts: built.fonts, verify: result.verify || null } });
  if (result.verify && !result.verify.ok) result.ok = false;
  return result;
}

async function captureSlide(s, i) {
  const snap = await s.snapshot(i);
  const forced = await s.page.evaluate((k) => window.deck.slides[k].dataset.pptx === 'image', i);
  const fallback = fallbackReason(snap, forced);
  if (fallback) return { snap, fallback, full: await s.shot(i), pics: {}, bg: null };
  const pics = {};
  for (const n of snap.nodes.filter((x) => x.kind === 'raster' || x.kind === 'image')) {
    const cap = await s.isolate(n, { hideText: n.kind === 'raster' && n.backdropOnly });
    if (cap) { pics[n.node] = cap.png; n.rect = cap.rect; }
  }
  return { snap, fallback: null, full: null, pics, bg: snap.bg.image ? await s.background() : null };
}

// ---- verify: the exported file itself is rendered and compared, not trusted.
async function cmdVerify(file, pptx, { drift = 8 }) {
  const dir = resolve(`${stem(file)}.verify`);
  mkdirSync(dir, { recursive: true });
  const pdf = join(dir, 'pptx-render.pdf');
  renderPptx(resolve(pptx), pdf);
  try { execFileSync('pdftoppm', ['-png', '-scale-to-x', '1920', '-scale-to-y', '1080', pdf, join(dir, 'pptx')], { stdio: 'ignore' }); }
  catch { fail('NEED_SETUP', 'pdftoppm (Poppler) not found: install Poppler to verify PPTX renders', 4); }
  const renders = readdirSync(dir).filter((f) => /^pptx-\d+\.png$/.test(f)).sort((a, b) => parseInt(a.slice(5)) - parseInt(b.slice(5)));
  const s = await openDeck(file);
  try {
    if (renders.length !== s.count) return { ok: false, dir, error: `PPTX rendered ${renders.length} slides, deck has ${s.count}` };
    const slides = [];
    for (let i = 0; i < s.count; i++) {
      const d = await s.diff(await s.shot(i), readFileSync(join(dir, renders[i])).toString('base64'), 48);
      const diffPng = join(dir, `slide-${pad(i + 1)}-diff.png`);
      writeFileSync(diffPng, Buffer.from(d.png, 'base64'));
      slides.push({ slide: i + 1, changed: d.changed, render: join(dir, renders[i]), diff: diffPng, flag: d.changed > drift });
    }
    return { ok: !slides.some((x) => x.flag), dir, drift, engine: renderPptx.engine, slides };
  } finally { await s.close(); }
}

function renderPptx(pptx, pdf) {
  try {
    execFileSync('uv', ['run', CONVERTER, pptx, '--output', pdf], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 240000 });
    renderPptx.engine = 'convert-pptx-to-pdf (PowerPoint, else LibreOffice)';
  } catch (e) {
    if (!existsSync(CONVERTER)) fail('NEED_SETUP', `PPTX renderer missing: ${CONVERTER}`, 4);
    fail('RENDER_FAILED', `PPTX render failed: ${String(e.stderr || e.message).slice(0, 300)}`, 1);
  }
}

// ---- theme / import
async function cmdTheme(file) {
  const theme = await readTheme(readFileSync(deckFile(file)));
  return { ok: true, ...theme, css: themeCss(theme) };
}

async function cmdImport(file, { out }) {
  const src = deckFile(file);
  const dir = resolve(out || `${stem(src)}.import`);
  mkdirSync(join(dir, 'media'), { recursive: true });
  const { slides, zip } = await readDeck(readFileSync(src));
  for (const s of slides) {
    s.media = await Promise.all(s.media.map(async (m) => {
      const dest = join(dir, 'media', basename(m));
      if (zip.file(m)) writeFileSync(dest, await zip.file(m).async('nodebuffer'));
      return dest;
    }));
  }
  writeFileSync(join(dir, 'outline.json'), `${JSON.stringify({ source: src, slides }, null, 2)}\n`);
  return { ok: true, dir, outline: join(dir, 'outline.json'), slides: slides.length };
}

// ---- output
function printIssues(r) {
  const by = new Map();
  for (const i of r.issues) { const k = i.slide ?? 'deck'; by.set(k, [...(by.get(k) || []), i]); }
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.slides} slides · ${r.errors} errors · ${r.warnings} warnings · ${r.claims} claims · report ${reportPath(r.html.path)}`);
  for (const [k, list] of by) {
    console.log(k === 'deck' ? '\n[deck]' : `\n[slide ${k}${list[0].id ? ` · ${list[0].id}` : ''}]`);
    for (const i of list) console.log(`  ${i.level.toUpperCase().padEnd(5)} ${i.code}: ${i.msg}${i.hint ? `\n        fix: ${i.hint}` : ''}`);
  }
}

const COMMANDS = {
  init: (a, o) => cmdInit(a[0], o),
  check: (a) => cmdCheck(deckFile(a[0])),
  shots: (a, o) => cmdShots(deckFile(a[0]), o),
  pdf: (a, o) => cmdPdf(deckFile(a[0]), o),
  pptx: (a, o) => cmdPptx(deckFile(a[0]), { ...o, verify: !o['no-verify'], drift: Number(o.drift) || 8 }),
  verify: (a, o) => cmdVerify(deckFile(a[0]), deckFile(a[1]), { drift: Number(o.drift) || 8 }),
  theme: (a) => cmdTheme(a[0]),
  import: (a, o) => cmdImport(a[0], o),
};

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { out: { type: 'string' }, title: { type: 'string' }, drift: { type: 'string' }, json: { type: 'boolean' }, force: { type: 'boolean' }, 'no-verify': { type: 'boolean' } },
  });
  const [cmd, ...args] = positionals;
  if (!COMMANDS[cmd]) fail('BAD_INPUT', `usage: deck <${Object.keys(COMMANDS).join('|')}> ...`, 2);
  const result = await COMMANDS[cmd](args, values);
  if (cmd === 'check' && !values.json) printIssues(result);
  else if (cmd === 'theme' && !values.json) console.log(result.css);
  else console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
}

main().catch((e) => {
  console.error(JSON.stringify({ ok: false, error: { code: e.code || 'FAILED', message: e.message } }, null, 2));
  process.exitCode = e.exit || (e.code === 'NEED_SETUP' ? 4 : 1);
});
