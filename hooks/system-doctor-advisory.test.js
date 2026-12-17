// system-doctor-advisory.test.js — node --test (v10.71.3). The DRIFT line carries the snapshot's
// age and says when the system changed after it. Snapshot and changelog are temp files only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { run, formatAge } = require('./system-doctor-advisory.js');

const H = 3600_000;
function fixture({ takenAt, red, changelogAt }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doctor-advisory-'));
  const snapshot = path.join(dir, 'system-ground-truth.json');
  const status = { 'skill-counts': true, agents: !red };
  fs.writeFileSync(snapshot, JSON.stringify({ generated_at: new Date(takenAt).toISOString(), overall: { validators_status: status } }));
  const changelog = path.join(dir, 'SYSTEM_CHANGELOG.md');
  fs.writeFileSync(changelog, '# log');
  fs.utimesSync(changelog, new Date(changelogAt), new Date(changelogAt));
  return { snapshot, changelog };
}

test('red snapshot newer than the last change: DRIFT line with its age, no stale warning', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  const f = fixture({ takenAt: now - 3 * H, red: true, changelogAt: now - 5 * H });
  const r = run({ ...f, now });
  assert.match(r.context, /^DRIFT: \/system-doctor snapshot \(3 h old\) reports 1 red validator\(s\) — agents\./);
  assert.doesNotMatch(r.context, /changed after/);
});

test('red snapshot older than the last change: the line says it may be out of date', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  const f = fixture({ takenAt: now - 3 * H, red: true, changelogAt: now - 1 * H });
  assert.match(run({ ...f, now }).context, /The system changed after this snapshot, so it may be out of date\./);
});

test('green snapshot stays silent; a snapshot over 7 days old gets the refresh note', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  assert.strictEqual(run({ ...fixture({ takenAt: now - H, red: false, changelogAt: now }), now }), null);
  const old = run({ ...fixture({ takenAt: now - 8 * 24 * H, red: true, changelogAt: now }), now });
  assert.match(old.context, /^NOTE: system-doctor snapshot is 8d old/);
});

test('formatAge boundaries', () => {
  assert.strictEqual(formatAge(0), '0 min');
  assert.strictEqual(formatAge(59 * 60000), '59 min');
  assert.strictEqual(formatAge(60 * 60000), '1 h');
  assert.strictEqual(formatAge(47 * H), '47 h');
  assert.strictEqual(formatAge(48 * H), '2 d');
});

test('a generated_at ahead of the clock falls back to the file time, so a stale snapshot is still caught', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  const f = fixture({ takenAt: now + 2 * H, red: true, changelogAt: now });
  const old = new Date(now - 8 * 24 * H);
  fs.utimesSync(f.snapshot, old, old);
  assert.match(run({ ...f, now }).context, /^NOTE: system-doctor snapshot is 8d old/);
});
