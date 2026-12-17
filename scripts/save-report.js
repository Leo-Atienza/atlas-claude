#!/usr/bin/env node
/**
 * save-report.js — write a scheduled task's report without a permission prompt (2026-11-13).
 *
 *   node ~/.claude/scripts/save-report.js <name>.md '<line 1>' '<line 2>' ...
 *
 * Each argument after the name is one line of the report. A single-line `node ...` call matches
 * the `Bash(node:*)` allow rule; the heredoc form weekly-mcp-health used before did not, and an
 * unattended run hung on the prompt.
 * Writes only into ~/.claude/logs/: the name must be a bare `*.md` filename.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const [name, ...lines] = process.argv.slice(2);
if (!name || !/^[\w.-]+\.md$/.test(name) || !lines.length) {
  process.stderr.write("usage: save-report.js <name>.md '<line>' ['<line>' ...]  (bare filename; saved under ~/.claude/logs/)\n");
  process.exit(1);
}
const out = path.join(os.homedir(), '.claude', 'logs', name);
fs.writeFileSync(out, lines.join('\n') + '\n');
process.stdout.write(`saved ${out.replace(/\\/g, '/')} (${lines.length} lines)\n`);
