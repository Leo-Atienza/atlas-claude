// project-trash.test.js — node --test (v10.36.2, audit 2026-11-06 #32). Temp project, temp trash root, temp seen file:
// nothing outside os.tmpdir() is touched.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const pt = require('./lib/project-trash.js');

const DAY = 86400000;
function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'project-trash-test-'));
  const cwd = path.join(base, 'my-project');
  const trash = path.join(cwd, 'TRASH');
  fs.mkdirSync(trash, { recursive: true });
  return { base, cwd, trash, trashRoot: path.join(base, 'tmp-trash'), seenFile: path.join(base, 'seen.json') };
}

test('an entry with an epoch suffix older than 3 days moves; a fresh one stays', () => {
  const t = setup();
  const now = Date.now();
  const old = `notes.md-${Math.floor((now - 4 * DAY) / 1000)}`;
  const fresh = `draft.md-${Math.floor((now - 1 * DAY) / 1000)}`;
  fs.writeFileSync(path.join(t.trash, old), 'x');
  fs.writeFileSync(path.join(t.trash, fresh), 'y');
  const r = pt.rotate(t.cwd, { now, trashRoot: t.trashRoot, seenFile: t.seenFile });
  assert.deepEqual(r.moved, [old]);
  assert.ok(fs.existsSync(path.join(r.dest, old)), 'moved into the trash root, not deleted');
  assert.ok(fs.existsSync(path.join(t.trash, fresh)));
  assert.match(path.basename(r.dest), /^project-trash-my-project-\d+$/);
});

test('an old mtime alone never moves an entry: no suffix → it waits 3 days from first sight', () => {
  const t = setup();
  const now = Date.now();
  const f = path.join(t.trash, 'legacy-folder');
  fs.mkdirSync(f);
  const longAgo = (now - 90 * DAY) / 1000;
  fs.utimesSync(f, longAgo, longAgo); // a rename keeps an old mtime like this
  const first = pt.rotate(t.cwd, { now, trashRoot: t.trashRoot, seenFile: t.seenFile });
  assert.deepEqual(first.moved, [], 'first sight only records it');
  const later = pt.rotate(t.cwd, { now: now + 2 * DAY, trashRoot: t.trashRoot, seenFile: t.seenFile });
  assert.deepEqual(later.moved, [], 'still under 3 days since first seen');
  const done = pt.rotate(t.cwd, { now: now + 3 * DAY + 1000, trashRoot: t.trashRoot, seenFile: t.seenFile });
  assert.deepEqual(done.moved, ['legacy-folder']);
});

test('no TRASH/ folder, or a future epoch suffix, changes nothing', () => {
  const t = setup();
  const now = Date.now();
  fs.writeFileSync(path.join(t.trash, `x.txt-${Math.floor((now + 10 * DAY) / 1000)}`), 'z');
  const r = pt.rotate(t.cwd, { now, trashRoot: t.trashRoot, seenFile: t.seenFile });
  assert.deepEqual(r.moved, []);
  const none = pt.rotate(path.join(t.base, 'no-such-project'), { now, trashRoot: t.trashRoot, seenFile: t.seenFile });
  assert.deepEqual(none, { moved: [], skipped: [], dest: null });
});

test('a fixture session never runs the module', () => {
  assert.equal(pt.run({ session_id: 'fixture-project-trash', cwd: os.tmpdir() }), null);
});
