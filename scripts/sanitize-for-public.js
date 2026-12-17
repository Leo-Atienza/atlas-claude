#!/usr/bin/env node
/**
 * sanitize-for-public.js — Scrub personal data from the ATLAS public mirror.
 *
 * Supersedes `sync-from-local.sh`, which only handled username path patterns
 * and missed names, school/course identifiers, project names, and emails.
 *
 * Usage:
 *   node scripts/sanitize-for-public.js <dir>            # rewrite files in place
 *   node scripts/sanitize-for-public.js <dir> --check    # scan only, exit 1 on any leak
 *   node scripts/sanitize-for-public.js <dir> --dry-run  # report what would change
 *
 * The identifiers to scrub are deliberately NOT hardcoded here: this file is
 * itself published, so baking real names/emails into it would leak exactly what
 * it exists to remove. They live in `scripts/sanitize-identity.json`, which is
 * gitignored. Copy `sanitize-identity.example.json` and fill it in.
 *
 * Fails closed: with no config, sanitize and check both refuse to run rather
 * than silently passing unsanitized content.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG_NAME = 'sanitize-identity.json';
const CONFIG_PATH = path.join(__dirname, CONFIG_NAME);

// This script and its config both hold raw identifiers by necessity.
// .gitignore is functional: rewriting a path inside a rule silently breaks the
// rule, so it is never scrubbed — keep its patterns name-free by hand instead.
const SKIP_FILES = new Set([path.basename(__filename), CONFIG_NAME, '.gitignore']);

const SKIP_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.avif', '.pdf',
  '.woff', '.woff2', '.ttf', '.otf', '.eot', '.zip', '.gz', '.tgz', '.tar',
  '.exe', '.dll', '.so', '.dylib', '.db', '.sqlite', '.sqlite3', '.bin',
  '.mp4', '.mp3', '.wav', '.mov', '.class', '.jar', '.pyc',
]);

const SKIP_DIR = new Set(['.git', 'node_modules']);
const CRLF = String.fromCharCode(13, 10);

// --- Config -----------------------------------------------------------------

function loadIdentity() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error(`ERROR: missing ${CONFIG_NAME}\n`);
    console.error(`  cp scripts/sanitize-identity.example.json scripts/${CONFIG_NAME}`);
    console.error('  then fill in the values for your machine.\n');
    console.error('Refusing to run: without it nothing would be scrubbed, and the');
    console.error('check would pass on unsanitized content.');
    process.exit(1);
  }
  const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  const list = (k) => (Array.isArray(raw[k]) ? raw[k].filter(Boolean) : []);
  return {
    usernames: list('usernames'),
    names: list('names'),
    people: list('people'),
    emails: list('emails'),
    school: list('school'),
    courses: list('courses'),
    projects: list('projects'),
    protected: list('protected'),
    allowExamples: list('allowExamples'),
    replacements: list('replacements'),
    edits: list('edits'),
    finalEdits: list('finalEdits'),
  };
}

const IDENTITY = loadIdentity();

// --- Rule construction ------------------------------------------------------

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// `_` counts as a word character for \b, so \bABC123\b misses Team01_ABC123_X. Only letters and digits bound a name here.
const L = '(?<![A-Za-z0-9])';
const R = '(?![A-Za-z0-9])';

/** True when position `at` opens a sentence, a list item or a table cell. */
function startsSentence(text, at) {
  const before = text.slice(Math.max(0, at - 40), at);
  return /(?:^|\n)[ \t]*(?:(?:[-*>#|]+|\d+\.)[ \t]+)*[*_("]*$/.test(at > 40 ? ` ${before}` : before) || /[.!?][)"*_]*[ \t]+[*_("]*$/.test(before);
}

/** Ordered replacement rules; most specific patterns must come first. */
function buildRules() {
  const rules = [];

  for (const e of IDENTITY.emails) {
    rules.push([new RegExp(esc(e), 'gi'), '<your-email>']);
  }

  for (const u of IDENTITY.usernames) {
    const home = `(?:[A-Za-z]:|/[a-z](?=/))[\\\\/]+Users[\\\\/]+${esc(u)}`;
    rules.push(
      [new RegExp(`[Cc]--Users-${esc(u)}--claude`, 'g'), '<your-cwd-slug>'],
      [new RegExp(`[Cc]--Users-${esc(u)}`, 'g'), '<your-home-slug>'],
      [new RegExp(`[Cc]_Users_${esc(u)}(?:_\\.claude)?`, 'g'), '<your-cwd-slug>'],
      [new RegExp(`${home}${R}`, 'gi'), '~'],
      [new RegExp(`${L}${esc(u)}${R}`, 'gi'), '<user>'],
    );
  }

  // Names, longest first. Possessive and hyphenated forms before the bare name.
  // Case-insensitive: identifiers leak in lowercase too (stopword lists, slugs).
  const byLength = [...IDENTITY.names].sort((a, b) => b.length - a.length);
  for (const n of byLength) {
    const n_ = esc(n);
    rules.push(
      [new RegExp(`${L}${n_}-(requested|approved|confirmed|reported|authored|driven|facing|only|context)${R}`, 'gi'), 'user-$1'],
      [new RegExp(`${L}${esc(n.toUpperCase())}${R}`, 'g'), 'USER'],
      [new RegExp(`${L}${n_}${R}`, 'gi'), (_, at, text) => (startsSentence(text, at) ? 'The user' : 'the user')],
    );
  }
  // Other people (teammates, teachers): longest first, so a full name goes before its first name.
  for (const p of [...IDENTITY.people].sort((a, b) => b.length - a.length)) {
    rules.push([new RegExp(`${L}${esc(p)}${R}`, 'gi'), 'teammate']);
  }

  // Longest first, so a compound entry is consumed whole before a shorter
  // entry that is a prefix of it would partially match.
  const longest = (arr) => [...arr].sort((a, b) => b.length - a.length);
  for (const s of longest(IDENTITY.school)) rules.push([new RegExp(`${L}${esc(s)}`, 'gi'), '[school]']);
  // A course becomes another valid code, not a placeholder: tests and folder rules match on the shape.
  longest(IDENTITY.courses).forEach((c, i) => rules.push([new RegExp(`${L}${esc(c)}${R}`, 'gi'), `ABC${101 + i}`]));
  for (const p of longest(IDENTITY.projects)) rules.push([new RegExp(`${L}${esc(p)}`, 'gi'), 'example-project']);

  return rules;
}

const RULES = buildRules();

// --- Protection round-trip --------------------------------------------------
// Protected strings (e.g. the repo's own public URL) may contain a personal
// name, so mask them before the name rules run and restore them afterwards.

const TOKEN = (i) => ` ATLASPROTECT${i} `;

const protect = (text) =>
  IDENTITY.protected.reduce((acc, p, i) => acc.split(p).join(TOKEN(i)), text);

const restore = (text) =>
  IDENTITY.protected.reduce((acc, p, i) => acc.split(TOKEN(i)).join(p), text);

/**
 * Hand edits for single files. `edits` run on the live text before anything else; `finalEdits` run on the
 * scrubbed text, so their passages are written in public wording.
 *   { file, from, to }        swap one exact passage
 *   { file, dropLinesWith }   remove every line holding this text
 * An edit that matches nothing is an error: the live file changed, so the passage needs a new look.
 */
const missedEdits = [];
function applyEdits(text, relName, edits) {
  let out = text;
  for (const e of edits) {
    if (e.file !== relName) continue;
    const next = e.dropLinesWith
      ? out.split('\n').filter((l) => !l.includes(e.dropLinesWith)).join('\n')
      : out.split(e.from).join(e.to);
    if (next === out) missedEdits.push(`${relName}: ${JSON.stringify((e.from || e.dropLinesWith).slice(0, 80))}`);
    out = next;
  }
  return out;
}

function sanitize(text, relName) {
  // LF everywhere: CRLF breaks shell scripts on Mac and Linux, and edits are written with LF.
  let out = protect(applyEdits(text.replaceAll(CRLF, '\n'), relName, IDENTITY.edits));
  for (const [from, to] of IDENTITY.replacements) out = out.split(from).join(to);
  for (const [re, rep] of RULES) out = out.replace(re, rep);
  return applyEdits(restore(out), relName, IDENTITY.finalEdits);
}

// --- Leak detection ---------------------------------------------------------

function buildLeakPatterns() {
  const pats = [];
  for (const u of IDENTITY.usernames) pats.push([`username:${u}`, new RegExp(esc(u), 'i')]);
  for (const e of IDENTITY.emails) pats.push([`email:${e}`, new RegExp(esc(e), 'i')]);
  // Case-insensitive, and school/project names match as prefixes so glued
  // variants (name run together with a suffix) cannot slip past the gate.
  // List spaced, hyphenated, and glued spellings separately in the config —
  // a word-boundary match alone will not catch all three.
  for (const n of IDENTITY.names) pats.push([`name:${n}`, new RegExp(`${L}${esc(n)}${R}`, 'i')]);
  for (const p of IDENTITY.people) pats.push([`person:${p}`, new RegExp(`${L}${esc(p)}${R}`, 'i')]);
  for (const s of IDENTITY.school) pats.push([`school:${s}`, new RegExp(esc(s), 'i')]);
  for (const c of IDENTITY.courses) pats.push([`course:${c}`, new RegExp(esc(c), 'i')]);
  for (const p of IDENTITY.projects) pats.push([`project:${p}`, new RegExp(esc(p), 'i')]);
  // Credential shapes must never appear, regardless of identity config.
  pats.push(
    ['secret:anthropic-key', /sk-ant-[A-Za-z0-9._-]{8,}/],
    ['secret:openai-key', /\bsk-[A-Za-z0-9]{32,}\b/],
    ['secret:github-token', /\bgh[pousr]_[A-Za-z0-9]{20,}\b/],
    ['secret:aws-key', /\bAKIA[0-9A-Z]{16}\b/],
    ['secret:slack-token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/],
    ['secret:private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ['secret:openrouter-key', /\bsk-or-[A-Za-z0-9-]{16,}/],
    ['secret:firecrawl-key', /\bfc-[a-f0-9]{32}\b/],
    ['secret:google-key', /\bAIza[A-Za-z0-9_-]{35}/],
    ['secret:jwt', /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}/],
    ['secret:vercel-id', /\b(?:prj|team)_[A-Za-z0-9]{20,}\b/],
  );
  return pats;
}

const LEAK_PATTERNS = buildLeakPatterns();

/** Findings for one file's text, ignoring PROTECTED substrings. */
function findLeaks(text) {
  const masked = protect(text);
  const found = [];
  for (const [label, re] of LEAK_PATTERNS) {
    const m = masked.match(re);
    if (m) found.push({ label, sample: m[0].slice(0, 60) });
  }
  return found;
}

// --- Walk -------------------------------------------------------------------

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIR.has(entry.name)) continue;
      yield* walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      if (SKIP_FILES.has(entry.name)) continue;
      yield path.join(dir, entry.name);
    }
  }
}

function isTextFile(file) {
  if (SKIP_EXT.has(path.extname(file).toLowerCase())) return false;
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 4096).includes(0)) return false; // NUL byte: the standard binary test
  // Decode the whole file. A 4 KB sample can end inside a multi-byte character, which made plain
  // Markdown look binary, so it was neither scrubbed nor scanned.
  try { new TextDecoder('utf-8', { fatal: true }).decode(buf); return true; } catch { return false; }
}

// --- Main -------------------------------------------------------------------

function main() {
  const args = process.argv.slice(2);
  const target = args.find((a) => !a.startsWith('--'));
  const check = args.includes('--check');
  const dryRun = args.includes('--dry-run');

  if (!target) {
    console.error('usage: node scripts/sanitize-for-public.js <dir> [--check|--dry-run]');
    process.exit(1);
  }
  if (!fs.existsSync(target)) {
    console.error(`ERROR: no such directory: ${target}`);
    process.exit(1);
  }

  let scanned = 0;
  let changed = 0;
  const leakFiles = [];
  const notText = []; // never scrubbed or scanned: printed so a person opens each one

  for (const file of walk(target)) {
    if (!isTextFile(file)) { notText.push(path.relative(target, file).replace(/\\/g, '/')); continue; }
    scanned++;

    const original = fs.readFileSync(file, 'utf8');
    const relName = path.relative(target, file).replace(/\\/g, '/');

    if (check) {
      let leaks = [...findLeaks(original), ...findLeaks(relName).map((l) => ({ ...l, label: `file name, ${l.label}` }))];
      // Allowlisted docs may contain credential-SHAPED examples (pattern tables,
      // truncated PEM stubs). Identity findings are never suppressed.
      if (IDENTITY.allowExamples.some((a) => relName.endsWith(a))) {
        leaks = leaks.filter((l) => !l.label.startsWith('secret:'));
      }
      if (leaks.length) leakFiles.push({ file, leaks });
      continue;
    }

    const cleaned = sanitize(original, relName);
    if (cleaned !== original) {
      changed++;
      if (dryRun) console.log(`would clean: ${path.relative(target, file)}`);
      else fs.writeFileSync(file, cleaned);
    }
  }

  if (check) {
    console.log(`scanned ${scanned} text file(s)`);
    console.log(`NOT scanned, open by hand: ${notText.length} file(s)${notText.map((n) => `\n  ${n}`).join('')}`);
    if (leakFiles.length === 0) {
      console.log('CLEAN — no personal identifiers or credential shapes found');
      process.exit(0);
    }
    console.error(`\nLEAKS FOUND in ${leakFiles.length} file(s):\n`);
    for (const { file, leaks } of leakFiles) {
      console.error(`  ${path.relative(target, file)}`);
      for (const l of leaks) console.error(`      ${l.label}  ->  ${JSON.stringify(l.sample)}`);
    }
    process.exit(1);
  }

  console.log(`scanned ${scanned} text file(s); ${dryRun ? 'would clean' : 'cleaned'} ${changed}`);
  if (missedEdits.length) {
    console.error(`\n${missedEdits.length} edit(s) matched nothing (already scrubbed, or the live text changed):\n  ${missedEdits.join('\n  ')}`);
    process.exit(1);
  }
}

main();
