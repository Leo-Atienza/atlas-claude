'use strict';
/**
 * crg-refresh.js — post-tool-router module (v10.31). Replaces the inline settings.json
 * shell row `[ -f .code-review-graph/graph.db ] && (uvx code-review-graph update &)`
 * that spawned a bash process after every Write/Edit. Same behaviour, no shell:
 * when the project has a code-review-graph database, refresh it detached.
 * Returns null always; fail-open.
 *
 * v10.74.2: the detached job is this file run as `--update <cwd>`, which runs uvx
 * with spawnSync + windowsHide. A detached shell spawn has no console, so the
 * program it starts opened its own visible window on Windows.
 */
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit']);

function run(data) {
  if (!EDIT_TOOLS.has(data.tool_name)) return null;
  const cwd = data.cwd || process.cwd();
  if (!fs.existsSync(path.join(cwd, '.code-review-graph', 'graph.db'))) return null;
  try {
    spawn(process.execPath, [__filename, '--update', cwd], { detached: true, stdio: 'ignore' }).unref();
  } catch (_) { /* fail-open */ }
  return null;
}

module.exports = { run };

if (require.main === module && process.argv[2] === '--update') {
  spawnSync('uvx', ['code-review-graph', 'update'], { cwd: process.argv[3], stdio: 'ignore', windowsHide: true, shell: process.platform === 'win32' });
}
