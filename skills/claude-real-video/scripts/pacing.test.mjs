// Tests for pacing.mjs. Run: node --test
// The last test builds a 10 s three-shot clip with ffmpeg (2 s red, 3 s blue, 5 s green), so cuts are known.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseShowinfo, shotStats, speechStats } from './pacing.mjs';

test('parseShowinfo reads pts_time from ffmpeg showinfo lines', () => {
  const err = '[Parsed_showinfo_2 @ 0x1] n:   0 pts:  48 pts_time:2.002   duration:1\n[Parsed_showinfo_2 @ 0x1] n:   1 pts: 120 pts_time:5       duration:1';
  assert.deepEqual(parseShowinfo(err), [2.002, 5]);
});

test('shotStats: cuts split the timeline into shots', () => {
  const s = shotStats([2, 5], 10);
  assert.equal(s.cuts, 2);
  assert.equal(s.shot_count, 3);
  assert.equal(s.cuts_per_minute, 12);
  assert.equal(s.mean_shot_seconds, 3.33);
  assert.equal(s.median_shot_seconds, 3);
  assert.deepEqual(s.longest_shots[0], { start: 5, length: 5 });
});

test('shotStats: no cuts is one long take; cuts outside the clip are ignored', () => {
  const s = shotStats([0, 12], 10);
  assert.equal(s.cuts, 0);
  assert.equal(s.median_shot_seconds, 10);
});

test('speechStats counts words of segments starting inside the window', () => {
  const segs = [{ start: 1, text: 'hello there friend' }, { start: 9.5, text: 'and - more' }, { start: 12, text: 'late words' }];
  assert.deepEqual(speechStats(segs, 0, 10), { words: 5, words_per_minute: 30, first_line: 'hello there friend' });
});

test('parseArgs validates flags', () => {
  assert.deepEqual(parseArgs(['v.mp4', '--hook', '5']), { target: 'v.mp4', opts: { threshold: 0.3, hook: 5 } });
  assert.throws(() => parseArgs(['v.mp4', '--threshold', '2']));
  assert.throws(() => parseArgs([]));
});

test('end to end on a crv-style folder with known cuts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pacing-test-'));
  try {
    const shot = (c, d) => ['-f', 'lavfi', '-i', `color=${c}:s=320x240:r=24:d=${d}`];
    const mk = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...shot('red', 2), ...shot('blue', 3), ...shot('green', 5),
      '-filter_complex', '[0][1][2]concat=n=3:v=1:a=0', '-pix_fmt', 'yuv420p', join(dir, 'source.mp4')], { encoding: 'utf8' });
    assert.equal(mk.status, 0, mk.stderr);
    writeFileSync(join(dir, 'transcript.json'), JSON.stringify([{ start: 0.5, end: 3, text: 'one two three four' }, { start: 6, end: 8, text: 'five six' }]));
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('./pacing.mjs', import.meta.url)), dir], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.cuts, 2);
    assert.deepEqual(out.cut_times.map(Math.round), [2, 5]);
    assert.equal(out.hook.cuts, 2);
    assert.equal(out.hook.words, 6);
    assert.equal(out.speech.words, 6);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
