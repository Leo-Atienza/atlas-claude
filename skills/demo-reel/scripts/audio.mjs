// Sound for the reel, made in code: sound effects synthesised from noise and sine waves (no sample files,
// so nothing to license), a beat grid found in the music track, and the final mix mastered to a target
// loudness (gain plus a look-ahead peak limiter, measured with ffmpeg). Used by build-composition.mjs;
// `node audio.mjs <track>` prints the beat grid of a track.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SR = 48000;

// ---- Files ------------------------------------------------------------------------------------------

/** Decodes any audio file to float channels with ffmpeg. */
export function decode(file, { sr = SR, channels = 2, start = 0 } = {}) {
  const args = ["-v", "error"];
  if (start > 0) args.push("-ss", String(start));
  args.push("-i", file, "-ac", String(channels), "-ar", String(sr), "-f", "f32le", "-");
  const buf = execFileSync("ffmpeg", args, { maxBuffer: 1 << 30 });
  const all = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const n = Math.floor(all.length / channels);
  const out = Array.from({ length: channels }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < channels; c++) out[c][i] = all[i * channels + c];
  return out;
}

/** Writes float channels as a 32-bit float WAV. */
export function writeWav(file, chans, sr = SR) {
  const n = chans[0].length, ch = chans.length, data = n * ch * 4;
  const b = Buffer.alloc(44 + data);
  b.write("RIFF", 0); b.writeUInt32LE(36 + data, 4); b.write("WAVE", 8);
  b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(3, 20); b.writeUInt16LE(ch, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * ch * 4, 28); b.writeUInt16LE(ch * 4, 32); b.writeUInt16LE(32, 34);
  b.write("data", 36); b.writeUInt32LE(data, 40);
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += 4) b.writeFloatLE(chans[c][i], o);
  fs.writeFileSync(file, b);
}

// ---- Small DSP kit ------------------------------------------------------------------------------------

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** RBJ biquad; `freq` is a number or a function of time in seconds (coefficients update every 16 samples). */
function biquad(x, type, freq, q = 0.707) {
  const y = new Float32Array(x.length);
  const f = typeof freq === "function" ? freq : () => freq;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
  for (let i = 0; i < x.length; i++) {
    if (i % 16 === 0) {
      const w = (2 * Math.PI * Math.min(Math.max(f(i / SR), 20), SR * 0.45)) / SR;
      const cw = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
      if (type === "lp") { b0 = (1 - cw) / 2 / a0; b1 = (1 - cw) / a0; b2 = b0; }
      else if (type === "hp") { b0 = (1 + cw) / 2 / a0; b1 = -(1 + cw) / a0; b2 = b0; }
      else { b0 = al / a0; b1 = 0; b2 = -al / a0; } // band-pass, 0 dB at the centre
      a1 = (-2 * cw) / a0; a2 = (1 - al) / a0;
    }
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

const noise = (rand, n) => Float32Array.from({ length: n }, () => rand() * 2 - 1);
const fadeOut = (s, d) => { // a cos² tail over the last d seconds, so a long decay never ends in a click
  const m = Math.round(d * SR), n = s.L.length;
  for (let i = Math.max(0, n - m); i < n; i++) { const g = Math.cos((Math.PI / 2) * ((i - (n - m)) / m)) ** 2; s.L[i] *= g; s.R[i] *= g; }
  return s;
};
const pan = (p) => [Math.cos(((p + 1) * Math.PI) / 4), Math.sin(((p + 1) * Math.PI) / 4)]; // equal power, p in -1..1

// ---- Sound effects ------------------------------------------------------------------------------------
// Each returns { L, R, peak } at 48 kHz, normalised to a 0.89 peak; `peak` is when the sound hits hardest,
// so a caller can land that moment on a frame.

const SFX = {
  // Air moving past: band-passed noise whose centre sweeps up and back, panned across, over a soft body.
  whoosh(rand, { dir = 1, d = 0.55 } = {}) {
    const n = Math.round(d * SR), p = 0.58;
    const env = (u) => (u < p ? Math.sin((Math.PI / 2) * (u / p)) ** 2 : Math.cos((Math.PI / 2) * ((u - p) / (1 - p))) ** 2);
    const air = biquad(noise(rand, n), "bp", (t) => 320 + 1900 * Math.sin(Math.PI * Math.min(1, t / d)) ** 1.5, 1.6);
    const body = biquad(noise(rand, n), "lp", (t) => 160 + 700 * env(t / d), 0.7);
    const L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = i / n, v = (air[i] + 0.5 * body[i]) * env(u), [gl, gr] = pan(dir * (-0.6 + 1.2 * u));
      L[i] = v * gl; R[i] = v * gr;
    }
    return { L, R, peak: p * d };
  },
  // A glassy tap: two short sine pings and a tiny filtered click.
  tick(rand) {
    const n = Math.round(0.12 * SR), click = biquad(noise(rand, n), "hp", 3000);
    const L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      let v = 0.6 * Math.sin(2 * Math.PI * 2400 * t) * Math.exp(-t / 0.01) + 0.4 * Math.sin(2 * Math.PI * 1200 * t) * Math.exp(-t / 0.022)
        + 0.25 * click[i] * Math.exp(-t / 0.0025);
      v *= Math.min(1, t / 0.0005); // a half-millisecond attack, so the click has no step at sample 0
      L[i] = v; R[i] = v;
    }
    return { L, R, peak: 0.002 };
  },
  // Tension into the end card: noise rising through a narrow band plus a climbing tone, cut off at the top.
  riser(rand, { d = 1.6 } = {}) {
    const n = Math.round(d * SR);
    const band = [biquad(noise(rand, n), "bp", (t) => 400 * 16 ** (t / d), 1.4), biquad(noise(rand, n), "bp", (t) => 420 * 16 ** (t / d), 1.4)];
    const L = new Float32Array(n), R = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, u = t / d;
      ph += (2 * Math.PI * 180 * 4 ** u * (1 + 0.012 * Math.sin(2 * Math.PI * (6 + 8 * u) * t))) / SR;
      const tone = 0.25 * u ** 3 * Math.sin(ph), tail = Math.min(1, (d - t) / 0.02);
      L[i] = (band[0][i] * u ** 2.5 + tone) * tail;
      R[i] = (band[1][i] * u ** 2.5 + tone) * tail;
    }
    return { L, R, peak: d - 0.02 };
  },
  // The logo hit: a falling sub sine, a short low thump and a wide airy tail, gently saturated.
  impact(rand) {
    const d = 2.4, n = Math.round(d * SR);
    const thump = biquad(noise(rand, n), "lp", (t) => 150 + 1050 * Math.exp(-t / 0.05), 0.8);
    const air = [biquad(noise(rand, n), "hp", 4000), biquad(noise(rand, n), "hp", 4000)];
    const L = new Float32Array(n), R = new Float32Array(n), k = Math.tanh(1.6);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      ph += (2 * Math.PI * (36 + 64 * Math.exp(-t / 0.12))) / SR;
      const core = Math.sin(ph) * Math.exp(-t / 0.9) * Math.min(1, t / 0.003) + 0.7 * thump[i] * Math.exp(-t / 0.06);
      L[i] = Math.tanh(1.6 * (core + 0.06 * air[0][i] * Math.exp(-t / 0.5))) / k;
      R[i] = Math.tanh(1.6 * (core + 0.06 * air[1][i] * Math.exp(-t / 0.5))) / k;
    }
    return fadeOut({ L, R, peak: 0.01 }, 0.8);
  },
  // A bell-like sparkle over the hit: inharmonic partials, slightly detuned left and right.
  shimmer() {
    const d = 2.8, n = Math.round(d * SR);
    const parts = [[1, 1, 1.4], [2, 0.5, 1.0], [2.76, 0.35, 0.7], [4.07, 0.2, 0.5], [5.4, 0.12, 0.35]];
    const L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SR, att = Math.min(1, t / 0.008);
      for (const [r, a, dec] of parts) {
        const e = a * att * Math.exp(-t / dec);
        L[i] += e * Math.sin(2 * Math.PI * 880 * r * 0.998 * t);
        R[i] += e * Math.sin(2 * Math.PI * 880 * r * 1.002 * t);
      }
    }
    return fadeOut({ L, R, peak: 0.008 }, 0.8);
  },
};

export function synth(kind, seed = 1, opts) {
  if (!SFX[kind]) throw new Error(`No sound effect "${kind}" (have: ${Object.keys(SFX).join(", ")})`);
  const s = SFX[kind](mulberry32(seed), opts);
  let max = 0;
  for (const c of [s.L, s.R]) for (const v of c) max = Math.max(max, Math.abs(v));
  for (const c of [s.L, s.R]) for (let i = 0; i < c.length; i++) c[i] *= 0.89 / max;
  return s;
}

/** RMS over the loud part of a sound (samples above 10 % of its peak), so a short tick and a long tail compare fairly. */
function activeRms(L, R) {
  let sum = 0, count = 0;
  for (let i = 0; i < L.length; i++) {
    const v = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (v > 0.089) { sum += L[i] * L[i] + R[i] * R[i]; count += 2; }
  }
  return Math.sqrt(sum / Math.max(1, count));
}

// ---- Beat grid ----------------------------------------------------------------------------------------

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
}

/**
 * Finds the beat of a music track: spectral-flux onsets, tempo from their autocorrelation (weighted toward
 * 120 BPM so it doesn't pick double or half time), phase from the comb that collects the most onset energy,
 * then a least-squares fit of a straight grid to the real onset peaks. Downbeats come from low-frequency
 * onsets. Returns times in seconds of the track.
 */
export function beatGrid(file) {
  const sr = 22050, N = 1024, H = 256, fps = sr / H;
  const [x] = decode(file, { sr, channels: 1 });
  const frames = Math.floor((x.length - N) / H) + 1;
  if (frames < fps * 8) throw new Error(`${path.basename(file)} is too short to find a beat in.`);
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const top = Math.round(8000 / (sr / N)), lowTop = Math.round(150 / (sr / N));
  const flux = new Float64Array(frames), low = new Float64Array(frames);
  let prev = new Float64Array(top);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { re[i] = x[f * H + i] * win[i]; im[i] = 0; }
    fft(re, im);
    const cur = new Float64Array(top);
    for (let k = 1; k < top; k++) {
      cur[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
      const d = cur[k] - prev[k];
      if (d > 0) { flux[f] += d; if (k <= lowTop) low[f] += d; }
    }
    prev = cur;
  }
  // Onset strength: flux above its local average (0.4 s window), never negative.
  const detrend = (v) => {
    const w = Math.round(fps * 0.2), out = new Float64Array(v.length);
    let sum = 0;
    for (let i = 0; i < Math.min(v.length, w); i++) sum += v[i];
    for (let i = 0; i < v.length; i++) {
      if (i + w < v.length) sum += v[i + w];
      if (i - w - 1 >= 0) sum -= v[i - w - 1];
      const count = Math.min(v.length - 1, i + w) - Math.max(0, i - w) + 1;
      out[i] = Math.max(0, v[i] - sum / count);
    }
    return out;
  };
  const o = detrend(flux), lo = detrend(low);
  const at = (v, p) => { const i = Math.floor(p), u = p - i; return i < 0 || i + 1 >= v.length ? 0 : v[i] * (1 - u) + v[i + 1] * u; };

  // Tempo: autocorrelation over 60-200 BPM, with a prior that prefers the middle of that range.
  const score = (L) => {
    let s = 0;
    for (let i = 0; i + L < o.length; i++) s += o[i] * o[i + L];
    return s / (o.length - L);
  };
  const minL = Math.floor((fps * 60) / 200), maxL = Math.ceil((fps * 60) / 60);
  const sc = [];
  for (let L = minL; L <= maxL; L++) sc[L] = score(L) * Math.exp(-0.5 * (Math.log2((60 * fps) / L / 120) / 0.5) ** 2);
  let best = minL;
  for (let L = minL; L <= maxL; L++) if (sc[L] > sc[best]) best = L;
  const [a, b, c] = [sc[best - 1] ?? sc[best], sc[best], sc[best + 1] ?? sc[best]];
  let P = best + (a - c !== 0 && a - 2 * b + c !== 0 ? (0.5 * (a - c)) / (a - 2 * b + c) : 0);

  // Phase: the offset whose comb of beats collects the most onset energy.
  let phi = 0, phiScore = -1;
  for (let ph = 0; ph < P; ph += 0.25) {
    let s = 0;
    for (let p = ph; p < o.length; p += P) s += at(o, p);
    if (s > phiScore) { phiScore = s; phi = ph; }
  }

  // Refine: snap each grid beat to the strongest nearby onset, then fit a straight line through them.
  let residual = Infinity;
  for (let pass = 0; pass < 3; pass++) {
    const pts = [];
    const strength = [];
    for (let k = 0; phi + k * P < o.length; k++) {
      const c0 = phi + k * P, w = Math.max(2, Math.round(0.12 * P));
      let m = Math.round(c0);
      for (let i = Math.max(1, Math.round(c0) - w); i <= Math.min(o.length - 2, Math.round(c0) + w); i++) if (o[i] > o[m]) m = i;
      if (m < 1 || m > o.length - 2) continue;
      const d = o[m - 1] - 2 * o[m] + o[m + 1];
      pts.push([k, m + (d !== 0 ? (0.5 * (o[m - 1] - o[m + 1])) / d : 0)]);
      strength.push(o[m]);
    }
    const cut = [...strength].sort((p, q) => p - q)[Math.floor(strength.length * 0.4)];
    const use = pts.filter((_, i) => strength[i] >= cut);
    const n = use.length, sk = use.reduce((s, [k]) => s + k, 0), st = use.reduce((s, [, t]) => s + t, 0);
    const skk = use.reduce((s, [k]) => s + k * k, 0), skt = use.reduce((s, [k, t]) => s + k * t, 0);
    P = (n * skt - sk * st) / (n * skk - sk * sk);
    phi = (st - P * sk) / n;
    residual = Math.sqrt(use.reduce((s, [k, t]) => s + (t - (phi + P * k)) ** 2, 0) / n) / fps;
  }
  while (phi - P >= 0) phi -= P;
  while (phi < 0) phi += P;

  // A frame's flux peaks about 31 ms before the attack it reports (the attack is then 2/3 of the way
  // into the window); measured on synthetic drum loops at 94-140 BPM, so the grid is shifted by it.
  const lag = 0.031;
  const beats = [];
  for (let p = phi; p < o.length; p += P) beats.push(p / fps + lag);
  // How much more onset energy sits on the grid than off it: under ~1.5 the grid is not to be trusted.
  let on = 0, all = 0;
  for (let p = phi; p < o.length; p += P) on += at(o, p);
  for (const v of o) all += v;
  const ratio = on / beats.length / (all / o.length);
  // Downbeat: of the four positions in a bar, the one with the most low-frequency (kick) onsets.
  const bar = [0, 0, 0, 0];
  beats.forEach((t, k) => (bar[k % 4] += at(lo, (t - lag) * fps)));
  const down = bar.indexOf(Math.max(...bar));
  // Loudness per bar, so a caller can skip a quiet intro.
  const barRms = [];
  for (let k = down; k + 4 < beats.length; k += 4) {
    const s0 = Math.floor(beats[k] * sr), s1 = Math.floor(beats[k + 4] * sr);
    let e = 0;
    for (let i = s0; i < s1; i++) e += x[i] * x[i];
    barRms.push({ t: beats[k], rms: Math.sqrt(e / (s1 - s0)) });
  }
  return { bpm: (60 * fps) / P, period: P / fps, beats, downbeats: beats.filter((_, k) => k % 4 === down), barRms, residualMs: residual * 1000, ratio, duration: x.length / sr };
}

// ---- Mix and master -----------------------------------------------------------------------------------

/**
 * Mixes the music bed and the sound effects into one stereo track and masters it.
 *   music: { file, start (s into the track), gain, fadeIn, fadeOut } | null
 *   events: [{ kind, at (s, when the sound's peak lands), level (relative to the music's loudness), seed, opts }]
 *   voice: { clips: [{ file, at (s, when the speech starts) }], level (relative to the music's loudness,
 *            default 1.4), duckDb (how far the music dips while a clip plays, default 10), attack, release (s) }
 *          | null. Each clip's silence is trimmed off both ends first; sound effects are not dipped.
 * Writes `out` (24-bit WAV, 48 kHz) and returns the loudness and true peak ffmpeg measured on it.
 */
export function mixAndMaster({ total, music, events, voice = null, out, target = -14 }) {
  const n = Math.round(total * SR);
  const L = new Float32Array(n), R = new Float32Array(n);
  let bedRms = 0.1;
  if (music) {
    const [mL, mR] = decode(music.file, { start: music.start });
    if (mL.length < n) throw new Error(`The music runs out ${(total - mL.length / SR).toFixed(1)}s before the video ends.`);
    const fin = Math.max(1, Math.round(music.fadeIn * SR)), fout = Math.max(1, Math.round(music.fadeOut * SR));
    let e = 0;
    for (let i = 0; i < n; i++) {
      const g = music.gain * Math.min(1, i / fin) * Math.sin((Math.PI / 2) * Math.min(1, (n - i) / fout)) ** 2;
      L[i] = mL[i] * g; R[i] = mR[i] * g;
      e += L[i] * L[i] + R[i] * R[i];
    }
    bedRms = Math.sqrt(e / (2 * n));
  }
  const spoken = voice ? placeVoice(voice, n, bedRms, [L, R]) : null;
  const placed = [];
  for (const ev of events) {
    const s = synth(ev.kind, ev.seed ?? 1, ev.opts);
    const g = Math.min((ev.level * bedRms) / activeRms(s.L, s.R), 0.9 / 0.89);
    const start = Math.round((ev.at - s.peak) * SR);
    for (let i = 0; i < s.L.length; i++) {
      const j = start + i;
      if (j < 0 || j >= n) continue;
      L[j] += s.L[i] * g; R[j] += s.R[i] * g;
    }
    placed.push({ kind: ev.kind, at: ev.at, start: start / SR });
  }
  if (spoken) for (let i = 0; i < n; i++) { L[i] += spoken.L[i]; R[i] += spoken.R[i]; }
  return { ...master([L, R], out, target), placed, spoken: spoken?.clips ?? [] };
}

// The voice clips, each trimmed to its speech and set to `level` times the music's loudness, summed into
// one track; dips the music (`bed`, which holds only the music at this point) under every clip in place.
function placeVoice({ clips, level = 1.4, duckDb = 10, attack = 0.12, release = 0.4 }, n, bedRms, bed) {
  const L = new Float32Array(n), R = new Float32Array(n), duck = new Float32Array(n).fill(1);
  const floor = 10 ** (-duckDb / 20), a = Math.round(attack * SR), r = Math.round(release * SR);
  const out = [];
  for (const c of clips) {
    const [cL, cR] = decode(c.file);
    let peak = 0;
    for (let i = 0; i < cL.length; i++) peak = Math.max(peak, Math.abs(cL[i]), Math.abs(cR[i]));
    if (peak === 0) throw new Error(`${c.file} is silent.`);
    // Speech runs from the first to the last sample above 1 % of the peak (20 ms kept either side).
    const over = (i) => Math.max(Math.abs(cL[i]), Math.abs(cR[i])) > 0.01 * peak;
    let onset = 0, to = cL.length - 1;
    while (!over(onset)) onset++;
    while (!over(to)) to--;
    const from = Math.max(0, onset - Math.round(0.02 * SR));
    to = Math.min(cL.length - 1, to + Math.round(0.02 * SR));
    const k = 0.9 / peak, g = (level * bedRms) / (activeRms(cL.map((v) => v * k), cR.map((v) => v * k)) || 1) * k;
    const s = Math.round(c.at * SR) - (onset - from), e = s + (to - from);
    if (s < 0 || e >= n) throw new Error(`${path.basename(c.file)} at ${c.at}s does not fit in the video.`);
    for (let i = from; i <= to; i++) { L[s + i - from] += cL[i] * g; R[s + i - from] += cR[i] * g; }
    for (let i = Math.max(0, s - a); i < Math.min(n, e + r); i++) {
      const u = i < s ? (s - i) / a : i > e ? (i - e) / r : 0; // 0 under the speech, 1 where the dip ends
      const d = floor + (1 - floor) * Math.sin((Math.PI / 2) * Math.min(1, u)) ** 2;
      if (d < duck[i]) duck[i] = d;
    }
    out.push({ file: path.basename(c.file), at: c.at, end: e / SR });
  }
  for (let i = 0; i < n; i++) { bed[0][i] *= duck[i]; bed[1][i] *= duck[i]; }
  return { L, R, clips: out };
}

// Sliding minimum of `a` over [i - r, i + r] (a monotonic queue, linear time).
function slidingMin(a, r) {
  const n = a.length, out = new Float32Array(n), q = new Int32Array(n);
  let h = 0, t = 0;
  for (let j = 0; j < n + r; j++) {
    if (j < n) { while (t > h && a[q[t - 1]] >= a[j]) t--; q[t++] = j; }
    const i = j - r;
    if (i < 0) continue;
    while (q[h] < i - r) h++;
    out[i] = a[q[h]];
  }
  return out;
}

// Gain, then a look-ahead peak limiter: the gain each sample needs to stay under `ceiling`, taken as the
// minimum over the next and last 5 ms and box-smoothed over 5 ms (so it is always at or under what every
// sample needs, with no step), recovering over 80 ms.
function limit(L, R, gain, ceiling) {
  const n = L.length, la = Math.round(0.005 * SR), half = Math.round(la / 2);
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(L[i]), Math.abs(R[i])) * gain;
    need[i] = p > ceiling ? ceiling / p : 1;
  }
  const m = slidingMin(need, la), sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + m[i];
  const oL = new Float32Array(n), oR = new Float32Array(n), step = 1 / (0.08 * SR);
  let g = 1;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half), b = Math.min(n, i + half + 1);
    g = Math.min((sum[b] - sum[a]) / (b - a), g + step);
    oL[i] = L[i] * gain * g; oR[i] = R[i] * gain * g;
  }
  return [oL, oR];
}

function loudness(file) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "loudnorm=print_format=json", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.slice(-800)}`);
  const m = JSON.parse(r.stderr.slice(r.stderr.lastIndexOf("{"), r.stderr.lastIndexOf("}") + 1));
  return { lufs: Number(m.input_i), truePeak: Number(m.input_tp) };
}

// Masters to `target` LUFS with sample peaks under -2 dBFS (true peak about -1.5 dBTP). Limiting takes a
// little loudness away, so gain and limiter run again until the loudness is within 0.1 LU.
function master([L, R], output, target) {
  const tmp = output.replace(/\.wav$/, ".master.tmp.wav"), ceiling = 10 ** (-2 / 20);
  let gain = 1, m = null;
  for (let pass = 0; pass < 6; pass++) {
    writeWav(tmp, limit(L, R, gain, ceiling));
    m = loudness(tmp);
    if (!Number.isFinite(m.lufs)) throw new Error("The mix is silent.");
    if (Math.abs(target - m.lufs) < 0.1) break;
    gain *= 10 ** ((target - m.lufs) / 20);
  }
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", tmp, "-c:a", "pcm_s24le", output]);
  fs.rmSync(tmp);
  return { lufs: m.lufs, truePeak: m.truePeak, gainDb: Math.round(2000 * Math.log10(gain)) / 100 };
}

// `node audio.mjs <track>`: print the beat grid, to check a track before using it.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) { console.error("usage: node audio.mjs <music file>"); process.exit(2); }
  const g = beatGrid(file);
  console.log(`${path.basename(file)}: ${g.bpm.toFixed(2)} BPM, first beat ${g.beats[0].toFixed(3)}s, first downbeat ${g.downbeats[0].toFixed(3)}s`);
  console.log(`fit residual ${g.residualMs.toFixed(1)} ms, on-grid onset ratio ${g.ratio.toFixed(2)} (trust it above 1.5), ${g.duration.toFixed(1)}s long`);
}
