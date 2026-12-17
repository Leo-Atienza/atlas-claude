// Records a scripted walk through a web app as a crisp MP4, plus a markers file with when each beat
// starts and ends and where each tap landed (the edit zooms in on taps and puts a click sound on them).
//
//   node record.mjs <reel.json> <out-dir>
//
// reel.json: {
//   "url": "http://localhost:8120/",
//   "viewport": { "width": 430, "height": 932 },  // CSS pixels; a phone size gives the phone layout
//   "scale": 2,                                   // device pixel ratio, so the video is 860x1864 here
//   "fps": 30,
//   "beats": [ { "name": "predict", "steps": [ ... ] } ]
// }
// Steps (one key each, plus "wait": ms to hold afterwards, default 900):
//   { "click": "Visible text" }            exact text; "exact": false for a substring
//   { "clickLabel": "aria-label" }         buttons that are icons
//   { "type": "words", "into": "placeholder" }  types like a person; "into" omitted = the last textarea
//   { "press": "Enter" }
//   { "hold": 1500 }                       just wait
//   { "select": "#model", "value": "v" }   a <select> by CSS selector; "label" instead of "value" picks by text
//   { "fill": "#rate", "text": "5" }       a field by CSS selector: click, select what is there, type over it
//   { "drag": "#qph", "value": 1.7 }       a range input's thumb to a value; "duration": ms (default 1800)
//   { "scroll": "#answer" }                eased scroll to an element; "block": "start" | "center", "offset": px
//                                          from the top (default 24), "duration": ms (default 1100)
//   { "point": "#answer" }                 move the cursor to an element without clicking (needs "cursor")
// "cursor": true in reel.json draws a pointer that glides to each target on a gentle arc before it acts
// (headless Chrome shows none); taps, fields, selects and drags all log a tap spot for the zoom.
//
// Frames come from Chrome's screencast (JPEG per paint, with its own timestamp), not from a video
// encoder, so a busy page never makes the recording drop or smear frames.
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [reelFile, outDir] = process.argv.slice(2);
if (!reelFile || !outDir) {
  console.error("usage: node record.mjs <reel.json> <out-dir>");
  process.exit(2);
}
const reel = JSON.parse(fs.readFileSync(reelFile, "utf8"));
const { width, height } = reel.viewport ?? { width: 430, height: 932 };
const scale = reel.scale ?? 2;
const fps = reel.fps ?? 30;
const framesDir = path.join(outDir, "frames");
fs.rmSync(framesDir, { recursive: true, force: true });
fs.mkdirSync(framesDir, { recursive: true });

// A tap ring where each pointer goes down, drawn by the page itself so it lands in the frames.
const tapRing = `
  addEventListener("pointerdown", (e) => {
    const r = document.createElement("div");
    r.style.cssText = "position:fixed;left:" + (e.clientX - 22) + "px;top:" + (e.clientY - 22) +
      "px;width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,.35);" +
      "border:2px solid rgba(255,255,255,.9);pointer-events:none;z-index:2147483647;" +
      "transition:transform .45s ease-out,opacity .45s ease-out;transform:scale(.6);opacity:1";
    document.documentElement.appendChild(r);
    requestAnimationFrame(() => { r.style.transform = "scale(1.4)"; r.style.opacity = "0"; });
    setTimeout(() => r.remove(), 600);
  }, true);`;

// The pointer for "cursor": true, drawn by the page and moved by the real mouse, so hover states fire too.
const cursorScript = `
  addEventListener("DOMContentLoaded", () => {
    const c = document.createElement("div");
    c.innerHTML = '<svg width="26" height="30" viewBox="0 0 26 30"><path d="M3 2 L3 24 L8.6 18.8 L12.4 27.4 L16.4 25.6 L12.7 17.2 L20.2 17.2 Z" fill="#fff" stroke="#1d1712" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    c.style.cssText = "position:fixed;left:0;top:0;width:26px;height:30px;pointer-events:none;z-index:2147483647;opacity:0;" +
      "transition:opacity .25s ease-out;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35));transform-origin:3px 2px";
    document.documentElement.appendChild(c);
    let x = 0, y = 0, s = 1;
    const place = () => { c.style.transform = "translate(" + (x - 3) + "px," + (y - 2) + "px) scale(" + s + ")"; };
    addEventListener("mousemove", (e) => { x = e.clientX; y = e.clientY; c.style.opacity = "1"; place(); }, true);
    addEventListener("mousedown", () => { s = 0.86; place(); }, true);
    addEventListener("mouseup", () => { s = 1; place(); }, true);
  });`;

// The screencast only paints at device pixels when Chrome itself runs at that scale; a page-level
// deviceScaleFactor still sends CSS-pixel frames (checked Oct 24 on Chrome headless).
const launch = { headless: true, args: [`--force-device-scale-factor=${scale}`] };
if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
else launch.channel = "chrome"; // the installed Google Chrome
const browser = await chromium.launch(launch);
const page = await browser.newPage({ viewport: { width, height } });
await page.addInitScript(tapRing);
if (reel.cursor) await page.addInitScript(cursorScript);
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

await page.goto(reel.url, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(500);

const cdp = await page.context().newCDPSession(page);
const frames = []; // { file, t } with t in seconds, Chrome's clock
cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
  const file = path.join(framesDir, `${String(frames.length).padStart(6, "0")}.jpg`);
  fs.writeFileSync(file, Buffer.from(data, "base64"));
  frames.push({ file, t: metadata.timestamp });
  await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
});
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: width * scale, maxHeight: height * scale, everyNthFrame: 1 });
await page.waitForTimeout(800); // the first frames, before anything moves

// Chrome's frame clock and Date.now() are both wall-clock seconds, so markers line up with frames.
const now = () => Date.now() / 1000;
const markers = { beats: [], taps: [] };

const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
let mouse = null; // where the mouse is, CSS pixels

// With "cursor": true, move the mouse to (x, y) the way a hand does: a gentle arc, slow at both ends, longer
// for longer trips (380 ms plus 0.45 ms a pixel, at most 1 s), then a short settle before it acts.
async function glide(x, y) {
  if (!reel.cursor) return;
  if (!mouse) {
    mouse = { x: width * 0.62, y: height * 0.92 };
    await page.mouse.move(mouse.x, mouse.y);
    await page.waitForTimeout(250);
  }
  const from = mouse, dx = x - from.x, dy = y - from.y, dist = Math.hypot(dx, dy);
  if (dist >= 2) {
    const bend = Math.min(80, dist * 0.12) * (dx >= 0 ? 1 : -1), nx = -dy / dist, ny = dx / dist;
    const c1 = { x: from.x + dx * 0.3 + nx * bend, y: from.y + dy * 0.3 + ny * bend };
    const c2 = { x: from.x + dx * 0.75 + nx * bend * 0.5, y: from.y + dy * 0.75 + ny * bend * 0.5 };
    const n = Math.max(12, Math.round(Math.min(1000, 380 + dist * 0.45) / 16));
    for (let k = 1; k <= n; k++) {
      const t = ease(k / n), u = 1 - t;
      await page.mouse.move(u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * x,
        u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * y);
      await page.waitForTimeout(16);
    }
  }
  mouse = { x, y };
  await page.waitForTimeout(120);
}

async function tap(locator) {
  const box = await locator.boundingBox();
  if (box) {
    await glide(box.x + box.width / 2, box.y + box.height / 2);
    markers.taps.push({ t: now(), x: (box.x + box.width / 2) / width, y: (box.y + box.height / 2) / height });
  }
  await locator.click();
}

// A <select> opens a native list that the screencast never shows, so it gets the ring and the press
// without a real click, then takes its new value.
async function choose(s) {
  const field = page.locator(s.select).first();
  const box = await field.boundingBox();
  if (box) {
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await glide(x, y);
    markers.taps.push({ t: now(), x: x / width, y: y / height });
    await page.evaluate(([x, y]) => {
      const o = { clientX: x, clientY: y, bubbles: true };
      document.dispatchEvent(new PointerEvent("pointerdown", o));
      document.dispatchEvent(new MouseEvent("mousedown", o));
      setTimeout(() => document.dispatchEvent(new MouseEvent("mouseup", o)), 140);
    }, [x, y]);
    await page.waitForTimeout(350);
  }
  await field.selectOption(s.value !== undefined ? { value: String(s.value) } : { label: s.label });
}

// Drags a range input's thumb from its value to s.value. The thumb's width comes from the page's --thumb
// (rem or px) or s.thumb, so the press lands on the thumb rather than the track.
async function drag(s) {
  const g = await page.locator(s.drag).first().evaluate((el) => {
    const b = el.getBoundingClientRect(), v = getComputedStyle(el).getPropertyValue("--thumb").trim();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return { x: b.x, y: b.y + b.height / 2, w: b.width, thumb: v.endsWith("rem") ? parseFloat(v) * rem : parseFloat(v) || 16,
      min: el.min === "" ? 0 : +el.min, max: el.max === "" ? 100 : +el.max, value: +el.value };
  });
  const thumb = s.thumb ?? g.thumb;
  const at = (v) => g.x + thumb / 2 + ((v - g.min) / (g.max - g.min)) * (g.w - thumb);
  const x0 = at(g.value), x1 = at(s.value);
  await glide(x0, g.y);
  markers.taps.push({ t: now(), x: x0 / width, y: g.y / height });
  await page.mouse.move(x0, g.y);
  await page.mouse.down();
  const n = Math.max(20, Math.round((s.duration ?? 1800) / 16));
  for (let k = 1; k <= n; k++) {
    await page.mouse.move(x0 + (x1 - x0) * ease(k / n), g.y);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  mouse = { x: x1, y: g.y };
}

// An eased scroll the page runs itself, so it is smooth in the frames whatever the page's own scroll-behavior.
async function scrollTo(s) {
  await page.evaluate(({ sel, block, offset, ms }) => new Promise((done, fail) => {
    const el = document.querySelector(sel);
    if (!el) return fail(new Error(`No element matches ${sel}`));
    const r = el.getBoundingClientRect(), from = scrollY, max = document.documentElement.scrollHeight - innerHeight;
    const to = Math.max(0, Math.min(max, from + r.top - (block === "center" ? (innerHeight - r.height) / 2 : offset)));
    const t0 = performance.now(), ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
    const step = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      window.scrollTo({ top: from + (to - from) * ease(p), behavior: "instant" });
      if (p < 1) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  }), { sel: s.scroll, block: s.block ?? "start", offset: s.offset ?? 24, ms: s.duration ?? 1100 });
}

for (const beat of reel.beats) {
  const start = now();
  for (const s of beat.steps) {
    if (s.click) await tap(page.getByText(s.click, { exact: s.exact ?? true }).last());
    else if (s.clickLabel) await tap(page.getByLabel(s.clickLabel, { exact: true }).last());
    else if (s.type !== undefined) {
      const field = (s.into ? page.getByPlaceholder(s.into) : page.locator("textarea")).last();
      await tap(field);
      await field.pressSequentially(s.type, { delay: s.delay ?? 45 });
    } else if (s.press) await page.keyboard.press(s.press);
    else if (s.select) await choose(s);
    else if (s.fill) {
      const field = page.locator(s.fill).first();
      await tap(field);
      await field.selectText();
      await page.waitForTimeout(250);
      await field.pressSequentially(String(s.text), { delay: s.delay ?? 110 });
    } else if (s.drag) await drag(s);
    else if (s.scroll) await scrollTo(s);
    else if (s.point) {
      const box = await page.locator(s.point).first().boundingBox();
      if (box) await glide(box.x + box.width * (s.x ?? 0.5), box.y + box.height * (s.y ?? 0.5));
    } else if (s.hold === undefined) throw new Error(`Unknown step in beat "${beat.name}": ${JSON.stringify(s)}`);
    await page.waitForTimeout(s.hold ?? s.wait ?? 900);
  }
  markers.beats.push({ name: beat.name, start, end: now() });
}
await page.waitForTimeout(400);
await cdp.send("Page.stopScreencast");
await browser.close();

if (frames.length === 0) throw new Error("Chrome sent no screencast frames.");
// Rebase every time on the first frame, then resample the per-paint frames to a constant rate: output
// frame k shows the latest paint at or before k/fps. Piping the JPEGs in order keeps the timing exact (the
// concat demuxer rounds image timestamps to 1/25 s, which made a 54 s walk render as 61 s).
const t0 = frames[0].t;
const end = now() - t0;

// A screen change can paint an empty frame while the next route's code loads (0.3 s on an Expo web
// export). An empty frame is a tiny JPEG next to the real ones; hold the last real frame over it instead.
const sizes = frames.map((f) => fs.statSync(f.file).size);
const median = [...sizes].sort((a, b) => a - b)[Math.floor(sizes.length / 2)];
let held = 0;
for (let i = 1; i < frames.length; i++) {
  if (reel.keepBlankFrames || sizes[i] >= median * 0.15) continue;
  frames[i].file = frames[i - 1].file;
  held++;
}
const video = path.join(outDir, "recording.mp4");
const ffmpeg = spawn("ffmpeg", ["-y", "-v", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-",
  "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p", "-c:v", "libx264", "-crf", "16", "-preset", "slow", "-g", String(fps),
  "-movflags", "+faststart", video], { stdio: ["pipe", "inherit", "inherit"] });
const done = new Promise((resolve, reject) => ffmpeg.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`)))));
const total = Math.round(end * fps);
for (let k = 0, i = 0; k < total; k++) {
  while (i + 1 < frames.length && frames[i + 1].t - t0 <= k / fps) i++;
  if (!ffmpeg.stdin.write(fs.readFileSync(frames[i].file))) await new Promise((r) => ffmpeg.stdin.once("drain", r));
}
ffmpeg.stdin.end();
await done;

const round = (n) => Math.round(n * 1000) / 1000;
const out = {
  video: "recording.mp4",
  size: { width: width * scale, height: height * scale },
  duration: round(end),
  beats: markers.beats.map((b) => ({ name: b.name, start: round(b.start - t0), end: round(b.end - t0) })),
  taps: markers.taps.map((p) => ({ t: round(p.t - t0), x: round(p.x), y: round(p.y) })), // x, y: 0-1 across the screen
  consoleErrors: errors,
};
fs.writeFileSync(path.join(outDir, "markers.json"), JSON.stringify(out, null, 2));
console.log(`${frames.length} frames, ${out.duration}s -> ${video}${held ? ` (held the last frame over ${held} blank paints; "keepBlankFrames": true to keep them)` : ""}`);
for (const b of out.beats) console.log(`  ${b.name.padEnd(16)} ${b.start.toFixed(2)}s - ${b.end.toFixed(2)}s`);
if (errors.length) console.log(`console errors:\n  ${errors.join("\n  ")}`);
