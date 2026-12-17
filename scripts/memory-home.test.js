'use strict';
// node --test scripts/memory-home.test.js — runs against a throwaway vault and home, never the real ones.
const test = process.platform === 'win32' ? require('node:test') : require('node:test').skip;   // the script under test is Windows only
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-home-'));
const home = path.join(root, 'home');
process.env.MEMORY_HOME_USERPROFILE = home;
process.env.MEMORY_HOME_VAULT = path.join(root, 'vault');
const mh = require('./memory-home');
const V = process.env.MEMORY_HOME_VAULT;
const D = path.join(home, 'Documents');

test('where: School course folders nest under their course code', () => {
  assert.strictEqual(mh.where(path.join(D, 'School', 'SEMESTER 1', 'ABC117')), path.join(V, 'School', 'SEMESTER 1', 'ABC117'));
  assert.strictEqual(mh.where(path.join(D, 'School', 'SEMESTER 1', 'ABC117-lab05-dev')), path.join(V, 'School', 'SEMESTER 1', 'ABC117', 'ABC117-lab05-dev'));
  assert.strictEqual(mh.where(path.join(D, 'School', 'SEMESTER 1', 'ABC120', 'Team01_ABC120_SEC01')), path.join(V, 'School', 'SEMESTER 1', 'ABC120', 'Team01_ABC120_SEC01'));
  assert.strictEqual(mh.where(path.join(D, 'School')), path.join(V, 'School'));
  assert.strictEqual(mh.where(path.join(D, 'School', 'SEMESTER 1', 'ABC120', 'ABC120-notes')), path.join(V, 'School', 'SEMESTER 1', 'ABC120', 'ABC120-notes'), 'already inside its course: no second level');
});

test('where: trailing slash, forward slashes and Documents itself', () => {
  assert.strictEqual(mh.where(path.join(D, 'portfolio') + '\\'), path.join(V, 'Projects', 'portfolio'));
  assert.strictEqual(mh.where(path.join(D, 'portfolio').replace(/\\/g, '/')), path.join(V, 'Projects', 'portfolio'));
  assert.strictEqual(mh.where(D), null);
});

test('where: other Documents folders go to Projects, ~/.claude to ATLAS, the rest to none', () => {
  assert.strictEqual(mh.where(path.join(D, 'personal-projects', 'example-project')), path.join(V, 'Projects', 'personal-projects', 'example-project'));
  assert.strictEqual(mh.where(path.join(home, '.claude')), path.join(V, 'ATLAS'));
  assert.strictEqual(mh.where(path.join(home, '.claude', 'skills')), path.join(V, 'ATLAS'));
  assert.strictEqual(mh.where('C:\\tmp\\scratch'), null);
  assert.strictEqual(mh.where(path.join(home, 'Documents2', 'x')), null);
  assert.strictEqual(mh.where(path.join(D, 'school', 'x')), path.join(V, 'School', 'x'), 'case-insensitive like Windows');
});

test('chain: nearest first, ends at ATLAS, existing files only unless all', () => {
  const lab = path.join(D, 'School', 'SEMESTER 1', 'ABC117-lab05-dev');
  const all = mh.chain(lab, { all: true });
  assert.deepStrictEqual(all, [
    path.join(V, 'School', 'SEMESTER 1', 'ABC117', 'ABC117-lab05-dev', 'MEMORY.md'),
    path.join(V, 'School', 'SEMESTER 1', 'ABC117', 'MEMORY.md'),
    path.join(V, 'School', 'SEMESTER 1', 'MEMORY.md'),
    path.join(V, 'School', 'MEMORY.md'),
    path.join(V, 'ATLAS', 'MEMORY.md'),
  ]);
  fs.mkdirSync(path.join(V, 'School'), { recursive: true });
  fs.writeFileSync(path.join(V, 'School', 'MEMORY.md'), 'x');
  assert.deepStrictEqual(mh.chain(lab), [path.join(V, 'School', 'MEMORY.md')]);
  assert.deepStrictEqual(mh.chain('C:\\tmp\\scratch', { all: true }), [path.join(V, 'ATLAS', 'MEMORY.md')]);
});

test('ensure: new project gets a junction; repeat is ok; existing files move without overwrite', () => {
  const proj = path.join(D, 'personal-projects', 'NewApp');
  const pdir = path.join(root, 'projects', 'slug-new');
  fs.mkdirSync(pdir, { recursive: true });
  assert.strictEqual(mh.ensure(proj, pdir).action, 'linked');
  assert.strictEqual(fs.lstatSync(path.join(pdir, 'memory')).isSymbolicLink(), true);
  assert.strictEqual(mh.ensure(proj, pdir).action, 'ok', 'second call is a no-op');

  const proj2 = path.join(D, 'personal-projects', 'OldApp');
  const pdir2 = path.join(root, 'projects', 'slug-old');
  fs.mkdirSync(path.join(pdir2, 'memory'), { recursive: true });
  fs.writeFileSync(path.join(pdir2, 'memory', 'MEMORY.md'), 'index');
  const r = mh.ensure(proj2, pdir2);
  assert.strictEqual(r.action, 'moved');
  assert.strictEqual(fs.readFileSync(path.join(r.target, 'MEMORY.md'), 'utf8'), 'index');
  assert.strictEqual(fs.readFileSync(path.join(pdir2, 'memory', 'MEMORY.md'), 'utf8'), 'index', 'readable through the junction');
  assert.ok(fs.readdirSync(pdir2).some((n) => n.startsWith('memory.pre-junction-')), 'old folder kept aside, not deleted');

  const pdir3 = path.join(root, 'projects', 'slug-clash');
  fs.mkdirSync(path.join(pdir3, 'memory'), { recursive: true });
  fs.writeFileSync(path.join(pdir3, 'memory', 'MEMORY.md'), 'other');
  assert.strictEqual(mh.ensure(proj2, pdir3).action, 'conflict', 'never overwrites a vault file');
  assert.strictEqual(mh.ensure('C:\\tmp\\scratch', pdir3).action, 'none');
});

test('where: the vault itself (its Documents alias or its D: path) is ATLAS, never a mirror inside the vault', () => {
  assert.strictEqual(mh.where(path.join(D, 'Wiki')), path.join(V, 'ATLAS'));
  assert.strictEqual(mh.where(path.join(D, 'Wiki', 'wiki', 'personal')), path.join(V, 'ATLAS'));
  assert.strictEqual(mh.where(path.join(V, 'School')), path.join(V, 'ATLAS'));
  assert.strictEqual(mh.where(path.join(D, 'Wikipedia-clone')), path.join(V, 'Projects', 'Wikipedia-clone'), 'only the Wiki folder itself, not a name that starts with it');
});

test('where: no second course level when the course folder is any ancestor', () => {
  assert.strictEqual(mh.where(path.join(D, 'School', 'SEMESTER 1', 'ABC117', 'Labs', 'ABC117-lab01')), path.join(V, 'School', 'SEMESTER 1', 'ABC117', 'Labs', 'ABC117-lab01'));
});

test('ensure: a retry after a half-finished move links instead of looping on conflict', () => {
  const proj = path.join(D, 'personal-projects', 'RetryApp');
  const pdir = path.join(root, 'projects', 'slug-retry');
  fs.mkdirSync(path.join(pdir, 'memory'), { recursive: true });
  fs.writeFileSync(path.join(pdir, 'memory', 'a.md'), 'A');
  const target = mh.where(proj);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'a.md'), 'A');          // copied by an earlier call that then failed
  assert.strictEqual(mh.ensure(proj, pdir).action, 'moved');
});

test('ensure: creates a missing project dir; a link made by a racing call reads as ok', () => {
  const proj = path.join(D, 'personal-projects', 'RaceApp');
  const pdir = path.join(root, 'projects', 'slug-missing');
  assert.strictEqual(mh.ensure(proj, pdir).action, 'linked');
  const pdir2 = path.join(root, 'projects', 'slug-race');
  fs.mkdirSync(pdir2, { recursive: true });
  const realLstat = fs.lstatSync;
  let first = true;
  fs.lstatSync = (p, ...a) => {                              // simulate the other session linking between our check and our link
    if (first && p.endsWith('memory')) { first = false; fs.symlinkSync(mh.where(proj), p, 'junction'); const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
    return realLstat(p, ...a);
  };
  try { assert.strictEqual(mh.ensure(proj, pdir2).action, 'ok'); } finally { fs.lstatSync = realLstat; }
});

test('index: nearest level first, tagged, capped with a pointer to the rest', () => {
  const leaf = mh.where(path.join(D, 'idx', 'app'));
  fs.mkdirSync(leaf, { recursive: true });
  fs.writeFileSync(path.join(leaf, 'MEMORY.md'), '# app\nParent: [[Projects/idx/MEMORY]]\n- [Leaf fact](a.md) — near\n');
  fs.writeFileSync(path.join(path.dirname(leaf), 'MEMORY.md'), '# idx\n- [Parent fact](b.md) — far\n');
  fs.mkdirSync(path.join(V, 'ATLAS'), { recursive: true });
  fs.writeFileSync(path.join(V, 'ATLAS', 'MEMORY.md'), '- [Global fact](c.md) — everywhere\n');
  const out = mh.index(path.join(D, 'idx', 'app'));
  const order = ['Leaf fact', 'Parent fact', '[ATLAS]'].map((s) => out.indexOf(s));
  assert.ok(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1])), 'nearest first, ATLAS last: ' + out);
  assert.match(out, /^\[Projects\\idx\\app\] /);
  assert.doesNotMatch(out, /Parent: /, 'only pointer lines');
  assert.doesNotMatch(out, /Global fact/, 'a project gets a pointer to ATLAS, not the ATLAS index itself');
  assert.match(out, /ACTIVE-DIRECTORY\.md/, 'pointer names the skills directory');
  assert.match(out, /recall\.js/, 'pointer names the learnings search');
  assert.match(out, /ATLAS\\MEMORY\.md/, 'pointer names the ATLAS index');
  assert.match(mh.index(path.join(home, '.claude')), /Global fact/, 'ATLAS itself still reads its own index');
  const small = mh.index(path.join(D, 'idx', 'app'), { cap: 120 });
  assert.ok(small.split('\n[ATLAS] ')[0].length <= 240, 'cap respected (the one fixed ATLAS line sits outside it)');
  assert.match(small, /more lines in|cap reached/);
});

test('run: names the parent chain, not the leaf itself', () => {
  const proj = path.join(D, 'School', 'X');
  const pdir = path.join(root, 'projects', 'slug-run');
  fs.mkdirSync(pdir, { recursive: true });
  fs.mkdirSync(path.join(V, 'School'), { recursive: true });
  fs.writeFileSync(path.join(V, 'School', 'MEMORY.md'), 'x');   // the parent this test expects, independent of other tests
  const out = mh.run({ cwd: proj, transcript_path: path.join(pdir, 's.jsonl') });
  assert.match(out.context, /linked this project's memory folder/);
  assert.match(out.context, /MEMORY CHAIN .*School\\MEMORY\.md/);
  assert.doesNotMatch(out.context, /School\\X\\MEMORY\.md/);
  assert.strictEqual(mh.run({}), null);
});
