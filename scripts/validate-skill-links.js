#!/usr/bin/env node
/**
 * validate-skill-links.js
 *
 * Every relative markdown link inside a skill must resolve: SKILL.md plus every .md
 * under its references/ and reference/ dirs, for each top-level skills/<name>/
 * (junction-linked ecosystem skills followed — they load like owned ones).
 * validate-references deliberately does not scan skills/, so until 2026-11-06 no
 * check saw these links; audit F6/F7 found 8 dead ones (3 from a
 * hyperframes-refresh.js relink bug, 3 to a STANDARDS.md that never existed,
 * 2 to a sibling skill that is not installed).
 *
 * A link resolves when its target exists relative to the file, or relative to the
 * skill root — the convention some upstream packs use (amazon-bedrock, the
 * hyperframes upstream-router); the second kind is counted, not flagged.
 * Skipped: URLs (any `scheme:`), pure anchors, absolute paths, placeholder targets
 * (`<…>`, `{…}`, `$…`, `*`), and anything inside fenced code blocks or inline code
 * spans (examples, not navigation).
 *
 * Exit 0 = every link resolves. Exit 1 = at least one dead link.
 * Usage: node scripts/validate-skill-links.js   (JSON to stdout for system-doctor)
 */

'use strict';

const fs = require('fs');
const path = require('path');

const HOME = require('os').homedir();
const SKILLS_DIR = path.join(HOME, '.claude', 'skills');
const NOT_SKILLS = new Set(['synced', 'templates']);
const LINK = /!?\[[^\]]*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+["'(][^)]*)?\)/g;

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

function mdUnder(dir, out) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) mdUnder(p, out);
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

/** Relative link targets of one markdown file, code fences and inline code removed. */
function linksIn(file) {
  const out = [];
  let fence = null;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((raw, i) => {
    const f = /^\s*(```|~~~)/.exec(raw);
    if (f) { fence = fence === null ? f[1] : (fence === f[1] ? null : fence); return; }
    if (fence !== null) return;
    const line = raw.replace(/`[^`]*`/g, '');
    for (const m of line.matchAll(LINK)) {
      let t = m[1].replace(/^<|>$/g, '').trim();
      if (!t || t.startsWith('#') || t.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(t) || /[<>{}$*]/.test(t)) continue;
      t = t.replace(/[#?].*$/, '');
      if (!t) continue;
      try { t = decodeURIComponent(t); } catch { /* keep as written */ }
      out.push({ line: i + 1, target: t });
    }
  });
  return out;
}

function main() {
  let names = [];
  try { names = fs.readdirSync(SKILLS_DIR); } catch (e) {
    process.stderr.write(`cannot read ${SKILLS_DIR}: ${e.message}\n`);
    process.exit(2);
  }
  const counts = { skills: 0, files: 0, links: 0, root_relative: 0, broken: 0 };
  const broken = [];
  for (const name of names.sort()) {
    if (name.startsWith('_') || name.startsWith('.') || NOT_SKILLS.has(name)) continue;
    const root = path.join(SKILLS_DIR, name);
    if (!isDir(root) || !fs.existsSync(path.join(root, 'SKILL.md'))) continue;
    counts.skills++;
    const files = [path.join(root, 'SKILL.md'), ...mdUnder(path.join(root, 'references'), []), ...mdUnder(path.join(root, 'reference'), [])];
    for (const file of files) {
      counts.files++;
      for (const { line, target } of linksIn(file)) {
        counts.links++;
        if (fs.existsSync(path.resolve(path.dirname(file), target))) continue;
        if (fs.existsSync(path.resolve(root, target))) { counts.root_relative++; continue; }
        broken.push({ file: path.relative(SKILLS_DIR, file).split(path.sep).join('/'), line, target });
      }
    }
  }
  counts.broken = broken.length;
  // Honesty guard (KNOWLEDGE-144): scanning zero skills is drift, not a clean system.
  const ok = broken.length === 0 && counts.skills > 0;
  process.stdout.write(JSON.stringify({
    ok,
    counts,
    broken,
    ...(counts.skills === 0 ? { reason: 'scanned 0 skills — skills/ layout drift' } : {}),
    source: SKILLS_DIR,
  }, null, 2) + '\n');
  process.exit(ok ? 0 : 1);
}

main();
