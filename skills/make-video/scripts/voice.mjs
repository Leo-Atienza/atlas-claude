#!/usr/bin/env node
// voice.mjs — narration builder for make-video study lessons (video and podcast modes).
//
//   node voice.mjs <script.json> [--out <dir>] [--gap-ms 250] [--mp3] [--no-words] [--lint-only]
//
// script.json:
//   { "mode": "video" | "podcast",
//     "voice": "af_heart", "speed": 1.0,                       // video mode default voice
//     "hosts": { "teacher": { "voice": "am_michael", "speed": 1.0 },
//                "student": { "voice": "af_heart",  "speed": 1.08 } },   // podcast mode cast
//     "lines": [ { "scene": "s1", "speaker": "teacher", "text": "…", "pause_after_ms": 400 } ] }
//   Optional per line: "tts" — what Kokoro reads when it differs from the caption text (pronunciation
//   fixes such as "see-quel" for "SQL"). Captions and cue words always come from "text".
//   Optional per line: "speed" — overrides the episode / host speed for that line only.
//
// Per line: Kokoro TTS (`npx hyperframes tts`, free, local) → decoded duration (ffprobe) →
// word timings (`npx hyperframes transcribe`, timings only; the TEXT always comes from the
// script, so a misheard "STK" for "SDK" never reaches captions) → one stitched track.
// Writes to <out>: narration.wav (+ .mp3), timing.json, words.json, study-data.js (inline
// globals for the composition), pace.json. Unchanged lines are reused from the cache.
//
// Harvested (see NOTICE.md beside this file):
//   alignWords      — DixitRam/codebase-explainer-video scripts/words.mjs (MIT)
//   buildConcat     — lfnovo/podcast-creator core.py _build_concat_filter (MIT)
//   paceReport      — idea from digitalsamba/claude-code-video-toolkit gen_vo.py (MIT)
//   lintScript      — ideas from souzatharsis/podcastfy transcript validation (Apache-2.0)
//                     and open-notebook prompt hygiene (MIT); code is ours.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACE = { min: 120, target: [145, 155], max: 170 }; // words per minute (tts.md: 145–155)
export const LIMITS = { podcastChars: 100, videoWords: 30 };

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
export const countWords = (text) => text.split(/\s+|—/).filter((w) => norm(w)).length;

// ---------- lint (runs before any audio is made) ----------
export function lintScript(script) {
  const errors = [];
  const warnings = [];
  const mode = script.mode ?? 'video';
  if (!['video', 'podcast'].includes(mode)) errors.push(`mode must be "video" or "podcast", got "${mode}"`);
  if (!Array.isArray(script.lines) || script.lines.length === 0) errors.push('lines[] is empty');
  const hosts = script.hosts ?? {};
  if (mode === 'podcast' && Object.keys(hosts).length < 2) errors.push('podcast mode needs at least two hosts');
  let run = 0;
  (script.lines ?? []).forEach((l, i) => {
    const at = `line ${i}`;
    const text = (l.text ?? '').trim();
    if (!text) { errors.push(`${at}: empty text`); return; }
    if (/^\s*(\.\.\.|…|TODO|TBD)\s*$/i.test(text) || /\{\{|\}\}|<[a-z_]+>|"\.\.\."/i.test(text)) errors.push(`${at}: placeholder text "${text.slice(0, 40)}"`);
    if (/[*#`_]{1,}|\[[^\]]*\]\(/.test(text)) errors.push(`${at}: markdown left in spoken text`);
    if (/\[(laughs?|sighs?|pause|music|applause)[^\]]*\]/i.test(text)) errors.push(`${at}: stage direction "${text.match(/\[[^\]]*\]/)[0]}" — Kokoro reads it aloud; use pause_after_ms instead`);
    if (l.tts != null && !String(l.tts).trim()) errors.push(`${at}: tts is set but empty`);
    if (l.speed != null && !(Number.isFinite(l.speed) && l.speed >= 0.5 && l.speed <= 2)) errors.push(`${at}: speed must be 0.5–2`);
    if (l.pause_after_ms != null && !(Number.isFinite(l.pause_after_ms) && l.pause_after_ms >= 0 && l.pause_after_ms <= 5000)) errors.push(`${at}: pause_after_ms must be 0–5000`);
    if (mode === 'podcast') {
      if (!hosts[l.speaker]) errors.push(`${at}: speaker "${l.speaker}" is not in hosts (${Object.keys(hosts).join(', ')})`);
      if (text.length > LIMITS.podcastChars) warnings.push(`${at}: ${text.length} chars > ${LIMITS.podcastChars}; split it (shorter lines read better and pace finer)`);
      const prev = script.lines[i - 1];
      run = prev && prev.speaker === l.speaker ? run + 1 : 1;
      if (run === 3) warnings.push(`${at}: ${l.speaker} has 3+ lines in a row; the other host should react`);
      if (i > 0 && /\b(after the break|welcome back|picking up where we left off)\b/i.test(text)) warnings.push(`${at}: segment-seam phrase; episodes are continuous`);
    } else if (countWords(text) > LIMITS.videoWords) {
      warnings.push(`${at}: ${countWords(text)} words > ${LIMITS.videoWords}; one idea per line keeps animation cues tight`);
    }
    if (!l.scene) warnings.push(`${at}: no scene id; pace is reported per scene`);
  });
  return { errors, warnings };
}

// ---------- word alignment: script text wins, Whisper supplies timing ----------
// heard: [{text,start,end}] for ONE line (seconds from that line's start).
export function alignWords(text, heard) {
  const said = text.split(/\s+|—/).filter((w) => norm(w));
  const words = [];
  const missing = [];
  let h = 0;
  let rest = null;
  let restStart = 0;
  for (const t of said) {
    const nt = norm(t);
    if (h >= heard.length) {
      const l = words.at(-1) ?? { end: 0 };
      words.push({ text: t, start: l.end, end: l.end });
      missing.push(t);
      continue;
    }
    const cur = rest ?? norm(heard[h].text);
    const s0 = rest ? restStart : heard[h].start;
    const e0 = heard[h].end;
    if (cur === nt) {
      words.push({ text: t, start: s0, end: e0 }); h++; rest = null;
    } else if (cur.startsWith(nt) && nt) {
      // one heard word covers several script words ("BuildConfig" → Build + config): split by length
      const mid = s0 + (e0 - s0) * (nt.length / cur.length);
      words.push({ text: t, start: s0, end: mid }); rest = cur.slice(nt.length); restStart = mid;
      if (!rest) { h++; rest = null; }
    } else if (nt.startsWith(cur)) {
      // several heard words form one script word ("hand tuned" → "hand-tuned")
      let acc = cur;
      let k = h;
      while (acc.length < nt.length && k + 1 < heard.length) acc += norm(heard[++k].text);
      words.push({ text: t, start: s0, end: heard[k].end }); h = k + 1; rest = null;
    } else {
      let k = h;
      while (k < heard.length && norm(heard[k].text) !== nt) k++;
      if (k < heard.length) { words.push({ text: t, start: heard[k].start, end: heard[k].end }); h = k + 1; rest = null; }
      else {
        // Not heard at all: it was spoken in the gap between the previous word and the next heard one.
        const prevEnd = words.at(-1)?.end ?? 0;
        const start = Math.min(prevEnd, s0);
        words.push({ text: t, start, end: Math.max(start, s0) });
        missing.push(t);
      }
    }
  }
  return { words, missing };
}

// `hyperframes transcribe --json` ends with one result object on stdout: {ok:true, transcriptPath}
// on success, {ok:false, reason, install} when no engine is available. Some versions also stream
// {type:"words"} chunks; collect those when present.
export function parseTranscribeStream(stdout) {
  const words = [];
  let failure = null;
  let transcriptPath = null;
  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('{')) continue;
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    if (j.type === 'words' && Array.isArray(j.words)) words.push(...j.words);
    else if (j.ok === true && j.transcriptPath) transcriptPath = j.transcriptPath;
    else if (j.ok === false) failure = `${j.reason ?? 'unknown'}${j.install ? ` — fix: npx hyperframes ${j.install.replace(/^hyperframes\s+/, '')}` : ''}`;
  }
  if (transcriptPath) return { ok: true, transcriptPath };
  if (words.length) return { ok: true, words };
  return { ok: false, why: failure ?? (stdout.trim().slice(0, 200) || 'no output') };
}

// ---------- timeline + pace ----------
export function layout(durs, pauses, defaultGapMs) {
  const starts = [];
  let t = 0;
  durs.forEach((d, i) => {
    starts.push(+t.toFixed(3));
    t += d + (i < durs.length - 1 ? (pauses[i] ?? defaultGapMs) / 1000 : 0);
  });
  return { starts, end: +t.toFixed(3) };
}

export function paceReport(lines, durs) {
  const scenes = new Map();
  lines.forEach((l, i) => {
    const key = l.scene ?? '(none)';
    const s = scenes.get(key) ?? { scene: key, words: 0, seconds: 0 };
    s.words += countWords(l.text); s.seconds += durs[i];
    scenes.set(key, s);
  });
  return [...scenes.values()].map((s) => {
    const wpm = s.seconds > 0 ? Math.round((s.words / s.seconds) * 60) : 0;
    const flag = wpm > PACE.max ? 'FAST' : wpm < PACE.min ? 'SLOW' : 'ok';
    return { ...s, seconds: +s.seconds.toFixed(2), wpm, flag };
  });
}

// ffmpeg filter graph: reset each clip's timestamps (TTS headers often lie about duration),
// resample to one format, and interleave per-gap silence.
export function buildConcat(n, { sampleRate, layout: ch }, gapsMs) {
  const chains = [];
  const labels = [];
  for (let i = 0; i < n; i++) {
    chains.push(`[${i}:a]aresample=${sampleRate},aformat=sample_rates=${sampleRate}:channel_layouts=${ch},asetpts=PTS-STARTPTS[a${i}]`);
    labels.push(`[a${i}]`);
    const g = i < n - 1 ? gapsMs[i] : 0;
    if (g > 0) {
      chains.push(`anullsrc=r=${sampleRate}:cl=${ch},atrim=duration=${g / 1000},asetpts=PTS-STARTPTS[s${i}]`);
      labels.push(`[s${i}]`);
    }
  }
  return `${chains.join(';')};${labels.join('')}concat=n=${labels.length}:v=0:a=1[out]`;
}

// ---------- process helpers ----------
const WIN = process.platform === 'win32';
// Narration is mastered to the level YouTube and phone players normalise to (raea check flagged -19 LUFS as too quiet).
export const TARGET_LUFS = -14;
const LOUDNORM = `loudnorm=I=${TARGET_LUFS}:TP=-1.5:LRA=11`;

// ffmpeg's loudnorm prints its measurement as a {...} block on stderr (stats lines can follow it); take the last one.
export function parseLoudnorm(stderr) {
  const m = [...stderr.matchAll(/\{[^{}]*"input_i"[^{}]*\}/g)].at(-1);
  if (!m) throw new Error('loudnorm: no measurement in ffmpeg output');
  const j = JSON.parse(m[0]);
  for (const k of ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset']) {
    if (!Number.isFinite(Number(j[k]))) throw new Error(`loudnorm: bad ${k} "${j[k]}" (silent narration?)`);
  }
  return j;
}

// Two-pass loudnorm: measure, then apply with the measured values. loudnorm resamples, so outArgs must set the
// rate back (and, for a video, map and copy the picture: master.mjs).
export function loudnorm(input, output, outArgs) {
  const probe = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-i', input, '-vn', '-af', `${LOUDNORM}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' });
  if (probe.status !== 0) throw new Error(`loudnorm measure failed: ${probe.stderr.slice(-400)}`);
  const j = parseLoudnorm(probe.stderr);
  const af = `${LOUDNORM}:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`;
  run('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-i', input, '-af', af, ...outArgs, output], { stdio: ['ignore', 'ignore', 'inherit'] });
  return j;
}

function run(cmd, args, opts = {}) {
  // Windows: npx is a .cmd shim, which Node only spawns through a shell. Every argument we pass
  // is a file path or a fixed flag (spoken text goes through a .txt file), so quoting is enough.
  if (WIN && cmd === 'npx') {
    const q = (a) => (/[\s&()^|<>"]/.test(a) ? `"${a.replace(/"/g, '')}"` : a);
    return execFileSync('npx.cmd', args.map(q), { shell: true, encoding: 'utf8', ...opts });
  }
  return execFileSync(cmd, args, { encoding: 'utf8', ...opts });
}

function probe(file) {
  const out = run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,channel_layout,channels:format=duration', '-of', 'json', file]);
  const j = JSON.parse(out);
  const st = j.streams?.[0] ?? {};
  const layoutName = st.channel_layout || (st.channels === 1 ? 'mono' : 'stereo');
  return { duration: Number(j.format.duration), sampleRate: Number(st.sample_rate), layout: layoutName };
}

function whisperArgs(voice) {
  const p = (voice ?? 'af_heart')[0];
  if (p === 'a' || p === 'b') return ['--model', 'small.en'];
  const lang = { e: 'es', f: 'fr', h: 'hi', i: 'it', p: 'pt', j: 'ja', z: 'zh' }[p];
  return lang ? ['--model', 'small', '--language', lang] : ['--model', 'small'];
}

// A line's own "speed" overrides the host / episode speed (fix one FAST or SLOW scene without re-voicing the rest).
function voiceFor(script, line) {
  const base = (script.mode ?? 'video') === 'podcast'
    ? script.hosts[line.speaker]
    : { voice: script.voice ?? 'af_heart', speed: script.speed ?? 1.0 };
  return line.speed != null ? { ...base, speed: line.speed } : base;
}

// Clip names carry a hash of voice + speed + text, so an edited line re-renders and the rest are reused.
function clipBase(clips, script, l, i) {
  const v = voiceFor(script, l);
  const key = createHash('sha1').update(JSON.stringify([v.voice, v.speed ?? 1, l.tts ?? l.text])).digest('hex').slice(0, 10);
  return path.join(clips, `line-${String(i).padStart(3, '0')}-${key}`);
}

function parseArgs(argv) {
  const a = { file: null, out: null, gapMs: null, mp3: false, words: true, lintOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--out') a.out = argv[++i];
    else if (v === '--gap-ms') a.gapMs = Number(argv[++i]);
    else if (v === '--mp3') a.mp3 = true;
    else if (v === '--no-words') a.words = false;
    else if (v === '--lint-only') a.lintOnly = true;
    else if (!a.file) a.file = v;
    else throw new Error(`unknown argument: ${v}`);
  }
  if (!a.file) throw new Error('usage: node voice.mjs <script.json> [--out dir] [--gap-ms 250] [--mp3] [--no-words] [--lint-only]');
  if (a.gapMs != null && !(Number.isFinite(a.gapMs) && a.gapMs >= 0 && a.gapMs <= 5000)) throw new Error('--gap-ms must be 0–5000');
  return a;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const script = JSON.parse(readFileSync(args.file, 'utf8'));
  const { errors, warnings } = lintScript(script);
  warnings.forEach((w) => console.warn(`warn: ${w}`));
  if (errors.length) {
    errors.forEach((e) => console.error(`error: ${e}`));
    process.exit(1);
  }
  if (args.lintOnly) { console.log(JSON.stringify({ ok: true, lines: script.lines.length, warnings: warnings.length })); return; }

  const mode = script.mode ?? 'video';
  const out = path.resolve(args.out ?? path.join(path.dirname(args.file), 'voice'));
  const clips = path.join(out, 'clips');
  mkdirSync(clips, { recursive: true });
  const gapMs = args.gapMs ?? (mode === 'podcast' ? 250 : 350);

  const durs = [];
  const heardPerLine = [];
  let fmt = null;
  script.lines.forEach((l, i) => {
    const v = voiceFor(script, l);
    const base = clipBase(clips, script, l, i);
    const wav = `${base}.wav`;
    if (!existsSync(wav)) {
      const txt = `${base}.txt`;
      writeFileSync(txt, (l.tts ?? l.text).trim(), 'utf8');
      run('npx', ['hyperframes', 'tts', txt, '--voice', v.voice, '--speed', String(v.speed ?? 1), '--output', wav], { stdio: ['ignore', 'ignore', 'inherit'] });
    }
    const p = probe(wav);
    fmt ??= p;
    durs.push(p.duration);
    if (args.words) {
      const cache = `${base}.heard.json`;
      if (!existsSync(cache)) {
        const tmp = mkdtempSync(path.join(tmpdir(), 'study-voice-'));
        const said = run('npx', ['hyperframes', 'transcribe', wav, ...whisperArgs(v.voice), '--json'], { cwd: tmp, stdio: ['ignore', 'pipe', 'inherit'] });
        const tj = path.join(tmp, 'transcript.json');
        const heard = existsSync(tj) ? { ok: true, transcriptPath: tj } : parseTranscribeStream(said);
        if (!heard.ok) {
          throw new Error(`transcribe produced no words for line ${i} (${heard.why}). Rerun with --no-words to skip word cues.`);
        }
        const heardWords = heard.transcriptPath ? JSON.parse(readFileSync(heard.transcriptPath, 'utf8')) : heard.words;
        writeFileSync(cache, JSON.stringify(Array.isArray(heardWords) ? heardWords : heardWords.words ?? []));
      }
      heardPerLine.push(JSON.parse(readFileSync(cache, 'utf8')));
    }
    process.stderr.write(`  line ${i + 1}/${script.lines.length} ${p.duration.toFixed(2)}s\n`);
  });

  const pauses = script.lines.map((l) => l.pause_after_ms ?? gapMs);
  const { starts, end } = layout(durs, pauses, gapMs);

  const words = [];
  const missing = [];
  if (args.words) {
    script.lines.forEach((l, li) => {
      const r = alignWords(l.text, heardPerLine[li]);
      r.missing.forEach((m) => missing.push(`line ${li}: "${m}"`));
      r.words.forEach((w, i) => words.push({ line: li, i, text: w.text, start: +(starts[li] + w.start).toFixed(3), end: +(starts[li] + w.end).toFixed(3) }));
    });
  }

  const clipFiles = script.lines.map((l, i) => `${clipBase(clips, script, l, i)}.wav`);
  const wavOut = path.join(out, 'narration.wav');
  const ff = ['-hide_banner', '-nostdin', '-y'];
  clipFiles.forEach((f) => ff.push('-i', f));
  const rawOut = path.join(out, 'narration.raw.wav');
  ff.push('-filter_complex', buildConcat(clipFiles.length, fmt, pauses.slice(0, -1)), '-map', '[out]', rawOut);
  run('ffmpeg', ff, { stdio: ['ignore', 'ignore', 'inherit'] });
  loudnorm(rawOut, wavOut, ['-ar', String(fmt.sampleRate)]);
  if (args.mp3) run('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-i', wavOut, '-c:a', 'libmp3lame', '-b:a', '128k', path.join(out, 'narration.mp3')], { stdio: ['ignore', 'ignore', 'inherit'] });

  const timing = {
    mode, end, starts, durs: durs.map((d) => +d.toFixed(3)),
    lines: script.lines.map((l, i) => ({ i, scene: l.scene ?? null, speaker: l.speaker ?? null, start: starts[i], end: +(starts[i] + durs[i]).toFixed(3) })),
  };
  const pace = paceReport(script.lines, durs);
  writeFileSync(path.join(out, 'timing.json'), JSON.stringify(timing, null, 2));
  writeFileSync(path.join(out, 'pace.json'), JSON.stringify(pace, null, 2));
  if (args.words) writeFileSync(path.join(out, 'words.json'), JSON.stringify(words));
  writeFileSync(path.join(out, 'study-data.js'), `window.STUDY_TIMING = ${JSON.stringify(timing)};\nwindow.STUDY_WORDS = ${JSON.stringify(words)};\n`);

  const flagged = pace.filter((p) => p.flag !== 'ok');
  console.log(JSON.stringify({ ok: true, out, seconds: end, lines: script.lines.length, words: words.length, pace_flags: flagged, unheard_words: missing, warnings: warnings.length }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (e) { console.error(`voice.mjs: ${e.message}`); process.exit(1); }
}
