// validate-cli-version.test.js — node --test (WP0.3). A local HTTP server stands in for the release
// server and a small node script for `claude`, so no test touches the network or the real CLI.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { check, findClaude, releaseChannel } = require('./validate-cli-version.js');
const { statusCell, statusLine, summaryLine } = require('./system-doctor.js');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-version-'));
const script = (name, body) => { const f = path.join(DIR, name); fs.writeFileSync(f, body); return [process.execPath, f]; };
const cli = (version) => script(`cli-${version}.js`, `console.log('${version} (Claude Code)')`);

/** Serve `handler` for the length of `fn`, which gets the base URL and the list of requests seen. */
async function withServer(handler, fn) {
  const seen = [];
  const server = http.createServer((req, res) => { seen.push({ url: req.url, headers: req.headers }); handler(req, res); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  try { return await fn(`http://127.0.0.1:${server.address().port}`, seen); }
  finally { server.closeAllConnections(); await new Promise((ok) => server.close(ok)); }
}
const says = (text, status = 200) => (req, res) => { res.writeHead(status); res.end(text); };
const against = (installed, handler, opts = {}) => withServer(handler, (base) => check({ claude: cli(installed), base, channel: 'latest', ...opts }));

/** How the doctor shows this result: its row mark, its one-line summary and its header. */
function doctorView(result) {
  const row = { id: 'cli-version', ok: result.ok, exitCode: result.ok ? 0 : 1, summary: result };
  return { mark: statusCell(row), text: summaryLine(row), header: statusLine([row]) };
}

test('equal: the only state with a green row in the doctor', async () => {
  const r = await against('2.1.351', says('2.1.351\n'));
  assert.deepStrictEqual([r.ok, r.status, r.installed, r.latest, r.warnings], [true, 'current', '2.1.351', '2.1.351', 0]);
  const v = doctorView(r);
  assert.strictEqual(v.mark, '✓');
  assert.match(v.header, /✓ all green/);
  assert.match(v.text, /installed 2\.1\.351.*latest 2\.1\.351/);
});

test('behind: a warning with both versions, not a failure', async () => {
  // 2.1.99 against 2.1.351 and 2.1.1000: text order would call 2.1.99 the newest
  for (const latest of ['2.1.351', '2.1.1000', '2.2.0', '3.0.0']) {
    const r = await against('2.1.99', says(latest));
    assert.deepStrictEqual([r.ok, r.status, r.warnings], [true, 'behind', 1], latest);
    const v = doctorView(r);
    assert.doesNotMatch(v.mark, /✓/);
    // "must stay all green" in /review-proposals has to stay reachable without an update
    assert.match(v.header, /✓ all green.*0 failures, 1 warnings/);
    assert.match(v.text, new RegExp(`behind.*2\\.1\\.99.*${latest.replaceAll('.', '\\.')}`));
  }
});

test('ahead: a warning, because the channel no longer serves the installed build', async () => {
  const r = await against('2.1.352', says('2.1.351'));
  assert.deepStrictEqual([r.ok, r.status, r.warnings], [true, 'ahead', 1]);
  assert.doesNotMatch(doctorView(r).mark, /✓/);
});

test('offline: unknown, never green, and not a failure', async () => {
  const base = await withServer(says(''), (b) => b); // that server is closed now: connection refused
  const r = await check({ claude: cli('2.1.351'), base, channel: 'latest' });
  assert.deepStrictEqual([r.ok, r.status, r.latest, r.installed, r.warnings], [true, 'unknown', null, '2.1.351', 1]);
  const v = doctorView(r);
  assert.doesNotMatch(v.mark, /✓/);
  assert.doesNotMatch(v.header, /all green/);
  assert.match(v.text, /unknown/);
});

test('offline on every address of a host: unknown with a reason, though Node gives that error no message', async () => {
  // localhost is 127.0.0.1 and ::1; both refuse, so Node raises an AggregateError with an empty message
  const base = (await withServer(says(''), (b) => b)).replace('127.0.0.1', 'localhost');
  const r = await check({ claude: cli('2.1.351'), base, channel: 'latest' });
  assert.deepStrictEqual([r.ok, r.status], [true, 'unknown']);
  assert.ok(r.reason, 'the reason is empty');
});

test('an error page of any length is reported by its HTTP status', async () => {
  const r = await against('2.1.351', (req, res) => { res.writeHead(404); res.write('<html>'.padEnd(5000, 'x')); }); // more to come
  assert.strictEqual(r.status, 'unknown');
  assert.match(r.reason, /HTTP 404/);
});

test('timeout: a server that never answers, or stalls mid-answer, gives unknown in time', async () => {
  const stalls = { silent: () => {}, 'half an answer': (req, res) => { res.writeHead(200); res.write('2.1'); } };
  for (const [name, handler] of Object.entries(stalls)) {
    const t0 = Date.now();
    const r = await against('2.1.351', handler, { timeoutMs: 1500 });
    assert.strictEqual(r.status, 'unknown', name);
    assert.match(r.reason, /no answer/, name);
    assert.ok(Date.now() - t0 < 6000, `${name}: took ${Date.now() - t0} ms`);
  }
});

test('garbage: anything but one bare version with HTTP 200 is unknown', async () => {
  const answers = {
    'login page': says('<html>Sign in to Wi-Fi 2.1.351</html>'), empty: says(''), 'two versions': says('2.1.351\n2.1.352'),
    'pre-release text': says('2.1.351-beta'), 'error page with a version in it': says('2.1.351', 503),
    redirect: (req, res) => { res.writeHead(302, { location: '/elsewhere' }); res.end(); },
  };
  for (const [name, handler] of Object.entries(answers)) {
    const r = await against('2.1.351', handler);
    assert.deepStrictEqual([r.ok, r.status, r.latest], [true, 'unknown', null], name);
  }
});

test('claude missing: the one red state', async () => {
  const r = await withServer(says('2.1.351'), (base) => check({ claude: null, base, channel: 'latest' }));
  assert.deepStrictEqual([r.ok, r.status, r.installed], [false, 'missing', null]);
  const v = doctorView(r);
  assert.strictEqual(v.mark, '✗');
  assert.match(v.header, /drift detected/);
  assert.match(v.text, /not found/);
});

test('claude present but broken, silent or stuck: unknown', async () => {
  const broken = {
    'prints no version': script('mute.js', 'console.log("hello")'),
    'exits with an error': script('fail.js', 'console.log("2.1.351 (Claude Code)"); process.exit(3)'),
    'never returns': script('stuck.js', 'setInterval(() => {}, 1000)'),
  };
  for (const [name, claude] of Object.entries(broken)) {
    const r = await withServer(says('2.1.351'), (base) => check({ claude, base, channel: 'latest', timeoutMs: 1500 }));
    assert.deepStrictEqual([r.ok, r.status, r.installed], [true, 'unknown', null], name);
  }
});

test('a pre-release build is not the release with the same number', async () => {
  const r = await withServer(says('2.1.351'), (base) => check({ claude: cli('2.1.351-beta.1'), base, channel: 'latest' }));
  assert.deepStrictEqual([r.ok, r.status, r.installed], [true, 'unknown', null]);
});

test('a stuck claude whose own child keeps the pipe open still ends in time', async () => {
  const claude = script('parent.js', `
    require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 9000)'], { stdio: 'inherit' });
    setInterval(() => {}, 1000);`);
  const t0 = Date.now();
  const r = await withServer(says('2.1.351'), (base) => check({ claude, base, channel: 'latest', timeoutMs: 1500 }));
  assert.strictEqual(r.status, 'unknown');
  assert.ok(Date.now() - t0 < 6000, `took ${Date.now() - t0} ms`);
});

test('the version call runs with the auto-updater switched off', async () => {
  const before = process.env.DISABLE_AUTOUPDATER;
  delete process.env.DISABLE_AUTOUPDATER;
  try {
    const claude = script('updater.js', "console.log(process.env.DISABLE_AUTOUPDATER === '1' ? '2.1.351 (Claude Code)' : 'updating')");
    const r = await withServer(says('2.1.351'), (base) => check({ claude, base, channel: 'latest' }));
    assert.strictEqual(r.status, 'current');
  } finally { if (before !== undefined) process.env.DISABLE_AUTOUPDATER = before; }
});

test('finds claude on PATH first, then at the native launcher path, else null', () => {
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const onPath = path.join(DIR, 'on-path'), home = path.join(DIR, 'home'), empty = path.join(DIR, 'empty');
  const launcher = path.join(home, '.local', 'bin');
  for (const d of [onPath, launcher, empty]) fs.mkdirSync(d, { recursive: true });
  for (const d of [onPath, launcher]) fs.writeFileSync(path.join(d, exe), '');
  assert.deepStrictEqual(findClaude([empty, onPath].join(path.delimiter), home), [path.join(onPath, exe)]);
  assert.deepStrictEqual(findClaude(empty, home), [path.join(launcher, exe)]);
  assert.strictEqual(findClaude(empty, empty), null);
});

test('an npm install on Windows is unknown, not missing', { skip: process.platform !== 'win32' && 'the .cmd launcher exists on Windows only' }, async () => {
  const dir = path.join(DIR, 'npm');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'claude.cmd'), '@echo 2.1.351 (Claude Code)');
  const r = await withServer(says('2.1.351'), (base) => check({ claude: findClaude(dir, path.join(DIR, 'nobody')), base, channel: 'latest' }));
  assert.deepStrictEqual([r.ok, r.status], [true, 'unknown']);
  assert.ok(r.reason);
});

test('asks the channel this install follows, and sends nothing about the user', async () => {
  const settings = (text) => { const f = path.join(DIR, 'settings.json'); fs.writeFileSync(f, text); return releaseChannel(f); };
  assert.strictEqual(settings('{"autoUpdatesChannel":"stable"}'), 'stable');
  assert.strictEqual(settings('{}'), 'latest');
  assert.strictEqual(settings('{"autoUpdatesChannel":"../../x"}'), 'latest');
  assert.strictEqual(settings('not json'), 'latest');
  assert.strictEqual(releaseChannel(path.join(DIR, 'absent.json')), 'latest');
  await withServer(says('2.1.345'), async (base, seen) => {
    const r = await check({ claude: cli('2.1.345'), base, channel: 'stable' });
    assert.strictEqual(r.channel, 'stable');
    assert.deepStrictEqual(seen.map((s) => s.url), ['/stable']);
    const sent = JSON.stringify(seen).toLowerCase();
    for (const word of [os.userInfo().username, os.hostname(), 'atlas', '2.1.345', 'cookie', 'authorization']) assert.ok(!sent.includes(word.toLowerCase()), word);
  });
});

test('the script itself: prints JSON and exits 1 only when claude is missing', () => {
  const home = path.join(DIR, 'no-claude'); fs.mkdirSync(home, { recursive: true });
  const run = spawnSync(process.execPath, [path.join(__dirname, 'validate-cli-version.js')], {
    encoding: 'utf8', timeout: 20000, env: { ...process.env, PATH: home, Path: home, HOME: home, USERPROFILE: home, ATLAS_CLI_RELEASES: 'http://127.0.0.1:9' },
  });
  assert.strictEqual(run.status, 1, run.stderr);
  assert.strictEqual(JSON.parse(run.stdout).status, 'missing');
});

test('other validators keep their doctor row: green when ok, also with warnings', () => {
  const row = { id: 'proposals', ok: true, exitCode: 0, summary: { ok: true, warnings: 2 } };
  assert.strictEqual(statusCell(row), '✓');
  assert.match(statusLine([row]), /✓ all green.*0 failures, 1 warnings, 1 validators/);
  assert.strictEqual(statusCell({ id: 'x', ok: false, error: 'validator missing' }), '⚠ error');
});
