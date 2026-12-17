#!/usr/bin/env node
// Proof harness for hooks/bash-safety-gate.js — the Node port of cctools bash_hook.py.
//
// Layers:
//   1. py() fidelity — the Python-regex semantics the port depends on
//   2. command_utils port — every case from test_command_utils.py
//   3. rm-guard — every case from test_rm_block_hook.py, the quote-blind quirks, the
//      v10.15.2 newline rule (a newline separates commands exactly like `;`), and declared
//      divergence #5 (rm behind a keyword or group opener: `do rm`, `then rm`, `(rm x)`, `{ rm x; }`)
//   3b. inline-code delete (declared divergence #4, 2026-11-06) — every listed launcher, flag
//      and delete call on the deny side; scripts run by name, read/write/rename code and text
//      that only names a delete call on the allow side; the scheduled-task commands, verbatim
//   4. env / secret / routine-git / git add / commit / checkout pure paths (no git spawn)
//   4b. alias-spawn short-circuit (v10.15.1) — the inert-rc allowlist, bash's `~`
//       resolution, and a spy on spawnSync proving the shell runs exactly when needed
//   5. end-to-end — the real hook process, exact envelopes, counters, bypass log
//   6. --diff — Python vs Node on a ~300-payload corpus in one sandbox (two temp home
//      pairs — alias rc and inert rc — a dirty and a clean git repo, session flag files);
//      asserts identical exit code + parsed stdout per payload and identical counter
//      files at the end. Newline payloads are declared divergence #1 (v10.15.2):
//      the reference is handed the same command with `;` for every `\n`, and each such
//      payload also runs as its `;`-variant through both gates. Wrapped-rm payloads are
//      declared divergence #2 (v10.19): the reference is handed the bare `rm` form in
//      RM_RESOLVED. Env path-shape payloads are declared divergence #3 (v10.31, F18): the
//      reference denies `grep "process.env" x` as .env access, the Node gate approves it —
//      asserted as node=approve / py=deny for every ENV_PATH_ONLY command. Inline-delete
//      payloads are declared divergence #4: the reference has no such check — asserted as
//      node=deny (exact reason) / py=approve for every INLINE_DELETE_ONLY command, and the Node
//      counter file's extra `check_inline_delete` key must equal that count before it is dropped.
//      Keyword payloads are declared divergence #5: the reference never looks past `do` / `then` /
//      `(` / `{` / `!` — asserted as node=deny (exact rm reason) / py=approve for every
//      RM_BEHIND_KEYWORD command, and the Node rm block count must exceed the reference's by that many.
//
// Usage: node hooks/bash-safety-gate.test.js [--unit | --diff]   (default: both)
// The sandbox lives under os.tmpdir() and is removed at the end (fixtures only —
// created by this file). Nothing here touches ~/.claude/logs.
//
// Secret-shaped fixtures are assembled at runtime (join) so this file never
// contains a literal that the Write-side security gate would refuse.
'use strict';

delete process.env.ATLAS_HOOK_FIXTURE; // the suite asserts on the block counter, which a probe does not write (WP0.5)
const fs = require('fs');
const os = require('os');
const path = require('path');
const childProcess = require('node:child_process');

// Spy on the alias-table shell spawn (`$SHELL -c '… alias'`), installed before the
// gate binds spawnSync at load — layer 4b asserts the shell runs exactly when needed.
const realSpawnSync = childProcess.spawnSync;
const aliasShellSpawns = [];
childProcess.spawnSync = function spiedSpawnSync(file, args) {
  if (Array.isArray(args) && args[0] === '-c' && /; alias$/u.test(String(args[1]))) aliasShellSpawns.push(file);
  return realSpawnSync.apply(this, arguments);
};
const { spawnSync } = childProcess;

const HOOKS = __dirname;
const HOOK = path.join(HOOKS, 'bash-safety-gate.js');
const PY_HOOK = path.join(HOOKS, 'cctools-safety-hooks', 'bash_hook.py');
const gate = require(HOOK);

const args = process.argv.slice(2);
const RUN_UNIT = args.includes('--unit') || !args.includes('--diff');
const RUN_DIFF = args.includes('--diff') || !args.includes('--unit');

let pass = 0;
let fail = 0;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (name, got, want) => {
  const ok = same(got, want);
  ok ? pass++ : fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`);
};
const section = (title) => console.log(`\n--- ${title} ---`);

// Secret-shaped fixtures, assembled so no literal appears in this source file.
const j = (...parts) => parts.join('');
const AWS_KEY = j('AKIA', 'ABCDEFGH', 'IJKLMNOP');
const GHP = j('ghp_', 'a'.repeat(36));
const GHO = j('gho_', 'a'.repeat(36));
const OPENAI = j('sk-', 'a'.repeat(48));
const PW_LINE = j('pass', 'word: ', "'supersecret1'");
const PW_EXPORT = j('pass', 'word=', '"hunter2hunter2"');
const DB_URL = j('postgres', '://user:pass', '@host/db');
const SLACK = j('xoxb-', '1234567890', '-abcdef');
const PEM_RSA = j('-----BEGIN RSA ', 'PRIVATE KEY-----');
const PEM_SSH = j('-----BEGIN OPENSSH ', 'PRIVATE KEY-----');
const API_KEY_LINE = j('api_', "key = '", 'A'.repeat(40), "'");

// Declared divergence #2 (v10.19): command → the bare `rm` form the reference is handed.
// The Node gate must give each command the same decision, reason and counters that the
// reference gives the bare form.
const RM_RESOLVED = new Map([
  ['sudo rm x', 'rm x'], ['xargs rm', 'rm'], ['"rm" x', 'rm x'], ['\\rm x', 'rm x'], ['FOO=1 rm x', 'rm x'],
  ['env FOO=1 rm x', 'rm x'], ['timeout 5 rm x', 'rm x'], ['nice -n 10 rm x', 'rm x'], ['sudo nice rm x', 'rm x'],
  ['command rm x', 'rm x'], ['ls | xargs -I {} rm {}', 'ls | rm {}'], ['/usr/bin/rm.exe x', 'rm x'],
  ['bash -c "rm x"', 'rm x'], ["sh -lc 'sudo rm x'", 'rm x'], ['eval "rm x"', 'rm x'],
  ["find . -name '*.tmp' -delete", 'rm x'], ['find . -exec rm {} +', 'rm x'], ['git status; sudo rm x', 'git status; rm x'],
]);

// Declared divergence #3 (v10.31, audit F18): commands the reference denies as ".env access"
// because it is token-blind (`process.env` reads as the file `.env`) and the Node gate now
// allows (only a path-shaped `.env` token counts; a text tool's quoted pattern and an eval
// program are text). The differential asserts node=approve AND py=deny for each.
const ENV_PATH_ONLY = new Set([
  'grep -n "process.env" hooks/lib.js', 'grep "process.env"', 'rg "process.env.FOO" src/',
  'cat foo.js | node -e "process.env.X"', 'head -3 x; echo process.env.SHELL',
]);

// Declared divergence #4 (2026-11-06): inline code that deletes. The reference has no such check
// and approves each command; the Node gate denies it with exactly INLINE_REASON. Single-line on
// purpose: a newline payload would also run as its `;`-variant through the parity path.
const INLINE_DELETE_ONLY = new Set([
  `node -e "require('fs').rmSync('dist', { recursive: true, force: true })"`,
  `node -e "const fs = require('fs'); fs.unlink('a.txt', () => {})"`,
  `node --eval="require('fs').unlinkSync('a.txt')"`,
  `python -c "import shutil; shutil.rmtree('build')"`,
  `python3 -c "from pathlib import Path; Path('a.txt').unlink()"`,
  `py -c "import os; os.remove('a.txt')"`,
  `bun -e "require('fs').rmdirSync('empty')"`,
  `deno eval "Deno.removeSync('dist', { recursive: true })"`,
  `cd app && sudo node -e "require('fs').rmSync('dist')"`,
  `echo $(node -e "require('fs').rmSync('dist')")`,
  `bash -c "node -e \\"require('fs').rmSync('dist')\\""`,
  `for d in a b; do node -e "require('fs').rmSync(process.argv[1])" "$d"; done`,
]);
const INLINE_REASON = gate.checkInlineDelete(`node -e "require('fs').rmSync('x')"`)[1];

// Declared divergence #5 (2026-11-06): rm behind a shell keyword or group opener. The reference
// approves each command; the Node gate denies it with exactly the rm reason. The last one is the
// quote-blind cost: a `|` inside the grep pattern splits it and exposes `elif rm`.
const RM_BEHIND_KEYWORD = new Set([
  'for f in *.tmp; do rm "$f"; done', 'if true; then rm x; fi', 'if x; then a; else rm y; fi',
  'if x; then a; elif rm y; then b; fi', 'while rm x; do :; done', '! rm x', '(rm x)', '( rm x )', '{ rm x; }',
  'time (rm x)', 'true && (rm x)', 'do FOO=1 rm x', 'then bash -c "rm x"', 'grep -rn "else rm\\|elif rm" scripts/',
]);

// The inline-code commands of scheduled-tasks/*/SKILL.md, verbatim as of 2026-11-06 21:27 (fenced
// blocks dedented, as they run). Each must pass the whole gate — they append, read, write and move.
const SCHEDULED_TASK_COMMANDS = [
  ['nightly-local-llm-evals log append', `node -e "require('fs').appendFileSync('~/.claude/logs/local-llm-evals.log', new Date().toISOString().slice(0, 19) + 'Z ' + process.argv[1] + String.fromCharCode(10))" "<text>"`],
  ['weekly-wiki-lint log append', `node -e "require('fs').appendFileSync('~/Documents/Wiki/wiki/log.md', process.argv[1] + String.fromCharCode(10))" "| <YYYY-MM-DD> | lint | - | <N> issues found |"`],
  ['weekly-validator-sweep log append', `node -e "require('fs').appendFileSync('~/.claude/logs/validator-sweep.jsonl', process.argv[1] + String.fromCharCode(10))" '<the JSON line>'`],
  ['weekly-graph-sync detect', `cd ~/Documents/Wiki/wiki && python3 -c "from graphify.detect import detect_incremental; from pathlib import Path; import json; print(json.dumps(detect_incremental(Path('.'))))"`],
  ['weekly-graph-sync temp files moved to the trash', `cd ~/Documents/Wiki/wiki && python3 -c "import pathlib, shutil, time; t = pathlib.Path('C:/tmp/trash'); t.mkdir(parents=True, exist_ok=True); s = str(int(time.time())); n = [shutil.move(str(p), str(t / (p.name + '-' + s))) for p in pathlib.Path('.').glob('.graphify_*') if p.is_file()]; print(len(n), 'graphify temp files moved to C:/tmp/trash')"`],
  ['weekly-mcp-health tool-health read (multi-line)', `node -e "
const fs = require('fs');
const os = require('os');
const path = require('path');
const healthPath = path.join(os.homedir(), '.claude', 'logs', 'tool-health.json');
const h = JSON.parse(fs.readFileSync(healthPath, 'utf8')).tools;
const NOW = Date.now();
const D7 = 7 * 24 * 3600 * 1000;
const D2 = 2 * 24 * 3600 * 1000;
const flagged = [];
for (const [name, t] of Object.entries(h)) {
  const last7 = (t.failures || []).filter(f => NOW - new Date(f).getTime() <= D7).length;
  const last48h = (t.failures || []).some(f => NOW - new Date(f).getTime() <= D2);
  const streak = t.consecutive_streak || 0;
  if (last7 >= 5 || streak >= 3 || last48h) {
    flagged.push({ name, last7, streak, last_failure: t.last_failure, is_mcp: !!t.is_mcp });
  }
}
flagged.sort((a, b) => b.last7 - a.last7 || b.streak - a.streak);
console.log(JSON.stringify(flagged, null, 2));
"`],
  ['weekly-mcp-health report write (heredoc)', `node -e "require('fs').writeFileSync(process.argv[1], require('fs').readFileSync(0, 'utf8'))" "~/.claude/logs/mcp-health-report-<YYYY-MM-DD>.md" <<'EOF'
<the report>
EOF`],
];

// ASCII inputs for the tier-equivalence sweep (layer 1): every shape the checks see.
const ASCII_SWEEP_CORPUS = [
  'rm foo', 'rm', '/bin/rm x', '/usr/bin/rmdir x', 'ls -la', 'echo hello', 'cat .env', 'CAT .ENV', 'cat app/.env', 'cat .envrc',
  'grep KEY .env', 'echo X >> .env', "sed -i 's/a/b/' .env", 'find . -name ".env"', 'cat env', 'cat env; ls', 'less env', 'code .env',
  'git status', 'git status\n', ' git status ', 'git log --oneline -20', 'git commit -m "x"', 'git commit -S -m "x"', 'git commit -am "x"',
  'git commit -a', 'git commit --amend', 'git add -A', 'git add --all', 'git add .', 'git add ../', 'git add ../x/', 'git add *.py',
  'git add tracked.txt', 'git add sub/', 'git add ./x', 'git add -- x', 'git add -aX', 'git add -u', 'git push', 'git push --force',
  'git fetch --force', 'git reset --hard', 'git rebase main', 'git clean -fd', 'git checkout -- .', 'git checkout --ours x',
  'git checkout -f main', 'git checkout -b feat', 'git checkout .', 'git checkout main -- file', 'git remote', 'git remote -v',
  'git remote add o u', 'git branch', 'git branch -D x', 'git stash list', 'git tag', 'git tag -l', 'git worktree list',
  'git submodule status', 'gitx status', 'git commit -m "x" --amend', 'git commit -am "x"; rm y', 'echo "x" > .env', 'printf "x" > .env',
  'curl -H "Authorization: token" https://x', 'echo AKIA', 'export FOO=bar', '-----BEGIN RSA', 'x--force', 'git checkout --', 'git add -A\n',
  'a\tb\x1cc', 'foo$', 'foo\n', '', ' ', 'rm x\r\n', '&& rm x', 'grep -n "a\\|rm guard" file',
];

// ── sandbox ──────────────────────────────────────────────────────────
// Two home pairs (Node and Python must not write the same counter file) — one with an
// rc file defining aliases, one inert — plus a dirty and a clean git repo.
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-'));
const posix = (p) => p.replace(/\\/g, '/');
const ALIAS_RC = "alias gco='git checkout'\nalias del='rm -rf'\nalias gs=\"git status\"\n";
// The rc shape on this machine: comments + exports only. Under it the Node gate skips
// the alias-table shell spawn (v10.15.1) while the Python still spawns — both must decide alike.
const INERT_RC = '# Claude\nexport MAX_THINKING_TOKENS=31999\n# note\nexport CLAUDE_CODE_DISABLE_ADAPTIVE_THINKING=1\n';
// Shell-aware fixtures ([10.15.5]): both gates source ~/.zshrc when $SHELL is zsh and
// ~/.bashrc otherwise, and the v10.15.1 inert-rc short-circuit is bash-only — so the
// sandbox homes get the rc file the shell under test will read, and the "no spawn"
// expectation holds only for bash. Run with SHELL=/usr/bin/zsh (WSL) to cover that branch.
const SHELL_IS_ZSH = /zsh/.test(process.env.SHELL || '');
const SHELL_IS_BASH = /(^|[\\/])bash(\.exe)?$/i.test(process.env.SHELL || '/bin/bash');
const RC_FILE = SHELL_IS_ZSH ? '.zshrc' : '.bashrc';
function makeHome(name, rc = ALIAS_RC) {
  const home = path.join(SANDBOX, name);
  fs.mkdirSync(path.join(home, '.claude', 'logs'), { recursive: true });
  fs.writeFileSync(path.join(home, RC_FILE), rc);
  return home;
}
const HOME_NODE = makeHome('home-node');
const HOME_PY = makeHome('home-py');
const HOMES_INERT = { node: makeHome('home-node-inert', INERT_RC), py: makeHome('home-py-inert', INERT_RC) };

function git(cwd, ...a) {
  const r = spawnSync('git', a, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')} failed in ${cwd}: ${r.stderr}`);
  return r.stdout;
}
function write(cwd, rel, content) {
  const p = path.join(cwd, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}
function makeRepo(name, dirty) {
  const cwd = path.join(SANDBOX, name);
  fs.mkdirSync(cwd, { recursive: true });
  git(cwd, '-c', 'init.defaultBranch=main', 'init', '-q');
  git(cwd, 'config', 'user.email', 'bsg@test');
  git(cwd, 'config', 'user.name', 'bsg');
  git(cwd, 'config', 'core.autocrlf', 'false');
  const tracked = ['tracked.txt', 'sub/a.txt', 'sub/b.txt', 'keep/k.txt'];
  for (let i = 1; i <= 7; i++) tracked.push(`many/f${i}.txt`);
  for (const f of tracked) write(cwd, f, 'v1\n');
  git(cwd, 'add', ...tracked);
  git(cwd, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init');
  if (dirty) {
    write(cwd, 'tracked.txt', 'v2\n');
    write(cwd, 'sub/a.txt', 'v2\n');
    for (let i = 1; i <= 7; i++) write(cwd, `many/f${i}.txt`, 'v2\n');
    write(cwd, 'new.txt', 'new\n');
    write(cwd, 'fresh/n1.txt', 'new\n');
  }
  return cwd;
}
const DIRTY = makeRepo('dirty', true);
const CLEAN = makeRepo('clean', false);

// Session allow-flags: written where allow-git-toggle.js writes them.
const SID_FLAGS = `bsg-flags-${process.pid}`;
const SID_NONE = `bsg-none-${process.pid}`;
const FLAG_DIR = gate.flagDir();
fs.mkdirSync(FLAG_DIR, { recursive: true });
const flagFiles = ['staging', 'commit'].map((n) => path.join(FLAG_DIR, `allow-git-${n}.${SID_FLAGS}`));
for (const f of flagFiles) fs.writeFileSync(f, SID_FLAGS);

// A shell for the alias loader: inherit SHELL, else Git bash if present.
const GIT_BASH = 'C:\\Program Files\\Git\\bin\\bash.exe';
const SHELL = process.env.SHELL || (fs.existsSync(GIT_BASH) ? GIT_BASH : '/bin/bash');
const shellProbe = spawnSync(SHELL, ['-c', 'echo ok'], { encoding: 'utf8', timeout: 5000 });
const SHELL_OK = !shellProbe.error && /ok/.test(shellProbe.stdout || '');

function runProcess(kind, payload, { cwd = DIRTY, env = {}, homes = null } = {}) {
  const home = homes ? homes[kind] : (kind === 'node' ? HOME_NODE : HOME_PY);
  const spawnEnv = Object.assign({}, process.env, {
    USERPROFILE: home,             // Node os.homedir() and Python expanduser('~') on Windows
    HOME: posix(home),             // bash's `~` for the alias loader
    SHELL,
    CLAUDE_PLUGIN_ROOT: path.join(HOOKS, 'cctools-safety-hooks'),
    CLAUDE_SESSION_ID: 'bsg-test',
    ATLAS_HOOK_PROFILE: 'standard',
  });
  delete spawnEnv.BYPASS_SAFETY_HOOKS;
  delete spawnEnv.ATLAS_DISABLE_GIT_ALLOWLIST;
  Object.assign(spawnEnv, env);
  const input = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const r = kind === 'node'
    ? spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8', env: spawnEnv, cwd, timeout: 20000 })
    : spawnSync('python', [PY_HOOK], { input, encoding: 'utf8', env: spawnEnv, cwd, timeout: 20000 });
  let parsed = null;
  try { parsed = JSON.parse(r.stdout); } catch (_) { parsed = null; }
  return { status: r.status, parsed, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim(), error: r.error };
}
const bashPayload = (command, sessionId = SID_NONE) => ({
  hook_event_name: 'PreToolUse', session_id: sessionId, tool_name: 'Bash', tool_input: { command },
});
const decision = (parsed) => {
  if (!parsed) return null;
  if (parsed.hookSpecificOutput) return parsed.hookSpecificOutput.permissionDecision;
  return parsed.decision;
};
const readCounts = (home) => {
  try { return JSON.parse(fs.readFileSync(path.join(home, '.claude', 'logs', 'safety-hook-counts.json'), 'utf8')); } catch (_) { return null; }
};

// ── 1. py() fidelity ─────────────────────────────────────────────────
if (RUN_UNIT) {
  section('1. py(): Python regex semantics');
  const { py, pyNormalize, pySplit, pySplitOnce, pyStrip } = gate;
  check('\\b is Unicode-aware: é is a word char (no boundary before "cat")', py('\\bcat\\b').test('écat'), false);
  check('\\b still fires after ASCII non-word', py('\\bcat\\b').test('x cat'), true);
  check('\\s includes Python-only \\x1c', py('^rm\\sfoo$').test('rm\x1cfoo'), true);
  check('\\s excludes \\ufeff (JS \\s would include it)', py('\\s').test('\ufeff'), false);
  check('. matches \\r (Python dot excludes only \\n)', py('a.b').test('a\rb'), true);
  check('. does not match \\n', py('a.b').test('a\nb'), false);
  check('$ matches before a final newline', py('foo$').test('foo\n'), true);
  check('$ does not match before two newlines', py('foo$').test('foo\n\n'), false);
  check("\\' identity escape compiles and matches", py('["\\\']x').test("'x"), true);
  check('\\` identity escape compiles', py('[;|&]|\\$\\(|\\`').test('a`b'), true);
  check('[^\\s]+/$ works (class with \\s members)', py('^x\\s+(?!-)[^\\s]+/$').test('x dir/'), true);
  check('IGNORECASE [a-z] matches U+212A KELVIN SIGN like Python', py('[a-z]', 'i').test('\u212A'), true);
  check('[\\.\\w/] class takes Unicode letters', py('^[\\.\\w/]+$').test('../über/'), true);
  check('pyNormalize collapses Python whitespace', pyNormalize('  rm\t\x1c foo\u00a0bar  '), 'rm foo bar');
  check('pySplit on empty', pySplit('   '), []);
  check('pySplitOnce keeps tail whitespace like str.split(None,1)', pySplitOnce('a  b '), ['a', 'b ']);
  check('pySplitOnce drops an all-whitespace tail', pySplitOnce('a   '), ['a']);
  check('pyStrip', pyStrip('\n x \t'), 'x');
  let threw = false;
  try { py('[]]'); } catch (_) { threw = true; }
  check('py() refuses the one class shape it cannot translate', threw, true);
  // Two builds per pattern: ASCII escapes for ASCII input, property classes otherwise.
  check('py(): input-independent pattern is a plain RegExp', py('\\s+x') instanceof RegExp, true);
  check('py(): \\b pattern is a two-tier object', py('\\bcat\\b') instanceof RegExp, false);
  let threwRe = false;
  try { gate.pyRe('\\bcat\\b'); } catch (_) { threwRe = true; }
  check('pyRe() refuses an input-dependent pattern', threwRe, true);
  const tiers = gate.pyTiers('\\bcat\\s+.*\\.env\\b', 'i');
  check('tiers: fast build uses ASCII \\b', tiers.fast.source.startsWith('\\bcat'), true);
  check('tiers: slow build uses property-class lookarounds', tiers.slow.source.includes('\\p{L}'), true);
  check('tiers agree on ASCII input', tiers.fast.test('CAT .ENV'), tiers.slow.test('CAT .ENV'));
  // Sweep: every pattern the module registered, both builds, over an ASCII corpus.
  const registered = gate.PATTERNS.slice();
  const asciiCorpus = ASCII_SWEEP_CORPUS.filter((s) => /^[\x00-\x7f]*$/.test(s));
  let disagreements = 0;
  for (const [src, flags] of registered) {
    const t = gate.pyTiers(src, flags);
    for (const s of asciiCorpus) if (t.fast.test(s) !== t.slow.test(s)) { disagreements++; console.log(`  tier disagreement: /${src}/ on ${JSON.stringify(s)}`); }
  }
  check(`tier sweep: ${registered.length} patterns × ${asciiCorpus.length} ASCII inputs agree`, disagreements, 0);
}

// ── 2. command_utils port (test_command_utils.py) ────────────────────
if (RUN_UNIT) {
  section('2. command_utils port');
  const { extractSubcommands: sub, extractSubshellCommands: shell, extractAllCommands: all, expandCommandAliases: alias } = gate;
  check('sub: empty', sub(''), []);
  check('sub: whitespace', sub('   '), []);
  check('sub: single', sub('ls -la'), ['ls -la']);
  check('sub: &&', sub('cd /tmp && ls'), ['cd /tmp', 'ls']);
  check('sub: ||', sub('test -f file || echo missing'), ['test -f file', 'echo missing']);
  check('sub: ;', sub('echo hello; echo world'), ['echo hello', 'echo world']);
  check('sub: |', sub('echo ok | rm foo'), ['echo ok', 'rm foo']);
  check('sub: pipe chain', sub('cat file | grep pattern | wc -l'), ['cat file', 'grep pattern', 'wc -l']);
  check('sub: &', sub('sleep 1 & rm bar'), ['sleep 1', 'rm bar']);
  check('sub: mixed', sub('cmd1 && cmd2 | cmd3; cmd4 || cmd5 & cmd6'), ['cmd1', 'cmd2', 'cmd3', 'cmd4', 'cmd5', 'cmd6']);
  check('sub: preserves args', sub("git add . && git commit -m 'msg with spaces'"), ['git add .', "git commit -m 'msg with spaces'"]);
  check('sub: && is one operator', sub('cmd1 && cmd2'), ['cmd1', 'cmd2']);
  check('shell: empty', shell(''), []);
  check('shell: none', shell('ls -la'), []);
  check('shell: $()', shell('echo $(whoami)'), ['whoami']);
  check('shell: backtick', shell('echo `whoami`'), ['whoami']);
  check('shell: multiple', shell('$(cmd1) foo $(cmd2)'), ['cmd1', 'cmd2']);
  check('shell: mixed syntax', shell('$(cmd1) and `cmd2`').sort(), ['cmd1', 'cmd2']);
  check('shell: with args', shell('echo $(cat /etc/passwd)'), ['cat /etc/passwd']);
  check('shell: rm in $()', shell('echo $(rm -rf /)'), ['rm -rf /']);
  check('shell: rm in backticks', shell('cat `rm foo`'), ['rm foo']);
  check('shell: nested', shell('echo $(echo $(rm foo))'), ['echo $(rm foo)']);
  check('shell: deeply nested', shell('$(a $(b $(c)))'), ['a $(b $(c))']);
  check('shell: multiple nested', shell('$(cmd1 $(inner1)) $(cmd2 $(inner2))'), ['cmd1 $(inner1)', 'cmd2 $(inner2)']);
  check('shell: Python skip quirk re-finds an inner $() after leading spaces', shell('$(     $(y))'), ['$(y)', 'y']);
  check('shell: code-point indexing (emoji inside)', shell('echo $(echo 🎉 $(rm z))'), ['echo 🎉 $(rm z)']);
  check('all: empty', all(''), []);
  check('all: simple', all('ls -la'), ['ls -la']);
  check('all: chained', all('cmd1 && cmd2 | cmd3'), ['cmd1', 'cmd2', 'cmd3']);
  check('all: subshell', all('echo $(rm foo)'), ['echo $(rm foo)', 'rm foo']);
  check('all: ops + subshell', all('echo $(rm foo) && ls'), ['echo $(rm foo)', 'ls', 'rm foo']);
  // The top-level split is operator-first, so the subshell text itself arrives as
  // two fragments; the Python test only asserts inclusion of the inner commands.
  check('all: ops inside subshell', all('$(cmd1 && cmd2)'), ['$(cmd1', 'cmd2)', 'cmd1', 'cmd2']);
  check('all: pipe bypass', all('echo ok | rm -rf /tmp/x').includes('rm -rf /tmp/x'), true);
  check('all: & bypass', all('sleep 1 & rm foo').includes('rm foo'), true);
  check('all: subshell bypass', all('echo $(rm secret)').includes('rm secret'), true);
  check('all: docstring example', all('cat `echo secret` | grep pass'), ['cat `echo secret`', 'grep pass', 'echo secret']);
  check('sub: newline splits (v10.15.2)', sub('echo a\nrm b'), ['echo a', 'rm b']);
  check('sub: newline with surrounding whitespace and a trailing newline', sub('echo a \n\n  rm b\n'), ['echo a', 'rm b']);
  check('sub: CRLF', sub('echo a\r\nrm b\r\n'), ['echo a', 'rm b']);
  check('sub: newline and ; are the same split', sub('a\nb;c\n\nd'), sub('a;b;c;;d'));
  check('all: newline inside $() — outer split plus the inner commands', all('echo $(echo a\nrm b)'), ['echo $(echo a', 'rm b)', 'echo a', 'rm b']);
  gate.setAliasCacheForTests({});
  check('alias: empty', alias(''), '');
  check('alias: git skipped', alias('git status'), 'git status');
  check('alias: preserves |', alias('git log | grep fix'), 'git log | grep fix');
  check('alias: preserves &', alias('git fetch & git status'), 'git fetch & git status');
  check('alias: preserves all operators', alias('cmd1 && cmd2 || cmd3; cmd4 | cmd5 & cmd6'), 'cmd1 && cmd2 || cmd3; cmd4 | cmd5 & cmd6');
  gate.setAliasCacheForTests({ gco: 'git checkout', gcam: 'git commit -am', del: 'rm -rf' });
  check('alias: docstring example', alias("gco -f && gcam 'msg'"), "git checkout -f && git commit -am 'msg'");
  check('alias: bare alias', alias('gco'), 'git checkout');
  check('alias: path-prefixed token never expanded', alias('./gco -f'), './gco -f');
  check('alias: rm-shaped alias', gate.checkRmCommand(alias('del foo'))[0], true);
  check('alias: newline separator preserved and both lines expanded (v10.15.2)', alias('gco -f\ndel y'), 'git checkout -f\nrm -rf y');
  check('alias: CRLF separator preserved', alias('gco -f\r\ndel y'), 'git checkout -f\r\nrm -rf y');
  gate.setAliasCacheForTests({});
}

// ── 3. rm-guard (test_rm_block_hook.py) ──────────────────────────────
if (RUN_UNIT) {
  section('3. rm-guard');
  const { isRmCommand: is, checkRmCommand: rm } = gate;
  const blocked = (cmd) => rm(cmd)[0];
  check('is: bare rm', is('rm'), true);
  check('is: rm foo.txt', is('rm foo.txt'), true);
  check('is: rm -rf', is('rm -rf /tmp/test'), true);
  check('is: rm -f a b', is('rm -f file1 file2'), true);
  check('is: /bin/rm', is('/bin/rm foo'), true);
  check('is: /usr/bin/rm -rf /', is('/usr/bin/rm -rf /'), true);
  check('is: ls', is('ls'), false);
  check('is: echo rm', is('echo rm'), false);
  check('is: grep rm file', is('grep rm file'), false);
  check('is: firmware', is('firmware'), false);
  check('is: empty', is(''), false);
  check('is: whitespace normalized', is('  rm   foo  '), true);
  check('is: tabs normalized', is('\trm\t-rf\t/'), true);
  check('is: /bin/rmdir is not rm', is('/bin/rmdir x'), false);
  check('direct rm blocked with reason', rm('rm foo.txt'), [true, rm('rm')[1]]);
  check('path rm blocked', blocked('/bin/rm foo') && blocked('/usr/bin/rm -rf /'), true);
  check('safe: ls -la', rm('ls -la'), [false, null]);
  check('safe: git status', blocked('git status'), false);
  check('safe: echo hello', blocked('echo hello'), false);
  check('pipe bypass', blocked('echo ok | rm foo') && blocked('cat file | rm -rf /tmp'), true);
  check('background bypass', blocked('sleep 1 & rm foo') && blocked('cmd & /bin/rm bar'), true);
  check('&& operator', blocked('cd /tmp && rm foo'), true);
  check('|| operator', blocked('test -f x || rm y'), true);
  check('; operator', blocked('echo done; rm foo'), true);
  check('$() subshell', blocked('echo $(rm foo)') && blocked('$(rm -rf /)'), true);
  check('backtick subshell', blocked('echo `rm foo`') && blocked('cat `rm bar`'), true);
  check('complex: pipe chain end', blocked('echo safe | cat | rm evil'), true);
  check('complex: subshell + &&', blocked('echo $(rm foo) && ls'), true);
  check('complex: subshell + &', blocked('$(rm x) & echo done'), true);
  check('nested subshell', blocked('echo $(echo $(rm foo))'), true);
  check('deeply nested subshell', blocked('$(cat $(ls $(rm secret)))'), true);
  const reason = rm('rm foo')[1];
  check('reason mentions TRASH / mv / TRASH-FILES.md', reason.includes('TRASH') && reason.includes('mv') && reason.includes('TRASH-FILES.md'), true);
  check('edge: empty', blocked(''), false);
  check('edge: whitespace only', blocked('   '), false);
  check("edge: rm inside a plain string", blocked("echo 'do not rm this'"), false);
  check('edge: rmdir', blocked('rmdir empty_dir'), false);
  // Quirks the Python has and the port keeps (documented in CLAUDE.md § Filesystem Safety)
  check('quirk: quote-blind — "a\\|rm guard" inside a grep pattern is blocked', blocked('grep -n "a\\|rm guard" file'), true);
  check("quirk: quote-blind — echo 'a | rm b' is blocked", blocked("echo 'a | rm b'"), true);
  // v10.15.2: a newline separates commands exactly like `;` (the one declared divergence from the Python)
  check('newline rule: second-line rm is blocked', blocked('echo x\nrm f'), true);
  check('newline rule: CRLF second line', blocked('echo x\r\nrm f'), true);
  check('newline rule: leading newline', blocked('\nrm f'), true);
  check('newline rule: newline inside $()', blocked('echo $(echo a\nrm b)'), true);
  check('newline rule: quote-blind like `;` — an rm at the start of a quoted line is blocked', blocked("echo 'do not\nrm this'"), true);
  check('newline rule: quote-blind — a heredoc body line starting with rm is blocked', blocked("cat <<'EOF'\nrm foo\nEOF"), true);
  check('newline rule: a backslash-newline continuation is not honoured', blocked('echo \\\nrm foo'), true);
  check('newline rule: rm not at a line start still passes', blocked('echo x\necho rm f'), false);
  check('newline rule: same verdict as the ; form', blocked('echo x\nrm f'), blocked('echo x;rm f'));
  // v10.19 declared divergence #2: the rm check resolves the program a command runs
  check('resolve: sudo rm blocked', blocked('sudo rm x'), true);
  check('resolve: sudo -u root rm blocked', blocked('sudo -u root rm x'), true);
  check('resolve: "rm" x blocked', blocked('"rm" x'), true);
  check('resolve: \\rm x blocked', blocked('\\rm x'), true);
  check('resolve: leading assignment FOO=1 rm blocked', blocked('FOO=1 rm x'), true);
  check('resolve: env FOO=1 rm blocked', blocked('env FOO=1 rm x'), true);
  check('resolve: timeout 5 rm blocked (duration operand skipped)', blocked('timeout 5 rm x'), true);
  check('resolve: nice -n 10 rm blocked (option value skipped)', blocked('nice -n 10 rm x'), true);
  check('resolve: chained wrappers sudo nice rm blocked', blocked('sudo nice rm x'), true);
  check('resolve: command rm blocked', blocked('command rm x'), true);
  check('resolve: command -v rm is a lookup, not a run', blocked('command -v rm'), false);
  check('resolve: xargs rm blocked', blocked('ls | xargs rm'), true);
  check('resolve: xargs -I {} rm {} blocked', blocked('ls | xargs -I {} rm {}'), true);
  check('resolve: xargs -0 rm -f blocked', blocked('ls | xargs -0 rm -f'), true);
  check('resolve: rm.exe blocked', blocked('/usr/bin/rm.exe x'), true);
  check('resolve: bash -c "rm x" blocked', blocked('bash -c "rm x"'), true);
  check("resolve: sh -lc 'sudo rm x' blocked", blocked("sh -lc 'sudo rm x'"), true);
  check('resolve: eval "rm x" blocked', blocked('eval "rm x"'), true);
  check("resolve: sh -c 'echo hi' passes", blocked("sh -c 'echo hi'"), false);
  check('resolve: find -delete blocked', blocked("find . -name '*.tmp' -delete"), true);
  check('resolve: find -exec rm blocked', blocked('find . -exec rm {} +'), true);
  check('resolve: find -print passes', blocked("find . -name '*.tmp' -print"), false);
  check('resolve: git rm passes (staged delete, not rm)', blocked('git rm file.txt'), false);
  check('resolve: rmdir passes', blocked('sudo rmdir empty'), false);
  check('resolve: echo sudo rm passes (no operator)', blocked('echo sudo rm x'), false);
  check('resolve: env alone runs no program', blocked('env'), false);
  // declared divergence #5 (2026-11-06): rm behind a keyword or group opener
  for (const [label, cmd] of [
    ['loop body: do rm', 'for f in *; do rm "$f"; done'], ['then rm', 'if x; then rm y; fi'],
    ['else rm', 'if x; then a; else rm y; fi'], ['elif rm', 'if x; then a; elif rm y; then b; fi'],
    ['if rm (the condition runs)', 'if rm x; then :; fi'], ['while rm', 'while rm x; do :; done'], ['until rm', 'until rm x; do :; done'],
    ['! rm', '! rm x'], ['(rm x), opener glued on', '(rm x)'], ['( rm x ), opener spaced', '( rm x )'], ['{ rm x; }', '{ rm x; }'],
    ['x || { rm y; }', 'x || { rm y; }'], ['true && (rm x)', 'true && (rm x)'], ['(sudo rm x)', '(sudo rm x)'],
    ['time (rm x)', 'time (rm x)'], ['do FOO=1 rm x (assignment after a keyword)', 'do FOO=1 rm x'],
    ['then bash -c "rm x" (nested script after a keyword)', 'then bash -c "rm x"'],
    // the wrappers the request also names — resolved since v10.19 (#2), pinned here
    ['time rm', 'time rm x'], ['builtin rm', 'builtin rm x'], ['exec rm', 'exec rm x'], ['nohup rm', 'nohup rm x'],
    ['env A=1 B=2 rm', 'env A=1 B=2 rm x'], ['find . | xargs rm', 'find . | xargs rm'],
    ['xargs -0 -n 5 rm -f', 'find . -print0 | xargs -0 -n 5 rm -f'],
  ]) check(`keyword/group: ${label} blocked`, blocked(cmd), true);
  for (const [label, cmd] of [
    ['grep -n "do rm" notes.md', 'grep -n "do rm" notes.md'], ['echo "then rm"', 'echo "then rm"'],
    ['echo do rm x (no operator)', 'echo do rm x'], ["a commit message 'then rm …'", "git commit -m 'then rm the temp files'"],
    ['echo "(rm x)"', 'echo "(rm x)"'], ['echo { rm x }', 'echo { rm x }'], ['a loop body without rm', 'for f in *; do echo "$f"; done'],
    ['then echo rm', 'if x; then echo rm; fi'], ['(cd app && ls)', '(cd app && ls)'], ['{ ls; }', '{ ls; }'],
    ['do rmdir', 'for d in a; do rmdir "$d"; done'], ['printf "! rm x"', 'printf "%s\\n" "! rm x"'],
  ]) check(`keyword/group: ${label} passes`, blocked(cmd), false);
  check('quirk: quote-blind — a | inside a grep pattern still splits, so "\\|elif rm" is blocked like "\\|rm"', blocked('grep -rn "else rm\\|elif rm" scripts/'), true);
  check('quirk: RM is case-sensitive', blocked('RM foo'), false);
  check('leading operator: && rm x blocked', blocked('&& rm x'), true);
  check('rm\\x1cfoo blocked (Python whitespace)', blocked('rm\x1cfoo'), true);
  check('\\ufeffrm foo passes (BOM is not Python whitespace)', blocked('\ufeffrm foo'), false);
  check('rm\\u00a0foo blocked (NBSP is Python whitespace)', blocked('rm\u00a0foo'), true);
}

// \u2500\u2500 3b. inline-code delete (declared divergence #4) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
if (RUN_UNIT) {
  section('3b. inline-code delete (node -e / python -c / deno eval / bun -e)');
  const inl = (cmd) => gate.checkInlineDelete(cmd)[0];
  const DENY = [
    // node: each listed delete call
    ['rmSync', `node -e "require('fs').rmSync('dist', { recursive: true, force: true })"`],
    ['rmdirSync', `node -e "require('fs').rmdirSync('empty')"`],
    ['unlinkSync', `node -e "require('fs').unlinkSync('a.txt')"`],
    ['fs.rm( after a quoted ; (the quote-blind split cuts the code there)', `node -e "const fs = require('fs'); fs.rm('dist', { recursive: true }, () => {})"`],
    ['fs.rmdir(', `node -e "const fs = require('fs'); fs.rmdir('empty', () => {})"`],
    ['fs.unlink(', `node -e "const fs = require('fs'); fs.unlink('a.txt', () => {})"`],
    ['fsp.rm(', `node -e "const fsp = require('fs/promises'); fsp.rm('dist', { recursive: true })"`],
    ['promises.rm(', `node -e "require('fs').promises.rm('dist', { recursive: true })"`],
    ['promises.unlink(', `node -e "require('fs').promises.unlink('a.txt')"`],
    ['destructured rmSync', `node -e "const { rmSync } = require('fs'); rmSync('dist')"`],
    ['uncalled unlinkSync passed as a callback', `node -e "['a', 'b'].forEach(require('fs').unlinkSync)"`],
    // node flag forms
    ['--eval', `node --eval "require('fs').unlinkSync('a.txt')"`],
    ['--eval=CODE', `node --eval="require('fs').unlinkSync('a.txt')"`],
    ['-p', `node -p "require('fs').rmSync('a.txt')"`],
    ['--print', `node --print "require('fs').rmSync('a.txt')"`],
    ['-pe', `node -pe "require('fs').rmSync('a.txt')"`],
    ['an option before -e', `node --input-type=module -e "import { rmSync } from 'node:fs'; rmSync('dist')"`],
    ['-r <file.js> before -e', `node -r ./setup.js -e "require('fs').rmSync('dist')"`],
    ['2>&1 before -e', `node 2>&1 -e "require('fs').rmSync('dist')"`],
    // quoting the quote-blind split cannot see
    ['single-quoted code', `node -e 'require("fs").rmSync("dist")'`],
    ['escaped double quotes', 'node -e "require(\\"fs\\").rmSync(\\"dist\\")"'],
    ['multi-line code (newlines inside the quotes)', `node -e "\nconst fs = require('fs');\nfs.rmSync('dist', { recursive: true });\n"`],
    ['backslash-newline before the code', `node -e \\\n  "require('fs').rmSync('dist')"`],
    // the rm check's positions
    ['after &&', `cd app && node -e "require('fs').rmSync('dist', { recursive: true })"`],
    ['on a second line', `echo start\nnode -e "require('fs').unlinkSync('a.txt')"`],
    ['at the end of a pipe', `echo a.txt | node -e "require('fs').unlinkSync(require('fs').readFileSync(0, 'utf8').trim())"`],
    ['sudo', `sudo node -e "require('fs').rmSync('dist')"`],
    ['timeout 5', `timeout 5 node -e "require('fs').rmSync('dist')"`],
    ['FOO=1 assignment prefix', `FOO=1 node -e "require('fs').rmSync('dist')"`],
    ['xargs', `ls | xargs node -e "require('fs').rmSync(process.argv[1])"`],
    ['/usr/bin/node', `/usr/bin/node -e "require('fs').rmSync('dist')"`],
    ['node.exe', `node.exe -e "require('fs').rmSync('dist')"`],
    ['quoted "node"', `"node" -e "require('fs').rmSync('dist')"`],
    ['Windows path (PowerShell)', `C:\\nodejs\\node.exe -e "require('fs').rmSync('dist')"`],
    ['quoted Windows path with a space behind &', `& "C:\\Program Files\\nodejs\\node.exe" -e "require('fs').rmSync('dist')"`],
    ['inside $()', `echo $(node -e "require('fs').rmSync('dist')")`],
    ['inside backticks', 'echo `node -e "require(\'fs\').rmSync(\'dist\')"`'],
    ['bash -c with escaped quotes', `bash -c "node -e \\"require('fs').rmSync('dist')\\""`],
    ['bash -c with a ; in its script', `bash -c "cd app; node -e \\"require('fs').rmSync('dist')\\""`],
    ['sudo bash -lc around python -c', `sudo bash -lc 'python3 -c "import shutil; shutil.rmtree(\\"build\\")"'`],
    ['eval', `eval "node -e 'require(\\"fs\\").unlinkSync(\\"a.txt\\")'"`],
    ['a loop body (do …)', `for d in a b; do node -e "require('fs').rmSync(process.argv[1], { recursive: true })" "$d"; done`],
    ['then …', `if true; then python -c "import shutil; shutil.rmtree('build')"; fi`],
    ['{ …; } group', `{ node -e "require('fs').rmSync('dist')"; }`],
    ['( … ) subshell group', `(node -e "require('fs').rmSync('dist')")`],
    ['( sudo … ) subshell group', `(sudo node -e "require('fs').rmSync('dist')")`],
    ['! negation', `! node -e "require('fs').rmSync('dist')"`],
    // python: each listed delete call
    ['shutil.rmtree', `python -c "import shutil; shutil.rmtree('build')"`],
    ['os.remove', `python3 -c "import os; os.remove('a.txt')"`],
    ['os.unlink via py', `py -c "import os; os.unlink('a.txt')"`],
    ['os.rmdir', `python -c "import os; os.rmdir('empty')"`],
    ['Path.unlink()', `python -c "from pathlib import Path; Path('a.txt').unlink()"`],
    ['Path.rmdir()', `python -c "from pathlib import Path; Path('empty').rmdir()"`],
    ['from shutil import rmtree', `python -c "from shutil import rmtree; rmtree('build')"`],
    ['uncalled os.remove in map()', `python -c "import os; list(map(os.remove, ['a.txt']))"`],
    // python flag forms
    ['-I -c', `python -I -c "import shutil; shutil.rmtree('build')"`],
    ['-Ic cluster', `python -Ic "import shutil; shutil.rmtree('build')"`],
    ['-X utf8 -c (option value skipped)', `python -X utf8 -c "import os; os.remove('a.txt')"`],
    ['glued -cCODE', `python -c"import os; os.remove('a.txt')"`],
    ['py -3 -c', `py -3 -c "import os; os.remove('a.txt')"`],
    ['python3.12', `python3.12 -c "import os; os.remove('a.txt')"`],
    ['single-quoted python', `python -c 'import os; os.remove("a.txt")'`],
    ['multi-line python', `python -c "\nimport shutil\nshutil.rmtree('build')\n"`],
    // bun, deno
    ['bun -e', `bun -e "require('fs').rmSync('dist')"`],
    ['bun --eval', `bun --eval "require('fs').unlinkSync('a.txt')"`],
    ['deno eval Deno.removeSync', `deno eval "Deno.removeSync('dist', { recursive: true })"`],
    ['deno eval node:fs', `deno eval "import fs from 'node:fs'; fs.rmSync('dist')"`],
    ['deno eval with an option first', `deno eval --ext=ts "await Deno.remove('a.txt')"`],
  ];
  for (const [label, cmd] of DENY) check(`inline deny: ${label}`, inl(cmd), true);
  const ALLOW = [
    ['script file run by name', 'node scripts/x.js'],
    ['script file with its own arguments', 'node scripts/gate-replay.js --days 30'],
    ['node -c is a syntax check, not inline code', 'node -c scripts/x.js'],
    ['renameSync into the trash', `node -e "require('fs').renameSync('a.txt', 'C:/tmp/trash/a.txt-1')"`],
    ['appendFileSync', `node -e "require('fs').appendFileSync('log.txt', 'x')"`],
    ['mkdirSync / writeFileSync / readdirSync', `node -e "const fs = require('fs'); fs.mkdirSync('d', { recursive: true }); fs.writeFileSync('d/x', String(fs.readdirSync('.').length))"`],
    ['os.rename', `python -c "import os; os.rename('a.txt', 'b.txt')"`],
    ['shutil.move into the trash', `python -c "import shutil; shutil.move('a.txt', 'C:/tmp/trash/a.txt-1')"`],
    ['list.remove is not os.remove', `python -c "l = [1, 2]; l.remove(1); print(l)"`],
    ['Set.delete is not a file delete', `node -e "const s = new Set([1]); s.delete(1); console.log(s.size)"`],
    ['os.removexattr is not os.remove', `python -c "import os; os.removexattr('a.txt', 'user.x')"`],
    ['grep names a delete call', 'grep -n "unlinkSync" file.js'],
    ['rg rmtree', 'rg rmtree'],
    ['grep for the inline form, then for the call', 'grep -rn "node -e" scripts/ | grep rmSync'],
    ['echo names it', 'echo "node -e rmSync is blocked"'],
    ['echoed text holding a whole inline delete', `echo "x; node -e \\"require('fs').rmSync(1)\\""`],
    ['a commit message names it', 'git commit -m "gate: deny node -e fs.rmSync and python -c shutil.rmtree"'],
    ['the name only in an argument after the code', `node -e "console.log(process.argv[1])" "rmSync"`],
    ['the name only in a later grep, after the code', `node -e "console.log(1)"; grep -n "unlinkSync" x.js`],
    ['python -m <module> -c <file> is the module\'s option', 'python -m pytest -c pytest.ini'],
    ['deno run <script>', 'deno run -A scripts/x.ts rmtree'],
    ['bash -c without a delete', `bash -c "echo hi; node -e \\"console.log(1)\\""`],
    ['bash <script>', 'bash scripts/x.sh rmtree'],
    ['a loop body without a delete', `for f in a b; do node -e "console.log(process.argv[1])" "$f"; done`],
    ['a # comment line', `# node -e "require('fs').rmSync('x')"`],
    ['empty', ''],
  ];
  for (const [label, cmd] of ALLOW) check(`inline allow: ${label}`, inl(cmd), false);
  check('inline: quirk \u2014 a delete call named in the code\'s own string literal counts (run gate tests from a file)', inl(`node -e "console.log('fs.rmSync(x) is denied')"`), true);
  check('inline: reason says mv to /c/tmp/trash/', INLINE_REASON.startsWith('Blocked: inline code that deletes files') && INLINE_REASON.includes('/tmp/trash/'), true);
  const viaDecide = gate.decide({ tool_name: 'Bash', session_id: SID_NONE, tool_input: { command: `node -e "require('fs').rmSync('dist')"` } });
  check('inline: decide() \u2192 deny envelope, counted under check_inline_delete', [viaDecide.output, viaDecide.bumps],
    [{ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: INLINE_REASON } }, [['check_inline_delete', 'block']]]);
  check('inline: PowerShell tool \u2192 deny', decision(gate.decide({ tool_name: 'PowerShell', tool_input: { command: `node -e "require('fs').rmSync('C:/tmp/x', { recursive: true })"` } }).output), 'deny');
  const both = gate.decide({ tool_name: 'Bash', tool_input: { command: `rm x; node -e "require('fs').rmSync('y')"` } }).output.hookSpecificOutput.permissionDecisionReason;
  check('inline: with rm too \u2192 two numbered reasons, rm first', both.startsWith('Multiple safety checks failed:\n\n1. Instead of using') && both.includes(`2. ${INLINE_REASON}`), true);
  for (const [label, cmd] of SCHEDULED_TASK_COMMANDS) {
    check(`scheduled task: ${label} \u2192 whole gate approves`, gate.decide({ tool_name: 'Bash', session_id: SID_NONE, tool_input: { command: cmd } }).output, { decision: 'approve' });
  }
}

// ── 4. other checks, pure paths ──────────────────────────────────────
if (RUN_UNIT) {
  section('4. env / secrets / routine git / git add / commit / checkout (no git spawn)');
  const env = (c) => gate.checkEnvFileAccess(c)[0];
  check('env: cat .env', env('cat .env'), true);
  check('env: cat app/.env', env('cat app/.env'), true);
  check('env: cat .envrc passes', env('cat .envrc'), false);
  check('env: grep KEY .env', env('grep KEY .env'), true);
  check('env: git commit message mentioning .env is safe', env('git commit -m "add .env"'), false);
  check('env: gh pr create body is safe', env('gh pr create --body "cat .env"'), false);
  check('env: bare "cat env"', env('cat env'), true);
  check('env: cat environment.txt passes', env('cat environment.txt'), false);
  check('env: echo >> .env', env('echo X >> .env'), true);
  check('env: sed -i .env', env("sed -i 's/a/b/' .env"), true);
  check('env: find -name .env', env('find . -name ".env"'), true);
  check('env: ls .env passes (no ls rule)', env('ls .env'), false);
  check('env: node -e process.env alone passes', env('node -e "console.log(process.env.X)"'), false);
  // v10.31 (F18, declared divergence #3): the next two pinned the quote-blind FALSE POSITIVE
  // (`process.env` read as the file `.env`); they now assert the fix. The reference still denies both.
  check('env: cat … | node -e process.env passes (F18: eval program is text, not a path)', env('cat foo.js | node -e "process.env.X"'), false);
  check('env: case-insensitive', env('CAT .ENV'), true);
  check('env: head … process.env.SHELL later in the line passes (F18: not path-shaped)', env('head -3 x; echo process.env.SHELL'), false);
  check('env: F18 grep -n "process.env" <file> passes', env('grep -n "process.env" hooks/lib.js'), false);
  check('env: F18 grep "process.env" passes', env('grep "process.env"'), false);
  check('env: F18 rg "process.env.FOO" src/ passes', env('rg "process.env.FOO" src/'), false);
  check('env: F18 grep "process.env" .env still denied (path after the pattern)', env('grep "process.env" .env'), true);
  check('env: F18 grep -r KEY app/.env.local denied', env('grep -r KEY app/.env.local'), true);
  check('env: F18 cat .env still denied', env('cat .env'), true);
  check('env: F18 cp .env.example .env denied', env('cp .env.example .env'), true);
  check('env: F18 echo $ENV passes', env('echo $ENV'), false);
  check('env: F18 source .venv/bin/activate passes', env('source .venv/bin/activate'), false);
  check('env: F18 node -e "console.log(process.env.X)" passes', env('node -e "console.log(process.env.X)"'), false);
  check('env: F18 ls .env.d/ passes (ls never read contents; matches the reference)', env('ls .env.d/'), false);
  check('env: F18 cat .env.d/x denied (path-shaped .env.<suffix>)', env('cat .env.d/x'), true);
  check('env: F18 quoted path "cat \'.env\'" denied', env("cat '.env'"), true);
  check('env: F18 sed -i on .env denied, sed pattern mentioning .env passes', [env("sed -i 's/a/b/' .env"), env('sed -n "s/process.env/x/p" a.js')], [true, false]);
  check('env: F18 awk pattern passes, awk > .env denied', [env('awk "/process.env/" a.js'), env('awk "{print}" x > .env')], [false, true]);
  check('env: F18 tee .env denied', env('echo x | tee .env'), true);
  check('env: F18 cat .envrc still passes', env('cat .envrc'), false);
  check('env: Unicode \\b — écat x.env passes (é is a word char)', env('écat x.env'), false);
  check('env: Unicode \\b — cat x.envé passes', env('cat x.envé'), false);
  check('env: reason text', gate.checkEnvFileAccess('cat .env')[1].startsWith('Blocked: Direct access to .env files'), true);

  const sec = (c) => gate.checkSecretPatterns(c);
  check('secret: AWS key with echo', sec(`echo "${AWS_KEY}" > creds.txt`)[0], true);
  check('secret: AWS key without a write indicator passes', sec(`export ${AWS_KEY}=1`)[0], false);
  check('secret: private key header always blocked', sec(PEM_RSA)[0], true);
  check('secret: ghp_ token via curl', sec(`curl -H "Authorization: ${GHP}"`)[0], true);
  check('secret: label in reason', sec(`curl -H "Authorization: ${GHP}"`)[1], 'Blocked: Bash command contains what appears to be a GitHub personal access token.\n\nSecrets should never be hardcoded in commands. Use environment variables instead.');
  check("secret: password: 'x' with echo", sec(`echo "${PW_LINE}"`)[0], true);
  check('secret: db connection string with echo', sec(`echo "${DB_URL}"`)[0], true);
  check('secret: plain echo passes', sec('echo hello')[0], false);

  const routine = gate.isRoutineGitCommand;
  check('routine: git status', routine('git status'), true);
  check('routine: git log --oneline -20', routine('git log --oneline -20'), true);
  check('routine: git commit -m "x"', routine('git commit -m "x"'), true);
  check('routine: git commit -S -m "x"', routine('git commit -S -m "x"'), true);
  check('routine: git commit -m x (unquoted) is not', routine('git commit -m x'), false);
  check('routine: git commit -am "x" is not', routine('git commit -am "x"'), false);
  check('routine: git add file && git commit -m "x"', routine('git add tracked.txt && git commit -m "x"'), true);
  check('routine: git add . is not', routine('git add .'), false);
  check('routine: git add -A is not', routine('git add -A'), false);
  check('routine: git add ./x is', routine('git add ./x'), true);
  check('routine: git push is not', routine('git push'), false);
  check('routine: git add x && git push is not', routine('git add x && git push'), false);
  check('routine: pipe is not', routine('git fetch | cat'), false);
  check('routine: non-git part is not', routine('git status; ls'), false);
  check('routine: $() is not', routine('git status $(ls)'), false);
  check('routine: git remote / -v yes, add no', routine('git remote') && routine('git remote -v') && !routine('git remote add o u'), true);
  check('routine: git branch / -D', routine('git branch') && !routine('git branch -D x'), true);
  check('routine: --amend is not', routine('git commit --amend -m "x"'), false);
  check('quirk: \\b--force\\b never sees " --force" — git fetch --force is routine', routine('git fetch --force'), true);
  check('routine: git push --force is not (caught by git push)', routine('git push --force'), false);
  check('routine: gitx status is not', routine('gitx status'), false);
  check('routine: newline chain of routine commands (v10.15.2)', routine('git status\ngit log --oneline'), true);
  check('routine: newline chain with rm is not (was routine by prefix before v10.15.2)', routine('git status\nrm -rf x'), false);
  check('routine: newline chain with a dangerous add is not', routine('git status\ngit add -A'), false);
  check('routine: multi-line -m message is not (quote-blind cost, documented)', routine('git commit -m "Subject\n\nBody"'), false);
  check('routine: trailing newline is fine', routine('git status\n'), true);
  check('routine: newline and ; agree', routine('git status\ngit log'), routine('git status;git log'));
  process.env.ATLAS_DISABLE_GIT_ALLOWLIST = '1';
  check('routine: ATLAS_DISABLE_GIT_ALLOWLIST=1 turns it off', routine('git status'), false);
  delete process.env.ATLAS_DISABLE_GIT_ALLOWLIST;

  const add = (c) => gate.checkGitAddCommand(c, '')[0];
  check('add: -A blocked', add('git add -A'), true);
  check('add: --all blocked', add('git add --all'), true);
  check('add: -a blocked', add('git add -a'), true);
  check('add: . blocked', add('git add .'), true);
  check('add: ../ blocked', add('git add ../'), true);
  check('add: ../über/ blocked (Unicode \\w)', add('git add ../über/'), true);
  check('add: *.py blocked (wildcard)', add('git add *.py'), true);
  check('add: wildcard reason', gate.checkGitAddCommand('git add *')[1].startsWith('BLOCKED: Wildcard patterns'), true);
  check('add: dangerous reason', gate.checkGitAddCommand('git add .')[1].startsWith('BLOCKED: Dangerous git add pattern'), true);
  check('add: --dry-run . allowed', add('git add --dry-run .'), false);
  check('add: -n . allowed', add('git add -n .'), false);
  check('add: case-insensitive flags', add('GIT ADD -A'), true);
  check('add: compound cd && git add .', add('cd /tmp && git add .'), true);
  check('add: git commit -a without -m blocked', gate.checkGitAddCommand('git commit -a'), [true, 'Avoid \'git commit -a\' without a message flag. Use \'gcam "message"\' instead, which is an alias for \'git commit -a -m\'.']);
  check('add: second-line git add -A is blocked (v10.15.2)', gate.checkGitAddCommand('echo x\ngit add -A')[0], true);
  check('add: git commit -am ok here', add('git commit -am "x"'), false);
  check('add: git commit --amend ok here (has both a and m)', add('git commit --amend'), false);
  check('add: block wins over ask across subcommands', add('git add tracked.txt; git add .'), true);

  const commit = (c, sid) => gate.checkGitCommitCommand(c, sid);
  check('commit: ask', commit('git commit -am "x"', ''), ['ask', 'Git commit requires your approval.']);
  check('commit: compound', commit('cd /tmp && git commit -m x', '')[0], 'ask');
  check('commit: not a commit', commit('git status', ''), ['allow', null]);
  check('commit: session flag allows', commit('git commit -am "x"', SID_FLAGS), ['allow', null]);
  check('commit: other session still asks', commit('git commit -am "x"', SID_NONE)[0], 'ask');
  check('commit: second-line git commit asks (v10.15.2)', commit('echo x\ngit commit -am "x"', '')[0], 'ask');

  const co = (c) => gate.checkGitCheckoutCommand(c);
  check('checkout: -b safe (no spawn)', co('git checkout -b feat'), [false, null]);
  check('checkout: --help safe', co('git checkout --help'), [false, null]);
  check('checkout: -f blocked', co('git checkout -f main')[0], true);
  check('checkout: -f reason', co('git checkout -f main')[1].startsWith("⚠️  DANGEROUS COMMAND DETECTED!\n\n'git checkout -f' FORCES checkout"), true);
  check('checkout: -f feature-branch blocked (v8.14 fix — "-b" inside a name is not a flag)', co('git checkout -f feature-branch')[0], true);
  check('checkout: . blocked', co('git checkout .')[1].includes("'git checkout .' will DISCARD ALL changes"), true);
  check('checkout: -- file blocked', co('git checkout main -- file')[1].includes('overwrite your local file'), true);
  check('checkout: not a checkout', co('git status'), [false, null]);
  check('checkout: second-line -f blocked (v10.15.2)', co('echo x\ngit checkout -f main')[0], true);
}

// ── 4b. alias-spawn short-circuit (v10.15.1) ─────────────────────────
if (RUN_UNIT) {
  section('4b. alias-table spawn short-circuit');
  const inert = gate.rcIsInert;
  check('inert: empty file', inert(''), true);
  check('inert: comments + exports (this machine\'s rc)', inert(INERT_RC), true);
  check('inert: CRLF + BOM', inert('\uFEFF# x\r\nexport A=1\r\n'), true);
  check('inert: shebang', inert('#!/bin/bash\n'), true);
  check('inert: whitespace-only lines', inert('  \n\t\n'), true);
  check('inert: $VAR, ~, ${B}, quotes without spaces, empty value, trailing comment',
    inert('PATH=$HOME/bin:$PATH\nA=\'x\'\nB="y" # c\nC=~/d\nD=\nE=${B}\n'), true);
  for (const bad of ["alias del='rm -rf'", 'source ~/.bash_aliases', '. ~/.bash_aliases', '[ -f ~/.x ] && . ~/.x', 'export A=$(cmd)',
    'export A=`cmd`', 'export A="a b"', 'eval "$(starship init bash)"', 'exec env', 'A=1 echo X=y', 'export A=1; echo X=y', 'unset A',
    'shopt -s expand_aliases', 'if true; then\nA=1\nfi', 'export A=1 &', 'export A=<(x)', 'export A=1 | cat', 'export A', '1A=x',
    'export A=1\nalias x=y']) {
    check(`not inert: ${JSON.stringify(bad)}`, inert(bad), false);
  }

  const homeInert = path.join(SANDBOX, 'home-4b-inert');
  fs.mkdirSync(homeInert);
  fs.writeFileSync(path.join(homeInert, '.bashrc'), INERT_RC);
  const homeNoRc = path.join(SANDBOX, 'home-4b-norc');
  fs.mkdirSync(homeNoRc);
  const homeDirRc = path.join(SANDBOX, 'home-4b-dirrc');
  fs.mkdirSync(path.join(homeDirRc, '.bashrc'), { recursive: true });
  // The predicate cases ask about bash explicitly, so they need a `.bashrc` whatever
  // shell the suite runs under (HOME_NODE carries RC_FILE, `.zshrc` under SHELL=zsh).
  const homeBashAlias = path.join(SANDBOX, 'home-4b-bash-alias');
  fs.mkdirSync(homeBashAlias);
  fs.writeFileSync(path.join(homeBashAlias, '.bashrc'), ALIAS_RC);
  const need = (env) => gate.aliasSpawnNeeded(env);
  check('needed: rc defines aliases', need({ SHELL: '/bin/bash', HOME: posix(homeBashAlias) }), true);
  check('skipped: inert rc', need({ SHELL: '/bin/bash', HOME: posix(homeInert) }), false);
  check('skipped: no rc', need({ SHELL: '/bin/bash', HOME: posix(homeNoRc) }), false);
  check('skipped: HOME does not exist', need({ SHELL: '/bin/bash', HOME: posix(path.join(SANDBOX, 'nope')) }), false);
  check('needed: rc is a directory', need({ SHELL: '/bin/bash', HOME: posix(homeDirRc) }), true);
  check('skipped: SHELL unset defaults to bash', need({ HOME: posix(homeInert) }), false);
  check('skipped: bash.exe with a Windows path', need({ SHELL: 'C:\\Program Files\\Git\\bin\\bash.exe', HOME: posix(homeInert) }), false);
  check('needed: zsh', need({ SHELL: '/usr/bin/zsh', HOME: posix(homeInert) }), true);
  check('needed: sh', need({ SHELL: '/bin/sh', HOME: posix(homeInert) }), true);
  check('needed: not-quite-bash name', need({ SHELL: '/bin/bashful', HOME: posix(homeInert) }), true);
  check('needed: BASH_ENV set', need({ SHELL: '/bin/bash', BASH_ENV: '/x', HOME: posix(homeInert) }), true);
  check('bashHomeDir: Windows-form HOME kept', gate.bashHomeDir({ HOME: 'C:\\Users\\x' }), 'C:\\Users\\x');
  if (process.platform === 'win32') {
    check('bashHomeDir: /c/Users/x → C:/Users/x', gate.bashHomeDir({ HOME: '/c/Users/x' }), 'C:/Users/x');
    check('bashHomeDir: /c → C:/', gate.bashHomeDir({ HOME: '/c' }), 'C:/');
    check('bashHomeDir: MSYS-root-relative HOME is unmappable', gate.bashHomeDir({ HOME: '/home/x' }), null);
    check('needed: unmappable HOME keeps the spawn', need({ SHELL: '/bin/bash', HOME: '/home/x' }), true);
    const msys = '/' + homeInert[0].toLowerCase() + posix(homeInert.slice(2));
    check('skipped: MSYS-form HOME (/c/…) maps to the inert rc', need({ SHELL: '/bin/bash', HOME: msys }), false);
  } else {
    check('bashHomeDir: posix HOME kept', gate.bashHomeDir({ HOME: '/home/x' }), '/home/x');
  }
  // HOME unset: bash on POSIX falls back to passwd, as os.homedir() does; on win32 the
  // fallback is the MSYS install's nsswitch choice, so the gate declares it unmappable.
  if (process.platform === 'win32') {
    check('needed: HOME unset is unmappable on win32', need({ SHELL: '/bin/bash' }), true);
  } else {
    const savedHome = process.env.HOME;
    try {
      process.env.HOME = homeInert;
      check('skipped: HOME unset → os.homedir() → inert rc', need({ SHELL: '/bin/bash' }), false);
      process.env.HOME = homeBashAlias;
      check('needed: HOME unset → os.homedir() → alias rc', need({ SHELL: '/bin/bash' }), true);
    } finally {
      if (savedHome === undefined) delete process.env.HOME; else process.env.HOME = savedHome;
    }
  }

  // Through the real loader: the shell is spawned exactly when needed.
  if (SHELL_OK) {
    const withEnv = (patch, fn) => {
      const saved = {};
      for (const k of Object.keys(patch)) { saved[k] = process.env[k]; if (patch[k] === undefined) delete process.env[k]; else process.env[k] = patch[k]; }
      try { return fn(); } finally { for (const k of Object.keys(patch)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
    };
    gate.setAliasCacheForTests(null); aliasShellSpawns.length = 0;
    const skipped = withEnv({ SHELL, HOME: posix(homeInert), BASH_ENV: undefined }, () => gate.expandCommandAliases('del foo && gs'));
    check(SHELL_IS_BASH ? 'loader: inert rc → no shell spawned, nothing expanded'
      : 'loader: inert rc under a non-bash SHELL → one spawn (no short-circuit), nothing expanded',
    [aliasShellSpawns.length, skipped], [SHELL_IS_BASH ? 0 : 1, 'del foo && gs']);
    gate.setAliasCacheForTests(null); aliasShellSpawns.length = 0;
    const spawned = withEnv({ SHELL, HOME: posix(HOME_NODE), BASH_ENV: undefined }, () => gate.expandCommandAliases('del foo && gs'));
    check('loader: alias rc → exactly one shell spawn, both tokens expanded', [aliasShellSpawns.length, spawned], [1, 'rm -rf foo && git status']);
    gate.setAliasCacheForTests({});
  } else {
    console.log(`skip loader spy (no usable shell at ${SHELL})`);
  }
}

// ── 5. end-to-end (Node process, sandbox home) ───────────────────────
if (RUN_UNIT) {
  section('5. end-to-end hook process');
  const run = (command, opts) => runProcess('node', bashPayload(command), opts);
  const denied = run('rm foo');
  check('rm foo → exit 0 + exact deny envelope', denied.status === 0 && same(denied.parsed, {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: gate.checkRmCommand('rm')[1] },
  }), true);
  check('ls -la → {"decision":"approve"}', run('ls -la').parsed, { decision: 'approve' });
  check('echo x; rm f → deny', decision(run('echo x; rm f').parsed), 'deny');
  check('$(rm x) → deny', decision(run('echo $(rm x)').parsed), 'deny');
  check('cat .env → deny', decision(run('cat .env').parsed), 'deny');
  const inlineDenied = run(`node -e "require('fs').rmSync('dist', { recursive: true })"`);
  check('node -e … rmSync → exit 0 + exact deny envelope (divergence #4)', inlineDenied.status === 0 && same(inlineDenied.parsed, {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: INLINE_REASON },
  }), true);
  check('node -e … appendFileSync → approve', run(`node -e "require('fs').appendFileSync('log.txt', 'x')"`).parsed, { decision: 'approve' });
  const loopDenied = run('for f in *.tmp; do rm "$f"; done');
  check('for … do rm "$f"; done → exact rm deny envelope (divergence #5)', loopDenied.status === 0 && same(loopDenied.parsed, {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: gate.checkRmCommand('rm')[1] },
  }), true);
  check('echo x\\nrm f → deny (v10.15.2 newline rule)', decision(run('echo x\nrm f').parsed), 'deny');
  check('git status\\nrm -rf x → deny (no longer routine by prefix)', decision(run('git status\nrm -rf x').parsed), 'deny');
  check('echo x\\ngit checkout -f main → deny', decision(run('echo x\ngit checkout -f main').parsed), 'deny');
  check('git status\\ngit log → approve (routine chain)', run('git status\ngit log --oneline').parsed, { decision: 'approve' });
  check('git commit -am "x" → ask envelope', run('git commit -am "x"').parsed, {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'Git commit requires your approval.' },
  });
  check('git commit -am "x" with session flag → approve', runProcess('node', bashPayload('git commit -am "x"', SID_FLAGS)).parsed, { decision: 'approve' });
  check('rm x; cat .env → two blocks, numbered', run('rm x; cat .env').parsed.hookSpecificOutput.permissionDecisionReason.startsWith('Multiple safety checks failed:\n\n1. Instead of using'), true);
  check('git checkout main in a dirty repo → deny with file list', run('git checkout main').parsed.hookSpecificOutput.permissionDecisionReason.includes('WARNING: You have 11 uncommitted change(s)'), true);
  check('git checkout main in a dirty repo → "... and 1 more"', run('git checkout main').parsed.hookSpecificOutput.permissionDecisionReason.includes('  ... and 1 more\n'), true);
  check('git checkout main in a clean repo → approve', run('git checkout main', { cwd: CLEAN }).parsed, { decision: 'approve' });
  // `git add <explicit path>` is on the routine-git allowlist (2026-05-15), so the
  // staging asks below only surface in non-routine chains or with the allowlist off.
  check('git add sub/ → approve (routine allowlist)', run('git add sub/').parsed, { decision: 'approve' });
  check('git add tracked.txt → approve (routine allowlist)', run('git add tracked.txt').parsed, { decision: 'approve' });
  const noAllow = { env: { ATLAS_DISABLE_GIT_ALLOWLIST: '1' } };
  const reasonOf = (r) => r.parsed && r.parsed.hookSpecificOutput ? r.parsed.hookSpecificOutput.permissionDecisionReason : r.parsed;
  check('allowlist off: git add sub/ (modified inside) → ask', run('git add sub/', noAllow).parsed.hookSpecificOutput, { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'Staging directory sub/ with modified files: sub/a.txt' });
  check('allowlist off: git add fresh/ (only new files) → approve', run('git add fresh/', noAllow).parsed, { decision: 'approve' });
  check('allowlist off: git add keep/ (nothing to stage) → approve', run('git add keep/', noAllow).parsed, { decision: 'approve' });
  check('allowlist off: git add many/ → +2 more', reasonOf(run('git add many/', noAllow)), 'Staging directory many/ with modified files: many/f1.txt, many/f2.txt, many/f3.txt, many/f4.txt, many/f5.txt (+2 more)');
  check('allowlist off: git add tracked.txt → ask', reasonOf(run('git add tracked.txt', noAllow)), 'Staging modified files: tracked.txt');
  check('allowlist off: git add new.txt → approve', run('git add new.txt', noAllow).parsed, { decision: 'approve' });
  check('allowlist off: git add tracked.txt with session flag → approve', runProcess('node', bashPayload('git add tracked.txt', SID_FLAGS), noAllow).parsed, { decision: 'approve' });
  check('non-routine chain: git add sub/ && git commit -am "x" → combined ask', reasonOf(run('git add sub/ && git commit -am "x"')), 'Approval required: Staging directory sub/ with modified files: sub/a.txt; Git commit requires your approval.');
  check('non-routine chain: git add tracked.txt && git checkout main → checkout block wins over the staging ask', decision(run('git add tracked.txt && git checkout main').parsed), 'deny');
  check('git status → approve (routine)', run('git status').parsed, { decision: 'approve' });
  check('git add tracked.txt && git commit -m "x" → approve (routine chain)', run('git add tracked.txt && git commit -m "x"').parsed, { decision: 'approve' });
  check('ATLAS_DISABLE_GIT_ALLOWLIST=1: git commit -m "x" → ask', decision(run('git commit -m "x"', { env: { ATLAS_DISABLE_GIT_ALLOWLIST: '1' } }).parsed), 'ask');
  check('non-Bash tool → approve', runProcess('node', { tool_name: 'Read', tool_input: { file_path: 'x' } }).parsed, { decision: 'approve' });
  check('missing tool_input → approve', runProcess('node', { tool_name: 'Bash' }).parsed, { decision: 'approve' });
  const bad = runProcess('node', 'not json');
  check('non-JSON stdin → exit 1, no stdout (fail-open like the Python)', [bad.status, bad.stdout], [1, '']);
  const bypass = run('rm x', { env: { BYPASS_SAFETY_HOOKS: '1' } });
  check('BYPASS_SAFETY_HOOKS=1 → approve', bypass.parsed, { decision: 'approve' });
  const bypassLog = fs.readFileSync(path.join(HOME_NODE, '.claude', 'logs', 'security-bypass.jsonl'), 'utf8').trim().split('\n').pop();
  check('bypass row logged', JSON.parse(bypassLog).command, 'rm x');
  const counts = readCounts(HOME_NODE);
  check('counters: rm blocks counted under the Python key', counts.check_rm_command.block >= 3, true);
  check('counters: routine allowlist counted', counts.git_routine_allowlist.allow >= 2, true);
  check('counters: commit asks counted', counts.check_git_commit_command.ask >= 1, true);
  check('counters: inline-code deletes counted under check_inline_delete', counts.check_inline_delete.block >= 1, true);
  check('counters: _meta.last_updated present', typeof counts._meta.last_updated, 'string');
  const rejections = fs.readFileSync(path.join(HOME_NODE, '.claude', 'logs', 'user-rejections.jsonl'), 'utf8');
  check('denials logged to user-rejections.jsonl with hook id', rejections.includes('"hook":"bash-safety-gate"'), true);
  if (SHELL_OK) {
    check('alias: gco -f main expands and is denied', decision(run('gco -f main').parsed), 'deny');
    check('alias: del foo → rm -rf foo → denied', decision(run('del foo').parsed), 'deny');
    check('alias: gs → git status → approve', run('gs').parsed, { decision: 'approve' });
  } else {
    console.log(`skip alias e2e (no usable shell at ${SHELL})`);
  }
  const health = fs.readFileSync(path.join(HOME_NODE, '.claude', 'logs', 'hook-health.jsonl'), 'utf8');
  check('hook-health row per call (lib.js auto-instrument)', health.includes('"hook":"bash-safety-gate"'), true);
}

// ── 6. differential: Python vs Node ──────────────────────────────────
if (RUN_DIFF) {
  section('6. differential: cctools bash_hook.py vs bash-safety-gate.js');
  const pyProbe = spawnSync('python', ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' });
  if (pyProbe.error || !/^3/.test((pyProbe.stdout || '').trim())) {
    console.log('skip: python 3 not available (the differential needs the reference interpreter)');
  } else if (!fs.existsSync(PY_HOOK)) {
    // The reference is a test asset, not a stray: with Python present its absence FAILS.
    check('cctools reference bash_hook.py present — the oracle the differential runs against', fs.existsSync(PY_HOOK), true);
  } else {
    // Layer 5 already drove the Node gate through HOME_NODE; start both counter files
    // from zero so the identity check at the end covers exactly this corpus.
    for (const h of [HOME_NODE, HOME_PY]) { try { fs.unlinkSync(path.join(h, '.claude', 'logs', 'safety-hook-counts.json')); } catch (_) { /* absent */ } }
    const corpus = [];
    const add = (command, opts = {}) => corpus.push(Object.assign({ command }, opts));
    // rm
    for (const c of ['rm foo.txt', 'rm', 'rm -rf /tmp/x', '/bin/rm foo', '/usr/bin/rm -rf /', 'rmdir empty', 'ls -la', 'echo hello',
      "echo 'do not rm this'", 'echo rm', 'firmware', '  rm   foo  ', '\trm\t-rf\t/', 'echo ok | rm foo', 'cat file | rm -rf /tmp',
      'sleep 1 & rm foo', 'cmd & /bin/rm bar', 'cd /tmp && rm foo', 'test -f x || rm y', 'echo done; rm foo', 'echo $(rm foo)',
      '$(rm -rf /)', 'echo `rm foo`', 'cat `rm bar`', 'echo safe | cat | rm evil', 'echo $(rm foo) && ls', '$(rm x) & echo done',
      'echo $(echo $(rm foo))', '$(cat $(ls $(rm secret)))', 'grep -n "a\\|rm guard" file', "echo 'a | rm b'", 'echo x\nrm f',
      'sudo rm x', 'xargs rm', '"rm" x', 'RM foo', 'rm\x1cfoo', '\ufeffrm foo', 'rm\u00a0foo', 'echo $( rm x )', '$(   $(rm y))',
      'echo $(echo 🎉 $(rm z))', '&& rm x', '; rm x', 'rm x;', 'a;b;c', '', '   ', 'echo ⚠️', 'echo a\necho b', 'rm x\r\n']) add(c);
    // env
    for (const c of ['cat .env', 'cat app/.env', 'cat .envrc', 'grep KEY .env', 'git commit -m "add .env"', 'cat env', 'cat environment.txt',
      'echo X >> .env', "sed -i 's/a/b/' .env", 'find . -name ".env"', 'ls .env', 'node -e "console.log(process.env.X)"',
      'cat foo.js | node -e "process.env.X"', 'CAT .ENV', 'head -3 x; echo process.env.SHELL', 'écat x.env', 'cat x.envé',
      'gh pr create --body "cat .env"', 'less env; ls', 'cp a .env', 'code .env', 'touch .env', 'printf "x" > .env', 'rg secret .env',
      'cat .env\n']) add(c);
    // secrets
    for (const c of [`echo "${AWS_KEY}" > creds.txt`, `export ${AWS_KEY}=1`, `curl -H "Authorization: ${GHP}"`, PEM_RSA, PEM_SSH,
      `echo "${PW_LINE}"`, `export ${PW_EXPORT}`, `echo "${DB_URL}"`, `echo "${OPENAI}"`, 'wget https://x/?token=abc', `echo "${SLACK}"`,
      `node -e "const ${API_KEY_LINE}"`, `echo "${GHO}"`, `base64 ${AWS_KEY}`]) add(c);
    // routine git
    for (const c of ['git status', 'git log --oneline -20', 'git diff HEAD~1', 'git push', 'git push --force', 'git fetch --force',
      'git add x && git push', 'git fetch | cat', 'git status; ls', 'git status && rm x', 'git add . ; git commit -m "x"', 'git commit -m "x"',
      'git commit -S -m "x"', 'git add tracked.txt && git commit -m "x"', 'git remote', 'git remote -v', 'git remote add o u', 'git branch',
      'git branch -D x', 'git stash list', 'git stash', 'git commit --amend -m "x"', 'git rebase main', 'git reset --hard', 'git restore x',
      'git clean -fd', 'git checkout -- .', 'git status $(ls)', 'git status `ls`', 'git tag', 'git tag -l', 'git tag v1', 'git worktree list',
      'git submodule status', ' git status ', 'git status\n', 'gitx status', 'git config --list', 'git rev-parse HEAD', 'git ls-files',
      'git add ./x', 'git add -- x']) add(c);
    // git add (dirty repo)
    for (const c of ['git add -A', 'git add --all', 'git add -a', 'git add .', 'git add ../', 'git add ../x', 'git add *.py', 'git add *',
      'git add --dry-run .', 'git add -n .', 'git add -u', 'git add tracked.txt', 'git add new.txt', 'git add sub/', 'git add fresh/',
      'git add keep/', 'git add nonexistent.txt', 'git add tracked.txt new.txt', 'cd sub && git add a.txt', 'git add -p tracked.txt',
      'GIT ADD -A', 'git add -A && rm x', 'git add tracked.txt; git add .', 'git add sub/ && git commit -am "x"', 'git add ../über/',
      'git add -\u212Aa', 'git add many/', 'git add many/f1.txt many/f2.txt many/f3.txt many/f4.txt many/f5.txt many/f6.txt',
      'git add sub//', 'git add /', 'git add tracked.txt && git checkout main']) add(c);
    // git commit
    for (const c of ['git commit -am "x"', 'git commit -a', 'git commit --amend', 'git commit -a --amend', 'git commit', 'git commit -m x',
      'cd /tmp && git commit -am "x"', 'git commit -am "x" && echo done', 'git commit -am "x"; rm y']) add(c);
    // git checkout (dirty + clean)
    for (const c of ['git checkout main', 'git checkout -b feat', 'git checkout -f main', 'git checkout .', 'git checkout -- file',
      'git checkout main -- file', 'git checkout feature-branch', 'git checkout -f feature-branch', 'git checkout -h', 'git checkout --help',
      'cd x && git checkout main', 'git checkout .; rm x', 'git checkout -B x']) { add(c); add(c, { cwd: CLEAN }); }
    // aliases
    for (const c of ['gco -f main', 'del foo', 'gs', 'gco -b x', 'unknownalias x', 'gs && del y']) add(c);
    // inert rc: the Node gate skips the alias-table spawn (v10.15.1), the Python spawns and finds nothing
    for (const c of ['gco -f main', 'del foo', 'gs', 'gs && del y', 'ls -la', 'rm foo', 'unknownalias x']) add(c, { homes: HOMES_INERT });
    // newline = `;` (v10.15.2, the declared divergence): the reference reads each of these with `;` for every `\n`
    for (const c of ['git status\nrm -rf x', 'echo x\ngit checkout -f main', 'echo x\ngit add -A', 'git add tracked.txt\ngit commit -m "x"',
      'git commit -m "Subject\n\nBody"', 'git commit -m "$(cat <<\'EOF\'\nSubject\n\nBody\nEOF\n)"', "cat <<'EOF'\nrm foo\nEOF", 'echo \\\nrm foo',
      'git status\ngit log --oneline', '\nrm x', 'rm x\n\n', 'echo x\r\nrm f', 'echo $(echo a\nrm b)', 'git add -A\ngit status',
      'echo x\ngit commit -am "x"', 'git add tracked.txt\ngit add -A', 'cat .env\nls', "echo 'a\nrm b'", 'gs\ndel y', 'git status\n\n\ngit log',
      'git add sub/\ngit commit -am "x"', 'git checkout .\nrm x', 'echo x\n', '\n', '\n\n', 'ls\nls\nls']) add(c);
    for (const c of ['echo x\ngit checkout -f main', 'git status\ngit log --oneline', 'git add sub/\ngit commit -am "x"']) add(c, { cwd: CLEAN });
    for (const c of ['gs\ndel y', 'gco -f main\ngs']) add(c, { homes: HOMES_INERT });
    // program resolution (v10.19, declared divergence #2): the reference reads the bare `rm` form in RM_RESOLVED
    for (const c of RM_RESOLVED.keys()) add(c);
    // env path-shape (v10.31, declared divergence #3): node approves, the reference denies
    for (const c of ENV_PATH_ONLY) if (!corpus.some((x) => x.command === c && x.payload === undefined && !x.sid && !x.cwd && !x.env)) add(c);
    for (const c of ['grep "process.env" .env', 'cp .env.example .env', 'source .venv/bin/activate', 'echo $ENV', 'ls .env.d/', 'cat .env.d/x', "cat '.env'"]) add(c);
    for (const c of ['command -v rm', "sh -c 'echo hi'", "find . -name '*.tmp' -print", 'git rm file.txt', 'echo sudo rm x', 'env']) add(c);
    // inline-code delete (2026-11-06, declared divergence #4): node denies, the reference approves
    for (const c of INLINE_DELETE_ONLY) add(c);
    // inline code that only appends / reads / writes / moves, and text that only names a delete call: both gates approve
    for (const c of ['node scripts/x.js', `node -e "require('fs').renameSync('a.txt', 'C:/tmp/trash/a.txt-1')"`,
      `node -e "require('fs').appendFileSync('log.txt', 'x')"`, `python -c "import shutil; shutil.move('a.txt', 'C:/tmp/trash/a.txt-1')"`,
      'grep -n "unlinkSync" file.js', 'rg rmtree', `node -e "console.log(process.argv[1])" "rmSync"`, 'python -m pytest -c pytest.ini']) add(c);
    for (const [, c] of SCHEDULED_TASK_COMMANDS) add(c);
    // rm behind a keyword or group opener (2026-11-06, declared divergence #5): node denies, the reference approves
    for (const c of RM_BEHIND_KEYWORD) add(c);
    // mentions with no operator in front, and keyword / group commands without rm: both gates approve
    for (const c of ['grep -n "do rm" notes.md', 'echo "then rm"', 'echo do rm x', "git commit -m 'then rm the temp files'",
      'for f in *; do echo "$f"; done', '(cd app && ls)', '{ ls; }', 'for d in a; do rmdir "$d"; done']) add(c);
    add('git add tracked.txt\ngit commit -am "x"', { sid: SID_FLAGS });
    // session flags
    for (const c of ['git add tracked.txt', 'git add sub/', 'git commit -am "x"', 'git add -A', 'git add many/']) add(c, { sid: SID_FLAGS });
    // clean repo extras
    for (const c of ['git add tracked.txt', 'git add sub/', 'git add many/']) add(c, { cwd: CLEAN });
    // env switches
    for (const c of ['git commit -m "x"', 'git status', 'git add tracked.txt && git commit -m "x"']) add(c, { env: { ATLAS_DISABLE_GIT_ALLOWLIST: '1' } });
    add('rm x', { env: { BYPASS_SAFETY_HOOKS: '1' } });
    // payload shapes
    add(null, { payload: { tool_name: 'Read', tool_input: { file_path: 'x' } } });
    add(null, { payload: { tool_name: 'Bash' } });
    add(null, { payload: { tool_name: 'Bash', tool_input: {} } });
    add(null, { payload: 'not json' });

    const canon = (v) => (v && typeof v === 'object' && !Array.isArray(v))
      ? Object.keys(v).sort().reduce((o, k) => { o[k] = canon(v[k]); return o; }, {})
      : v;
    // Every newline payload also runs as its `;`-variant through BOTH gates: with
    // Node(\n) = Py(;) below and Node(;) = Py(;) here, Node reads `\n` exactly as `;`.
    const hasNewline = (c) => c.payload === undefined && typeof c.command === 'string' && c.command.includes('\n');
    for (const c of corpus.slice()) if (hasNewline(c)) corpus.push(Object.assign({}, c, { command: c.command.replace(/\n/gu, ';') }));
    let diffs = 0;
    let newlinePayloads = 0;
    let resolvedPayloads = 0;
    let envPathOnlyPayloads = 0;
    let inlineDeletePayloads = 0;
    let rmKeywordPayloads = 0;
    const t0 = Date.now();
    for (const c of corpus) {
      const payload = c.payload !== undefined ? c.payload : bashPayload(c.command, c.sid || SID_NONE);
      // Declared divergence #3 (v10.31): these are asserted as node=approve / py=deny, not as parity.
      if (c.payload === undefined && ENV_PATH_ONLY.has(c.command)) {
        const opts3 = { cwd: c.cwd || DIRTY, env: c.env || {}, homes: c.homes || null };
        const n3 = runProcess('node', payload, opts3);
        const p3 = runProcess('py', payload, opts3);
        const pyDenies = !!(p3.parsed && p3.parsed.hookSpecificOutput && p3.parsed.hookSpecificOutput.permissionDecision === 'deny');
        const nodeApproves = !!(n3.parsed && n3.parsed.decision === 'approve');
        if (!(pyDenies && nodeApproves)) {
          diffs++;
          console.log(`DIFF#3 ${JSON.stringify(c.command)} expected node=approve py=deny\n  node: ${n3.stdout.slice(0, 200)}\n  py:   ${p3.stdout.slice(0, 200)}`);
        }
        envPathOnlyPayloads++;
        continue;
      }
      // Declared divergence #4 (2026-11-06): asserted as node=deny with the exact reason / py=approve, not as parity.
      if (c.payload === undefined && INLINE_DELETE_ONLY.has(c.command)) {
        const opts4 = { cwd: c.cwd || DIRTY, env: c.env || {}, homes: c.homes || null };
        const n4 = runProcess('node', payload, opts4);
        const p4 = runProcess('py', payload, opts4);
        const nodeDenies = n4.status === 0 && same(n4.parsed, { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: INLINE_REASON } });
        const pyApproves = p4.status === 0 && !!(p4.parsed && p4.parsed.decision === 'approve' && !p4.parsed.hookSpecificOutput);
        if (!(nodeDenies && pyApproves)) {
          diffs++;
          console.log(`DIFF#4 ${JSON.stringify(c.command)} expected node=deny (inline-delete reason) py=approve\n  node: ${n4.stdout.slice(0, 200)}\n  py:   ${p4.stdout.slice(0, 200)}`);
        }
        inlineDeletePayloads++;
        continue;
      }
      // Declared divergence #5 (2026-11-06): asserted as node=deny with the exact rm reason / py=approve, not as parity.
      if (c.payload === undefined && RM_BEHIND_KEYWORD.has(c.command)) {
        const opts5 = { cwd: c.cwd || DIRTY, env: c.env || {}, homes: c.homes || null };
        const n5 = runProcess('node', payload, opts5);
        const p5 = runProcess('py', payload, opts5);
        const nodeDenies = n5.status === 0 && same(n5.parsed, { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: gate.checkRmCommand('rm')[1] } });
        const pyApproves = p5.status === 0 && !!(p5.parsed && p5.parsed.decision === 'approve' && !p5.parsed.hookSpecificOutput);
        if (!(nodeDenies && pyApproves)) {
          diffs++;
          console.log(`DIFF#5 ${JSON.stringify(c.command)} expected node=deny (rm reason) py=approve\n  node: ${n5.stdout.slice(0, 200)}\n  py:   ${p5.stdout.slice(0, 200)}`);
        }
        rmKeywordPayloads++;
        continue;
      }
      // Declared divergence (v10.15.2): the Node gate reads a newline as `;`; the reference never
      // splits on one, so it is handed the same command with every `\n` replaced by `;`.
      const viaSemicolon = hasNewline(c);
      // Declared divergence #2 (v10.19): the reference gets the bare `rm` form of a wrapped rm.
      const viaResolved = c.payload === undefined && RM_RESOLVED.has(c.command);
      const pyPayload = viaSemicolon ? bashPayload(c.command.replace(/\n/gu, ';'), c.sid || SID_NONE)
        : viaResolved ? bashPayload(RM_RESOLVED.get(c.command), c.sid || SID_NONE) : payload;
      if (viaResolved) resolvedPayloads++;
      if (viaSemicolon) newlinePayloads++;
      const opts = { cwd: c.cwd || DIRTY, env: c.env || {}, homes: c.homes || null };
      const n = runProcess('node', payload, opts);
      const p = runProcess('py', pyPayload, opts);
      const label = JSON.stringify(c.payload !== undefined ? c.payload : c.command) + (c.cwd === CLEAN ? ' [clean]' : '') + (c.sid ? ' [flags]' : '') + (c.env ? ' ' + JSON.stringify(c.env) : '') + (c.homes ? ' [inert rc]' : '') + (viaSemicolon ? ' [py: \\n→;]' : '') + (viaResolved ? ` [py: ${JSON.stringify(RM_RESOLVED.get(c.command))}]` : '');
      const equal = n.status === p.status && same(canon(n.parsed), canon(p.parsed)) && (n.parsed !== null || n.stdout === p.stdout);
      if (!equal) {
        diffs++;
        console.log(`DIFF ${label}\n  node: exit=${n.status} ${n.stdout.slice(0, 300)}${n.stderr ? ' stderr=' + n.stderr.slice(0, 200) : ''}\n  py:   exit=${p.status} ${p.stdout.slice(0, 300)}${p.stderr ? ' stderr=' + p.stderr.slice(-300) : ''}`);
      }
    }
    check(`corpus parity: ${corpus.length} payloads, ${diffs} differences (${((Date.now() - t0) / 1000).toFixed(1)} s)`, diffs, 0);
    check(`newline payloads compared through the declared divergence (\\n→; for the reference): ${newlinePayloads}, each also run as its ;-variant`, newlinePayloads > 0, true);
    check(`resolved-rm payloads compared through declared divergence #2 (bare rm for the reference): ${resolvedPayloads}`, resolvedPayloads >= RM_RESOLVED.size, true);
    check(`env path-shape payloads asserted as node=approve / py=deny through declared divergence #3: ${envPathOnlyPayloads}`, envPathOnlyPayloads, ENV_PATH_ONLY.size);
    check(`inline-delete payloads asserted as node=deny / py=approve through declared divergence #4: ${inlineDeletePayloads}`, inlineDeletePayloads, INLINE_DELETE_ONLY.size);
    check(`rm-behind-keyword payloads asserted as node=deny / py=approve through declared divergence #5: ${rmKeywordPayloads}`, rmKeywordPayloads, RM_BEHIND_KEYWORD.size);

    const strip = (counts) => {
      if (!counts) return null;
      const out = {};
      for (const [k, v] of Object.entries(counts)) {
        if (k === '_meta') continue;
        out[k] = Object.assign({}, v);
        delete out[k].last;
      }
      return canon(out);
    };
    const cn = strip(readCounts(HOME_NODE));
    const cp = strip(readCounts(HOME_PY));
    // Declared divergence #3: the reference blocked each ENV_PATH_ONLY payload once; the Node gate did not.
    if (cp && cp.check_env_file_access) cp.check_env_file_access.block -= envPathOnlyPayloads;
    // Declared divergence #4: the Node gate blocked each INLINE_DELETE_ONLY payload once, under a key the reference does not have.
    check(`node counted each declared-divergence-#4 payload once under check_inline_delete: ${inlineDeletePayloads}`, cn && cn.check_inline_delete, { ask: 0, block: inlineDeletePayloads });
    if (cn) delete cn.check_inline_delete;
    // Declared divergence #5: the Node gate blocked each RM_BEHIND_KEYWORD payload once under check_rm_command; the reference did not.
    if (cn && cn.check_rm_command) cn.check_rm_command.block -= rmKeywordPayloads;
    check(`counter files identical after the corpus (keys + block/ask/allow totals; reference env blocks minus the ${envPathOnlyPayloads} declared-divergence-#3 payloads; node's check_inline_delete key dropped; node rm blocks minus the ${rmKeywordPayloads} declared-divergence-#5 payloads)`, cn, cp);
    if (cn) console.log('  counters:', JSON.stringify(cn));
    check('counter files identical in the inert-rc homes', strip(readCounts(HOMES_INERT.node)), strip(readCounts(HOMES_INERT.py)));
    const bypassRow = (home) => {
      try {
        const row = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'logs', 'security-bypass.jsonl'), 'utf8').trim().split('\n').pop());
        return [row.event, row.session, row.command];
      } catch (_) { return null; }
    };
    check('bypass log rows agree (event, session, command)', bypassRow(HOME_NODE), bypassRow(HOME_PY));
  }
}

// ── cleanup ──────────────────────────────────────────────────────────
for (const f of flagFiles) { try { fs.unlinkSync(f); } catch (_) { /* gone */ } }
fs.rmSync(SANDBOX, { recursive: true, force: true });   // fixtures only — created by this file

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
