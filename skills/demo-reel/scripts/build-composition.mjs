// Builds a HyperFrames project from one or more recordings and an edit file, cut to the beat of the music:
// a title that lights up word by word, the app in a phone or a browser window, a camera that flies in on
// taps, flash cuts, speed-ramped montages, captions with highlighted words, timed support lines, small
// technology callouts, a list that lights areas of the screen one by one, placeholder cards for footage
// still to come, an end card that lands on a downbeat with a riser and a hit, film grain and a vignette.
// The sound effects are synthesised (audio.mjs), mixed with the music and mastered to a target loudness.
// Also writes captions.srt, chapters.txt, CREDITS.txt and build.json (what check.mjs verifies against).
//
//   node build-composition.mjs <edit.json> <project-dir> [--vertical]
//
// edit.json (paths are relative to edit.json):
// {
//   "capture": "capture",                  // a folder with recording.mp4 + markers.json from record.mjs, or
//   "captures": { "phone": "cap-phone", "web": "cap-desktop" },   // several, named; scenes pick one
//   "format": "landscape",                 // or "vertical" (1080x1920); --vertical overrides
//   "intro": { "lines": ["Can you explain", "the code your *AI* wrote?"], "duration": 4 },
//   "label": "Recorded app session",       // on screen while footage shows; a scene's "label" overrides, false hides
//   "scenes": [ {
//     "capture": "phone", "beat": "predict", "trimStart": 0, "trimEnd": 0, "rate": 1, "ramp": true, "hold": 0,
//     "device": "phone",                   // or "browser"; default: phone for a portrait recording
//     "cut": true, "snap": true,           // cut: false continues the previous shot (no flash or whoosh)
//     "zoom": true,                        // or { "x": 0.5, "y": 0.4, "scale": 1.5, "at": 2, "until": 9 }
//     "caption": "Set your *time*.", "sub": "optional support line",
//     "tech": "Small technology callout", "techAt": 1.2, "note": "small line under it", "chapter": "Timer",
//     "cues": [ { "at": 3.5, "sub": "A new support line", "tech": "A new callout", "chapter": "Name" } ],
//     "list": [ { "at": 2, "text": "What kind of thing is it?", "box": [0.31, 0.55, 0.38, 0.08] } ], "listAllAt": 12,
//     "placeholder": { "device": "browser", "title": "Footage needed", "text": "What to record", "duration": 20 },
//     "hero": false, "kicker": "Step 2" } ],
//   "outro": { "title": "Recipe Box", "line": "Cook it tonight.", "url": "example.com", "duration": 4 },
//   "theme": { "bg": "#16151a", "ink": "#f4efe8", "muted": "#c9c0b4", "accent": "#f2b84b",
//              "fonts": { "serif": "path.ttf", "sans": "path.ttf", "mono": "path.ttf" } },
//   "effects": { "fireflies": 18, "sfx": true, "progress": true, "grain": true, "flash": true, "hero": true,
//                "float": true, "island": true },
//   "music": { "src": "path.mp3", "credit": "Music: ...", "sync": true, "start": 12.3, "lufs": -14 }
// }
// *word* (or *several words*) in a caption, list item, intro line or outro line is drawn in the accent colour.
// A scene plays its beat's span of its recording minus the trims (a negative trimEnd runs past the beat) at
// `rate`; above 1.5x it ramps (slow, fast, slow) unless "ramp": false. "hold": 1.2 adds 1.2 s of the settled
// last frame. A "placeholder" scene has no footage: it shows a dashed card that says what to record.
// "cues" swap the support line or the callout at a time in the scene (seconds from its start); "list"
// items appear one by one under the caption, each lighting its "box" (0-1 of the screen), and all of them
// light together at "listAllAt". With music, every cut is moved onto the beat (the last onto a downbeat).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beatGrid, mixAndMaster } from "./audio.mjs";

const args = process.argv.slice(2);
const [editFile, projectDir] = args.filter((a) => !a.startsWith("--"));
if (!editFile || !projectDir) {
  console.error("usage: node build-composition.mjs <edit.json> <project-dir> [--vertical]");
  process.exit(2);
}
const skillAssets = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../assets");
const base = path.dirname(path.resolve(editFile));
const edit = JSON.parse(fs.readFileSync(editFile, "utf8"));
const from = (p) => path.resolve(base, p);
const theme = { bg: "#16151a", ink: "#f4efe8", muted: "#c9c0b4", accent: "#f2b84b", ...edit.theme };
const fx = { fireflies: 18, sfx: true, progress: true, grain: true, flash: true, hero: true, float: true, island: true, ...edit.effects };
const format = args.includes("--vertical") ? "vertical" : edit.format ?? "landscape";
if (!["landscape", "vertical"].includes(format)) throw new Error(`"format" is "landscape" or "vertical", not "${format}".`);
const vertical = format === "vertical";
const FPS = 30;
const W = vertical ? 1080 : 1920, H = vertical ? 1920 : 1080;

const warnings = [];
const r3 = (n) => Math.round(n * 1000) / 1000;
const probe = (file) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString());

// ---- Assets ---------------------------------------------------------------------------------------------
const assets = path.join(projectDir, "assets");
fs.mkdirSync(assets, { recursive: true });
const gsapFile = path.join(skillAssets, "vendor", "gsap.min.js");
if (!fs.existsSync(gsapFile)) {
  const res = await fetch("https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js");
  if (!res.ok) throw new Error(`GSAP download failed: HTTP ${res.status}`);
  fs.mkdirSync(path.dirname(gsapFile), { recursive: true });
  fs.writeFileSync(gsapFile, await res.text());
}
fs.copyFileSync(gsapFile, path.join(assets, "gsap.min.js"));
const fontFaces = Object.entries(theme.fonts ?? {}).map(([role, file]) => {
  fs.copyFileSync(from(file), path.join(assets, `${role}${path.extname(file)}`));
  return `@font-face { font-family: "reel-${role}"; src: url("assets/${role}${path.extname(file)}"); }`;
});
// Recordings: "capture" is the default one; "captures" names more. A scene's "capture" is a name or a folder.
const captureDirs = { ...(edit.captures ?? {}) };
if (edit.capture) captureDirs.main = edit.capture;
const caps = {};
function capOf(name) {
  const key = name ?? (edit.capture ? "main" : Object.keys(captureDirs)[0]);
  if (!key) throw new Error('No recording: give "capture" or "captures".');
  if (!caps[key]) {
    const dir = from(captureDirs[key] ?? key);
    const markers = JSON.parse(fs.readFileSync(path.join(dir, "markers.json"), "utf8"));
    const file = `rec-${Object.keys(caps).length}.mp4`;
    fs.copyFileSync(path.join(dir, markers.video), path.join(assets, file));
    caps[key] = { key, markers, file, aspect: markers.size.height / markers.size.width };
  }
  return caps[key];
}

// ---- Text ---------------------------------------------------------------------------------------------
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const plain = (s = "") => String(s).replace(/\*/g, "");
const letters = (...xs) => plain(xs.filter(Boolean).join("")).replace(/\s/g, "").length;
// A line break ("\n" in edit.json) in a support line, callout or note stays a line break.
const lines = (s = "") => esc(plain(s)).replace(/\n/g, "<br>");
// Words as spans; *marked* words get the "hl" class (a marked run may span several words).
function words(s, cls) {
  let on = false;
  return String(s).split(/\s+/).filter(Boolean).map((w) => {
    const opens = w.startsWith("*"), closes = /\*[^\w]*$/.test(w.slice(opens ? 1 : 0));
    const hl = on || opens;
    on = (on || opens) && !closes;
    return `<span class="${cls}${hl ? " hl" : ""}">${esc(w.replace(/\*/g, ""))}</span>`;
  }).join(" ");
}

// ---- Beat grid ----------------------------------------------------------------------------------------
let grid = null, musicStart = 0, musicFile = null;
if (edit.music) {
  musicFile = from(edit.music.src);
  if (edit.music.sync !== false) {
    const g = beatGrid(musicFile);
    if (g.ratio < 1.5 || g.residualMs > 25) warnings.push(`The music's beat is unclear (onset ratio ${g.ratio.toFixed(2)}, fit ${g.residualMs.toFixed(0)} ms): cuts are not snapped to it.`);
    else grid = g;
  }
  if (edit.music.start !== undefined) musicStart = edit.music.start;
  else if (grid) {
    // Start the music on the first downbeat that is as loud as the track's body, skipping a quiet intro.
    const rms = grid.barRms.map((b) => b.rms).sort((a, b) => a - b), med = rms[Math.floor(rms.length / 2)];
    musicStart = (grid.barRms.find((b) => b.rms >= 0.6 * med) ?? grid.barRms[0]).t;
  }
}
const beats = grid ? grid.beats.map((b) => b - musicStart).filter((t) => t >= -1e-6) : [];
const downs = grid ? grid.downbeats.map((b) => b - musicStart).filter((t) => t >= -1e-6) : [];
// The grid point to cut on: the one just before `t` unless that is more than 3/4 of a beat early. Cutting
// early is safer, since running late shows the start of the next beat twice.
function snap(list, t, min) {
  const ok = list.filter((x) => x >= min);
  if (!ok.length) return null;
  const before = ok.filter((x) => x <= t).at(-1), after = ok.find((x) => x > t);
  if (before === undefined) return after;
  if (after === undefined) return before;
  return t - before <= 0.75 * Math.max(after - before, grid.period) ? before : after;
}
const nearestBeat = (t) => (grid ? beats.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a), Infinity) : t);

// ---- Timeline -----------------------------------------------------------------------------------------
const intro = edit.intro ?? { lines: [], duration: 0 };
let introDuration = intro.duration ?? 0;
if (grid && introDuration > 0) introDuration = r3(snap(downs, introDuration, 2) ?? introDuration);
const footageStart = introDuration;

// A clip plays at one constant rate, so a ramp is eight clips: slow at the ends (1.2x), fastest mid-way,
// averaging `rate`. Each segment takes an equal slice of screen time.
function segments(mediaStart, D, rate, ramp) {
  const flat = [{ at: 0, d: D, ms: mediaStart, rate }];
  if (rate <= 1.5 || ramp === false) return flat;
  const N = 8, peak = 1 + 2 * (rate / 1.2 - 1);
  const w = Array.from({ length: N }, (_, k) => 1 + (peak - 1) * Math.sin((Math.PI * (k + 0.5)) / N) ** 2);
  const c = (rate * N) / w.reduce((a, b) => a + b);
  if (c * Math.max(...w) > 9.5) return flat; // faster than a clip can play: keep it flat
  const segs = [];
  let at = 0, ms = mediaStart;
  for (let k = 0; k < N; k++) {
    const d = k === N - 1 ? r3(D - at) : r3(D / N), rr = Math.round(c * w[k] * 10000) / 10000;
    segs.push({ at: r3(at), d, ms, rate: rr });
    at += d; ms += d * rr;
  }
  return segs;
}

let t = footageStart;
const scenes = edit.scenes.map((s, i) => {
  const last = i === edit.scenes.length - 1;
  const start = r3(t);
  if (s.placeholder) {
    let duration = s.placeholder.duration ?? 5;
    if (grid && s.snap !== false) duration = (snap(last ? downs : beats, start + duration, start + 1) ?? start + duration) - start;
    duration = r3(duration);
    t = start + duration;
    return { ...s, i, start, duration, device: s.placeholder.device ?? "browser", segs: [], taps: [], cap: null };
  }
  const cap = capOf(s.capture);
  const { markers } = cap;
  const beat = markers.beats.find((b) => b.name === s.beat);
  if (!beat) throw new Error(`Scene ${i + 1}: no beat "${s.beat}" in ${cap.key} (have: ${markers.beats.map((b) => b.name).join(", ")})`);
  const rate = s.rate ?? 1, hold = s.hold ?? 0;
  if (!(rate > 0.1 && rate <= 9)) throw new Error(`Scene ${i + 1}: rate ${rate} is outside 0.1-9.`);
  if (!(hold >= 0 && hold <= 4)) throw new Error(`Scene ${i + 1}: hold ${hold} is outside 0-4 s.`);
  const mediaStart = beat.start + (s.trimStart ?? 0);
  let mediaEnd = Math.min(beat.end - (s.trimEnd ?? 0), markers.duration - 1 / FPS);
  // A hold plays the scene's last 0.1 x hold seconds at 0.1x: on a screen that has settled it reads as a
  // freeze, which gives a caption time to be read without re-recording.
  const playOf = (end) => (end - mediaStart - 0.1 * hold) / rate;
  if (playOf(mediaEnd) < 0.5) throw new Error(`Scene ${i + 1} ("${s.beat}") is under half a second after trimming.`);
  if (grid && s.snap !== false) {
    const target = snap(last ? downs : beats, start + playOf(mediaEnd) + hold, start + hold + 0.8);
    if (target !== null) {
      const want = mediaStart + (target - start - hold) * rate + 0.1 * hold, limit = markers.duration - 1 / FPS;
      if (want > limit) warnings.push(`Scene ${i + 1} ("${s.beat}"): the recording ends ${(want - limit).toFixed(2)}s before its beat, so the cut is off the beat.`);
      mediaEnd = Math.min(want, limit);
    }
  }
  const play = r3(playOf(mediaEnd)), duration = r3(play + hold);
  const segs = segments(mediaStart, play, rate, s.ramp);
  if (hold) segs.push({ at: play, d: r3(hold), ms: mediaEnd - 0.1 * hold, rate: 0.1 });
  const toComp = (tm) => {
    for (const g of segs) if (tm < g.ms + g.d * g.rate || g === segs.at(-1)) return g.at + (tm - g.ms) / g.rate;
  };
  const taps = (markers.taps ?? []).filter((p) => p.t >= mediaStart && p.t < mediaEnd - 0.1 * hold).map((p) => ({ ...p, at: r3(start + toComp(p.t)) }));
  t = start + duration;
  return { ...s, i, start, duration, mediaStart, rate, segs, taps, cap, device: s.device ?? (cap.aspect > 1 ? "phone" : "browser") };
});
const footageEnd = r3(t);
const outro = edit.outro;
let outroDuration = outro ? outro.duration ?? 4 : 0;
if (grid && outro) outroDuration = r3((snap(downs, footageEnd + outroDuration, footageEnd + 3) ?? footageEnd + outroDuration) - footageEnd);
const total = r3(footageEnd + outroDuration);
if (edit.music && probe(musicFile) - musicStart < total) {
  throw new Error(`The music has ${(probe(musicFile) - musicStart).toFixed(1)}s left after its start (${musicStart.toFixed(2)}s) and the video is ${total}s: pick a longer track or set music.start earlier.`);
}

// ---- Layout -------------------------------------------------------------------------------------------
// The phone: a status bar, then the recording at its own aspect ratio (no crop, no gaps), then a home
// indicator strip, so the app's header and bottom bar never run into the rounded corners. The browser: a
// window with a title bar over the recording. Each gets a box of its own for the captions.
const statusH = 40, homeH = 28, barH = 44;
const phoneAspect = scenes.find((s) => s.device === "phone" && s.cap)?.cap.aspect ?? 1864 / 860;
const browserAspect = scenes.find((s) => s.device === "browser" && s.cap)?.cap.aspect ?? 900 / 1440;
const devices = {
  phone: (() => {
    const sh = vertical ? 1090 : 860, sw = Math.round(sh / phoneAspect), w = sw + 32, h = statusH + sh + homeH + 32;
    const x = vertical ? Math.round((W - w) / 2) : W - 250 - w, y = vertical ? 560 : Math.round((H - h) / 2) - 8;
    return { x, y, w, h, sx: x + 16, sy: y + 16 + statusH, sw, sh };
  })(),
  browser: (() => {
    const w = vertical ? W - 120 : 1020, sw = w - 4, sh = Math.round(sw * browserAspect), h = sh + barH + 4;
    const x = vertical ? 60 : W - 80 - w, y = vertical ? 600 : Math.round((H - h) / 2);
    return { x, y, w, h, sx: x + 2, sy: y + 2 + barH, sw, sh };
  })(),
};
for (const [name, g] of Object.entries(devices)) {
  g.copy = vertical ? { left: 80, top: 130, width: W - 160, height: 400 } : { left: 150, top: 0, width: Math.min(860, g.x - 70 - 150), height: H };
  g.keepOut = vertical ? { y: g.copy.top + g.copy.height + 20 } : { x: g.copy.left + g.copy.width + 50 };
  g.name = name;
}
const size = vertical
  ? { intro: 74, line: 68, sub: 34, kicker: 32, label: 32, title: 150, outroLine: 50, url: 38, credit: 32, item: 44, small: 32 }
  : { intro: 104, line: 80, sub: 36, kicker: 32, label: 32, title: 170, outroLine: 58, url: 38, credit: 32, item: 46, small: 32 };
const stageOf = (s) => (s.placeholder ? `ph${s.i}` : `stage-${s.device}`);
// A carried caption keeps the first scene's box, so it doesn't reflow at the cut.
const copyOf = (s) => (s.carried ? copyOf(scenes[s.i - 1]) : devices[s.device].copy);
const geomOf = (s) => devices[s.device];

// The camera move for a zoomed scene: the point (on the screen) is scaled up around itself, then pulled
// toward the middle of the free area, as far as the caption area and the frame edges allow (the device
// keeps clear of the captions and stays in frame sideways). Lowers the scale until it fits; below 1.1x
// it is not worth a move.
function focus(g, spot, wanted) {
  const px = g.sx + spot.x * g.sw, py = g.sy + spot.y * g.sh;
  for (let s = wanted; s >= 1.1; s -= 0.02) {
    // A phone stays whole sideways (40 px margin); a browser window may run off the far edge, since only
    // part of a wide page is the point of a zoom. Either may run off the top and bottom.
    const xr = [(vertical ? 40 : g.keepOut.x) + s * (px - g.x), g === devices.phone ? W - 40 - s * (g.x + g.w - px) : W - 160];
    const yr = vertical ? [g.keepOut.y + s * (py - g.y), H - 200] : [160, H - 160];
    if (xr[0] > xr[1] || yr[0] > yr[1]) continue;
    const cx = vertical ? W / 2 : (g.keepOut.x + W) / 2, cy = vertical ? (g.keepOut.y + H) / 2 : H / 2;
    const P = { x: Math.min(xr[1], Math.max(xr[0], (px + cx) / 2)), y: Math.min(yr[1], Math.max(yr[0], (py + cy) / 2)) };
    return { x: Math.round(P.x - s * px), y: Math.round(P.y - s * py), scale: r3(s) };
  }
  return null;
}

const moves = [], sfx = [];
scenes.forEach((s) => {
  if (!s.zoom || s.placeholder) return;
  const spot = s.zoom === true ? s.taps[0] : s.zoom;
  if (!spot) throw new Error(`Scene ${s.i + 1} ("${s.beat}") asks to zoom on its first tap, but it has none: give "zoom": { "x": .., "y": .. }.`);
  const cam = focus(geomOf(s), spot, Math.min(s.zoom.scale ?? (vertical ? 1.35 : 1.5), 2.5));
  const inAt = r3(s.zoom.at !== undefined ? s.start + s.zoom.at : Math.max(s.start + 0.25, (spot.at ?? s.start) - 0.7));
  const outAt = r3(s.zoom.until !== undefined ? s.start + s.zoom.until : s.start + s.duration - 0.85);
  if (!cam) return warnings.push(`Scene ${s.i + 1} ("${s.beat}"): no room to zoom on (${spot.x}, ${spot.y}) without covering the captions.`);
  if (outAt - inAt < 1.8) return warnings.push(`Scene ${s.i + 1} ("${s.beat}") is too short to zoom: the move needs 2.65 s from its start (0.9 in, a hold, 0.8 out).`);
  moves.push({ ...cam, inAt, outAt });
  sfx.push({ kind: "whoosh", at: r3(inAt + 0.5), level: 0.35, seed: 40 + s.i, opts: { dir: -1, d: 0.7 } });
});
const heroIndex = !fx.hero ? -1 : scenes.some((s) => s.hero) ? scenes.findIndex((s) => s.hero)
  : scenes.findIndex((s) => !s.placeholder && s.start <= total * 0.65 && total * 0.65 < s.start + s.duration);
const hero = scenes[heroIndex];

// Timed text inside a scene, in composition time. List items land on the nearest beat.
for (const s of scenes) {
  s.items = (s.list ?? []).map((it, k) => ({ ...it, k, abs: r3(Math.max(s.start + 0.4, nearestBeat(s.start + it.at))) }));
  s.allAt = s.items.length ? r3(s.start + (s.listAllAt ?? (s.items.at(-1).abs - s.start) + 2)) : null;
  s.subs = [...(s.sub ? [{ abs: r3(s.start + 0.55), text: s.sub }] : []),
    ...(s.cues ?? []).filter((c) => c.sub !== undefined).map((c) => ({ abs: r3(s.start + c.at), text: c.sub }))];
  s.techs = [...(s.tech ? [{ abs: r3(s.start + (s.techAt ?? 1.2)), text: s.tech }] : []),
    ...(s.cues ?? []).filter((c) => c.tech !== undefined).map((c) => ({ abs: r3(s.start + c.at), text: c.tech }))];
  s.labelText = s.placeholder || s.label === false ? null : s.label ?? edit.label ?? null;
  s.continues = s.cut === false && s.i > 0 && stageOf(scenes[s.i - 1]) === stageOf(s);
  // The same caption as the scene before stays put across the cut (laid out in that scene's box).
  s.carried = s.i > 0 && s.caption && s.caption === scenes[s.i - 1].caption && (s.kicker ?? null) === (scenes[s.i - 1].kicker ?? null);
  s.newStage = s.i > 0 && stageOf(scenes[s.i - 1]) !== stageOf(s);
}

// ---- Sound --------------------------------------------------------------------------------------------
// When each sound's peak lands. Levels are relative to the music's loudness (1 = as loud as the bed).
if (fx.sfx) {
  if (footageStart > 0) sfx.push({ kind: "whoosh", at: r3(footageStart + 0.45), level: 0.9, seed: 1 });
  scenes.slice(1).forEach((s, k) => {
    if (s.continues) return;
    sfx.push({ kind: "whoosh", at: s.start, level: s.newStage ? 0.45 : 0.5, seed: 10 + k, opts: { dir: k % 2 ? -1 : 1, d: s.newStage ? 0.5 : 0.35 } });
  });
  let lastTick = -1;
  for (const s of scenes) for (const p of s.taps) {
    if (p.at - lastTick < 0.25 || p.at >= footageEnd - 0.3) continue;
    sfx.push({ kind: "tick", at: p.at, level: s.rate > 1.5 ? 0.35 : 0.5, seed: 100 + sfx.length });
    lastTick = p.at;
  }
  for (const s of scenes) for (const it of s.items) sfx.push({ kind: "tick", at: it.abs, level: 0.3, seed: 200 + sfx.length });
  if (outro) {
    sfx.push({ kind: "riser", at: footageEnd, level: 0.8, seed: 3 });
    sfx.push({ kind: "impact", at: footageEnd, level: 1.6, seed: 4 });
    sfx.push({ kind: "shimmer", at: r3(footageEnd + 0.15), level: 0.5, seed: 5 });
  }
} else sfx.length = 0;
const fadeOut = outro ? Math.min(2.5, Math.max(1, outroDuration * 0.6)) : Math.min(2.5, total / 4);
const events = sfx.filter((e) => e.at < total - 0.3);
const lufsTarget = edit.music ? edit.music.lufs ?? -14 : -18;
const mix = edit.music || events.length ? mixAndMaster({
  total,
  music: edit.music ? { file: musicFile, start: musicStart, gain: 1, fadeIn: grid ? 0.02 : 1, fadeOut } : null,
  events,
  out: path.join(assets, "mix.wav"),
  target: lufsTarget,
}) : null;

// ---- Checks on the edit -------------------------------------------------------------------------------
// Every caption stays up long enough to read: letters / 15 + 1.5 s (on screen = the scene minus its
// entrance and exit), and every swapped support line or callout at least 3 s. A stretch over 3 s with no
// words on screen loses people.
for (const s of scenes) {
  const name = `Scene ${s.i + 1} ("${s.beat ?? "placeholder"}")`;
  const n = letters(s.kicker, s.caption, s.subs[0]?.text, s.techs[0]?.text, ...s.items.map((it) => it.text), s.note);
  const need = n / 15 + 1.5, have = s.duration - 0.6;
  if (have < need) warnings.push(`${name}: ${n} letters need ${need.toFixed(1)}s to read, the caption shows ${have.toFixed(1)}s. Shorten it, or give the scene a "hold".`);
  if (!s.caption && s.duration > 3) warnings.push(`${name}: ${s.duration.toFixed(1)}s with no caption.`);
  for (const lane of [s.subs, s.techs]) lane.forEach((c, k) => {
    if (!c.text) return;
    const until = (lane[k + 1]?.abs ?? s.start + s.duration - 0.36) - c.abs;
    if (until < Math.max(3, letters(c.text) / 15 + 1)) warnings.push(`${name}: "${plain(c.text)}" shows ${until.toFixed(1)}s; it needs ${Math.max(3, letters(c.text) / 15 + 1).toFixed(1)}s.`);
  });
}

// ---- Markup -------------------------------------------------------------------------------------------
const inStage = (dev) => scenes.filter((s) => !s.placeholder && s.device === dev);
const videosOf = (dev) => inStage(dev).flatMap((s) => s.segs.map((g, k) => `              <video id="v${s.i}${s.segs.length > 1 ? `-${k}` : ""}" class="screen" src="assets/${s.cap.file}" muted playsinline
                data-start="${r3(s.start + g.at)}" data-duration="${g.d}" data-media-start="${r3(g.ms)}"${g.rate !== 1 ? ` data-playback-rate="${g.rate}"` : ""} data-track-index="${1 + (k % 2)}"></video>`)).join("\n");
const tapsOf = (dev) => inStage(dev).flatMap((s) => s.taps.filter((p) => p.at < footageEnd - 0.3).map((p, k) =>
  `              <div id="tap${s.i}-${k}" class="tap" style="left:${Math.round(p.x * devices[dev].sw)}px;top:${Math.round(p.y * devices[dev].sh)}px"></div>`)).join("\n");
const marksOf = (dev) => inStage(dev).flatMap((s) => s.items.filter((it) => it.box).map((it) => {
  const [bx, by, bw, bh] = it.box, g = devices[dev], pad = 6;
  return `              <div id="mark${s.i}-${it.k}" class="mark" style="left:${Math.round(bx * g.sw) - pad}px;top:${Math.round(by * g.sh) - pad}px;width:${Math.round(bw * g.sw) + 2 * pad}px;height:${Math.round(bh * g.sh) + 2 * pad}px"></div>`;
})).join("\n");
const used = new Set(scenes.filter((s) => !s.placeholder).map((s) => s.device));
const phoneMarkup = used.has("phone") ? `      <div id="stage-phone" class="stage" data-layout-allow-overflow style="left:${devices.phone.x}px;top:${devices.phone.y}px;width:${devices.phone.w}px;height:${devices.phone.h}px">
        <div id="frame-phone" class="phone">
          <div class="phone-glass">
            <div class="statusbar" data-layout-ignore><span>9:41</span>${fx.island ? `<span class="island"></span>` : ""}
              <span class="status-icons"><span class="bars"><i style="height:4px"></i><i style="height:6px"></i><i style="height:8px"></i><i style="height:11px"></i></span><span class="battery"><i></i></span></span></div>
            <div class="viewport" style="top:${statusH}px;width:${devices.phone.sw}px;height:${devices.phone.sh}px">
${videosOf("phone")}
${tapsOf("phone")}
${marksOf("phone")}
            </div>
            <div class="homebar"></div>
            <div id="flash-phone" class="flash"></div>
            <div id="sheen-phone" class="sheen" data-layout-allow-overflow></div>
          </div>
        </div>
      </div>` : "";
const browserMarkup = used.has("browser") ? `      <div id="stage-browser" class="stage" data-layout-allow-overflow style="left:${devices.browser.x}px;top:${devices.browser.y}px;width:${devices.browser.w}px;height:${devices.browser.h}px">
        <div id="frame-browser" class="window">
          <div class="titlebar" data-layout-ignore><i></i><i></i><i></i><span class="address"></span></div>
          <div class="viewport" style="top:${barH}px;width:${devices.browser.sw}px;height:${devices.browser.sh}px">
${videosOf("browser")}
${tapsOf("browser")}
${marksOf("browser")}
            <div id="flash-browser" class="flash"></div>
            <div id="sheen-browser" class="sheen" data-layout-allow-overflow></div>
          </div>
        </div>
      </div>` : "";
const placeholders = scenes.filter((s) => s.placeholder).map((s) => {
  const g = geomOf(s), p = s.placeholder;
  return `      <div id="ph${s.i}" class="stage placeholder ${s.device}" style="left:${g.x}px;top:${g.y}px;width:${g.w}px;height:${g.h}px">
        <div class="ph-in"><div class="ph-title">${esc(p.title ?? "Footage needed")}</div><div class="ph-text">${esc(p.text ?? "")}</div></div>
      </div>`;
}).join("\n");
const captions = scenes.map((s) => `    <div id="c${s.i}" class="clip caption" data-start="${s.start}" data-duration="${s.duration}" data-track-index="3">
      <div class="copy" style="left:${copyOf(s).left}px;width:${copyOf(s).width}px">
        ${s.kicker ? `<div class="kicker"><span class="kicker-bar"></span><span class="kicker-text">${esc(plain(s.kicker))}</span></div>` : ""}
        <div class="line">${words(s.caption ?? "", "w")}</div>
        ${s.subs.length ? `<div class="stack subs">${s.subs.map((c, k) => `<div class="sub" id="c${s.i}-sub${k}">${lines(c.text ?? "")}</div>`).join("")}</div>` : ""}
        ${s.items.length ? `<div class="list">${s.items.map((it) => `<div class="item" id="c${s.i}-item${it.k}"><span class="item-bar"></span><span class="item-text">${words(it.text, "iw2")}</span></div>`).join("")}</div>` : ""}
        ${s.techs.length ? `<div class="stack techs">${s.techs.map((c, k) => `<div class="tech" id="c${s.i}-tech${k}"><i></i><span>${lines(c.text ?? "")}</span></div>`).join("")}</div>` : ""}
        ${s.note ? `<div class="note">${lines(s.note)}</div>` : ""}
      </div>
    </div>`).join("\n");
// The label runs while one text stays the same across scenes, so it doesn't blink at every cut.
const labelRuns = [];
for (const s of scenes) {
  const prev = labelRuns.at(-1);
  if (prev && prev.text === s.labelText && prev.end === s.start) prev.end = r3(s.start + s.duration);
  else labelRuns.push({ text: s.labelText, start: s.start, end: r3(s.start + s.duration) });
}
const labels = labelRuns.filter((r) => r.text);

// Fireflies: glowing dots that wander and blink, from a seeded generator so every render is the same.
let seed = 20261024;
const rand = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const flies = Array.from({ length: fx.fireflies }, (_, i) => ({
  i, x: Math.round(rand() * W), y: Math.round(rand() * H), size: Math.round(6 + rand() * 10),
  dx: Math.round((rand() - 0.5) * 220), dy: Math.round((rand() - 0.5) * 160), period: r3(4 + rand() * 5), delay: r3(rand() * 3),
}));
const grain = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='256' height='256'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;
const wordStep = grid ? Math.min(0.16, Math.max(0.09, grid.period / 2)) : 0.12;
const first = scenes[0];

// ---- Motion -------------------------------------------------------------------------------------------
const js = [];
const add = (line) => js.push(`      ${line}`);
// Stage changes: the old device eases out as the cut lands and the new one eases in after it.
for (const st of new Set(scenes.map(stageOf))) add(`tl.set("#${st}", { opacity: ${st === stageOf(first) && !introDuration ? 1 : 0}, y: 0, scale: 1 }, 0);`);
for (const s of scenes.slice(1)) if (s.newStage) {
  add(`tl.to("#${stageOf(scenes[s.i - 1])}", { opacity: 0, y: 16, scale: 0.97, duration: 0.4, ease: "power2.in" }, ${r3(s.start - 0.4)});`);
  add(`tl.fromTo("#${stageOf(s)}", { opacity: 0, y: 16, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: 0.55, ease: "power3.out", immediateRender: false }, ${s.start});`);
}
// Cuts on the same device: a warm flash peaks on the cut and hides the jump; the frame gives a small pulse.
for (const s of scenes.slice(1)) if (!s.placeholder && !s.newStage && !s.continues) {
  if (fx.flash) {
    add(`tl.fromTo("#flash-${s.device}", { opacity: 0 }, { opacity: ${fx.flashOpacity ?? 0.7}, duration: ${r3(4 / FPS)}, ease: "power1.in", immediateRender: false }, ${r3(s.start - 4 / FPS)});`);
    add(`tl.to("#flash-${s.device}", { opacity: 0, duration: ${r3(9 / FPS)}, ease: "power2.out" }, ${s.start});`);
  }
  add(`tl.fromTo("#frame-${s.device}", { scale: 1 }, { scale: 1.018, duration: 0.16, ease: "power2.out", yoyo: true, repeat: 1, immediateRender: false }, ${s.start});`);
}
for (const s of scenes) s.taps.filter((p) => p.at < footageEnd - 0.3).forEach((p, k) =>
  add(`tl.fromTo("#tap${s.i}-${k}", { opacity: 1, scale: 0.3 }, { opacity: 0, scale: 1.6, duration: 0.6, ease: "power2.out", immediateRender: false }, ${p.at});`));
// The list: each item rises and lights its area (accent while it is the one being read), the areas then
// light together for the hold.
for (const s of scenes) if (s.items.length) {
  s.items.forEach((it, k) => {
    const next = s.items[k + 1];
    add(`tl.fromTo("#c${s.i}-item${it.k}", { opacity: 0, y: 22, color: "${theme.ink}" }, { opacity: 1, y: 0, color: "${theme.accent}", duration: 0.55, ease: "power3.out", immediateRender: false }, ${it.abs});`);
    add(`tl.fromTo("#c${s.i}-item${it.k} .item-bar", { scaleX: 0 }, { scaleX: 1, duration: 0.45, ease: "power3.out", immediateRender: false }, ${it.abs});`);
    add(`tl.to("#c${s.i}-item${it.k}", { color: "${theme.ink}", duration: 0.4 }, ${next ? next.abs : s.allAt});`);
    if (it.box) {
      add(`tl.fromTo("#mark${s.i}-${it.k}", { opacity: 0, scale: 1.08 }, { opacity: 1, scale: 1, duration: 0.45, ease: "power3.out", immediateRender: false }, ${it.abs});`);
      if (next) add(`tl.to("#mark${s.i}-${it.k}", { opacity: 0, duration: 0.35 }, ${next.abs});`);
    }
  });
  const boxed = s.items.filter((it) => it.box);
  if (boxed.length) {
    add(`tl.to([${boxed.map((it) => `"#mark${s.i}-${it.k}"`).join(", ")}], { opacity: 1, scale: 1, duration: 0.5, ease: "power2.out" }, ${s.allAt});`);
    const off = s.zoom?.until !== undefined ? Math.min(s.start + s.zoom.until, s.start + s.duration - 0.4) : s.start + s.duration - 0.4;
    add(`tl.to([${boxed.map((it) => `"#mark${s.i}-${it.k}"`).join(", ")}], { opacity: 0, duration: 0.35 }, ${r3(off)});`);
  }
}
for (const m of moves) {
  add(`tl.to("#cam", { x: ${m.x}, y: ${m.y}, scale: ${m.scale}, duration: 0.9, ease: "power3.inOut" }, ${m.inAt});`);
  add(`tl.to("#cam", { x: 0, y: 0, scale: 1, duration: 0.8, ease: "power3.inOut" }, ${m.outAt});`);
}
if (hero) {
  add(`tl.fromTo("#sheen-${hero.device}", { x: 0, opacity: 1 }, { x: ${Math.round(geomOf(hero).sw * 2.6)}, duration: 0.9, ease: "power2.inOut", immediateRender: false }, ${r3(hero.start + 0.35)});`);
  add(`tl.set("#sheen-${hero.device}", { opacity: 0 }, ${r3(hero.start + 1.25)});`);
  add(`tl.fromTo("#backlight", { opacity: 0, scale: 0.8 }, { opacity: 1, scale: 1, duration: 0.8, ease: "power2.out", immediateRender: false }, ${r3(hero.start + 0.2)});`);
  add(`tl.to("#backlight", { opacity: 0, duration: 0.8, ease: "power2.in" }, ${r3(hero.start + hero.duration - 0.9)});`);
}
// Captions: the words rise out of a blur, the support line and the callout follow (swapping on cues), the
// note settles last, then everything lifts away before the cut.
for (const s of scenes) {
  if (s.kicker) {
    add(`tl.fromTo("#c${s.i} .kicker-bar", { scaleX: 0 }, { scaleX: 1, duration: 0.45, ease: "power3.out" }, ${r3(s.start + 0.1)});`);
    add(`tl.from("#c${s.i} .kicker-text", { opacity: 0, x: -24, duration: 0.45, ease: "power3.out" }, ${r3(s.start + 0.18)});`);
  }
  if (s.caption && !s.carried) add(`tl.from("#c${s.i} .w", { opacity: 0, y: 30, filter: "blur(14px)", duration: 0.7, stagger: 0.075, ease: "power4.out" }, ${r3(s.start + 0.22)});`);
  for (const [lane, kind] of [[s.subs, "sub"], [s.techs, "tech"]]) lane.forEach((c, k) => {
    const id = `#c${s.i}-${kind}${k}`;
    add(`tl.set("${id}", { opacity: 0 }, 0);`);
    if (c.text) add(`tl.fromTo("${id}", { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.5, ease: "power3.out", immediateRender: false }, ${c.abs});`);
    if (lane[k + 1] && c.text) add(`tl.to("${id}", { opacity: 0, y: -10, duration: 0.3, ease: "power2.in" }, ${r3(lane[k + 1].abs - 0.3)});`);
  });
  if (s.note) add(`tl.from("#c${s.i} .note", { opacity: 0, y: 12, duration: 0.6, ease: "power2.out" }, ${r3(s.start + (s.noteAt ?? 1.6))});`);
  if (scenes[s.i + 1]?.carried) {
    // Only the lines below the caption leave; the caption itself stays for the next scene.
    add(`tl.to("#c${s.i} .copy > :not(.line)", { opacity: 0, y: -14, duration: 0.3, ease: "power2.in" }, ${r3(s.start + s.duration - 0.36)});`);
  } else add(`tl.to("#c${s.i} .copy", { opacity: 0, y: -26, filter: "blur(6px)", duration: 0.32, ease: "power2.in" }, ${r3(s.start + s.duration - 0.36)});`);
}
labels.forEach((r, k) => {
  add(`tl.fromTo("#label${k}", { opacity: 0 }, { opacity: 1, duration: 0.5, immediateRender: false }, ${r3(r.start + (r.start === 0 ? 0 : 0.3))});`);
  if (r.end < total) add(`tl.to("#label${k}", { opacity: 0, duration: 0.3 }, ${r3(r.end - 0.35)});`);
  if (vertical) for (const m of moves.filter((m) => m.inAt >= r.start && m.inAt < r.end)) {
    add(`tl.to("#label${k}", { opacity: 0, duration: 0.3 }, ${m.inAt});`);
    add(`tl.to("#label${k}", { opacity: 1, duration: 0.4 }, ${r3(m.outAt + 0.5)});`);
  }
});

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>${esc(plain(outro?.title ?? edit.title ?? "Demo reel"))}</title>
    <script src="assets/gsap.min.js"></script>
    <style>
      ${fontFaces.join("\n      ")}
      body { margin: 0; background: ${theme.bg}; color: ${theme.ink}; }
      #root { position: relative; width: 100%; height: 100%; overflow: hidden; background: ${theme.bg};
        font-family: "reel-sans", system-ui, sans-serif; }
      .grid { position: absolute; inset: 0;
        background: repeating-linear-gradient(0deg, #ffffff08 0 1px, transparent 1px 96px),
                    repeating-linear-gradient(90deg, #ffffff08 0 1px, transparent 1px 96px); }
      .glow { position: absolute; width: 1400px; height: 1000px; left: ${vertical ? 160 : 1100}px; top: -520px; border-radius: 50%;
        background: radial-gradient(closest-side, ${theme.accent}40, transparent); }
      .fly { position: absolute; border-radius: 50%; background: ${theme.accent}; box-shadow: 0 0 18px 6px ${theme.accent}88; opacity: 0; }
      .backlight { position: absolute; left: ${Math.round(devices[hero?.device ?? "phone"].x + devices[hero?.device ?? "phone"].w / 2 - 600)}px; top: ${Math.round(devices[hero?.device ?? "phone"].y + devices[hero?.device ?? "phone"].h / 2 - 600)}px; width: 1200px; height: 1200px;
        border-radius: 50%; background: radial-gradient(closest-side, ${theme.accent}5c, transparent 70%); opacity: 0; }
      .clip { position: absolute; inset: 0; z-index: 2; }
      .center { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
      .intro-text { display: block; padding: 0 80px; }
      .intro-line { display: block; font-family: "reel-serif", Georgia, serif; font-size: ${size.intro}px; line-height: 1.12; letter-spacing: -0.01em; text-wrap: balance; }
      .iw { display: inline-block; opacity: 0.5; }
      .hl { color: ${theme.accent}; }
      #cam { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; transform-origin: 0 0; z-index: 1; }
      #rig { position: absolute; inset: 0; }
      .stage { position: absolute; opacity: 0; }
      .phone { position: absolute; inset: 0; padding: 14px; border-radius: 64px; background: #0b0b0d; border: 2px solid #ffffff2a;
        box-shadow: 0 40px 120px #000000aa, 0 0 0 10px #ffffff08; }
      .phone-glass { position: relative; width: 100%; height: 100%; border-radius: 46px; overflow: hidden; background: ${theme.bg}; }
      .statusbar { position: absolute; left: 0; right: 0; top: 0; height: ${statusH}px; display: flex; align-items: center;
        justify-content: space-between; padding: 6px 30px 0; box-sizing: border-box; color: ${theme.ink}; font-size: 15px; font-weight: 600; }
      .island { position: absolute; left: 50%; top: 10px; width: 92px; height: 24px; margin-left: -46px; border-radius: 12px; background: #000; }
      .status-icons { display: flex; align-items: center; gap: 6px; }
      .bars { display: flex; align-items: flex-end; gap: 2px; height: 11px; }
      .bars i { display: block; width: 3px; background: ${theme.ink}; border-radius: 1px; }
      .battery { position: relative; width: 24px; height: 11px; border: 1.5px solid ${theme.ink}88; border-radius: 3.5px; box-sizing: border-box; }
      .battery i { position: absolute; inset: 1.5px; right: 5px; background: ${theme.ink}; border-radius: 1.5px; }
      .viewport { position: absolute; left: 0; overflow: hidden; }
      .homebar { position: absolute; left: 50%; bottom: 9px; width: 130px; height: 5px; margin-left: -65px; border-radius: 3px; background: ${theme.ink}cc; }
      .window { position: absolute; inset: 0; border-radius: 14px; overflow: hidden; background: #0b0b0d; border: 2px solid #ffffff2a;
        box-shadow: 0 40px 120px #000000aa, 0 0 0 10px #ffffff08; }
      .titlebar { position: absolute; left: 0; right: 0; top: 0; height: ${barH}px; display: flex; align-items: center; gap: 9px; padding: 0 18px;
        box-sizing: border-box; background: #121116; border-bottom: 1px solid #ffffff14; }
      .titlebar i { display: block; width: 12px; height: 12px; border-radius: 50%; background: #ffffff26; }
      .address { display: block; margin-left: 18px; width: 38%; height: 20px; border-radius: 10px; background: #ffffff0f; }
      .screen { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
      .tap { position: absolute; width: 76px; height: 76px; margin: -38px 0 0 -38px; border-radius: 50%; border: 3px solid ${theme.accent};
        box-shadow: 0 0 24px ${theme.accent}99, inset 0 0 18px ${theme.accent}55; box-sizing: border-box; opacity: 0; }
      .mark { position: absolute; border-radius: 12px; border: 3px solid ${theme.accent}; box-sizing: border-box;
        box-shadow: 0 0 22px ${theme.accent}88, inset 0 0 16px ${theme.accent}33; opacity: 0; }
      .flash { position: absolute; inset: 0; background: radial-gradient(circle at 50% 45%, #fff6e6dd, ${theme.accent}77 45%, ${theme.accent}00 80%); opacity: 0; }
      .sheen { position: absolute; top: -20%; left: -60%; width: 40%; height: 140%; transform: rotate(18deg);
        background: linear-gradient(90deg, transparent, #ffffff3a, transparent); opacity: 0; }
      .placeholder { border: 3px dashed ${theme.accent}88; background: #ffffff05; box-sizing: border-box; display: flex; align-items: center; justify-content: center; }
      .placeholder.phone { border-radius: 64px; }
      .placeholder.browser { border-radius: 14px; }
      .ph-in { max-width: 78%; text-align: center; }
      .placeholder.phone .ph-in { max-width: 90%; }
      .placeholder.phone .ph-title { letter-spacing: 0.04em; }
      .ph-title { font-family: "reel-mono", monospace; font-size: 32px; letter-spacing: 0.08em; text-transform: uppercase; color: ${theme.accent}; }
      .ph-text { font-family: "reel-serif", Georgia, serif; font-size: 40px; line-height: 1.25; color: ${theme.muted}; margin-top: 22px; text-wrap: balance; }
      .label { position: absolute; font-family: "reel-mono", monospace; font-size: ${size.label}px; line-height: 1.3; color: ${theme.muted}; opacity: 0; z-index: 2; }
      .caption { display: flex; ${vertical ? "align-items: flex-start; justify-content: center;" : "align-items: center;"} }
      .copy { position: absolute; ${vertical ? `top: ${devices.phone.copy.top}px; height: ${devices.phone.copy.height}px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;` : ""} }
      .kicker { display: flex; align-items: center; gap: 20px; font-family: "reel-mono", monospace; font-size: ${size.kicker}px; letter-spacing: 0.08em;
        text-transform: uppercase; color: ${theme.accent}; margin-bottom: 28px; }
      .kicker-bar { display: block; width: 56px; height: 3px; background: ${theme.accent}; transform-origin: left center; }
      .kicker-text { display: block; }
      .line { font-family: "reel-serif", Georgia, serif; font-size: ${size.line}px; line-height: 1.12; letter-spacing: -0.012em; text-wrap: balance; }
      .w { display: inline-block; }
      .stack { display: grid; }
      .stack > * { grid-area: 1 / 1; }
      .sub { font-size: ${size.sub}px; line-height: 1.4; color: ${theme.muted}; margin-top: 28px; text-wrap: balance; }
      .list { margin-top: 40px; display: flex; flex-direction: column; gap: 18px; }
      .item { display: flex; align-items: center; gap: 22px; font-family: "reel-serif", Georgia, serif; font-size: ${size.item}px; line-height: 1.15; opacity: 0; }
      .item-bar { flex: none; display: block; width: 34px; height: 3px; background: ${theme.accent}; transform-origin: left center; }
      .iw2 { display: inline; }
      .tech { display: flex; align-items: center; gap: 14px; margin-top: 40px; font-size: ${size.small}px; line-height: 1.3; color: ${theme.ink}d9; }
      .tech i { flex: none; align-self: flex-start; margin-top: 15px; display: block; width: 10px; height: 10px; border-radius: 50%; background: ${theme.accent}; box-shadow: 0 0 12px ${theme.accent}; }
      .note { margin-top: 36px; font-size: ${size.small}px; line-height: 1.35; color: ${theme.muted}; text-wrap: balance; }
      .progress { position: absolute; left: 0; bottom: 0; height: 6px; width: ${W}px; background: ${theme.accent};
        transform-origin: left center; transform: scaleX(0); opacity: 0; z-index: 3; }
      .outro-glow { position: absolute; left: 50%; top: 50%; width: 1200px; height: 800px; margin: -460px 0 0 -600px; border-radius: 50%;
        background: radial-gradient(closest-side, ${theme.accent}55, transparent); opacity: 0; }
      .outro-text { position: relative; display: block; padding: 0 60px; }
      .outro-title { font-family: "reel-serif", Georgia, serif; font-size: ${size.title}px; line-height: 1; }
      .ch { display: inline-block; }
      .outro-line { font-family: "reel-serif", Georgia, serif; font-size: ${size.outroLine}px; margin-top: 36px; text-wrap: balance; }
      .outro-url { display: inline-block; font-family: "reel-mono", monospace; font-size: ${size.url}px; color: ${theme.accent}; margin-top: 48px;
        padding-bottom: 10px; background: linear-gradient(${theme.accent}, ${theme.accent}) left bottom / 0% 3px no-repeat; }
      .outro-credit { position: absolute; bottom: 52px; left: 40px; right: 40px; font-size: ${size.credit}px; color: ${theme.muted}; }
      .vignette { position: absolute; inset: 0; z-index: 3; background: radial-gradient(ellipse at 50% 45%, transparent 55%, #00000073 100%); }
      .grain { position: absolute; z-index: 3; left: -256px; top: -256px; width: ${W + 512}px; height: ${H + 512}px; background-image: ${grain};
        opacity: 0.05; mix-blend-mode: overlay; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${W}" data-height="${H}" data-fps="${FPS}">
    <div class="grid"></div>
    <div id="glow" class="glow"></div>
${flies.map((f) => `    <div id="fly${f.i}" class="fly" style="left:${f.x}px;top:${f.y}px;width:${f.size}px;height:${f.size}px"></div>`).join("\n")}
    <div id="backlight" class="backlight"></div>
${introDuration ? `    <div id="intro" class="clip center" data-start="0" data-duration="${introDuration}" data-track-index="0">
      <div class="intro-text">${(intro.lines ?? []).map((l) => `<span class="intro-line">${words(l, "iw")}</span>`).join("")}</div>
    </div>` : ""}
    <div id="cam">
     <div id="rig">
${phoneMarkup}
${browserMarkup}
${placeholders}
     </div>
    </div>
${labels.map((r, k) => {
  const g = devices[scenes.find((s) => s.start >= r.start && s.labelText === r.text)?.device ?? "phone"];
  // Under a browser window there is room for the phone's wider caption box, so the label keeps one line.
  return `    <div id="label${k}" class="label" style="${vertical ? "left: 60px; right: 60px; bottom: 58px; text-align: center;" : `left: ${g.copy.left}px; bottom: 64px; width: ${Math.max(g.copy.width, devices.phone.copy.width)}px;`}">${esc(plain(r.text))}</div>`;
}).join("\n")}
${captions}
${outro ? `    <div id="outro" class="clip center" data-start="${footageEnd}" data-duration="${outroDuration}" data-track-index="0">
      <div id="outro-glow" class="outro-glow"></div>
      <div class="outro-text">
        <div class="outro-title">${[...plain(outro.title)].map((c) => `<span class="ch">${c === " " ? "&nbsp;" : esc(c)}</span>`).join("")}</div>
        ${outro.line ? `<div class="outro-line">${words(outro.line, "ow")}</div>` : ""}
        ${outro.url ? `<div class="outro-url">${esc(outro.url)}</div>` : ""}
      </div>
      ${edit.music?.credit ? `<div class="outro-credit">${esc(edit.music.credit)}</div>` : ""}
    </div>` : ""}
    ${fx.progress ? `<div id="progress" class="progress"></div>` : ""}
    <div class="vignette"></div>
    ${fx.grain ? `<div id="grain" class="grain"></div>` : ""}
    ${mix ? `<audio id="mix" src="assets/mix.wav" data-start="0" data-duration="${total}" data-volume="1" data-track-index="10"></audio>` : ""}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      const T = ${total};
      tl.set("#cam", { x: 0, y: 0, scale: 1 }, 0);

      // Background: the glow drifts; fireflies wander and blink, all with finite repeats.
      tl.to("#glow", { x: -260, y: 120, scale: 1.15, duration: T, ease: "sine.inOut" }, 0);
${flies.map((f) => `      tl.to("#fly${f.i}", { x: ${f.dx}, y: ${f.dy}, duration: ${f.period}, ease: "sine.inOut", yoyo: true, repeat: ${Math.ceil(total / f.period)} }, ${f.delay});
      tl.to("#fly${f.i}", { opacity: 0.75, duration: ${r3(f.period / 3)}, ease: "sine.inOut", yoyo: true, repeat: ${Math.ceil((total * 3) / f.period)} }, ${f.delay});`).join("\n")}
${fx.grain ? `      // Grain jumps to a new seeded spot 12 times a second, like film.
      for (let k = 0, s = 7; k < Math.ceil(T * 12); k++) {
        s = (s * 1664525 + 1013904223) % 4294967296; const gx = -(s % 256);
        s = (s * 1664525 + 1013904223) % 4294967296; const gy = -(s % 256);
        tl.set("#grain", { x: gx, y: gy }, k / 12);
      }` : ""}

${introDuration ? `      // Title: the whole question is readable at 0 s (frame 0 is the thumbnail); each word lights up on the
      // music's eighth notes, the block drifts closer, and it leaves upward as the first device arrives.
      tl.to("#intro .iw", { opacity: 1, textShadow: "0 0 28px ${theme.accent}aa", duration: 0.35, stagger: ${r3(wordStep)}, ease: "power2.out" }, 0.2);
      tl.to("#intro .iw", { textShadow: "0 0 0px ${theme.accent}00", duration: 0.8, stagger: ${r3(wordStep)} }, 0.85);
      tl.fromTo("#intro .intro-text", { y: 0, scale: 1 }, { y: -14, scale: 1.04, duration: ${r3(introDuration - 0.45)}, ease: "none" }, 0);
      tl.to("#intro .intro-text", { opacity: 0, y: -70, filter: "blur(12px)", duration: 0.45, ease: "power2.in" }, ${r3(introDuration - 0.45)});
      tl.fromTo("#${stageOf(first)}", { opacity: 0, y: 180, rotationY: -28, rotationX: 10, scale: 0.86, transformPerspective: 1400 },
        { opacity: 1, y: 0, rotationY: 0, rotationX: 0, scale: 1, duration: 1.1, ease: "power3.out", immediateRender: false }, ${footageStart});` : ""}
${fx.float ? `      tl.to("#rig", { y: -12, duration: 2.6, ease: "sine.inOut", yoyo: true, repeat: ${Math.max(1, Math.floor((footageEnd - footageStart) / 2.6) - 1)} }, ${r3(footageStart + 1.1)});` : ""}
${outro ? `      tl.to("#${stageOf(scenes.at(-1))}", { opacity: 0, y: 90, scale: 0.9, filter: "blur(10px)", duration: 0.55, ease: "power2.in" }, ${r3(Math.max(footageStart, footageEnd - 0.55))});` : ""}
${fx.progress ? `      tl.set("#progress", { opacity: 1 }, ${footageStart});
      tl.fromTo("#progress", { scaleX: 0 }, { scaleX: 1, duration: ${r3(footageEnd - footageStart)}, ease: "none" }, ${footageStart});
      tl.to("#progress", { opacity: 0, duration: 0.3 }, ${r3(footageEnd - 0.3)});` : ""}

${js.join("\n")}

${outro ? `      // End card, on the downbeat: the glow blooms, the name settles from large as its letters rise, the
      // line follows word by word, the address underlines, and the glow keeps breathing to the last frame.
      tl.fromTo("#outro-glow", { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 1.2, ease: "power2.out" }, ${footageEnd});
      tl.to("#outro-glow", { scale: 1.08, duration: ${r3(Math.max(0.5, outroDuration - 1.2))}, ease: "sine.inOut" }, ${r3(footageEnd + 1.2)});
      tl.fromTo("#outro .outro-title", { scale: 1.16 }, { scale: 1, duration: 1.6, ease: "expo.out" }, ${footageEnd});
      tl.from("#outro .ch", { opacity: 0, y: 70, rotationX: -70, filter: "blur(8px)", duration: 0.7, stagger: 0.05, ease: "back.out(1.6)" }, ${footageEnd});
      tl.from("#outro .ow", { opacity: 0, y: 24, duration: 0.5, stagger: 0.07, ease: "power3.out" }, ${r3(footageEnd + 0.6)});
      tl.from("#outro .outro-url", { opacity: 0, duration: 0.4 }, ${r3(footageEnd + 1.1)});
      tl.to("#outro .outro-url", { backgroundSize: "100% 3px", duration: 0.7, ease: "power2.inOut" }, ${r3(footageEnd + 1.3)});
      tl.from("#outro .outro-credit", { opacity: 0, duration: 0.6 }, ${r3(footageEnd + 1.5)});` : ""}

      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
fs.writeFileSync(path.join(projectDir, "index.html"), html);

// ---- Side files ---------------------------------------------------------------------------------------
const stamp = (s) => {
  const ms = Math.round(s * 1000), p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
const srt = [];
if (introDuration && intro.lines?.length) srt.push([0, introDuration - 0.45, intro.lines.map(plain).join(" ")]);
for (const s of scenes) {
  const end = s.start + s.duration - 0.36;
  if (s.caption) srt.push([s.start + 0.22, end, plain(s.caption)]);
  for (const lane of [s.subs, s.techs]) lane.forEach((c, k) => c.text && srt.push([c.abs, lane[k + 1] ? lane[k + 1].abs : end, plain(c.text)]));
  for (const it of s.items) srt.push([it.abs, end, plain(it.text)]);
  if (s.note) srt.push([s.start + (s.noteAt ?? 1.6), end, plain(s.note)]);
}
if (outro) srt.push([footageEnd + 0.3, total, [outro.title, outro.line, outro.url].filter(Boolean).map(plain).join("\n")]);
srt.sort((a, b) => a[0] - b[0]);
fs.writeFileSync(path.join(projectDir, "captions.srt"), srt.map(([a, b, text], k) => `${k + 1}\n${stamp(a)} --> ${stamp(b)}\n${text}\n`).join("\n"));

const chapters = [];
for (const s of scenes) {
  if (s.chapter) chapters.push({ at: s.start, name: s.chapter, placeholder: Boolean(s.placeholder) });
  for (const c of s.cues ?? []) if (c.chapter) chapters.push({ at: r3(s.start + c.at), name: c.chapter, placeholder: Boolean(s.placeholder) });
}
chapters.sort((a, b) => a.at - b.at);
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
fs.writeFileSync(path.join(projectDir, "chapters.txt"), chapters.map((c) => `${mmss(c.at)} ${c.name}${c.placeholder ? " (placeholder: footage to come)" : ""}`).join("\n") + "\n");

const credits = [
  "Credits",
  edit.music ? `Music: ${edit.music.credit ?? `${path.basename(musicFile)} (add its credit line and license)`}` : null,
  fx.sfx ? "Sound effects: synthesised in code by the demo-reel skill (no samples, nothing to license)." : null,
  "Motion: GSAP 3.14.2, GreenSock standard no-charge license (https://gsap.com/standard-license).",
  "Rendered with HyperFrames (Apache 2.0).",
  ...Object.entries(theme.fonts ?? {}).map(([role, file]) => `Font (${role}): ${path.basename(file)} - check its license before publishing.`),
].filter(Boolean);
fs.writeFileSync(path.join(projectDir, "CREDITS.txt"), credits.join("\n") + "\n");

fs.writeFileSync(path.join(projectDir, "build.json"), JSON.stringify({
  width: W, height: H, fps: FPS, total, footageStart, footageEnd, outroStart: outro ? footageEnd : null, lufsTarget: mix ? lufsTarget : null,
  impactAt: fx.sfx && outro ? footageEnd : null, intro: introDuration ? 0 : null, chapters,
  scenes: scenes.map((s) => ({ beat: s.beat ?? null, placeholder: Boolean(s.placeholder), device: s.device, start: s.start, duration: s.duration, caption: plain(s.caption ?? "") })),
}, null, 2));

// ---- Report -------------------------------------------------------------------------------------------
console.log(`${format} ${W}x${H}, ${scenes.length} scenes, ${total}s, ${mix ? `${mix.placed.length} sound effects, mix ${mix.lufs} LUFS / ${mix.truePeak} dBTP (gain ${mix.gainDb} dB)` : "no sound"}`);
if (grid) console.log(`music: ${grid.bpm.toFixed(1)} BPM from ${musicStart.toFixed(2)}s; cuts on the beat${outro ? `, end card on a downbeat at ${footageEnd}s` : ""}`);
for (const s of scenes) console.log(`  ${String(s.start).padStart(7)}s  ${s.duration.toFixed(2).padStart(5)}s  ${s.placeholder ? `PLACEHOLDER (${s.device})` : `${s.beat} [${s.cap.key}, ${s.device}]`}${s.rate > 1 ? ` x${s.rate}${s.segs.length > 2 ? " ramp" : ""}` : ""}${s.zoom ? " zoom" : ""}${s.continues ? " (continues)" : ""}${s === hero ? " hero" : ""}  ${s.taps.length} taps: ${plain(s.caption ?? "")}`);
console.log(`-> ${path.join(projectDir, "index.html")} (+ captions.srt, chapters.txt, CREDITS.txt, build.json)`);
for (const w of warnings) console.log(`WARNING: ${w}`);
