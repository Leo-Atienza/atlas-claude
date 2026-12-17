#!/usr/bin/env node
/**
 * release-notes.js — list the `Changelog:` lines of every commit since the last release
 * (v10.22, harvest finding 52). Convention from mifi/lossless-cut AGENTS.md and
 * script/releaseNotes.ts (GPL-2.0, so the idea only; re-implemented): a commit that changes
 * what users see carries one `Changelog: <what a user notices>` line (skills/RULES-GIT.md).
 *
 *   node release-notes.js          since the newest v* tag (the whole history when there is none)
 *   node release-notes.js <ref>    since <ref>
 *
 * Prints one "- " bullet per line, oldest first. Exit 1 when the range has none, 2 outside a repo.
 */
'use strict';
const { execFileSync } = require('child_process');

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

try {
  let since = process.argv[2];
  if (!since) {
    try { since = git('describe', '--tags', '--abbrev=0', '--match', 'v*'); } catch { since = ''; } // no tag yet
  }
  const log = git('log', '--reverse', '--format=%B', ...(since ? [`${since}..HEAD`] : []));
  const notes = [...log.matchAll(/^changelog\s*:\s*(.+)$/gim)].map((m) => `- ${m[1].trim()}`);
  console.log(notes.length ? notes.join('\n') : `no Changelog: lines since ${since || 'the first commit'}`);
  process.exit(notes.length ? 0 : 1);
} catch (e) {
  console.error(`release-notes: ${(e.stderr || e.message).toString().trim()}`);
  process.exit(2);
}
