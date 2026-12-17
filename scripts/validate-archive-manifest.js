#!/usr/bin/env node
/**
 * validate-archive-manifest.js
 *
 * For each entry in skills/archived-skills-manifest.json, verify the skill the
 * offer points at actually exists: `location` (a bundled read-target, e.g.
 * skills/fullstack-dev/<name>) or, by default, skills/_archived/<name>; plus any
 * `Read skills/…/SKILL.md` target named in its `restore_hint`. Catches drift
 * when the manifest references a skill that has been fully removed (not just
 * archived) or renamed — archived-skill-offer.js would otherwise offer a
 * restore that cannot happen.
 *
 * Manifest schema (current): { "skills": { "<ID>": { "name", "location"?,
 *   "restore_hint"?, "detect_files", ... }, ... } } — an object keyed by ID.
 * A legacy array of entries is still read. Any other shape is a config error
 * (exit 2): until 2026-11-06 this script read only an array, so it checked 0 of
 * 79 entries and reported green (audit F3).
 *
 * Exit 0 = clean. Exit 1 = manifest references missing paths. Exit 2 = unreadable.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const HOME = require('os').homedir();
const ROOT = path.join(HOME, '.claude');
const SKILLS_DIR = path.join(ROOT, 'skills');
const MANIFEST = path.join(SKILLS_DIR, 'archived-skills-manifest.json');

function main() {
  if (!fs.existsSync(MANIFEST)) {
    process.stdout.write(JSON.stringify({ ok: true, skipped: true, reason: 'no manifest', source: MANIFEST }, null, 2) + '\n');
    process.exit(0);
  }
  let raw;
  try { raw = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch (e) {
    process.stderr.write(`manifest parse failed: ${e.message}\n`);
    process.exit(2);
  }
  const list = raw && raw.skills !== undefined ? raw.skills : raw;
  let entries;
  if (Array.isArray(list)) entries = list.map((s, i) => [s.id || String(i), s]);
  else if (list && typeof list === 'object') entries = Object.entries(list);
  else {
    process.stderr.write('manifest has no recognisable `skills` object or array\n');
    process.exit(2);
  }
  if (!entries.length) {
    process.stdout.write(JSON.stringify({ ok: true, skipped: true, reason: 'empty manifest', source: MANIFEST }, null, 2) + '\n');
    process.exit(0);
  }

  const missing = [];
  for (const [id, s] of entries) {
    const name = s && (s.slug || s.name);
    if (!name) { missing.push({ id, reason: 'entry has no name' }); continue; }
    const where = s.location || `skills/_archived/${name}`;
    if (!fs.existsSync(path.join(ROOT, where))) { missing.push({ id, name, path: where }); continue; }
    // A hint that tells Claude to Read a SKILL.md must name one that exists.
    for (const m of String(s.restore_hint || '').matchAll(/\b(skills\/[^\s()]+\/SKILL\.md)/g)) {
      if (!fs.existsSync(path.join(ROOT, m[1]))) missing.push({ id, name, path: m[1], reason: 'restore_hint target' });
    }
  }

  const result = {
    ok: missing.length === 0,
    counts: { manifest: entries.length, missing: missing.length },
    missing,
    source: MANIFEST,
  };
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  process.exit(result.ok ? 0 : 1);
}

main();
