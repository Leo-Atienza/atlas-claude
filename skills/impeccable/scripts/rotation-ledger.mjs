#!/usr/bin/env node
/**
 * rotation-ledger.mjs — the build stamp, read back and enforced.
 *
 * layout-archetypes.md has said "never use the same archetype twice in a row
 * across projects — track it the same way you vary fonts" since v8.7. Nothing
 * tracked either. The cook-log records the failure this closes (2026-08-20):
 * three synthesis concepts all inherited hero → sections → rows → CTA-band,
 * and "226 tests passed with zero edits" was read as a quality receipt when it
 * was a structure-didn't-change receipt. Memory has to live next to the code,
 * machine-readable, and be checked BEFORE the next pick.
 *
 * Three verbs, zero deps (reference/build-ledger.md is the spec):
 *
 *   record <css-file> [--dir <project-root>] [--project <name>] [--brief "…"]
 *       Parse the `/* impeccable · archetype: … *\/` stamp at the top of the
 *       primary stylesheet, append the entry to <dir>/.impeccable/log.json
 *       (newest first, 20 kept) AND to the cross-project ledger
 *       ~/.claude/cache/impeccable-rotation.json (200 kept). Exit 1 when the
 *       stamp is missing (= AR-71 stamp-missing), a dial is outside 1–3, or a
 *       critique axis is below 3 (= the D3 revision gate). The entry is still
 *       written on a gate failure — the ledger is memory, not a reward.
 *
 *   check --archetype <a> --palette-family <p> --display <font> --register <brand|product>
 *         [--genre <g>] [--dir <project-root>] [--project <name>] [--managed]
 *       Run BEFORE choosing. Greenfield: the pick must differ from this
 *       project's previous build on at least TWO of archetype · palette
 *       family · display font · register (exit 1 otherwise), and warns when
 *       the archetype or display font is converging across the last five
 *       builds in the cross-project ledger — portfolio-level sameness is
 *       invisible to any per-build check. Managed (`--managed`, or a
 *       design.md / DESIGN.md / tokens.css at the project root): the rule
 *       INVERTS — palette family and display font must MATCH the previous
 *       build (pages share the system); only the archetype may move.
 *
 *   last [--n 5] [--dir <project-root>]
 *       Print the last N entries for this project and across projects — the
 *       "Last 5 builds: …" accountability line before a pick.
 *
 * Exit 0 = pass · 1 = a gate failed · 2 = usage / parse error.
 */
'use strict';

import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { homedir } from 'node:os';

const ARGS = process.argv.slice(2);
const VERB = ARGS[0];
const flag = (name, def = null) => {
  const i = ARGS.indexOf(name);
  return i !== -1 && ARGS[i + 1] !== undefined && !ARGS[i + 1].startsWith('--') ? ARGS[i + 1] : def;
};
const has = (name) => ARGS.includes(name);
const die = (msg) => { console.error(`rotation-ledger: ${msg}`); process.exit(2); };

const PROJECT_LOG_KEEP = 20;
const GLOBAL_LOG_KEEP = 200;
const DIR = resolve(flag('--dir', process.cwd()));
const PROJECT = flag('--project', basename(DIR));
const GLOBAL_LEDGER = process.env.IMPECCABLE_LEDGER
  ? resolve(process.env.IMPECCABLE_LEDGER)
  : join(homedir(), '.claude', 'cache', 'impeccable-rotation.json');
const PROJECT_LEDGER = join(DIR, '.impeccable', 'log.json');

const usage = () => {
  console.log([
    'rotation-ledger — record the build stamp, then enforce the rotation before the next pick.',
    '',
    '  node rotation-ledger.mjs record <css-file> [--dir <root>] [--project <name>] [--brief "…"]',
    '  node rotation-ledger.mjs check --archetype <a> --palette-family <p> --display <font> --register <brand|product>',
    '                                 [--genre <g>] [--dir <root>] [--project <name>] [--managed]',
    '  node rotation-ledger.mjs last [--n 5] [--dir <root>]',
    '',
    'Spec: skills/impeccable/reference/build-ledger.md. Exit 0 pass · 1 gate failed · 2 usage error.',
  ].join('\n'));
};

if (!VERB || has('--help') || has('-h')) { usage(); process.exit(VERB ? 0 : 2); }

// ------------------------------------------------------------------ ledgers

function readLedger(path) {
  if (!existsSync(path)) return [];
  let data;
  try { data = JSON.parse(readFileSync(path, 'utf8')); } catch (e) { die(`bad JSON in ${path}: ${e.message}`); }
  if (!Array.isArray(data)) die(`${path} is not a JSON array`);
  return data;
}

function writeLedger(path, entries, keep) {
  mkdirSync(resolve(path, '..'), { recursive: true });
  writeFileSync(path, JSON.stringify(entries.slice(0, keep), null, 2) + '\n');
}

// ------------------------------------------------------------------- stamp

// The stamp is the first comment block that opens with `impeccable`. Pairs
// are `key: value` separated by a middle dot (·), a pipe, or a line break —
// tolerant on purpose: a stamp written by hand with `|` still parses.
const STAMP_KEYS = ['archetype', 'component', 'genre', 'register', 'palette-family', 'fonts', 'parts', 'dials', 'critique', 'gates', 'states', 'brief'];
// single-valued keys stop at the first separator; list keys (states, gates,
// parts, dials, critique) run to the end of the line or the next `key:`
const SINGLE = new Set(['archetype', 'component', 'genre', 'register', 'palette-family', 'fonts', 'brief']);

function parseStamp(css) {
  const block = css.match(/\/\*\s*impeccable\b[\s\S]*?\*\//);
  if (!block) return null;
  const text = block[0].replace(/^\/\*|\*\/$/g, '').replace(/^\s*\*/gm, ' ');
  const out = {};
  // Locate every `key:` first, then slice each value up to the next key or the
  // end of its line — a whole-line match would swallow the sibling keys on it.
  const keyRe = new RegExp(`\\b(${STAMP_KEYS.join('|')})\\s*:`, 'g');
  const starts = [];
  let m;
  while ((m = keyRe.exec(text))) starts.push({ key: m[1], at: m.index, from: m.index + m[0].length });
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    let end = text.indexOf('\n', s.from);
    if (end === -1) end = text.length;
    if (i + 1 < starts.length && starts[i + 1].at < end) end = starts[i + 1].at;
    let value = text.slice(s.from, end).replace(/\s*[·|]\s*$/, '').trim();
    if (SINGLE.has(s.key)) value = value.split(/\s*[·|]\s*/)[0].trim();
    out[s.key] = value;
  }
  return out;
}

const dialsOf = (s) => {
  if (!s) return null;
  const m = s.match(/E\s*(\d)\s*R\s*(\d)\s*M\s*(\d)/i);
  return m ? { E: +m[1], R: +m[2], M: +m[3] } : null;
};
const critiqueOf = (s) => {
  if (!s) return null;
  const out = {};
  for (const [, k, v] of s.matchAll(/\b([PHESRV])\s*(\d)/g)) out[k] = +v;
  return Object.keys(out).length ? out : null;
};
const fontsOf = (s) => {
  if (!s) return { display: null, body: null };
  const [display, body] = s.split(/\s\+\s|,/).map((x) => x.trim());
  return { display: display || null, body: body || null };
};
const gatesOf = (s) => {
  if (!s) return {};
  const out = {};
  for (const part of s.split(/\s{2,}|\s·\s|,/)) {
    const m = part.trim().match(/^([a-z0-9-]+)\s+(pass|fail|n\/a|skip|warn)/i);
    if (m) out[m[1].toLowerCase()] = m[2].toLowerCase();
  }
  return out;
};

function entryFromStamp(stamp, file) {
  const fonts = fontsOf(stamp.fonts);
  return {
    ts: new Date().toISOString(),
    project: PROJECT,
    scope: stamp.component ? 'component' : 'page',
    archetype: stamp.archetype || null,
    component: stamp.component || null,
    genre: stamp.genre || null,
    register: stamp.register || null,
    paletteFamily: stamp['palette-family'] || null,
    displayFont: fonts.display,
    bodyFont: fonts.body,
    parts: stamp.parts ? stamp.parts.split(/\s*[·|,]\s*|\s+/).map((s) => s.trim()).filter(Boolean) : null,
    dials: dialsOf(stamp.dials),
    critique: critiqueOf(stamp.critique),
    gates: gatesOf(stamp.gates),
    states: stamp.states ? stamp.states.split(/\s*(?:·|,|\|)\s*/).map((s) => s.trim().toLowerCase()).filter(Boolean) : null,
    brief: flag('--brief', stamp.brief || null),
    file: file.split('\\').join('/'),
  };
}

// Gates the stamp itself must clear. Every failure is reported; none is fatal
// to the write — the ledger must remember weak builds too.
function stampGates(entry) {
  const fails = [];
  if (entry.scope === 'page') {
    for (const k of ['archetype', 'genre', 'register', 'paletteFamily', 'displayFont'])
      if (!entry[k]) fails.push(`stamp is missing ${k} (page builds need archetype · genre · register · palette-family · fonts)`);
    if (!entry.dials) fails.push('stamp has no `dials: E<n> R<n> M<n>` — declare the three liveliness dials (build-ledger.md § dials)');
    else for (const [k, v] of Object.entries(entry.dials))
      if (v < 1 || v > 3) fails.push(`dial ${k}=${v} is outside 1–3 (three levels are checkable; ten are not)`);
  } else {
    // component builds carry `states:` instead of an archetype — all eight, by name
    const EIGHT = ['default', 'hover', 'focus-visible', 'active', 'disabled', 'loading', 'error', 'success'];
    const missing = EIGHT.filter((s) => !(entry.states || []).includes(s));
    if (missing.length) fails.push(`component stamp lists ${8 - missing.length}/8 states — missing ${missing.join(', ')} (component-scope.md § the 8-state contract)`);
  }
  if (!entry.critique) fails.push('stamp has no `critique: P H E S R V` scores — run the six-axis pre-emit critique (build-ledger.md § critique)');
  else {
    const need = entry.scope === 'page' ? ['P', 'H', 'E', 'S', 'R', 'V'] : ['P', 'H', 'E', 'S', 'R'];
    for (const k of need) {
      const v = entry.critique[k];
      if (v === undefined) fails.push(`critique axis ${k} not scored`);
      else if (v < 1 || v > 5) fails.push(`critique axis ${k}=${v} is outside 1–5`);
      else if (v < 3) fails.push(`critique axis ${k}=${v} < 3 — a known weakness forces a revision pass before the detector sweep`);
    }
  }
  return fails;
}

// -------------------------------------------------------------------- verbs

function record() {
  const file = ARGS[1];
  if (!file || file.startsWith('--')) die('record needs the primary stylesheet: record <css-file>');
  const path = resolve(file);
  if (!existsSync(path) || statSync(path).isDirectory()) die(`not a file: ${path}`);
  const css = readFileSync(path, 'utf8');
  const stamp = parseStamp(css);
  if (!stamp) {
    console.error(`FAIL  AR-71 stamp-missing — no \`/* impeccable · archetype: … */\` comment in ${file}. A build without a stamp cannot ship (build-ledger.md § stamp).`);
    process.exit(1);
  }
  const entry = entryFromStamp(stamp, file);
  const fails = stampGates(entry);

  const project = readLedger(PROJECT_LEDGER);
  project.unshift(entry);
  writeLedger(PROJECT_LEDGER, project, PROJECT_LOG_KEEP);
  const global = readLedger(GLOBAL_LEDGER);
  global.unshift(entry);
  writeLedger(GLOBAL_LEDGER, global, GLOBAL_LOG_KEEP);

  console.log(`recorded ${entry.scope} build for "${entry.project}" → ${PROJECT_LEDGER} (+ cross-project ledger)`);
  if (entry.scope === 'page') console.log(`  archetype ${entry.archetype}  genre ${entry.genre}  register ${entry.register}  palette ${entry.paletteFamily}  display ${entry.displayFont}${entry.parts ? `  parts ${entry.parts.join(' ')}` : ''}`);
  else console.log(`  component ${entry.component}  genre ${entry.genre}  states ${(entry.states || []).length}/8`);
  if (entry.dials) console.log(`  dials E${entry.dials.E} R${entry.dials.R} M${entry.dials.M}`);
  if (entry.critique) console.log(`  critique ${Object.entries(entry.critique).map(([k, v]) => k + v).join(' ')}`);
  if (fails.length) {
    console.error(`\n${fails.length} gate(s) failed on the stamp itself:`);
    for (const f of fails) console.error(`  FAIL  ${f}`);
    process.exit(1);
  }
  console.log('\nstamp gates pass.');
}

const norm = (s) => (s ? String(s).trim().toLowerCase() : '');

function check() {
  const pick = {
    archetype: flag('--archetype'),
    paletteFamily: flag('--palette-family'),
    displayFont: flag('--display'),
    register: flag('--register'),
    genre: flag('--genre'),
  };
  for (const k of ['archetype', 'paletteFamily', 'displayFont', 'register'])
    if (!pick[k]) die(`check needs --archetype, --palette-family, --display and --register (missing ${k})`);
  if (!['brand', 'product'].includes(norm(pick.register))) die('--register must be brand or product');

  const managed = has('--managed') || ['design.md', 'DESIGN.md', 'tokens.css'].some((f) => existsSync(join(DIR, f)));
  const project = readLedger(PROJECT_LEDGER).filter((e) => e.scope !== 'component');
  const prev = project[0] || null;
  const global = readLedger(GLOBAL_LEDGER).filter((e) => e.scope !== 'component');

  let failed = 0;
  console.log(`rotation check — project "${PROJECT}" (${managed ? 'MANAGED: design contract present, pages must share the system' : 'greenfield: rotation applies'})`);

  if (!prev) {
    console.log('  first recorded build for this project — no per-project constraint.');
  } else if (managed) {
    const same = (a, b) => norm(a) === norm(b);
    const checks = [
      ['palette family', prev.paletteFamily, pick.paletteFamily],
      ['display font', prev.displayFont, pick.displayFont],
    ];
    for (const [label, was, now] of checks) {
      const ok = same(was, now);
      if (!ok) failed++;
      console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label} must match the system: was "${was}", pick "${now}"${ok ? '' : ' — on a managed project consistency IS the rule; amend design.md deliberately or keep the token'}`);
    }
    console.log(`  note  archetype may move on managed projects: was "${prev.archetype}", pick "${pick.archetype}"`);
  } else {
    const axes = [
      ['archetype', prev.archetype, pick.archetype],
      ['palette family', prev.paletteFamily, pick.paletteFamily],
      ['display font', prev.displayFont, pick.displayFont],
      ['register', prev.register, pick.register],
    ];
    let differ = 0;
    for (const [label, was, now] of axes) {
      const d = norm(was) !== norm(now);
      if (d) differ++;
      console.log(`  ${d ? 'DIFF' : 'same'}  ${label}: "${was}" → "${now}"`);
    }
    const ok = differ >= 2;
    if (!ok) failed++;
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${differ}/4 axes differ from the previous build (need ≥ 2 — a colour swap is not variety)`);
  }

  // Component-archetype parts (nav / footer / hero ids from component-archetypes.md):
  // the chrome fingerprint a viewer sees on every page. Advisory — a repeated
  // nav id is the single most-violated rule in practice, so it is named out loud.
  const parts = flag('--parts');
  if (parts && prev && prev.parts && prev.parts.length) {
    const now = parts.split(/[\s,·|]+/).filter(Boolean).map((p) => p.toUpperCase());
    const was = prev.parts.map((p) => p.toUpperCase());
    const repeated = now.filter((p) => /^(N|FT|H)\d/i.test(p) && was.includes(p));
    if (repeated.length) console.log(`  WARN  chrome parts repeated from the previous build: ${repeated.join(', ')} — rotate nav/footer/hero deliberately (component-archetypes.md § routing)`);
    else console.log(`  ok    nav/footer/hero parts differ from the previous build (was ${was.join(' ')}, pick ${now.join(' ')})`);
  }

  // Cross-project convergence: the half of the mandate no per-build check can see.
  const recent = global.filter((e) => norm(e.project) !== norm(PROJECT)).slice(0, 5);
  if (recent.length) {
    const archHits = recent.filter((e) => norm(e.archetype) === norm(pick.archetype)).length;
    const fontHits = recent.filter((e) => norm(e.displayFont) === norm(pick.displayFont)).length;
    const palHits = recent.filter((e) => norm(e.paletteFamily) === norm(pick.paletteFamily)).length;
    const line = (n, what) => `  ${n >= 2 ? 'WARN' : 'ok  '}  ${what} appears in ${n} of the last ${recent.length} builds across other projects${n >= 2 ? ' — portfolio convergence; pick something structurally distant' : ''}`;
    console.log(line(archHits, `archetype "${pick.archetype}"`));
    console.log(line(fontHits, `display font "${pick.displayFont}"`));
    console.log(line(palHits, `palette family "${pick.paletteFamily}"`));
    if (!managed && archHits >= 3) { failed++; console.log('  FAIL  the same archetype in 3+ of the last 5 cross-project builds is the convergence this ledger exists to stop'); }
  } else {
    console.log('  no other projects in the cross-project ledger yet.');
  }

  if (failed) { console.error(`\n${failed} rotation check(s) failed — re-pick before building.`); process.exit(1); }
  console.log('\nrotation check passes.');
}

function last() {
  const n = Math.max(1, parseInt(flag('--n', '5'), 10) || 5);
  const fmt = (e) => `${(e.ts || '').slice(0, 10)}  ${(e.project || '?').padEnd(18)} ${(e.archetype || e.component || '?').padEnd(22)} ${(e.genre || '-').padEnd(15)} ${(e.paletteFamily || '-').padEnd(16)} ${(e.displayFont || '-').padEnd(18)} ${e.dials ? `E${e.dials.E}R${e.dials.R}M${e.dials.M}` : '-'}`;
  const project = readLedger(PROJECT_LEDGER);
  console.log(`last ${n} — project "${PROJECT}" (${PROJECT_LEDGER})`);
  if (!project.length) console.log('  (none)');
  for (const e of project.slice(0, n)) console.log('  ' + fmt(e));
  const global = readLedger(GLOBAL_LEDGER);
  console.log(`\nlast ${n} — all projects (${GLOBAL_LEDGER})`);
  if (!global.length) console.log('  (none)');
  for (const e of global.slice(0, n)) console.log('  ' + fmt(e));
  const counts = {};
  for (const e of global.slice(0, 5)) { const k = e.archetype || e.component; if (k) counts[k] = (counts[k] || 0) + 1; }
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 2) console.log(`\n  note  "${top[0]}" used ${top[1]} of the last 5 builds — pick from something else this time.`);
}

switch (VERB) {
  case 'record': record(); break;
  case 'check': check(); break;
  case 'last': last(); break;
  default: die(`unknown verb "${VERB}" (record | check | last)`);
}
