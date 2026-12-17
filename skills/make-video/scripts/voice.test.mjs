// Offline tests for voice.mjs (no TTS, no ffmpeg): node --test voice.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { alignWords, buildConcat, layout, lintScript, paceReport, parseLoudnorm, parseTranscribeStream } from './voice.mjs';

test('parseTranscribeStream: collects word chunks and ignores progress lines', () => {
  const out = [
    '{"type":"progress","phase":"transcription","status":"started"}',
    '{"type":"words","words":[{"text":"So","start":0,"end":0.24}]}',
    'not json',
    '{"type":"words","words":[{"text":"Idel","start":1.84,"end":2.24}]}',
  ].join('\n');
  const r = parseTranscribeStream(out);
  assert.equal(r.ok, true);
  assert.deepEqual(r.words.map((w) => w.text), ['So', 'Idel']);
});

test('parseTranscribeStream: prefers the transcript path from the final result line', () => {
  const r = parseTranscribeStream('{"ok":true,"engine":"parakeet","wordCount":9,"transcriptPath":"C:\\\\tmp\\\\transcript.json"}');
  assert.deepEqual(r, { ok: true, transcriptPath: 'C:\\tmp\\transcript.json' });
});

test('parseTranscribeStream: reports a missing engine with its own remedy', () => {
  const r = parseTranscribeStream('{"ok":false,"skipped":true,"reason":"whisper_unavailable","install":"hyperframes models install parakeet"}');
  assert.equal(r.ok, false);
  assert.equal(r.why, 'whisper_unavailable — fix: npx hyperframes models install parakeet');
});

test('alignWords: script text wins over a misheard word', () => {
  const heard = [{ text: 'The', start: 0, end: 0.2 }, { text: 'STK', start: 0.2, end: 0.6 }, { text: 'ships.', start: 0.6, end: 1 }];
  const { words, missing } = alignWords('The SDK ships.', heard);
  assert.deepEqual(words.map((w) => w.text), ['The', 'SDK', 'ships.']);
  assert.equal(words[1].start, 0.2);
  assert.deepEqual(missing, ['SDK']);
});

test('alignWords: a dropped word sits in the gap before the next heard word', () => {
  const heard = [{ text: 'facilitating', start: 0, end: 0.9 }, { text: 'that', start: 1.6, end: 1.8 }];
  const { words, missing } = alignWords('facilitating outcomes that', heard);
  assert.deepEqual(words.map((w) => [w.text, w.start, w.end]), [['facilitating', 0, 0.9], ['outcomes', 0.9, 1.6], ['that', 1.6, 1.8]]);
  assert.deepEqual(missing, ['outcomes']);
});

test('alignWords: one heard word split across two script words, by length', () => {
  const { words } = alignWords('Build config', [{ text: 'BuildConfig', start: 1, end: 2.1 }]);
  assert.equal(words.length, 2);
  assert.equal(words[0].start, 1);
  assert.ok(Math.abs(words[0].end - 1.5) < 1e-9);
  assert.equal(words[1].end, 2.1);
});

test('alignWords: two heard words merged into one script word', () => {
  const { words } = alignWords('hand-tuned values', [
    { text: 'hand', start: 0, end: 0.3 }, { text: 'tuned', start: 0.3, end: 0.6 }, { text: 'values', start: 0.6, end: 1 },
  ]);
  assert.deepEqual(words.map((w) => [w.text, w.start, w.end]), [['hand-tuned', 0, 0.6], ['values', 0.6, 1]]);
});

test('alignWords: script longer than transcript holds the last end', () => {
  const { words, missing } = alignWords('one two', [{ text: 'one', start: 0, end: 0.4 }]);
  assert.equal(words[1].start, 0.4);
  assert.deepEqual(missing, ['two']);
});

test('layout: per-line pauses, none after the last line', () => {
  const { starts, end } = layout([1, 2, 1.5], [400, 0, 999], 250);
  assert.deepEqual(starts, [0, 1.4, 3.4]);
  assert.equal(end, 4.9);
});

test('paceReport flags fast and slow scenes', () => {
  const lines = [
    { scene: 'a', text: 'one two three four five six seven eight nine ten' }, // 10 words / 2 s = 300 wpm
    { scene: 'b', text: 'slow words' },                                       // 2 words / 4 s = 30 wpm
    { scene: 'c', text: 'five words read at pace' },                          // 5 words / 2 s = 150 wpm
  ];
  const r = paceReport(lines, [2, 4, 2]);
  assert.deepEqual(r.map((s) => s.flag), ['FAST', 'SLOW', 'ok']);
});

test('buildConcat: resets PTS on every input and inserts only non-zero gaps', () => {
  const f = buildConcat(3, { sampleRate: 24000, layout: 'mono' }, [300, 0]);
  assert.match(f, /\[0:a\]aresample=24000,aformat=sample_rates=24000:channel_layouts=mono,asetpts=PTS-STARTPTS\[a0\]/);
  assert.match(f, /anullsrc=r=24000:cl=mono,atrim=duration=0\.3/);
  assert.ok(!f.includes('[s1]'));
  assert.ok(f.endsWith('[a0][s0][a1][a2]concat=n=4:v=0:a=1[out]'));
});

test('lintScript: podcast errors for unknown speaker, placeholders, stage directions, markdown', () => {
  const r = lintScript({
    mode: 'podcast',
    hosts: { teacher: { voice: 'am_michael' }, student: { voice: 'af_heart' } },
    lines: [
      { scene: 's1', speaker: 'teacher', text: 'Welcome.' },
      { scene: 's1', speaker: 'narrator', text: 'Hi.' },
      { scene: 's1', speaker: 'student', text: '...' },
      { scene: 's1', speaker: 'teacher', text: '[laughs] That is right.' },
      { scene: 's1', speaker: 'student', text: 'So **value** is key?' },
    ],
  });
  assert.equal(r.errors.length, 4);
  assert.ok(r.errors.some((e) => e.includes('"narrator"')));
  assert.ok(r.errors.some((e) => e.includes('placeholder')));
  assert.ok(r.errors.some((e) => e.includes('stage direction')));
  assert.ok(r.errors.some((e) => e.includes('markdown')));
});

test('lintScript: podcast warns on long lines, monologues and seam phrases', () => {
  const r = lintScript({
    mode: 'podcast',
    hosts: { a: { voice: 'am_michael' }, b: { voice: 'af_heart' } },
    lines: [
      { scene: 's', speaker: 'a', text: 'x'.repeat(120) },
      { scene: 's', speaker: 'a', text: 'Two.' },
      { scene: 's', speaker: 'a', text: 'Welcome back, three.' },
    ],
  });
  assert.equal(r.errors.length, 0);
  assert.equal(r.warnings.length, 3);
});

test('lintScript: a clean video script passes', () => {
  const r = lintScript({ mode: 'video', voice: 'af_heart', lines: [{ scene: 'hook', text: 'Why do incidents keep coming back?' }] });
  assert.deepEqual(r, { errors: [], warnings: [] });
});

test('parseLoudnorm reads the last JSON block and rejects silence', () => {
  const err = `[Parsed_loudnorm_0 @ 0x1]\n{\n\t"input_i" : "-19.10",\n\t"input_tp" : "-2.80",\n\t"input_lra" : "6.20",\n\t"input_thresh" : "-29.40",\n\t"target_offset" : "0.30"\n}\n[out#0/null @ 0x2] video:0KiB audio:13954KiB\nsize=N/A time=00:04:57.67`;
  assert.equal(parseLoudnorm(err).input_i, '-19.10');
  assert.throws(() => parseLoudnorm(err.replace('"-19.10"', '"-inf"')), /bad input_i/);
  assert.throws(() => parseLoudnorm('no json here'), /no measurement/);
});
