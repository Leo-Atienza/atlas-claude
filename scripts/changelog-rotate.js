#!/usr/bin/env node
/**
 * changelog-rotate.js — keep SYSTEM_CHANGELOG.md at its newest KEEP entries (v10.45, audit #22).
 *
 *   node scripts/changelog-rotate.js [--dry]
 *
 * CLAUDE.md requires an entry for every ~/.claude edit, and the 2026-11-06 split to
 * SYSTEM_CHANGELOG-ARCHIVE.md was a one-off, so the live file grew back to 218 KB / 40 entries
 * while the docs said "the last 12". Older entries move to the top of the archive, newest first,
 * byte for byte. Run weekly by the weekly-maintenance scheduled task. Nothing parses either file.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LIVE = process.env.CHANGELOG_LIVE || path.join(ROOT, 'SYSTEM_CHANGELOG.md');
const ARCHIVE = process.env.CHANGELOG_ARCHIVE || path.join(ROOT, 'SYSTEM_CHANGELOG-ARCHIVE.md');
const KEEP = 12;
const ENTRY = /^## \[/m;

// Text before the first "## [" entry, then one string per entry.
function split(text) {
  const first = text.search(ENTRY);
  if (first < 0) return { head: text, entries: [] };
  const entries = text.slice(first).split(/^(?=## \[)/m);
  return { head: text.slice(0, first), entries };
}

function rotate(liveText, archiveText) {
  const live = split(liveText);
  const archive = split(archiveText);
  if (live.entries.length <= KEEP) return null;
  const moved = live.entries.slice(KEEP);
  const last = live.entries[KEEP - 1];
  // Every entry ends with exactly one blank line so the two files join cleanly.
  const tidy = (e) => e.replace(/\s*$/, '') + '\n\n';
  return {
    moved: moved.length,
    live: live.head + live.entries.slice(0, KEEP - 1).join('') + tidy(last).replace(/\n$/, ''),
    archive: archive.head + moved.map(tidy).join('') + archive.entries.join(''),
  };
}

function main() {
  const liveText = fs.readFileSync(LIVE, 'utf8');
  const archiveText = fs.readFileSync(ARCHIVE, 'utf8');
  const out = rotate(liveText, archiveText);
  if (!out) return console.log(`changelog-rotate: ${split(liveText).entries.length} entries, nothing to move (keeps ${KEEP}).`);
  // Self-check before writing: no entry lost or duplicated.
  const count = (t) => (t.match(/^## \[/gm) || []).length;
  const before = count(liveText) + count(archiveText);
  const after = count(out.live) + count(out.archive);
  if (before !== after || count(out.live) !== KEEP) throw new Error(`entry count changed: ${before} → ${after} (live ${count(out.live)})`);
  if (process.argv.includes('--dry')) return console.log(`changelog-rotate (dry): would move ${out.moved} entries; live ${liveText.length} → ${out.live.length} bytes.`);
  fs.writeFileSync(ARCHIVE, out.archive);
  fs.writeFileSync(LIVE, out.live);
  console.log(`changelog-rotate: moved ${out.moved} entries to the archive; live ${liveText.length} → ${out.live.length} bytes, archive ${count(out.archive)} entries.`);
}

if (require.main === module) main();
module.exports = { split, rotate, KEEP };
