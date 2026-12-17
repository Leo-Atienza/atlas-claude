// cleanup-runner.test.js — node --test (v10.71.3). Background rules leave the session-start path
// but still run. Every path the runner touches here is under os.tmpdir(): config, log, stamps,
// the pruned folder and the trash folder (CLEANUP_CONFIG / CLEANUP_LOG / CLEANUP_STAMP_DIR).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawn, spawnSync } = require('child_process');

const RUNNER = path.join(__dirname, 'cleanup-runner.js');
const { selectRules, backgroundDue } = require('./cleanup-runner.js');

const RULES = [
  { name: 'fast', mode: 'age-prune' },
  { name: 'slow-daily', mode: 'trash', background: true, interval_hours: 24 },
  { name: 'slow-always', mode: 'age-prune', background: true },
];

test('session-start run skips background rules; --background runs only them', () => {
  assert.deepStrictEqual(selectRules(RULES).map(r => r.name), ['fast']);
  assert.deepStrictEqual(selectRules(RULES, { background: true }).map(r => r.name), ['slow-daily', 'slow-always']);
  assert.strictEqual(selectRules(RULES, { dryRun: true }).length, 3, '--dry-run still plans every rule');
  assert.deepStrictEqual(selectRules(RULES, { only: 'slow-daily' }).map(r => r.name), ['slow-daily'], '--only still forces a background rule');
});

test('backgroundDue follows the stamps', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-due-'));
  const daily = [RULES[1]];
  assert.strictEqual(backgroundDue(daily, dir), true, 'no stamp yet → due');
  fs.writeFileSync(path.join(dir, 'slow-daily.stamp'), 'x');
  assert.strictEqual(backgroundDue(daily, dir), false, 'fresh stamp → not due');
  assert.strictEqual(backgroundDue(daily, dir, Date.now() + 25 * 3600_000), true, 'stamp older than 24 h → due');
  assert.strictEqual(backgroundDue([RULES[0]], dir), false, 'no background rule → nothing to spawn');
  fs.unlinkSync(path.join(dir, 'slow-daily.stamp'));
  fs.writeFileSync(path.join(dir, 'slow-daily.lock'), '');
  assert.strictEqual(backgroundDue(daily, dir), false, 'another run holds the lock → no second spawn');
  assert.strictEqual(backgroundDue(daily, dir, Date.now() + 2 * 3600_000), true, 'a lock over an hour old is stale → due');
});

test('the real config marks the slow rules as daily background rules', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'cleanup-config.json'), 'utf8'));
  for (const name of ['file-history-trash', 'global-trash-prune']) {
    const rule = cfg.rules.find(r => r.name === name);
    assert.ok(rule, `${name} exists`);
    assert.strictEqual(rule.background, true, `${name} is background`);
    assert.strictEqual(rule.interval_hours, 24, `${name} is daily`);
  }
});

test('a session-start run leaves the slow rule to a detached run, which still moves the file', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-bg-'));
  const target = path.join(base, 'target');
  const trash = path.join(base, 'trash');
  fs.mkdirSync(target);
  const old = path.join(target, 'old.txt');
  fs.writeFileSync(old, 'old');
  const past = new Date(Date.now() - 40 * 86_400_000);
  fs.utimesSync(old, past, past);
  const config = path.join(base, 'config.json');
  fs.writeFileSync(config, JSON.stringify({ rules: [
    { name: 'bg-trash', mode: 'trash', background: true, interval_hours: 24, path: target, age_days: 30, trash_dir: trash },
  ] }));
  const env = { ...process.env, CLEANUP_CONFIG: config, CLEANUP_LOG: path.join(base, 'cleanup.jsonl'), CLEANUP_STAMP_DIR: path.join(base, 'stamps') };

  // --json sends the foreground run's own records to stdout; the detached child (no --json) logs to the file.
  const fg = spawnSync(process.execPath, [RUNNER, '--json'], { env, encoding: 'utf8', timeout: 30000 });
  assert.strictEqual(fg.status, 0, fg.stderr);
  assert.ok(!fg.stdout.includes('"bg-trash"'), 'the session-start run did not walk the background rule itself');

  // The foreground run never walks the rule itself; the detached child does, shortly after.
  // Wait for its log record (written after the move), not for the move alone.
  const readRecord = () => {
    try { return fs.readFileSync(env.CLEANUP_LOG, 'utf8').trim().split('\n').map(JSON.parse).find(r => r.rule === 'bg-trash'); }
    catch { return undefined; }
  };
  let rec;
  for (let i = 0; i < 100 && !rec; i++) {
    rec = readRecord();
    if (!rec) await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(rec && rec.trashed_count === 1, 'cleanup.jsonl has the background record');
  assert.ok(!fs.existsSync(old), 'the detached background run moved the 40-day-old file');
  assert.ok(fs.existsSync(path.join(env.CLEANUP_STAMP_DIR, 'bg-trash.stamp')), 'the daily stamp was written');
});

test('a trash rule with age_basis "changed" ages a folder by its newest change; exclude_re keeps a named folder', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-tree-'));
  const target = path.join(base, 'target');
  const past = new Date(Date.now() - 40 * 86_400_000);
  for (const d of ['stale', 'keep-me']) {
    fs.mkdirSync(path.join(target, d, 'deep'), { recursive: true });
    fs.writeFileSync(path.join(target, d, 'deep', 'a.txt'), 'a');
    for (const p of [path.join(target, d, 'deep', 'a.txt'), path.join(target, d, 'deep'), path.join(target, d)]) fs.utimesSync(p, past, past);
  }
  const plan = (rule, now) => {
    const config = path.join(base, 'config.json');
    fs.writeFileSync(config, JSON.stringify({ rules: [{ name: 'r', mode: 'trash', path: target, match_all: true, max_depth: 1, trash_dir: path.join(base, 'trash'), ...rule }] }));
    // A file's ctime cannot be set, so the clock moves instead: the fixture folders are then `now` ms older.
    // The fixture flag is required: on a moved clock lib.js would rotate the live hook-health.jsonl as if a new day had begun.
    const env = { ...process.env, ATLAS_HOOK_FIXTURE: '1', CLEANUP_CONFIG: config, CLEANUP_LOG: path.join(base, 'c.jsonl'), CLEANUP_STAMP_DIR: path.join(base, 'stamps') };
    const boot = path.join(base, 'boot.js');
    fs.writeFileSync(boot, `const n = Date.now; Date.now = () => n() + ${now};`);
    const r = spawnSync(process.execPath, ['--require', boot, RUNNER, '--dry-run', '--json', '--only=r'], { env, encoding: 'utf8', timeout: 30000 });
    const rec = r.stdout.trim().split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((x) => x && x.rule === 'r');
    return (rec.would_trash || []).map((p) => path.basename(p)).sort();
  };
  const DAY = 86_400_000;
  assert.deepStrictEqual(plan({ age_days: 14 }, 0), ['keep-me', 'stale'], 'mtime alone calls a folder created today 40 days old');
  assert.deepStrictEqual(plan({ age_days: 14, age_basis: 'changed' }, 0), [], 'changed today → kept');
  assert.deepStrictEqual(plan({ age_days: 14, age_basis: 'changed' }, 15 * DAY), ['keep-me', 'stale'], '15 days later → due');
  assert.deepStrictEqual(plan({ age_days: 14, age_basis: 'changed', exclude_re: '^keep-me$' }, 15 * DAY), ['stale']);
  const soon = new Date(Date.now() + 10 * DAY); // an edit deep inside on day 10; the folder's own times do not move
  fs.utimesSync(path.join(target, 'stale', 'deep', 'a.txt'), soon, soon);
  assert.deepStrictEqual(plan({ age_days: 14, age_basis: 'changed' }, 15 * DAY), ['keep-me'], 'edited on day 10 → not due on day 15');
});

test('transcript compression keeps a transcript that a session writes to meanwhile', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-gzip-'));
  const dir = path.join(base, 'projects', 'p');
  fs.mkdirSync(dir, { recursive: true });
  const old = new Date(Date.now() - 10 * 86_400_000);
  for (const n of ['a', 'b', 'c', 'd']) { const p = path.join(dir, `${n}.jsonl`); fs.writeFileSync(p, `${n}\n`.repeat(50)); fs.utimesSync(p, old, old); }
  fs.writeFileSync(path.join(dir, 'd.jsonl.gz'), 'earlier archive'); // d was compressed before and then written to again
  const config = path.join(base, 'config.json');
  fs.writeFileSync(config, JSON.stringify({ rules: [{ name: 'r', mode: 'gzip-then-trash', path: path.join(base, 'projects'), glob: '*.jsonl', depth: 2, gzip_age_days: 7, gzip_min_size_mb: 0.00001, trash_age_days: 30, trash_dir: path.join(base, 'trash') }] }));
  // While a is being compressed, resumed sessions write to a itself and to b, which is next in the list.
  const boot = path.join(base, 'boot.js');
  fs.writeFileSync(boot, `const fs = require('fs'), zlib = require('zlib'), gz = zlib.gzipSync; let first = true;
zlib.gzipSync = (d) => { if (first) { first = false; for (const n of ['a', 'b']) fs.appendFileSync(${JSON.stringify(dir)} + '/' + n + '.jsonl', 'new line\\n'); } return gz(d); };`);
  const env = { ...process.env, ATLAS_HOOK_FIXTURE: '1', CLEANUP_CONFIG: config, CLEANUP_LOG: path.join(base, 'cleanup.jsonl'), CLEANUP_STAMP_DIR: path.join(base, 'stamps') };
  const res = spawnSync(process.execPath, ['--require', boot, RUNNER], { env, encoding: 'utf8', timeout: 30000 });
  assert.strictEqual(res.status, 0, res.stderr);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['a.jsonl', 'b.jsonl', 'c.jsonl.gz', 'd.jsonl', 'd.jsonl.gz'], 'only the untouched one is compressed');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'd.jsonl.gz'), 'utf8'), 'earlier archive', 'an earlier archive is never replaced');
  for (const n of ['a', 'b']) assert.ok(fs.readFileSync(path.join(dir, `${n}.jsonl`), 'utf8').endsWith('new line\n'), `${n} kept its new line`);
  assert.strictEqual(zlib.gunzipSync(fs.readFileSync(path.join(dir, 'c.jsonl.gz'))).toString(), 'c\n'.repeat(50));
});

// Temp config with one daily rule whose script takes `ms`; returns { env, stamps, rows }.
function dailyRule(ms) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-lock-'));
  const script = path.join(base, 'slow.js');
  fs.writeFileSync(script, `setTimeout(() => console.log('{"ran":1}'), ${ms})`);
  const config = path.join(base, 'config.json');
  fs.writeFileSync(config, JSON.stringify({ rules: [{ name: 'daily', mode: 'custom', script, interval_hours: 24 }] }));
  const stamps = path.join(base, 'stamps');
  const env = { ...process.env, ATLAS_HOOK_FIXTURE: '1', CLEANUP_CONFIG: config, CLEANUP_LOG: path.join(base, 'cleanup.jsonl'), CLEANUP_STAMP_DIR: stamps };
  const rows = () => fs.readFileSync(env.CLEANUP_LOG, 'utf8').trim().split('\n').map(JSON.parse);
  return { env, stamps, rows };
}

test('sessions that start together run a daily rule once', async () => {
  const { env, stamps, rows } = dailyRule(1500);
  await Promise.all(Array.from({ length: 4 }, () => new Promise((done) => spawn(process.execPath, [RUNNER], { env, stdio: 'ignore' }).on('exit', done))));
  assert.strictEqual(rows().filter(r => r.ran).length, 1, 'one run did the work');
  assert.strictEqual(rows().filter(r => r.skipped).length, 3, 'the other three skipped it');
  assert.deepStrictEqual(fs.readdirSync(stamps), ['daily.stamp'], 'stamp written, lock removed');
});

test('a lock left by a killed run blocks for an hour, then is cleared', () => {
  const { env, stamps, rows } = dailyRule(0);
  const lock = path.join(stamps, 'daily.lock');
  const start = () => spawnSync(process.execPath, [RUNNER], { env, encoding: 'utf8', timeout: 30000 });
  fs.mkdirSync(stamps);
  fs.writeFileSync(lock, '');
  start();
  assert.strictEqual(rows().at(-1).skipped, 'running-elsewhere', 'a fresh lock is respected');
  const old = new Date(Date.now() - 2 * 3600_000);
  fs.utimesSync(lock, old, old);
  start();
  assert.ok(!fs.existsSync(lock), 'the stale lock was cleared');
  start();
  assert.strictEqual(rows().at(-1).ran, 1, 'the next start runs the rule');
});

test('a stamps folder that cannot be made does not stop the cleanup', () => {
  const { env, stamps, rows } = dailyRule(0);
  fs.writeFileSync(stamps, 'a file, not a folder');
  const res = spawnSync(process.execPath, [RUNNER], { env, encoding: 'utf8', timeout: 30000 });
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(rows().at(-1).ran, 1, 'the rule ran');
});

test('a lock file that cannot be made does not stop the cleanup', { skip: process.platform !== 'win32' }, () => {
  const { env, rows } = dailyRule(0);
  const cfg = JSON.parse(fs.readFileSync(env.CLEANUP_CONFIG, 'utf8'));
  cfg.rules[0].name = 'dai?ly'; // not a legal Windows file name, so creating its lock fails with something other than EEXIST
  fs.writeFileSync(env.CLEANUP_CONFIG, JSON.stringify(cfg));
  for (let i = 0; i < 2; i++) spawnSync(process.execPath, [RUNNER], { env, encoding: 'utf8', timeout: 30000 });
  assert.strictEqual(rows().filter(r => r.ran).length, 2, 'it ran on both starts');
});

test('a background rule that errors gives its claim back, so the next start retries it', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-bg-err-'));
  const config = path.join(base, 'config.json');
  fs.writeFileSync(config, JSON.stringify({ rules: [{ name: 'bg-broken', mode: 'no-such-mode', background: true, interval_hours: 24 }] }));
  const stamps = path.join(base, 'stamps');
  const env = { ...process.env, CLEANUP_CONFIG: config, CLEANUP_LOG: path.join(base, 'cleanup.jsonl'), CLEANUP_STAMP_DIR: stamps };
  const res = spawnSync(process.execPath, [RUNNER, '--background'], { env, encoding: 'utf8', timeout: 30000 });
  assert.strictEqual(res.status, 0, res.stderr);
  assert.ok(fs.readFileSync(env.CLEANUP_LOG, 'utf8').includes('unknown mode'), 'the error was logged');
  assert.deepStrictEqual(fs.readdirSync(stamps), [], 'no stamp or lock left behind');
  assert.strictEqual(backgroundDue([{ name: 'bg-broken', background: true, interval_hours: 24 }], stamps), true, 'still due');
});
