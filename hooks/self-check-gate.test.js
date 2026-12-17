'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { run, promptRun, analyzeTurn, verdict, asksForCheck, lastTurn } = require('./self-check-gate');

const ask = (text) => ({ type: 'user', message: { content: text } });
const write = (file, content) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: file, name: 'Write', input: { file_path: file, content } }] } });
const edit = (file, text) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: file, name: 'Edit', input: { file_path: file, old_string: 'x', new_string: text } }] } });
const say = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const body = (n) => Array.from({ length: n }, (_, i) => `line ${i}`).join('\n');

test('asksForCheck fires on a request to check the work', () => {
  for (const p of ['double check what you created', 'Double-check it please', 'make sure it works', 'make sure everything is working before you finish',
    'recheck the parser', 'check your work', 'verify what you built', 'there should be no bugs', 'look for bugs and fix them', 'grill yourself on this']) {
    assert.ok(asksForCheck(p), p);
  }
});

test('asksForCheck stays quiet on near misses and injected text', () => {
  for (const p of ['check the weather API docs', 'make sure the README mentions the port', 'add a checkbox to the form', 'what does this debugger flag do',
    '/double-check', '<system-reminder>double check</system-reminder>', 'SELF-CHECK GATE: double check', '',
    'sign up and verify your email first', 'summarise this <pasted_content id="a">please double check the invoice</pasted_content>',
    `read this guide ${'and make sure it works. '.repeat(150)}`]) {
    assert.ok(!asksForCheck(p), p);
  }
});

test('a small single-file edit passes without a report line', () => {
  const turn = analyzeTurn([edit('/app/a.ts', 'const a = 1;'), say('Renamed it.')]);
  assert.strictEqual(verdict(turn, 'rename the variable'), null);
});

test('two code files, or one large write, need the Self-check line', () => {
  const two = analyzeTurn([edit('/app/a.ts', 'a'), edit('C:\\app\\b.py', 'b'), say('Done.')]);
  assert.match(verdict(two, 'add the feature'), /changed 2 code file/);
  const big = analyzeTurn([write('/app/a.js', body(60)), say('Done.')]);
  assert.match(verdict(big, 'add the feature'), /about 60 written lines/);
});

test('the same file edited twice is one file; docs and config are not code', () => {
  const same = analyzeTurn([edit('/app/a.ts', 'a'), edit('/app/A.ts', 'b'), say('Done.')]);
  assert.strictEqual(same.files, 1);
  const docs = analyzeTurn([write('/app/README.md', body(200)), write('/app/config.json', body(200)), say('Done.')]);
  assert.strictEqual(verdict(docs, 'update the docs'), null);
  const cell = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'NotebookEdit', input: { notebook_path: '/nb/a.ipynb', new_source: body(50) } }] } };
  assert.match(verdict(analyzeTurn([cell, say('Done.')]), 'add the analysis'), /about 50 written lines/);
});

test('scratch and temp files do not count; a project folder that merely contains the word does', () => {
  const scratch = analyzeTurn([write('C:\\tmp\\claude-scratchpad\\ab\\setup.js', body(200)), write('/c/Users/x/AppData/Local/Temp/claude/s/scratchpad/a.py', body(200)), say('Done.')]);
  assert.strictEqual(verdict(scratch, 'build the fixture'), null);
  const real = analyzeTurn([write('/app/template/render.js', body(60)), say('Done.')]);
  assert.match(verdict(real, 'add the feature'), /changed 1 code file/);
});

test('a reply carrying the Self-check line passes; a prompt asking for a check needs it even with no edits', () => {
  const turn = analyzeTurn([write('/app/a.js', body(60)), say('Shipped.\n\n**Self-check:** Grill · 7 questions answered · fixed: none · Not verified: none')]);
  assert.strictEqual(verdict(turn, 'add the feature'), null);
  assert.match(verdict(analyzeTurn([say('Looks fine to me.')]), 'double check what you made'), /the user asked/);
});

test('lastTurn takes the newest prompt and skips tool results', () => {
  const toolResult = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: 'ok' }] } };
  const { prompt, entries } = lastTurn([ask('first'), say('one'), ask('double check it'), say('two'), toolResult, say('three')]);
  assert.strictEqual(prompt, 'double check it');
  assert.strictEqual(entries.length, 3);
});

test('run blocks once from a transcript file and honours stop_hook_active', () => {
  const file = path.join(os.tmpdir(), `self-check-gate-${process.pid}.jsonl`);
  fs.writeFileSync(file, [ask('build it'), write('/app/a.js', body(60)), say('Done.')].map((o) => JSON.stringify(o)).join('\n'));
  try {
    const data = { transcript_path: file, session_id: 'fixture-self-check' };
    assert.match(run(data).block, /^SELF-CHECK GATE: this turn changed 1 code file/);
    assert.strictEqual(run({ ...data, stop_hook_active: true }), null);
    assert.strictEqual(run({ ...data, last_assistant_message: 'Self-check: Grill · ok · fixed: none · Not verified: none' }), null);
    assert.strictEqual(run({ transcript_path: path.join(os.tmpdir(), 'missing.jsonl') }), null);
  } finally { fs.renameSync(file, `${file}.done`); }
});

test('a prompt payload never reaches the Stop branch, even with a transcript path and no event name', () => {
  const file = path.join(os.tmpdir(), `self-check-gate-prompt-${process.pid}.jsonl`);
  fs.writeFileSync(file, [ask('build it'), write('/app/a.js', body(60)), say('Done.')].map((o) => JSON.stringify(o)).join('\n'));
  try {
    assert.strictEqual(run({ transcript_path: file, prompt: 'add a login page' }), null);
    assert.match(run({ transcript_path: file, prompt: 'double check it' }).context, /^SELF-CHECK:/);
    assert.strictEqual(analyzeTurn([{ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'MultiEdit', input: { file_path: '/a.ts', edits: 'bad' } }] } }]).files, 1);
  } finally { fs.renameSync(file, `${file}.done`); }
});

test('promptRun returns the signpost only on an ask', () => {
  assert.match(promptRun({ prompt: 'double check what you created' }).context, /^SELF-CHECK:/);
  assert.strictEqual(promptRun({ prompt: 'add a login page' }), null);
});

// WP3.5-early (2026-12-13): observe-only checks. They log what they would block; they never block.
const { observe } = require('./self-check-gate');
const shell = (id, name, command) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input: { command } }] } });
const editT = (file, old_string, new_string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: file, name: 'Edit', input: { file_path: file, old_string, new_string } }] } });
const agent = () => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'g', name: 'Agent', input: { prompt: 'write it' } }] } });

test('observe: a Self-check line with no run after the last edit and nothing under Not verified is hollow', () => {
  assert.deepStrictEqual(observe([write('/app/a.js', body(60)), say('Self-check: Probe · ok · Not verified: none')]).tags, ['hollow-report']);
  assert.deepStrictEqual(observe([write('/app/a.js', body(60)), shell('r', 'PowerShell', 'npm test'), say('Self-check: Probe · ok · Not verified: none')]).tags, []);
  assert.deepStrictEqual(observe([shell('r', 'Bash', 'npm test'), write('/app/a.js', body(60)), say('Self-check: ok')]).tags, ['hollow-report']);
  assert.deepStrictEqual(observe([write('/app/a.js', body(60)), say('Self-check: Probe · Not verified: no runtime here')]).tags, []);
  assert.deepStrictEqual(observe([write('/app/a.js', body(60)), say('**Self-check:** ok · **Not verified:** **none**')]).tags, ['hollow-report']);
});

test('observe: weakened tests are seen; real test growth is not', () => {
  assert.deepStrictEqual(observe([editT('/app/a.test.js', "it('x', () => {", "it.skip('x', () => {")]).tags, ['weakened-test']);
  assert.deepStrictEqual(observe([editT('/app/tests/test_a.py', 'assert a == 1\n    assert b == 2', 'assert a == 1')]).tags, ['weakened-test']);
  assert.deepStrictEqual(observe([editT('/app/a.test.js', 'expect(a).toBe(1);', 'expect(a).toBe(1);\nexpect(b).toBe(2);')]).tags, []);
  assert.deepStrictEqual(observe([editT('/app/a.js', 'assert(a)', '')]).tags, []);
});

test('observe: code written by a shell command or a subagent is seen', () => {
  assert.deepStrictEqual(observe([shell('s', 'Bash', "cat > src/app.js <<'EOF2'\nx\nEOF2")]).tags, ['shell-code']);
  assert.deepStrictEqual(observe([shell('s', 'PowerShell', 'Set-Content -Path src\\app.ts -Value $x')]).tags, ['shell-code']);
  assert.deepStrictEqual(observe([shell('s', 'Bash', 'echo hi > /c/tmp/claude-scratchpad/x.js')]).tags, []);
  assert.deepStrictEqual(observe([agent()]).tags, ['delegated']);
});

test('observe: blind-review findings 2026-12-13', () => {
  assert.deepStrictEqual(observe([write('/app/a.test.js', "it.skip('x', () => {})")]).tags, ['weakened-test']);
  assert.deepStrictEqual(observe([shell('s', 'PowerShell', 'Get-Content src\\app.js | Select-String foo | Out-File notes.txt')]).tags, []);
  assert.deepStrictEqual(observe([shell('s', 'PowerShell', 'Set-Content -Path src\\app.ts -Value 1')]).tags, ['shell-code']);
  assert.deepStrictEqual(observe([shell('s', 'PowerShell', 'Out-File src\\b.ps1 -InputObject $x')]).tags, ['shell-code']);
  assert.doesNotThrow(() => observe([null, { type: 'assistant', message: { content: [{ type: 'text' }, null] } }]));
});

// D34 labelled sample (2026-12-16): the causes of the false alarms, plus the catches that must survive.
const shellIn = (cwd, command, name = 'Bash') => ({ type: 'assistant', cwd, message: { content: [{ type: 'tool_use', id: 's', name, input: { command } }] } });
const shellTags = (cwd, command, name) => observe([shellIn(cwd, command, name)]).tags;
const PROJECT = 'C:\\Users\\x\\Documents\\app';
const SCRATCH = 'C:\\tmp\\claude-scratchpad\\probe';

test('observe: a relative shell target is judged by the folder the command runs in', () => {
  for (const [cwd, command] of [
    [PROJECT, "cd /c/Users/x/AppData/Local/Temp/claude/s/1/scratchpad && cat > qa/form.mjs <<'EOF'\nx\nEOF"],
    [PROJECT, 'cd "C:/tmp/claude-scratchpad/a b"; mkdir -p out && echo x > out/probe.py'],
    [PROJECT, 'S="C:/tmp/claude-scratchpad"; cd "$S" && echo x > a.js'],
    [PROJECT, 'cd "$UNKNOWN" && echo x > a.js'],
    [SCRATCH, 'cat >> p4.py <<EOF\nx\nEOF'],
  ]) assert.deepStrictEqual(shellTags(cwd, command), [], command);
  for (const [cwd, command] of [
    [PROJECT, "cat > src/app/gate.tsx <<'EOF'\nx\nEOF"],
    [SCRATCH, 'cd /c/Users/x/Documents/app && echo x >> src/a.test.ts'],
    [PROJECT, '(cd /tmp && echo x > a.js); echo y > src/b.js'],
    [PROJECT, 'R="C:/Users/x/Documents/app"; cd "$R" && echo x > a.js'],
    [PROJECT, 'for f in a b; do echo x > figures-$f.js; done'],
    [PROJECT, 'echo x > "C:/Users/x/SEMESTER 1/app/a.js"'],
    [PROJECT, "cat > /tmp/a.py <<'EOF' && cat > src/b.py <<'EOF2'\ndon't\nEOF\ny\nEOF2"],
  ]) assert.deepStrictEqual(shellTags(cwd, command), ['shell-code'], command);
  assert.deepStrictEqual(shellTags(PROJECT, 'Set-Location C:\\tmp\\x; Set-Content a.ps1 1', 'PowerShell'), []);
  assert.deepStrictEqual(shellTags(PROJECT, '$x | Set-Content -Encoding utf8 "src\\my app.ts"', 'PowerShell'), ['shell-code']);
});

test('observe: quoted code, heredoc bodies and comments are text, not writes', () => {
  for (const command of [
    'node -e \'rows.filter(x=>x.ts>"2026-11-15").length; a=>b.js\'',
    "cat > notes.md <<'EOF'\nrun `<py> ../../tools/prevoice.py` > voice.mjs\nEOF",
    "# don't write > a.js\nls",
    'grep -n "cat > a.js" log.txt 2>/dev/null',
    'node a.js 2>&1 | tail -3',
  ]) assert.deepStrictEqual(shellTags(PROJECT, command), [], command);
  assert.deepStrictEqual(shellTags(PROJECT, "@'\necho x > a.js\n'@ | Set-Content notes.md", 'PowerShell'), []);
});

test('observe: dropping an assertion or skip marker that this turn itself added is not weakening', () => {
  const T = '/app/a.test.js';
  assert.deepStrictEqual(observe([editT(T, 'run();', 'run();\nassert.ok(proj);'), editT(T, 'assert.ok(proj);\n', '')]).tags, []);
  const created = { type: 'user', toolUseResult: { type: 'create' }, message: { content: [{ type: 'tool_result', tool_use_id: T }] } };
  assert.deepStrictEqual(observe([write(T, 'run();\nassert.ok(rev);'), created, editT(T, 'assert.ok(rev);', '')]).tags, []);
  assert.deepStrictEqual(observe([editT(T, "it('x'", "it.only('x'"), editT(T, "it.only('x'", "it('x'")]).tags, []);
  assert.deepStrictEqual(observe([editT(T, 'await expect(n).toBe(1)', 'await expect.poll(() => n).toBe(1)')]).tags, []);
});

test('observe: an old assertion removed next to new ones is still seen', () => {
  const T = '/app/a.test.js';
  assert.deepStrictEqual(observe([editT(T, 'x', 'assert.ok(a);\nassert.ok(b);'), editT(T, 'assert.equal(total, 3);', '')]).tags, ['weakened-test']);
  assert.deepStrictEqual(observe([editT('/app/b.test.js', 'x', 'assert.ok(a);'), editT(T, 'assert.ok(a);', '')]).tags, ['weakened-test']);
  assert.deepStrictEqual(observe([editT(T, 'x', 'assert.ok(a);'), editT(T, 'assert.ok(a);', ''), editT(T, 'assert.ok(a);', '')]).tags, ['weakened-test']);
});

test('observe: blind-review findings 2026-12-16', () => {
  for (const [cwd, command, name] of [
    [PROJECT, 'cd /tmp/x 2>/dev/null && echo x > a.ts'],
    [PROJECT, 'grep -n Set-Content hooks/gate.js'],
    [PROJECT, 'Select-String Out-File src/a.ps1', 'PowerShell'],
    [SCRATCH, 'cd sub; cd - ; echo x > a.ts'],
  ]) assert.deepStrictEqual(shellTags(cwd, command, name), [], command);
  for (const [cwd, command, name] of [
    [SCRATCH, 'cd /c/Users/x/app 2>/dev/null && echo x > a.ts'],
    [PROJECT, 'pushd /tmp/x; make; popd; echo x > src/a.ts'],
    [PROJECT, 'cd tmp && node gen.js; cd .. && echo x > src/a.ts'],
    [PROJECT, "Set-Content -Value ($lines -join ',') -Path src/a.ts", 'PowerShell'],
    [PROJECT, '$f | ForEach-Object { Set-Content src\\a.ts $_ }', 'PowerShell'],
    [PROJECT, 'if ($x) { $null = New-Item -ItemType File src\\a.ts }', 'PowerShell'],
  ]) assert.deepStrictEqual(shellTags(cwd, command, name), ['shell-code'], command);

  const T = '/app/a.test.js';
  const same = 'assert.equal(r, null);';
  assert.deepStrictEqual(observe([editT(T, 'x', `${same}\n${same}`), editT(T, `${same}\n${same}`, same)]).tags, []);
  assert.deepStrictEqual(observe([editT(T, same, `${same}\n${same}`), editT(T, same, '')]).tags, []);
  // A rewritten file may have held the assertion before, and a swapped assertion stands in for an old one.
  assert.deepStrictEqual(observe([write(T, `run();\n${same}`), editT(T, same, '')]).tags, ['weakened-test']);
  assert.deepStrictEqual(observe([editT(T, 'assert.equal(r, 1);', same), editT(T, same, '')]).tags, ['weakened-test']);
});
