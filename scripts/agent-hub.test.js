'use strict';
// node --test scripts/agent-hub.test.js — runs against a throwaway home folder, never the real one.
const test = process.platform === 'win32' ? require('node:test') : require('node:test').skip;   // the script under test is Windows only
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-hub-'));
process.env.AGENT_HUB_HOME = home;
process.env.AGENT_HUB_TRASH = path.join(home, 'trash');
const hub = require('./agent-hub');

const OLD = new Date('2026-01-01'), MID = new Date('2026-06-01'), NEW = new Date('2026-11-01');
function write(rel, text, when) {
  const p = path.join(home, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
  fs.utimesSync(p, when, when);
}
const skill = (root, name, body, when, extra = {}) => {
  write(`${root}/${name}/SKILL.md`, body, when);
  for (const [rel, text] of Object.entries(extra)) write(`${root}/${name}/${rel}`, text, when);
};
const silent = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };

skill('.claude/skills', 'same', 'a\nb\n', MID);
skill('.claude/skills', 'grown', 'a\nb\nc\n', MID, { 'ref/x.md': 'x' });
skill('.claude/skills', 'edited', 'a\n', MID);
skill('.claude/skills', 'extra', 'a\n', MID);
skill('.agents/skills', 'installed', 'i\n', MID);
skill('.cursor/skills', 'same', 'a\r\nb\r\n', OLD);              // only the line endings differ
skill('.cursor/skills', 'grown', 'a\nb\n', OLD);                  // an older version, missing a file
skill('.cursor/skills', 'edited', 'a\nimproved\n', NEW);          // changed after the original
skill('.cursor/skills', 'extra', 'a\n', OLD, { 'own.md': 'o' });  // holds a file the original lacks
skill('.cursor/skills', 'installed', 'i\n', OLD);
skill('.cursor/skills', 'theirs', 't\n', OLD);                    // no original anywhere
const states = () => Object.fromEntries(hub.scan('.cursor/skills').map((r) => [r.name, r.state]));

test('copies are classified against the originals', () => {
  assert.deepStrictEqual(states(), { same: 'identical', grown: 'older', edited: 'review', extra: 'review', installed: 'identical', theirs: 'unique' });
});

test('a dry run moves nothing', () => {
  silent(() => hub.retire(['.cursor/skills']));
  assert.strictEqual(states().same, 'identical');
  assert.ok(!fs.existsSync(path.join(home, 'trash')));
});

test('retire swaps safe copies for junctions and keeps the rest', () => {
  silent(() => hub.retire(['.cursor/skills', '--apply']));
  assert.deepStrictEqual(states(), { same: 'linked', grown: 'linked', edited: 'review', extra: 'review', installed: 'linked', theirs: 'unique' });
  assert.strictEqual(fs.readFileSync(path.join(home, '.cursor/skills/grown/ref/x.md'), 'utf8'), 'x', 'the junction serves the original');
  assert.strictEqual(fs.readFileSync(path.join(home, '.cursor/skills/installed/SKILL.md'), 'utf8'), 'i\n', 'hub-installed skills resolve too');
  const [stamp] = fs.readdirSync(path.join(home, 'trash'));
  assert.strictEqual(fs.readFileSync(path.join(home, 'trash', stamp, '.cursor_skills/same/SKILL.md'), 'utf8'), 'a\r\nb\r\n', 'the copy is in the trash, intact');
  assert.strictEqual(fs.readFileSync(path.join(home, '.claude/skills/same/SKILL.md'), 'utf8'), 'a\nb\n', 'the original is untouched');
});

test('--names retires a reviewed copy', () => {
  silent(() => hub.retire(['.cursor/skills', '--names', 'edited', '--apply']));
  assert.strictEqual(states().edited, 'linked');
  assert.strictEqual(states().extra, 'review');
});

test('an agent that cannot read junctions gets hard links, and a junction there is converted', () => {
  const G = '.gemini/config/skills';
  const at = (...p) => path.join(home, G, ...p);
  const ino = (p) => fs.statSync(p, { bigint: true }).ino;
  skill('.claude/skills', 'hl', 'v1\n', MID, { 'ref/a.md': 'a' });
  skill(G, 'hl', 'v0\n', OLD);
  fs.symlinkSync(path.join(home, '.claude/skills/same'), at('same'), 'junction');
  silent(() => hub.retire([G, '--apply']));
  for (const n of ['hl', 'same']) {
    assert.ok(!fs.lstatSync(at(n)).isSymbolicLink(), `${n} is a real folder`);
    assert.strictEqual(ino(at(n, 'SKILL.md')), ino(path.join(home, '.claude/skills', n, 'SKILL.md')), `${n}/SKILL.md is the original's file`);
  }
  assert.strictEqual(fs.readFileSync(at('hl/ref/a.md'), 'utf8'), 'a');
  assert.strictEqual(fs.readFileSync(path.join(home, '.claude/skills/same/SKILL.md'), 'utf8'), 'a\nb\n', 'removing the junction left its target alone');
  const state = () => Object.fromEntries(hub.scan(G).map((r) => [r.name, r.state]));
  assert.deepStrictEqual(state(), { hl: 'linked', same: 'linked' });

  // A tool that replaces the original file (temp file + rename) breaks the link: the copy shows as older, retire relinks.
  const orig = path.join(home, '.claude/skills/hl/SKILL.md');
  fs.writeFileSync(`${orig}.tmp`, 'v2\n'); fs.renameSync(`${orig}.tmp`, orig); fs.utimesSync(orig, NEW, NEW);
  assert.strictEqual(fs.readFileSync(at('hl/SKILL.md'), 'utf8'), 'v1\n', 'the agent still sees the old text');
  assert.strictEqual(state().hl, 'older');
  silent(() => hub.retire([G, '--apply']));
  assert.strictEqual(fs.readFileSync(at('hl/SKILL.md'), 'utf8'), 'v2\n');
  assert.strictEqual(state().hl, 'linked');
});

test('link exposes Claude skills in the hub once', () => {
  silent(() => hub.link(['same', 'installed', 'missing']));
  assert.ok(fs.lstatSync(path.join(home, '.agents/skills/same')).isSymbolicLink());
  assert.strictEqual(fs.readFileSync(path.join(home, '.agents/skills/same/SKILL.md'), 'utf8'), 'a\nb\n');
  assert.ok(!fs.existsSync(path.join(home, '.agents/skills/missing')));
  silent(() => hub.link(['--all']));
  assert.deepStrictEqual(fs.readdirSync(path.join(home, '.agents/skills')).sort(), ['edited', 'extra', 'grown', 'hl', 'installed', 'same']);
});

test('prune clears what an archived skill left behind, and keeps a copy that holds more', () => {
  const at = (...p) => path.join(home, ...p);
  skill('.claude/skills', 'gone', 'g\n', MID);
  fs.symlinkSync(at('.claude/skills/gone'), at('.agents/skills/gone'), 'junction');
  fs.symlinkSync(at('.claude/skills/gone'), at('.cursor/skills/gone'), 'junction');
  fs.mkdirSync(at('.gemini/config/skills/gone'), { recursive: true });
  fs.linkSync(at('.claude/skills/gone/SKILL.md'), at('.gemini/config/skills/gone/SKILL.md'));
  skill('.antigravity/skills', 'gone', 'g\n', MID, { 'mine.md': 'm' });
  fs.mkdirSync(at('.claude/skills/_archived'), { recursive: true });
  fs.renameSync(at('.claude/skills/gone'), at('.claude/skills/_archived/gone'));   // the archive step

  skill('.claude/skills/_archived', 'theirs', 't2', MID);                           // archived long ago; Cursor keeps its own copy
  assert.throws(() => hub.prune(['--apply']), /needs the names/);
  silent(() => hub.prune(['gone']));
  assert.ok(fs.lstatSync(at('.agents/skills/gone')).isSymbolicLink(), 'a dry run removes nothing');
  silent(() => hub.prune(['gone', '--apply']));
  for (const d of ['.agents/skills', '.cursor/skills', '.gemini/config/skills']) assert.ok(!fs.readdirSync(at(d)).includes('gone'), `${d} is clean`);
  assert.strictEqual(fs.readFileSync(at('.antigravity/skills/gone/mine.md'), 'utf8'), 'm', 'a copy with its own file stays');
  assert.strictEqual(fs.readFileSync(at('.claude/skills/_archived/gone/SKILL.md'), 'utf8'), 'g\n', 'the archived skill is untouched');
  assert.ok(fs.readdirSync(at('.cursor/skills')).includes('theirs'), 'an archived skill that was not named stays');
});
