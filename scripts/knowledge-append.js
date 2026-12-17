#!/usr/bin/env node
// knowledge-append.js — the one writer for vault engineering entries (KNOWLEDGE-NNN).
//
// Why this exists: /done, /remember and /reflect described the entry format in prose and
// left the append itself to each session's hand-written heredoc. Once, a
// project session appended two entries to errors.md without the
// `**Date** | **Type** | **Tags**` line, and the ~/.claude session's doctor went red
// (validate-knowledge: missing_types). Prose fires only when it is recalled; this script
// emits the header every time, allocates the id from the global max across all five files
// (KNOWLEDGE-WRITE.md §1), refuses a duplicate title (§2), writes the §3 shape, and
// re-validates the vault before reporting success. SYSTEM_CHANGELOG [10.15.4].
//
// Usage:
//   node ~/.claude/scripts/knowledge-append.js --type error --title "<title>" --tags "#a #b"
//        [--related "KNOWLEDGE-123, KNOWLEDGE-124"] [--date YYYY-MM-DD] [--domain web]
//        [--confidence HIGH|MEDIUM|LOW] [--dry-run] (--body-file <path> | body on stdin)
//
// Body = the explanation only: no H2, no metadata line, no trailing `---` (the script owns
// those and refuses a body that carries them). A `**Related**:` line inside the body is
// kept and --related is then ignored; with neither, `**Related**: None` is written. A body
// with backslashes goes through --body-file (write it with the Write tool): a heredoc
// reaches bash with every backslash halved. KNOWLEDGE_VAULT_DIR overrides the vault path
// (smoke test, rehearsals against a copy). Appends only — never rewrites the file.
//
// Exit 0 = written, prints `KNOWLEDGE-NNN -> <file>`; 1 = post-write validation failed;
// 2 = usage or refused (bad type/tags/date, header in body, duplicate title).
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { engineeringDir } = require('../hooks/lib/paths');

const VAULT = engineeringDir(); // KNOWLEDGE_VAULT_DIR override, else <vault>/engineering (F25)
const VALIDATOR = path.join(__dirname, 'validate-knowledge.js');
const FILE_BY_TYPE = {
  pattern: 'patterns.md', solution: 'solutions.md', error: 'errors.md',
  preference: 'preferences.md', failure: 'failures.md',
};
const HEADING_RE = /^##\s+KNOWLEDGE-(\d+)\s*:\s*(.+?)\s*$/gm; // identical to validate-knowledge.js
const TAG_RE = /^#[A-Za-z0-9][A-Za-z0-9_.+-]*$/;
const CONFIDENCE = new Set(['HIGH', 'MEDIUM', 'LOW']);
const USAGE = 'usage: node scripts/knowledge-append.js --type <pattern|solution|error|preference|failure> ' +
  '--title "<title>" --tags "#a #b" [--related "..."] [--date YYYY-MM-DD] [--domain <token>] ' +
  '[--confidence HIGH|MEDIUM|LOW] [--dry-run] (--body-file <path> | body on stdin)';

function refuse(msg) {
  console.error(`knowledge-append: ${msg}`);
  console.error(USAGE);
  process.exit(2);
}

function parseArgs(argv) {
  const out = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') { out.dryRun = true; continue; }
    const m = /^--(type|title|tags|related|date|domain|confidence|body-file)$/.exec(a);
    if (!m) refuse(`unknown argument ${a}`);
    if (i + 1 >= argv.length) refuse(`${a} needs a value`);
    out[m[1] === 'body-file' ? 'bodyFile' : m[1]] = argv[++i];
  }
  return out;
}

function localDate() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function readBody(opts) {
  let raw = '';
  if (opts.bodyFile) {
    if (!fs.existsSync(opts.bodyFile)) refuse(`--body-file not found: ${opts.bodyFile}`);
    raw = fs.readFileSync(opts.bodyFile, 'utf8');
  } else if (!process.stdin.isTTY) {
    try { raw = fs.readFileSync(0, 'utf8'); } catch (e) { raw = ''; }
  }
  let body = raw.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trimEnd();
  body = body.replace(/(?:\n+---\s*)+$/, '').trimEnd(); // a trailing separator is ours to write
  if (!body.trim()) refuse('body is empty — pass it on stdin or with --body-file');
  if (/^##\s+KNOWLEDGE-/m.test(body)) refuse('body must not contain the `## KNOWLEDGE-NNN:` header — the script emits it');
  if (/^\*\*Date\*\*:/m.test(body)) refuse('body must not contain the `**Date** | **Type** | **Tags**` line — the script emits it');
  // v10.52: a **Trigger** line makes the hooks serve this lesson at the point of use, so a broken
  // one is refused here, not found later as a lesson that silently never fires.
  const { parseTrigger, TRIGGER_LINE } = require('../hooks/lib/lessons');
  for (const line of body.split(/\r?\n/)) {
    const t = TRIGGER_LINE.exec(line.trim());
    const bad = t && parseTrigger(t[1]).error;
    if (bad) refuse(`bad **Trigger** line (${bad}): ${line.trim().slice(0, 120)}`);
  }
  return body.replace(/^\n+/, '');
}

function normalizeTitle(t) {
  return t.toLowerCase().replace(/`/g, '').replace(/\s+/g, ' ').trim();
}

// One writer at a time: two sessions allocating in the same instant would both compute
// the same next id. The lock is a `wx`-created file beside the pages, held from the scan
// to the append, released on every exit path (process 'exit' fires on process.exit too).
// A lock older than 30 s is a crashed writer and is taken over; a live one is waited on
// for 3 s, then the caller is told to retry. ([10.15.5])
let heldLock = null;
function acquireLock(lockPath) {
  const deadline = Date.now() + 3000;
  for (;;) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      heldLock = lockPath;
      return;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    let age;
    try { age = Date.now() - fs.statSync(lockPath).mtimeMs; } catch (e) { continue; } // vanished — retry
    if (age > 30000) { try { fs.unlinkSync(lockPath); } catch (e) { /* another writer took it */ } continue; }
    if (Date.now() > deadline) {
      console.error(`knowledge-append: ${lockPath} is held by another writer (${Math.round(age / 1000)} s) — retry in a moment`);
      process.exit(1);
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
}
function releaseLock() {
  if (!heldLock) return;
  try { fs.unlinkSync(heldLock); } catch (e) { /* already gone */ }
  heldLock = null;
}
process.on('exit', releaseLock);

function scanVault() {
  const entries = [];
  for (const file of Object.values(FILE_BY_TYPE)) {
    const p = path.join(VAULT, file);
    if (!fs.existsSync(p)) continue;
    const text = fs.readFileSync(p, 'utf8');
    let m;
    HEADING_RE.lastIndex = 0;
    while ((m = HEADING_RE.exec(text)) !== null) {
      entries.push({ id: Number(m[1]), title: m[2], file });
    }
  }
  return entries;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  let type = String(opts.type || '').trim().toLowerCase();
  if (!FILE_BY_TYPE[type] && FILE_BY_TYPE[type.replace(/s$/, '')]) type = type.replace(/s$/, '');
  if (!FILE_BY_TYPE[type]) refuse(`--type must be one of ${Object.keys(FILE_BY_TYPE).join('|')} (got "${opts.type || ''}")`);

  const title = String(opts.title || '').replace(/\s+/g, ' ').trim();
  if (!title) refuse('--title is required');
  if (/^(##\s*)?KNOWLEDGE-\d+/i.test(title)) refuse('--title is the title only — the id is allocated here');

  const tags = String(opts.tags || '').split(/[\s,]+/).filter(Boolean).map(t => (t.startsWith('#') ? t : `#${t}`));
  if (tags.length === 0) refuse('--tags needs at least one tag (e.g. "#flutter #theme")');
  const badTag = tags.find(t => !TAG_RE.test(t));
  if (badTag) refuse(`tag "${badTag}" is not a #word token`);

  const date = String(opts.date || localDate()).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) refuse(`--date must be YYYY-MM-DD (got "${date}")`);

  const domain = opts.domain ? String(opts.domain).trim().toLowerCase() : '';
  if (domain && !/^[a-z][a-z0-9-]*$/.test(domain)) refuse(`--domain must be a lowercase token (got "${opts.domain}")`);

  const confidence = opts.confidence ? String(opts.confidence).trim().toUpperCase() : '';
  if (confidence && !CONFIDENCE.has(confidence)) refuse(`--confidence must be HIGH, MEDIUM or LOW (got "${opts.confidence}")`);

  if (!fs.existsSync(VAULT)) refuse(`vault not found: ${VAULT}`);
  const body = readBody(opts);
  // v10.22 (harvest finding 39): the vault is plaintext and recalled into context later,
  // so a credential never enters it. Name the env var or the file that holds it instead.
  const leaks = require('../hooks/lib/leak-patterns').secretHits(`${title}\n${body}`);
  if (leaks.length) refuse(`the entry looks like it contains a credential (${leaks.join(', ')}): replace the value with a pointer, such as the env var name`);

  // §1 allocate from the global max; §2 refuse a duplicate title (update in place instead).
  // Held until the append below (or the dry-run return); refusals release it on exit.
  acquireLock(path.join(VAULT, '.knowledge-append.lock'));
  const entries = scanVault();
  const dupe = entries.find(e => normalizeTitle(e.title) === normalizeTitle(title));
  if (dupe) refuse(`KNOWLEDGE-${dupe.id} in ${dupe.file} already has this title — update it in place (KNOWLEDGE-WRITE.md §2)`);
  const nextId = entries.reduce((max, e) => Math.max(max, e.id), 0) + 1;
  const id = `KNOWLEDGE-${nextId}`;

  // §3 entry shape.
  const meta = [`**Date**: ${date}`, `**Type**: ${type}`];
  if (domain) meta.push(`**Domain**: ${domain}`);
  meta.push(`**Tags**: ${tags.join(' ')}`);
  if (confidence) meta.push(`**Confidence**: [${confidence}]`);
  const hasRelated = /^\*\*Related\*\*:/m.test(body);
  const related = hasRelated ? '' : `\n\n**Related**: ${String(opts.related || 'None').trim() || 'None'}`;
  const entry = `## ${id}: ${title}\n${meta.join(' | ')}\n\n${body}${related}\n\n---\n`;

  // Separator: a blank line after the previous entry's `---`; add the `---` if it is missing.
  const file = path.join(VAULT, FILE_BY_TYPE[type]);
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  let prefix = '';
  if (existing.length > 0) {
    if (!existing.endsWith('\n')) prefix += '\n';
    const lines = existing.trimEnd().split(/\r?\n/);
    if (lines[lines.length - 1].trim() !== '---') prefix += '\n---\n';
    prefix += '\n';
  }

  if (opts.dryRun) {
    process.stdout.write(entry);
    console.error(`dry-run: would append ${id} to ${FILE_BY_TYPE[type]} (${VAULT})`);
    return;
  }
  fs.appendFileSync(file, prefix + entry, 'utf8');
  releaseLock();

  // Self-check: the id is present exactly once with the right type, and the vault validates.
  const after = scanVault().filter(e => e.id === nextId);
  if (after.length !== 1) {
    console.error(`knowledge-append: ${id} appears ${after.length} times after the write — two sessions appended at once; renumber the later entry`);
    process.exit(1);
  }
  const written = fs.readFileSync(file, 'utf8');
  const at = written.lastIndexOf(`## ${id}:`);
  const typeMatch = written.slice(at, at + 800).match(/\*\*Type\*\*:\s*(\w+)/);
  if (!typeMatch || typeMatch[1] !== type) {
    console.error(`knowledge-append: ${id} was written without a readable **Type** line — inspect ${file}`);
    process.exit(1);
  }
  const v = spawnSync(process.execPath, [VALIDATOR], { encoding: 'utf8' });
  let report = null;
  try { report = JSON.parse(v.stdout); } catch (e) { report = null; }
  if (!report || (!report.ok && !report.skipped)) {
    console.error(`knowledge-append: ${id} written, but validate-knowledge reports drift:`);
    console.error(report ? JSON.stringify(report.drift, null, 2) : (v.stderr || v.stdout || 'validator produced no output'));
    process.exit(1);
  }
  const total = report.skipped ? 'validator skipped' : `validate-knowledge ok, ${report.counts.actual_total} entries`;
  console.log(`${id} -> ${FILE_BY_TYPE[type]} (${total})`);
}

main();
