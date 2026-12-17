#!/usr/bin/env node
/**
 * validate-skill-collisions.js
 *
 * Lints top-level personal skills (skills/<name>/SKILL.md) for the failure modes
 * that silently break skill triggering.
 *
 * Frontmatter is read in one of three modes:
 *   'yaml'        — proper --- fence; strict-YAML checked, then name/description
 *                   read with the shared reader (hooks/lib/frontmatter.js, which
 *                   folds `>-` / `|` block scalars) and checked
 *   'h1-fallback' — no fence, but the first content line is an H1; the client
 *                   falls back to that heading for the catalog description.
 *                   Fine for slash-invoked skills (/audit, /handoff) → info,
 *                   not an error.
 *   'broken'      — no fence and no usable H1, so the client surfaces garbage
 *                   (e.g. an HTML comment "<!--"); the skill won't trigger.
 *
 * Reported as:
 *   1. Conformance (drift → exit 1):
 *        - 'broken' frontmatter, or 'yaml' with: a strict-YAML error (Claude Code
 *          then loads the skill with EMPTY metadata, so the description never
 *          reaches the listing — audit 2026-11-06 F1/F2), missing name, name ≠ dir,
 *          name not [a-z0-9-]/≤64, missing description, description > 1024,
 *          or an HTML comment inside the fence.
 *        - For a junction-linked (upstream) skill, name ≠ dir / name format are
 *          notes, not errors: Claude Code lists it by directory name, and a local
 *          edit would be lost on the next `npx skills` update.
 *   2. Routing collisions (advisory → never fails the build):
 *        - pairwise description token overlap (Jaccard ≥ THRESHOLD)
 *        - superset traps: a broad-scope description ("any / all / regardless")
 *          overlapping a more specific sibling → router coin-flips.
 *   3. Notes (info): skills using the H1 fallback.
 *
 * Collisions never auto-fail — similarity is a judgment call and shared
 * framework vocabulary (several "Next.js 16" skills) inflates the score. They
 * surface as review candidates, mirroring wiki-lint's "report, never fix".
 *
 * Scope: every depth-2 skill — real directories AND the junction-linked ecosystem
 * skills (links are followed: they load under their bare name, so they trigger and
 * collide like owned ones). Vendored bundles stay out of scope (nested packs do not
 * load as skills) — so a cross-set near-duplicate like impeccable ⇄ the vendored
 * frontend-design is NOT caught here; resolve those by stating precedence in the
 * description.
 *
 * Usage: node scripts/validate-skill-collisions.js [--human]
 *   (default output is JSON for the system-doctor runner)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const HOME = os.homedir();
const SKILLS_DIR = path.join(HOME, '.claude', 'skills');
// The ONE shared reader: folds `>-` / `|` block scalars, so a block description is
// measured and tokenized as text, not as the literal ">-" (audit 2026-11-06 F2).
const readFrontmatterFields = require(path.join(HOME, '.claude', 'hooks', 'lib', 'frontmatter.js')).parseFrontmatter;

const NAME_MAX = 64;
const DESC_MAX = 1024;
const JACCARD_THRESHOLD = 0.5;  // pair flagged as a potential routing collision

// Intentional, reviewed near-duplicate pairs — the same craft principles applied
// to deliberately different platforms. impeccable (web) and tactile (mobile) share
// design vocabulary by design; tactile's description states it supersedes
// mobile-app-design and loads impeccable's principles, so the overlap is wanted,
// not a routing bug. Suppressed so the advisory list shows only real signal.
// Key is the alphabetically-sorted "a|b" pair.
const ACCEPTED_PAIRS = new Set(['impeccable|tactile']);
const pairKey = (a, b) => [a, b].sort().join('|');
// Scope-claiming phrases that make a skill prone to swallowing more specific
// siblings (the superset trap). High-precision by design: bare "any code" or
// "any project" appear in innocent contexts ("before any code changes"), so we
// only match unambiguous scope claims. This is what would have flagged the old
// "...regardless of folder or project type" your-style description.
const BROAD_PATTERN = /regardless of|applies to any|for any (code|project|task|file|language|input|deliverable)|works (on|with) any|no matter (the|what|which)/;

// Generic words + this author's name carry no routing signal and would
// otherwise couple unrelated skills (or every skill of one family) together.
const STOPWORDS = new Set(
  `a an the of to for and or with use used using when whenever this that these those it
   its is are be on in into from as at by his her their the user claude code skill
   user asks ask write writes writing refactor extend create creates creating build
   builds building generate generates generating produce produces run runs review
   reviews via per across over only not also prefer instead first full any all`
    .split(/\s+/)
);

/** Top-level skill dirs, junctions/symlinks followed (Dirent.isDirectory() is false for a
 *  link, which is how the 28 linked skills went unchecked). A dangling link is skipped —
 *  validate-symlinks reports it. */
function listSkillDirs(dir) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
  return ents
    .filter(e => !e.name.startsWith('_') && !e.name.startsWith('.'))
    .filter(e => e.isDirectory() || (e.isSymbolicLink() && isDir(path.join(dir, e.name))))
    .map(e => ({ name: e.name, linked: e.isSymbolicLink() }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// `>` / `|` block-scalar header: optional chomping (+/-) and indentation (1-9) indicator.
const BLOCK_HEADER = /^[>|](?:[1-9][+-]?|[+-][1-9]?)?(?:\s+#.*)?$/;
// `key:` then whitespace or end of line (a colon glued to text, like a URL, is not a key).
const KEY_LINE = /^((?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#'"{}[\],&*!|>%@`-][^#]*?|-[^\s#][^#]*?)):(?:\s+(.*))?$/;

/** Index just past the closing quote of a quoted scalar that opens at s[0], or -1 if it
 *  does not close on this line (double: `\"` escapes; single: `''` escapes). */
function closingQuote(s, from = 1) {
  const q = s[0];
  for (let i = from; i < s.length; i++) {
    if (q === '"' && s[i] === '\\') { i++; continue; }
    if (s[i] === q) {
      if (q === "'" && s[i + 1] === "'") { i++; continue; }
      return i + 1;
    }
  }
  return -1;
}

/** Strict-YAML subset check — NOT a YAML parser. It flags the error classes that make a
 *  strict parser reject the fence: Claude Code's loader (then the skill loads with EMPTY
 *  metadata) and PyYAML's safe_load (claude.ai uploads, skill-creator's quick_validate).
 *  Covered: ': ' or a trailing ':' inside a plain scalar (at any nesting depth, including
 *  its continuation lines), a reserved leading indicator (@ ` % *), a `>`/`|` header with
 *  text after it, a sequence opened on a key's line, text after a closing quote, an
 *  unterminated quote, tab indentation, a line that is not `key: value`, a duplicate
 *  top-level key. Cross-checked against PyYAML on 2026-11-06: same verdict on 580
 *  SKILL.md files (skills/, ~/.agents, synced, _archived, plugins, pre-fix backups) and
 *  on 21 edge cases, except a duplicate key — PyYAML keeps the last one, while YAML 1.2,
 *  js-yaml and `yaml` reject it, so it stays an error here. */
function strictYamlErrors(fmLines, firstLineNo) {
  const errors = [];
  const topKeys = new Set();
  let blockIndent = -1;  // inside a `>`/`|` block scalar opened by a key at this indent
  let plainIndent = -1;  // inside a multi-line plain scalar opened by a key at this indent
  let emptyIndent = -1;  // the key at this indent had no value: its node starts on the next line
  let quote = null;      // inside a multi-line quoted scalar: the quote char
  let quoteText = '';

  const checkPlain = (text, lineNo) => {
    const s = text.replace(/\s#.*$/, '').trimEnd();   // a ' #' starts a comment in plain context
    if (/:\s/.test(s) || s.endsWith(':')) {
      errors.push(`line ${lineNo}: plain scalar contains ':' + space — strict YAML rejects it ("mapping values are not allowed here"); quote the value`);
    }
  };

  // value = text after `key: ` (or after `- `); indent = the owning key's indent.
  const checkValue = (value, indent, lineNo) => {
    const v = value.trim();
    if (v === '' || v.startsWith('#')) { emptyIndent = indent; return; } // nested node / scalar below / null
    if (v[0] === '"' || v[0] === "'") {
      const end = closingQuote(v);
      if (end === -1) { quote = v[0]; quoteText = v; return; }       // multi-line quoted scalar
      const rest = v.slice(end).trim();
      if (rest && !rest.startsWith('#')) errors.push(`line ${lineNo}: text after the closing quote: "${rest.slice(0, 30)}"`);
      return;
    }
    if (v[0] === '[' || v[0] === '{') return;                         // flow collection
    if (BLOCK_HEADER.test(v)) { blockIndent = indent; return; }
    if (v[0] === '>' || v[0] === '|') { errors.push(`line ${lineNo}: "${v.slice(0, 20)}" — text after a block-scalar header`); return; }
    if (/^[@`%*]/.test(v)) { errors.push(`line ${lineNo}: value starts with reserved indicator "${v[0]}"; quote it`); return; }
    if (/^-(\s|$)/.test(v)) { errors.push(`line ${lineNo}: a sequence cannot start on the key's line`); return; }
    checkPlain(v, lineNo);
    plainIndent = indent;
  };

  fmLines.forEach((line, idx) => {
    const lineNo = idx + firstLineNo;                                  // 1-based line in SKILL.md
    if (quote) {
      quoteText += ' ' + line.trim();
      const end = closingQuote(quoteText);
      if (end !== -1) {
        quote = null;
        const rest = quoteText.slice(end).trim();
        if (rest && !rest.startsWith('#')) errors.push(`line ${lineNo}: text after the closing quote: "${rest.slice(0, 30)}"`);
      }
      return;
    }
    if (line.trim() === '') return;
    const lead = /^[ \t]*/.exec(line)[0];
    if (lead.includes('\t')) { errors.push(`line ${lineNo}: tab in indentation`); return; }
    let indent = lead.length;
    if (blockIndent >= 0) { if (indent > blockIndent) return; blockIndent = -1; }
    if (plainIndent >= 0) {
      if (indent > plainIndent) { checkPlain(line.trim(), lineNo); return; }
      plainIndent = -1;
    }
    let content = line.trim();
    if (content.startsWith('#')) return;
    if (emptyIndent >= 0) {
      const owner = emptyIndent;
      emptyIndent = -1;
      // `key:` then a more-indented line that is neither a key nor a list item: the
      // key's value is a scalar written below it (plain, quoted or multi-line).
      if (indent > owner && !/^-(\s|$)/.test(content) && !KEY_LINE.test(content)) {
        checkValue(content, owner, lineNo);
        return;
      }
    }
    if (/^-(\s|$)/.test(content)) {                                    // sequence item
      content = content.replace(/^-\s*/, '');
      indent += 2;
      if (content === '' || !KEY_LINE.test(content)) { checkValue(content, indent - 2, lineNo); return; }
    }
    const kv = KEY_LINE.exec(content);
    if (!kv) { errors.push(`line ${lineNo}: not a "key: value" line: "${content.slice(0, 40)}"`); return; }
    if (indent === 0) {
      if (topKeys.has(kv[1])) errors.push(`line ${lineNo}: duplicate key "${kv[1]}"`);
      topKeys.add(kv[1]);
    }
    checkValue(kv[2] || '', indent, lineNo);
  });
  if (quote) errors.push(`unterminated ${quote === '"' ? 'double' : 'single'}-quoted scalar`);
  return errors;
}

/** Pragmatic frontmatter reader — strict-YAML subset check (above) for what breaks the
 *  client's parser, then the shared reader for the field values. */
function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  const firstContent = lines.find(l => l.trim() !== '');
  const first = (firstContent || '').trim();

  if (first !== '---') {
    if (/^#\s+/.test(first)) {
      return { mode: 'h1-fallback', errors: [], fields: { description: first.replace(/^#\s+/, '') } };
    }
    return {
      mode: 'broken',
      errors: [`no frontmatter and no usable H1 — client shows "${first.slice(0, 12)}" as the description`],
      fields: {},
    };
  }

  const start = lines.indexOf(firstContent);
  const errors = [];
  let end = -1;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') { end = i; break; }
  }
  if (end === -1) return { mode: 'yaml', errors: ['unterminated frontmatter (no closing ---)'], fields: {} };

  // An HTML comment line is reported once, as itself — blanked for the strict-YAML pass.
  const fmLines = lines.slice(start + 1, end).map(l => {
    const t = l.trim();
    if (t.startsWith('#') || !(t.includes('<!--') || t.includes('-->'))) return l;
    errors.push(`HTML comment inside frontmatter fence: "${t.slice(0, 40)}"`);
    return '';
  });
  errors.push(...strictYamlErrors(fmLines, start + 2));
  const fields = readFrontmatterFields(`---\n${fmLines.join('\n')}\n---\n`).data;
  return { mode: 'yaml', errors, fields };
}

function tokenize(desc) {
  return new Set(
    (desc || '')
      .toLowerCase()
      .replace(/[`*_()[\]{}.,:;!?"'/\\→—–-]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 2 && !STOPWORDS.has(w))
  );
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

// --- scan -------------------------------------------------------------------
const skills = [];
const conformance = [];
const notes = [];

let linkedCount = 0;
for (const { name: dir, linked } of listSkillDirs(SKILLS_DIR)) {
  const file = path.join(SKILLS_DIR, dir, 'SKILL.md');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
  if (linked) linkedCount++;

  const { mode, errors: fmErrors, fields } = parseFrontmatter(text);
  const errs = [...fmErrors];
  const desc = fields.description || '';

  if (mode === 'yaml') {
    const name = fields.name;
    const nameIssues = [];
    if (!name) {
      errs.push('missing name');
    } else {
      if (name !== dir) nameIssues.push(`name "${name}" ≠ directory "${dir}"`);
      if (name.length > NAME_MAX) nameIssues.push(`name ${name.length} > ${NAME_MAX} chars`);
      if (!/^[a-z0-9-]+$/.test(name)) nameIssues.push(`name not [a-z0-9-]: "${name}"`);
    }
    // Upstream (linked) skill: Claude Code lists it by directory name, so a spec-only
    // name issue is a note — fix it upstream, not in a copy `npx skills` overwrites.
    if (linked && nameIssues.length) notes.push({ skill: dir, note: `linked (upstream) skill, spec-only: ${nameIssues.join('; ')}` });
    else errs.push(...nameIssues);
    if (!desc) errs.push('missing description');
    else if (desc.length > DESC_MAX) errs.push(`description ${desc.length} > ${DESC_MAX} chars`);
  } else if (mode === 'h1-fallback') {
    notes.push({ skill: dir, note: 'no YAML frontmatter — H1 fallback (ok for slash-invoked skills)' });
  }

  if (errs.length) conformance.push({ skill: dir, errors: errs });

  const tokens = tokenize(desc);
  skills.push({ name: dir, tokens, broad: BROAD_PATTERN.test(desc.toLowerCase()) });
}

// --- collisions -------------------------------------------------------------
const collisions = [];
for (let i = 0; i < skills.length; i++) {
  for (let j = i + 1; j < skills.length; j++) {
    const sim = jaccard(skills[i].tokens, skills[j].tokens);
    if (sim >= JACCARD_THRESHOLD && !ACCEPTED_PAIRS.has(pairKey(skills[i].name, skills[j].name))) {
      collisions.push({
        a: skills[i].name,
        b: skills[j].name,
        similarity: Number(sim.toFixed(2)),
        kind: (skills[i].broad || skills[j].broad) ? 'superset-trap' : 'near-duplicate',
      });
    }
  }
}
collisions.sort((x, y) => y.similarity - x.similarity);

const broadScope = skills.filter(s => s.broad).map(s => s.name);

const result = {
  ok: conformance.length === 0,
  counts: {
    skills: skills.length,
    linked: linkedCount,
    conformance_errors: conformance.length,
    collisions: collisions.length,
    broad_scope: broadScope.length,
    notes: notes.length,
  },
  conformance,
  collisions,
  broadScope,
  notes,
};

// --- output -----------------------------------------------------------------
if (process.argv.includes('--human')) {
  console.log(`Skill collision lint — ${skills.length} skills (${linkedCount} junction-linked)\n`);
  if (conformance.length) {
    console.log(`✗ Conformance errors (${conformance.length}) — these break triggering:`);
    for (const c of conformance) console.log(`  ${c.skill}: ${c.errors.join('; ')}`);
  } else {
    console.log('✓ Conformance: all pass (name=dir, ≤64, desc ≤1024, strict-YAML frontmatter)');
  }
  console.log('');
  if (collisions.length) {
    console.log(`⚠ Potential routing collisions (${collisions.length}, advisory — review, don't auto-fix):`);
    for (const c of collisions) {
      console.log(`  [${c.similarity}] ${c.kind.padEnd(14)} ${c.a}  ⇄  ${c.b}`);
    }
  } else {
    console.log('✓ No description pairs above similarity threshold.');
  }
  if (broadScope.length) {
    console.log(`\n⚠ Broad-scope descriptions (${broadScope.length}, superset-trap risk — may swallow specific siblings):`);
    console.log(`  ${broadScope.join(', ')}`);
  }
  if (notes.length) {
    console.log(`\nℹ Notes (${notes.length}):`);
    for (const n of notes) console.log(`  ${n.skill}: ${n.note}`);
  }
} else {
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

process.exit(conformance.length ? 1 : 0);
