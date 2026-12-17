// Checks a rendered reel against the project it came from, and fails loudly on anything wrong:
// size, frame rate, duration, an audio stream, loudness (-14 LUFS +/- 1, true peak <= -1 dBTP), black frames,
// silence, an empty first frame (the thumbnail), and picture/sound sync (the render's audio against the
// project's mix.wav, by cross-correlation). Writes a contact sheet to look at.
//
//   node check.mjs <project-dir> <video.mp4>
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { decode } from "./audio.mjs";

const [projectDir, video] = process.argv.slice(2);
if (!projectDir || !video) {
  console.error("usage: node check.mjs <project-dir> <video.mp4>");
  process.exit(2);
}
const build = JSON.parse(fs.readFileSync(path.join(projectDir, "build.json"), "utf8"));
const results = [];
const pass = (name, ok, detail) => results.push({ name, ok, detail });
const ffmpeg = (args) => spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...args], { encoding: "utf8", maxBuffer: 1 << 26 }).stderr;

// 1. Streams and duration.
const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height,r_frame_rate,sample_rate", "-of", "json", video]).toString());
const v = info.streams.find((s) => s.codec_type === "video"), a = info.streams.find((s) => s.codec_type === "audio");
const [fn, fd] = (v?.r_frame_rate ?? "0/1").split("/").map(Number);
pass("size", v && v.width === build.width && v.height === build.height, `${v?.width}x${v?.height}, want ${build.width}x${build.height}`);
pass("frame rate", fn / fd === build.fps, `${(fn / fd).toFixed(3)} fps, want ${build.fps}`);
const duration = Number(info.format.duration);
pass("duration", Math.abs(duration - build.total) <= 1.5 / build.fps + 0.05, `${duration.toFixed(3)}s, want ${build.total}s`);
pass("audio stream", Boolean(a) === Boolean(build.lufsTarget), a ? `${a.sample_rate} Hz` : "none");

if (a && build.lufsTarget) {
  // 2. Loudness of the delivered file (the encoder can move true peak a little).
  const r = ffmpeg(["-i", video, "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const lufs = Number(r.match(/I:\s+(-?[\d.]+) LUFS/g)?.at(-1)?.match(/-?[\d.]+/)[0]);
  const peak = Number(r.match(/Peak:\s+(-?[\d.]+) dBFS/g)?.at(-1)?.match(/-?[\d.]+/)[0]);
  pass("loudness", Math.abs(lufs - build.lufsTarget) <= 1, `${lufs} LUFS, want ${build.lufsTarget} +/- 1`);
  pass("true peak", peak <= -1, `${peak} dBTP, want <= -1`);

  // 3. Silence inside the video (the last 0.6 s may fade).
  const sil = [...ffmpeg(["-i", video, "-af", "silencedetect=n=-50dB:d=1.5", "-f", "null", "-"]).matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const inside = sil.filter((t) => t < build.total - 0.6);
  pass("no silence", inside.length === 0, inside.length ? `silent from ${inside.map((t) => t.toFixed(2)).join(", ")}s` : "none over 1.5s");

  // 4. Sync: the render's sound against the project's own mix, around the end card's hit (or mid-video).
  const mixFile = path.join(projectDir, "assets", "mix.wav");
  if (fs.existsSync(mixFile)) {
    const sr = 8000, at = build.impactAt ?? build.total / 2, from = Math.max(0, at - 3);
    const [x] = decode(video, { sr, channels: 1, start: from }), [y] = decode(mixFile, { sr, channels: 1, start: from });
    const n = Math.min(6 * sr, x.length, y.length), maxLag = Math.round(0.25 * sr);
    let best = 0, bestScore = -Infinity, ex = 0, ey = 0;
    for (let i = maxLag; i < n - maxLag; i++) { ex += x[i] * x[i]; ey += y[i] * y[i]; }
    for (let lag = -maxLag; lag <= maxLag; lag++) {
      let s = 0;
      for (let i = maxLag; i < n - maxLag; i++) s += x[i + lag] * y[i];
      if (s > bestScore) { bestScore = s; best = lag; }
    }
    const corr = bestScore / Math.sqrt(ex * ey), ms = (1000 * best) / sr;
    pass("sync", corr > 0.8 && Math.abs(ms) <= 1000 / build.fps, `audio ${ms >= 0 ? "late" : "early"} by ${Math.abs(ms).toFixed(1)} ms (one frame is ${(1000 / build.fps).toFixed(1)} ms), match ${corr.toFixed(3)}`);
  }
}

// 5. Black frames (pure black only: the reel's dark background is not black).
const black = [...ffmpeg(["-i", video, "-vf", "blackdetect=d=0.1:pix_th=0.02", "-an", "-f", "null", "-"]).matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)];
pass("no black frames", black.length === 0, black.length ? black.map((m) => `${m[1]}-${m[2]}s`).join(", ") : "none");

// 6. The first frame is the thumbnail: it needs something bright on it (text), not just the background.
const ymax = Number(ffmpeg(["-i", video, "-vf", "signalstats,metadata=print:key=lavfi.signalstats.YMAX", "-frames:v", "1", "-f", "null", "-"]).match(/YMAX=([\d.]+)/)?.[1]);
pass("first frame has content", ymax >= 120, `brightest pixel ${ymax} of 255`);

// 7. Contact sheet: the first frame, the middle of every scene, and the end card.
const times = [0.05, ...build.scenes.map((s) => s.start + s.duration / 2), ...(build.outroStart ? [Math.min(build.total - 0.1, build.outroStart + 2)] : [])];
const sheet = path.join(path.dirname(path.resolve(video)), `${path.basename(video, path.extname(video))}-sheet.png`);
const cols = build.width > build.height ? 4 : 6, rows = Math.ceil(times.length / cols), tw = build.width > build.height ? 480 : 270;
const tmpDir = fs.mkdtempSync(path.join(path.dirname(sheet), ".sheet-"));
times.forEach((t, k) => execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", String(t), "-i", video, "-frames:v", "1", "-vf", `scale=${tw}:-2`, path.join(tmpDir, `${String(k).padStart(3, "0")}.png`)]));
execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", "1", "-i", path.join(tmpDir, "%03d.png"), "-vf", `tile=${cols}x${rows}:padding=4`, "-frames:v", "1", sheet]);
fs.rmSync(tmpDir, { recursive: true });

for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(24)} ${r.detail}`);
console.log(`contact sheet: ${sheet} (look at it: frame 0, every scene, the end card)`);
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `${failed} check(s) failed.` : "All checks passed. Not checked here: how it sounds and reads to a person.");
process.exit(failed ? 1 : 0);
