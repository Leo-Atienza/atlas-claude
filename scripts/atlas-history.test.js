'use strict';
// Run: node --test scripts/atlas-history.test.js
// Works on a scratch work tree and git directory (ATLAS_HISTORY_WORK / ATLAS_HISTORY_GIT_DIR);
// the real ~/.claude and its history are never touched.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, 'atlas-history.js');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-history-test-'));
const WORK = path.join(base, 'work');
const GIT_DIR = path.join(base, 'history.git');
const env = { ...process.env, ATLAS_HISTORY_WORK: WORK, ATLAS_HISTORY_GIT_DIR: GIT_DIR,
  GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env });
const git = (...args) => spawnSync('git', ['--git-dir', GIT_DIR, ...args], { encoding: 'utf8', cwd: WORK, env });
const write = (rel, text) => { const p = path.join(WORK, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const tracked = () => git('ls-tree', '-r', '--name-only', 'HEAD').stdout.split('\n').filter(Boolean);
// Built at run time so this file's own text never matches a credential pattern.
const fakeKey = ['AK', 'IA', 'ABCDEFGHIJKLMNOP'].join('');

write('hooks/a.js', 'console.log(1);\n');
write('CLAUDE.md', '# rules\n');
write('settings.json', '{}\n');
write('projects/p/transcript.jsonl', '{"private":true}\n');
write('logs/x.jsonl', '{}\n');
write('.credentials.json', '{"token":"x"}\n');
write('hooks/.env', 'A=1\n');
write('skills/demo/node_modules/dep/index.js', 'x\n');
write('scripts/leaky.js', `const k = "${fakeKey}";\n`);

test('first checkpoint tracks the allow-list only and leaves a file with a credential out', () => {
  const r = run('checkpoint', '-m', 'baseline');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /LEFT OUT \(1\), credential found:\s+scripts\/leaky\.js \(aws-key-id\)/);
  assert.deepStrictEqual(tracked().sort(), ['CLAUDE.md', 'hooks/a.js', 'settings.json']);
  assert.ok(!fs.existsSync(path.join(WORK, '.git')), 'nothing is created inside the work tree');
  assert.ok(!/Co-Authored-By|Generated with/i.test(git('log', '-1', '--format=%B').stdout));
});

test('a dry run commits nothing and leaves the work tree alone', () => {
  write('hooks/a.js', 'console.log(2);\n');
  const head = git('rev-parse', 'HEAD').stdout;
  const r = run('checkpoint', '--dry-run');
  assert.match(r.stdout, /DRY RUN, nothing committed\. Would commit: 1 file changed/);
  assert.strictEqual(git('rev-parse', 'HEAD').stdout, head);
  assert.strictEqual(fs.readFileSync(path.join(WORK, 'hooks/a.js'), 'utf8'), 'console.log(2);\n');
});

test('a credential added to a tracked file keeps the old version in the history', () => {
  write('hooks/a.js', `console.log("${fakeKey}");\n`);
  const r = run('checkpoint');
  assert.match(r.stdout, /LEFT OUT \(2\)[\s\S]*hooks\/a\.js \(aws-key-id\)/); // scripts/leaky.js is left out every time
  assert.match(r.stdout, /nothing changed since the last one/);
  assert.strictEqual(run('show', 'HEAD', 'hooks/a.js').stdout, 'console.log(1);\n');
  write('hooks/a.js', 'console.log(3);\n');
  assert.match(run('checkpoint').stdout, /1 file changed/);
});

test('verify passes; a push is refused; a remote makes verify fail', () => {
  assert.match(run('verify').stdout, /verify: OK — 3 files tracked/);
  const bare = path.join(base, 'elsewhere.git');
  spawnSync('git', ['init', '-q', '--bare', bare]);
  const push = git('push', bare, 'HEAD:refs/heads/x');
  assert.notStrictEqual(push.status, 0);
  assert.match(push.stderr, /local-only and is never pushed/);
  git('remote', 'add', 'origin', bare);
  const v = run('verify');
  assert.strictEqual(v.status, 1);
  assert.match(v.stdout, /a remote is configured: origin/);
});

test('a pinned placeholder lets its file in; a new credential in the same file keeps it out again', () => {
  git('remote', 'remove', 'origin');
  const pins = path.join(WORK, 'config/history-exceptions.json');
  const placeholder = ['postgres', '://user:', 'pass@db:5432/app'].join('');
  write('docs/guide.md', `DATABASE_URL=${placeholder}\n`);
  assert.match(run('checkpoint').stdout, /docs\/guide\.md \(connection-string-password\)/);

  const preview = run('allow', 'docs/guide.md');
  assert.match(preview.stdout, /docs\/guide\.md:1 \[connection-string-password\] postgres:\/\/user:pass… \(4 chars/);
  assert.match(preview.stdout, /Nothing written/);
  assert.ok(!fs.existsSync(pins), 'a preview writes nothing');

  assert.strictEqual(run('allow', 'docs/guide.md', '--apply').status, 0);
  assert.ok(!fs.readFileSync(pins, 'utf8').includes('user:pass'), 'the list holds hashes, never the matched text');
  run('checkpoint');
  assert.ok(tracked().includes('docs/guide.md'));
  assert.match(run('verify').stdout, /verify: OK/);

  write('docs/guide.md', `DATABASE_URL=${placeholder}\nkey=${fakeKey}\n`);
  assert.match(run('checkpoint').stdout, /docs\/guide\.md \(aws-key-id\)/);
  assert.strictEqual(run('show', 'HEAD', 'docs/guide.md').stdout, `DATABASE_URL=${placeholder}\n`);
});

test('an unreadable exception list allows nothing', () => {
  write('config/history-exceptions.json', '{ not json');
  const r = run('checkpoint');
  assert.match(r.stdout, /docs\/guide\.md \(aws-key-id, connection-string-password\)/); // the pinned placeholder blocks again
  assert.match(r.stderr, /history-exceptions\.json is unreadable/);
});

// ── restore (D17, ATLAS 11): one file, a checkpoint first, the user's PowerShell line for hot files ──
const STAGE = path.join(base, 'stage');
env.ATLAS_HISTORY_STAGE = STAGE;
const bytesOf = (rel) => fs.readFileSync(path.join(WORK, rel));
const head = () => git('rev-parse', 'HEAD').stdout.trim();
// CRLF, a lone CR and a byte that is not valid UTF-8: a text round-trip would change them.
const OLD = Buffer.from([0x61, 0x0d, 0x0a, 0x62, 0x0d, 0x63, 0xff, 0x0a]);

test('restore without --apply is a dry run: nothing written, no checkpoint', () => {
  fs.writeFileSync(path.join(WORK, 'scripts/r.js'), OLD);
  run('checkpoint', '-m', 'r v1');
  const rev = head();
  write('scripts/r.js', 'v2\n');
  const before = head();
  const r = run('restore', rev, 'scripts/r.js');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /DRY RUN/);
  assert.match(r.stdout, /--apply/);
  assert.strictEqual(fs.readFileSync(path.join(WORK, 'scripts/r.js'), 'utf8'), 'v2\n');
  assert.strictEqual(head(), before);
});

test('restore --apply checkpoints the current state, then writes the old bytes exactly', () => {
  const rev = git('log', '--format=%H', '--grep', '^checkpoint: r v1$').stdout.trim().split('\n')[0];
  const r = run('restore', rev, 'scripts/r.js', '--apply');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(bytesOf('scripts/r.js').equals(OLD), 'byte-for-byte');
  assert.strictEqual(run('show', 'HEAD', 'scripts/r.js').stdout, 'v2\n', 'the state before the restore is checkpointed');
  assert.match(r.stdout, /restored scripts\/r\.js/);
  assert.ok(!fs.readdirSync(path.join(WORK, 'scripts')).some((f) => f.includes('atlas-restore')), 'no temp file left');
});

test('restore --apply brings back a file that is gone, and does nothing when it already matches', () => {
  const rev = git('log', '--format=%H', '--grep', '^checkpoint: r v1$').stdout.trim().split('\n')[0];
  fs.renameSync(path.join(WORK, 'scripts/r.js'), path.join(base, 'r.js.moved'));
  assert.strictEqual(run('restore', rev, 'scripts/r.js', '--apply').status, 0);
  assert.ok(bytesOf('scripts/r.js').equals(OLD));
  const h = head();
  const again = run('restore', rev, 'scripts/r.js', '--apply');
  assert.strictEqual(again.status, 0);
  assert.match(again.stdout, /already matches/);
  assert.strictEqual(head(), h, 'no checkpoint when there is nothing to restore');
});

test('a hot file is never written: the old copy is staged and a PowerShell line is printed', () => {
  const rev = head();
  write('hooks/a.js', 'console.log("changed");\n');
  write('settings.json', '{"changed":true}\n');
  for (const rel of ['hooks/a.js', 'settings.json']) {
    const want = git('cat-file', 'blob', `${rev}:${rel}`).stdout;
    const before = bytesOf(rel);
    const r = run('restore', rev, rel, '--apply');
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(bytesOf(rel).equals(before), `${rel} is left for the user`);
    const line = /Copy-Item -LiteralPath '([^']+)' -Destination '([^']+)' -Force/.exec(r.stdout);
    assert.ok(line, `prints the PowerShell line for ${rel}`);
    assert.ok(line[1].startsWith(STAGE));
    assert.strictEqual(fs.readFileSync(line[1], 'utf8'), want, 'the staged copy is the old version');
    if (process.platform === 'win32') {
      const ps = spawnSync('powershell', ['-NoProfile', '-Command', line[0]], { encoding: 'utf8' });
      assert.strictEqual(ps.status, 0, ps.stderr);
      assert.strictEqual(fs.readFileSync(path.join(WORK, rel), 'utf8'), want, 'the printed line restores it');
    }
  }
});

test('a hot file reached through .. or backslashes is still only staged', () => {
  const rev = head();
  write('settings.json', '{"changed":2}\n');
  for (const p of ['scripts/../settings.json', 'scripts\\..\\settings.json']) {
    const r = run('restore', rev, p, '--apply');
    assert.match(r.stdout, /hot file/, p);
    assert.strictEqual(fs.readFileSync(path.join(WORK, 'settings.json'), 'utf8'), '{"changed":2}\n', p);
  }
});

test('two restores of one file on the same day keep both replaced copies', () => {
  const rev = git('log', '--format=%H', '--grep', '^checkpoint: r v1$').stdout.trim().split('\n')[0];
  const before = (f) => f.includes('before') && f.includes('r.js');
  const count = () => fs.readdirSync(STAGE).flatMap((d) => fs.readdirSync(path.join(STAGE, d))).filter(before).length;
  const n = count();
  write('scripts/r.js', 'edit A\n');
  run('restore', rev, 'scripts/r.js', '--apply');
  write('scripts/r.js', 'edit B\n');
  run('restore', rev, 'scripts/r.js', '--apply');
  assert.strictEqual(count(), n + 2);
  const texts = fs.readdirSync(STAGE).flatMap((d) => fs.readdirSync(path.join(STAGE, d)).filter(before)
    .map((f) => fs.readFileSync(path.join(STAGE, d, f), 'utf8')));
  assert.ok(texts.includes('edit A\n') && texts.includes('edit B\n'));
});

test('the printed command carries the full checkpoint id and a quoted path; extra arguments are refused', () => {
  write('docs/my notes.md', 'one\n');
  run('checkpoint', '-m', 'notes');
  const rev = head();
  write('docs/my notes.md', 'two\n');
  const r = run('restore', rev, 'docs/my notes.md');
  assert.ok(r.stdout.includes(`restore ${rev} "docs/my notes.md" --apply`), r.stdout);
  assert.strictEqual(run('restore', rev, 'docs/my', 'notes.md', '--apply').status, 2);
  assert.strictEqual(fs.readFileSync(path.join(WORK, 'docs/my notes.md'), 'utf8'), 'two\n');
});

if (process.platform === 'win32') {
  test('the PowerShell line makes a missing folder and survives a typographic quote in the stage path', () => {
    write('hooks/sub/x.js', 'old x\n');
    run('checkpoint', '-m', 'x');
    const xrev = head();
    fs.renameSync(path.join(WORK, 'hooks/sub'), path.join(base, 'sub.moved'));
    const r = spawnSync(process.execPath, [SCRIPT, 'restore', xrev, 'hooks/sub/x.js', '--apply'],
      { encoding: 'utf8', env: { ...env, ATLAS_HISTORY_STAGE: path.join(base, 'the user’s; stage') } });
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    const line = r.stdout.split('\n').find((l) => /Copy-Item/.test(l)).trim();
    const ps = spawnSync('powershell', ['-NoProfile', '-Command', line], { encoding: 'utf8' });
    assert.strictEqual(ps.status, 0, ps.stderr);
    assert.strictEqual(fs.readFileSync(path.join(WORK, 'hooks/sub/x.js'), 'utf8'), 'old x\n');
  });

  test('a failed rename leaves no temp file in the tree and the file unchanged', () => {
    const rev = git('log', '--format=%H', '--grep', '^checkpoint: r v1$').stdout.trim().split('\n')[0];
    write('scripts/r.js', 'locked\n');
    fs.chmodSync(path.join(WORK, 'scripts/r.js'), 0o444);
    try {
      const r = run('restore', rev, 'scripts/r.js', '--apply');
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.strictEqual(fs.readFileSync(path.join(WORK, 'scripts/r.js'), 'utf8'), 'locked\n');
      assert.ok(!fs.readdirSync(path.join(WORK, 'scripts')).some((f) => f.includes('atlas-restore')), 'no temp file left');
    } finally { fs.chmodSync(path.join(WORK, 'scripts/r.js'), 0o644); }
  });
}

test('restore refuses a bad rev, a path outside the tree and a file the rev does not hold', () => {
  const rev = head();
  assert.strictEqual(run('restore', 'no-such-rev', 'scripts/r.js', '--apply').status, 1);
  assert.strictEqual(run('restore', rev, '../outside.js', '--apply').status, 2);
  assert.strictEqual(run('restore', rev, path.join(WORK, 'scripts/r.js'), '--apply').status, 2);
  const h = head();
  const r = run('restore', rev, 'scripts/never-existed.js', '--apply');
  assert.strictEqual(r.status, 1);
  assert.match(r.stdout + r.stderr, /not in/);
  assert.ok(!fs.existsSync(path.join(WORK, 'scripts/never-existed.js')));
  assert.strictEqual(head(), h, 'a refused restore takes no checkpoint');
  assert.strictEqual(run('restore', rev).status, 2, 'usage');
});
