#!/usr/bin/env node
// pacing: editorial numbers for a video, the way an editor reads it. Cuts per minute, shot lengths,
// the hook window (first N seconds) and speech rate when crv left a transcript.json.
//   node pacing.mjs <video-file | crv-out-dir> [--threshold 0.3] [--hook 10]
// Prints one JSON object. Needs ffmpeg + ffprobe on PATH (crv already requires them).
// ATLAS addition to SK-144. Idea from taoufik123-collab/claude-watch pacing.py + hook.py (MIT, @7711231e);
// rewritten here to work on crv output, with speech rate and hook-window stats added.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function parseShowinfo(stderr) {
  return [...String(stderr).matchAll(/pts_time:\s*([\d.]+)/g)].map((m) => Number(m[1])).filter(Number.isFinite);
}

// Cuts at the given times split [0, duration] into shots.
export function shotStats(cuts, duration) {
  const bounds = [0, ...cuts.filter((t) => t > 0.05 && t < duration), duration];
  const shots = bounds.slice(1).map((end, i) => ({ start: round(bounds[i]), length: round(end - bounds[i]) }));
  const lengths = shots.map((s) => s.length).sort((a, b) => a - b);
  const mid = Math.floor(lengths.length / 2);
  return {
    cuts: shots.length - 1,
    cuts_per_minute: duration > 0 ? round((shots.length - 1) / (duration / 60)) : 0,
    shot_count: shots.length,
    mean_shot_seconds: round(duration / shots.length),
    median_shot_seconds: lengths.length % 2 ? lengths[mid] : round((lengths[mid - 1] + lengths[mid]) / 2),
    longest_shots: [...shots].sort((a, b) => b.length - a.length).slice(0, 3),
  };
}

const words = (text) => String(text).split(/\s+/).filter((w) => /\w/.test(w)).length;

// Words in segments that start inside [from, to); a segment straddling the edge counts where it starts.
export function speechStats(segments, from, to) {
  const inside = segments.filter((s) => s.start >= from && s.start < to);
  const count = inside.reduce((n, s) => n + words(s.text), 0);
  const span = to - from;
  return { words: count, words_per_minute: span > 0 ? round(count / (span / 60), 1) : 0, first_line: inside[0]?.text?.trim() ?? null };
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
  if (r.error?.code === 'ENOENT') throw new Error(`${cmd} is not on PATH (crv needs it too)`);
  return r;
}

function findVideo(target) {
  if (!statSync(target).isDirectory()) return target;
  const src = readdirSync(target).find((f) => /^source\.(?!vtt$|srt$|json$|part$|ytdl$)[a-z0-9]+$/i.test(f));
  if (!src) throw new Error(`No source.* video in ${target}. Pass the video file itself.`);
  return join(target, src);
}

export function parseArgs(argv) {
  const opts = { threshold: 0.3, hook: 10 };
  const pos = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--threshold' || argv[i] === '--hook') {
      const n = Number(argv[++i]);
      const key = argv[i - 1].slice(2);
      if (!Number.isFinite(n) || n <= 0 || (key === 'threshold' && n >= 1)) throw new Error(`${argv[i - 1]} out of range`);
      opts[key] = n;
    } else pos.push(argv[i]);
  }
  if (pos.length !== 1) throw new Error('usage: pacing.mjs <video-file | crv-out-dir> [--threshold 0.3] [--hook 10]');
  return { target: pos[0], opts };
}

function main() {
  const { target, opts } = parseArgs(process.argv.slice(2));
  // An absolute path can never start with "-", so no file name is read as an ffmpeg option.
  const abs = resolve(target);
  if (!existsSync(abs)) throw new Error(`Not found: ${abs}`);
  const video = findVideo(abs);

  const probe = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video]);
  const duration = Number(probe.stdout.trim());
  if (!(duration > 0)) throw new Error(`ffprobe could not read a duration: ${probe.stderr.trim().slice(-300)}`);

  const scan = run('ffmpeg', ['-hide_banner', '-nostats', '-i', video, '-an', '-sn',
    '-vf', `scale=320:-2,select='gt(scene,${opts.threshold})',showinfo`, '-f', 'null', '-']);
  if (scan.status !== 0) throw new Error(`ffmpeg scene scan failed: ${scan.stderr.trim().slice(-300)}`);
  const cuts = parseShowinfo(scan.stderr);

  const hookEnd = Math.min(opts.hook, duration);
  const out = {
    video,
    duration_seconds: round(duration),
    threshold: opts.threshold,
    ...shotStats(cuts, duration),
    hook: {
      window_seconds: round(hookEnd),
      cuts: cuts.filter((t) => t > 0.05 && t < hookEnd).length,
      first_cut_at: cuts.find((t) => t > 0.05) != null ? round(cuts.find((t) => t > 0.05)) : null,
    },
    speech: null,
    cut_times: cuts.slice(0, 200).map((t) => round(t)),
  };

  const tj = statSync(abs).isDirectory() ? join(abs, 'transcript.json') : null;
  if (tj && existsSync(tj)) {
    const data = JSON.parse(readFileSync(tj, 'utf8'));
    const segs = Array.isArray(data) ? data : data.segments ?? [];
    out.speech = speechStats(segs, 0, duration);
    delete out.speech.first_line;
    Object.assign(out.hook, speechStats(segs, 0, hookEnd));
  }
  process.stdout.write(`${JSON.stringify(out, null, 1)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (e) {
    process.stderr.write(`pacing: ${e.message}\n`);
    process.exitCode = 1;
  }
}
