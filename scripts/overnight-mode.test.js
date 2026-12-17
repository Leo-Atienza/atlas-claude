'use strict';
// overnight-mode.js: on/off round trip is byte-identical, --full refuses inside Claude Code,
// pre-tool-router drops hook asks only under an unexpired full bypass, expiry self-restores.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, 'overnight-mode.js');
const USER = { permissions: { allow: ['Bash(ls *)'], ask: ['Bash(git push --force*)', 'mcp__x__push'], deny: ['Read(./.env)'] }, hooks: {} };
const LOCAL = { permissions: { ask: ['Bash(npx rimraf*)'] } };
const fmt = (o) => JSON.stringify(o, null, 2) + '\n';

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'overnight-'));
  fs.mkdirSync(path.join(dir, '.claude'));
  fs.writeFileSync(path.join(dir, 'settings.json'), fmt(USER));
  fs.writeFileSync(path.join(dir, '.claude', 'settings.local.json'), fmt(LOCAL));
  return dir;
}
function run(dir, args, { inClaude = false } = {}) {
  const env = { ...process.env, OVERNIGHT_CLAUDE_DIR: dir };
  if (inClaude) env.CLAUDECODE = '1'; else { delete env.CLAUDECODE; delete env.CLAUDE_CODE_ENTRYPOINT; }
  return spawnSync(process.execPath, [SCRIPT, ...args], { env, encoding: 'utf8' });
}
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');

test('safe on/off: denyInsteadOfPrompting set, ask rules kept, round trip byte-identical', () => {
  const dir = fixture();
  assert.strictEqual(run(dir, ['on']).status, 0);
  const on = JSON.parse(read(dir, 'settings.json'));
  assert.strictEqual(on.permissions.denyInsteadOfPrompting, true);
  assert.deepStrictEqual(on.permissions.ask, USER.permissions.ask);
  assert.strictEqual(run(dir, ['off']).status, 0);
  assert.strictEqual(read(dir, 'settings.json'), fmt(USER));
  assert.ok(fs.existsSync(path.join(dir, 'state', 'overnight-mode.last.json')));
});

test('--full refuses inside a Claude Code shell and changes nothing', () => {
  const dir = fixture();
  const r = run(dir, ['on', '--full'], { inClaude: true });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /own PowerShell window/);
  assert.strictEqual(read(dir, 'settings.json'), fmt(USER));
  assert.ok(!fs.existsSync(path.join(dir, 'state', 'overnight-mode.json')));
});

test('full on/off: ask rules moved out of both files, restored byte-identical, overnight additions kept', () => {
  const dir = fixture();
  assert.strictEqual(run(dir, ['on', '--full']).status, 0);
  assert.strictEqual(JSON.parse(read(dir, 'settings.json')).permissions.ask, undefined);
  assert.strictEqual(JSON.parse(read(dir, '.claude/settings.local.json')).permissions.ask, undefined);
  assert.notStrictEqual(run(dir, ['on']).status, 0, 'second on refuses');
  assert.strictEqual(run(dir, ['off']).status, 0);
  assert.strictEqual(read(dir, 'settings.json'), fmt(USER));
  assert.strictEqual(read(dir, '.claude/settings.local.json'), fmt(LOCAL));

  run(dir, ['on', '--full']);
  const edited = JSON.parse(read(dir, 'settings.json'));
  edited.permissions.ask = ['Bash(new-rule*)'];
  fs.writeFileSync(path.join(dir, 'settings.json'), fmt(edited));
  run(dir, ['off']);
  assert.deepStrictEqual(JSON.parse(read(dir, 'settings.json')).permissions.ask, [...USER.permissions.ask, 'Bash(new-rule*)']);
});

test('pre-tool-router drops hook asks only under an unexpired full bypass; denies stay', () => {
  const dir = fixture();
  process.env.OVERNIGHT_CLAUDE_DIR = dir;
  const { route } = require('../hooks/pre-tool-router.js');
  const ask = { tool_name: 'Bash', tool_input: { command: 'git commit --no-verify -m x' }, session_id: 'overnight-test' };
  const deny = { tool_name: 'Bash', tool_input: { command: 'rm -rf build' }, session_id: 'overnight-test' };
  try {
    assert.ok(route(ask).ask, 'baseline: the hook asks');
    run(dir, ['on']);
    assert.ok(route(ask).ask, 'safe mode keeps hook asks');
    run(dir, ['off']);
    run(dir, ['on', '--full']);
    const r = route(ask);
    assert.strictEqual(r.ask, null);
    assert.match(r.context, /OVERNIGHT FULL BYPASS/);
    assert.ok(route(deny).deny, 'denies still apply');

    const statePath = path.join(dir, 'state', 'overnight-mode.json');
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    state.expiresAt = new Date(Date.now() - 1000).toISOString();
    fs.writeFileSync(statePath, JSON.stringify(state));
    assert.ok(route(ask).ask, 'expired bypass is ignored');
    assert.strictEqual(read(dir, 'settings.json'), fmt(USER), 'and restored by that same call');
    assert.strictEqual(require('./overnight-mode.js').sessionStart(), null);

    run(dir, ['on', '--full']);
    const s2 = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    s2.expiresAt = new Date(Date.now() - 1000).toISOString();
    fs.writeFileSync(statePath, JSON.stringify(s2));
    assert.match(require('./overnight-mode.js').sessionStart().context, /OFF \(expired\)/, 'a new session restores too');
    assert.strictEqual(read(dir, 'settings.json'), fmt(USER));
  } finally {
    delete process.env.OVERNIGHT_CLAUDE_DIR;
  }
});

test('round trip is byte-identical when denyInsteadOfPrompting was already set, or permissions was absent', () => {
  for (const user of [
    { permissions: { denyInsteadOfPrompting: false, ask: ['a'], allow: ['b'] } },
    { hooks: {} },
  ]) {
    for (const args of [['on'], ['on', '--full']]) {
      const dir = fixture();
      fs.writeFileSync(path.join(dir, 'settings.json'), fmt(user));
      assert.strictEqual(run(dir, args).status, 0);
      assert.strictEqual(run(dir, ['off']).status, 0);
      assert.strictEqual(read(dir, 'settings.json'), fmt(user), `${args.join(' ')} on ${JSON.stringify(user)}`);
      assert.strictEqual(read(dir, '.claude/settings.local.json'), fmt(LOCAL));
    }
  }
});

test('--full works when settings.local.json does not exist', () => {
  const dir = fixture();
  fs.renameSync(path.join(dir, '.claude', 'settings.local.json'), path.join(dir, 'gone.json'));
  assert.strictEqual(run(dir, ['on', '--full']).status, 0);
  assert.strictEqual(run(dir, ['off']).status, 0);
  assert.strictEqual(read(dir, 'settings.json'), fmt(USER));
  assert.ok(!fs.existsSync(path.join(dir, '.claude', 'settings.local.json')));
});

test('--full also refuses when CLAUDECODE is set but empty', () => {
  const dir = fixture();
  const env = { ...process.env, OVERNIGHT_CLAUDE_DIR: dir, CLAUDECODE: '' };
  const r = spawnSync(process.execPath, [SCRIPT, 'on', '--full'], { env, encoding: 'utf8' });
  assert.notStrictEqual(r.status, 0);
  assert.strictEqual(read(dir, 'settings.json'), fmt(USER));
});

test('guard denies Claude forging the switch, allows off/status', () => {
  const { run: guard } = require('./overnight-mode.js');
  const sh = (command) => guard({ tool_name: 'Bash', tool_input: { command } });
  assert.ok(sh('node ~/.claude/scripts/overnight-mode.js on --full').deny);
  assert.ok(sh('CLAUDECODE= node ~/.claude/scripts/overnight-mode.js on --full --hours 2').deny);
  assert.ok(sh('echo {} > ~/.claude/state/overnight-mode.json').deny);
  assert.ok(guard({ tool_name: 'Write', tool_input: { file_path: '~\\.claude\\state\\overnight-mode.json', content: '{}' } }).deny);
  assert.ok(guard({ tool_name: 'PowerShell', tool_input: { command: 'Set-Content ~\\.claude\\state\\overnight-mode.json x' } }).deny);
  assert.strictEqual(sh('node ~/.claude/scripts/overnight-mode.js off'), null);
  assert.strictEqual(sh('node ~/.claude/scripts/overnight-mode.js on'), null);
  assert.strictEqual(sh('node ~/.claude/scripts/overnight-mode.js status'), null);
  assert.strictEqual(guard({ tool_name: 'Write', tool_input: { file_path: '/tmp/x.json' } }), null);
});

test('an expired full bypass restores the settings at once, inside the running session', () => {
  const dir = fixture();
  process.env.OVERNIGHT_CLAUDE_DIR = dir;
  try {
    run(dir, ['on', '--full']);
    const statePath = path.join(dir, 'state', 'overnight-mode.json');
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    state.expiresAt = new Date(Date.now() - 1000).toISOString();
    fs.writeFileSync(statePath, JSON.stringify(state));
    assert.strictEqual(require('./overnight-mode.js').isFullBypass(), false);
    assert.strictEqual(read(dir, 'settings.json'), fmt(USER));
    assert.strictEqual(read(dir, '.claude/settings.local.json'), fmt(LOCAL));
  } finally {
    delete process.env.OVERNIGHT_CLAUDE_DIR;
  }
});

test('off recreates settings.local.json with its ask rules when it was deleted overnight', () => {
  const dir = fixture();
  run(dir, ['on', '--full']);
  fs.renameSync(path.join(dir, '.claude', 'settings.local.json'), path.join(dir, 'gone.json'));
  assert.strictEqual(run(dir, ['off']).status, 0);
  assert.deepStrictEqual(JSON.parse(read(dir, '.claude/settings.local.json')).permissions.ask, LOCAL.permissions.ask);
  assert.strictEqual(read(dir, 'settings.json'), fmt(USER));
});

test('a corrupt state file makes off fail loudly instead of saying "already off"', () => {
  const dir = fixture();
  run(dir, ['on', '--full']);
  fs.writeFileSync(path.join(dir, 'state', 'overnight-mode.json'), '{"mode":"fu');
  const r = run(dir, ['off']);
  assert.notStrictEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /already off/);
  assert.notStrictEqual(run(dir, ['on']).status, 0, 'on must not overwrite the stash');
});

test('CLI rejects bad --hours', () => {
  const dir = fixture();
  assert.notStrictEqual(run(dir, ['on', '--hours', '0']).status, 0);
  assert.notStrictEqual(run(dir, ['on', '--hours', 'abc']).status, 0);
  assert.ok(execFileSync(process.execPath, [SCRIPT, 'status'], { env: { ...process.env, OVERNIGHT_CLAUDE_DIR: dir }, encoding: 'utf8' }).includes('off'));
});
