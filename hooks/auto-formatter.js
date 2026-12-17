#!/usr/bin/env node
/**
 * auto-formatter.js — PostToolUse module (v10.31, 2026-11-06, audit F24).
 *
 * Replaces the inline settings.json shell row that ran the WHOLE-PROJECT formatter
 * (`npm run format` / `dart format .` / `ruff format .` / `cargo fmt`) after every
 * Write/Edit. Now only the edited file is formatted, with the formatter the
 * project already has:
 *   .dart  + pubspec.yaml            → dart format <file>
 *   js/ts/css/md/json/yaml + prettier in package.json deps or a .prettierrc → npx prettier --write <file>
 *   same + @biomejs/biome in deps    → npx biome format --write <file>
 *   .py    + pyproject.toml          → ruff format <file>   (uvx ruff when ruff is not on PATH)
 *   .rs    + Cargo.toml              → rustfmt <file>
 * A project whose "format" script is not prettier/biome is left alone (the old row
 * would have reformatted every file in it). Silent: returns null, never injects.
 * Bounded: one spawn, 10 s timeout, stdio ignored. Fail-open.
 *
 * v10.36 (audit 2026-11-06 #22): on Windows the command goes through cmd.exe (npx/dart are
 * .cmd/.bat shims), which split the old unquoted path at every space — nothing in a
 * folder with a space in its name was ever formatted — and made a missing `ruff` exit 1 instead of ENOENT, so
 * the uvx fallback never fired. Now each argument is quoted for cmd.exe, a path cmd.exe cannot
 * quote (% or ") is skipped, and ruff vs uvx is decided from PATH before the spawn.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { readStdin, isHookEnabled } = require('./lib');

const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit']);
const PRETTIER_EXTS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.css', '.scss', '.json', '.md', '.yaml', '.yml', '.html', '.vue', '.svelte']);
const TIMEOUT_MS = 10000;

function has(cwd, rel) { try { return fs.existsSync(path.join(cwd, rel)); } catch { return false; } }
function pkgDeps(cwd) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
    return { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  } catch { return null; }
}
function hasPrettierRc(cwd) {
  try { return fs.readdirSync(cwd).some((n) => /^\.prettierrc(\..+)?$|^prettier\.config\./.test(n)); } catch { return false; }
}
// Is `name` an executable on PATH (with a PATHEXT suffix on Windows)? Decided before the spawn,
// because under cmd.exe a missing program exits 1 instead of raising ENOENT.
function onPath(name) {
  const exts = process.platform === 'win32' ? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';') : [''];
  return String(process.env.PATH || '').split(path.delimiter).some((dir) => dir && exts.some((ext) => {
    try { return fs.statSync(path.join(dir, name + ext)).isFile(); } catch { return false; }
  }));
}
// One cmd.exe command line: an argument with anything but plain path characters is wrapped in
// double quotes, which keep spaces and & | < > ^ ( ) literal. cmd.exe still expands %VAR% inside
// quotes and a " cannot be escaped, so such an argument returns null (the file is left alone).
function cmdLine(args) {
  if (args.some((a) => /[%"]/.test(a))) return null;
  return args.map((a) => (/^[\w\-.\/\\:@+]+$/.test(a) ? a : `"${a}"`)).join(' ');
}

/** The formatter command for this file in this project, or null. */
function formatterFor(cwd, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.dart') return has(cwd, 'pubspec.yaml') ? ['dart', 'format', filePath] : null;
  if (ext === '.py') return has(cwd, 'pyproject.toml') ? [...(onPath('ruff') ? ['ruff'] : ['uvx', 'ruff']), 'format', filePath] : null;
  if (ext === '.rs') return has(cwd, 'Cargo.toml') ? ['rustfmt', filePath] : null;
  if (!PRETTIER_EXTS.has(ext)) return null;
  const deps = pkgDeps(cwd);
  if (!deps) return null;
  if ('prettier' in deps || hasPrettierRc(cwd)) return ['npx', '--no-install', 'prettier', '--write', filePath];
  if ('@biomejs/biome' in deps) return ['npx', '--no-install', 'biome', 'format', '--write', filePath];
  return null;
}

function run(data) {
  if (!EDIT_TOOLS.has(data.tool_name)) return null;
  const filePath = String((data.tool_input && data.tool_input.file_path) || '');
  const cwd = data.cwd || process.cwd();
  if (!filePath || !fs.existsSync(filePath)) return null;
  const rel = path.relative(cwd, filePath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null; // outside the project: not ours to format
  const cmd = formatterFor(cwd, filePath);
  if (!cmd) return null;
  try {
    if (process.platform === 'win32') {
      const line = cmdLine(cmd);   // one string, no args array: nothing for cmd.exe to re-split
      if (line) spawnSync(line, { cwd, stdio: 'ignore', timeout: TIMEOUT_MS, shell: true });
    } else {
      spawnSync(cmd[0], cmd.slice(1), { cwd, stdio: 'ignore', timeout: TIMEOUT_MS });
    }
  } catch (_) { /* fail-open: an unformatted file is not an error */ }
  return null;
}

module.exports = { run, formatterFor, cmdLine };

if (require.main === module) {
  if (!isHookEnabled('auto-formatter')) process.exit(0);
  readStdin((data) => { run(data || {}); });
}
