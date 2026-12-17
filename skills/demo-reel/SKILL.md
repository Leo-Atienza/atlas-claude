---
name: demo-reel
description: Make a short, ad-quality demo, promo or explainer video of a web app from the real app itself, for free. Records a scripted walk through the running app with headless Chrome, then builds a HyperFrames video around it cut to the beat of the music (a title that lights up word by word, a camera that flies in on taps, flash cuts, speed ramps, one hero moment, highlighted captions, an end card on a downbeat), with sound effects synthesised in code, a mastered mix (-14 LUFS), subtitles, credits, an optional offline AI voiceover, and a check script that fails a bad render. Explainer ads with hand-built scenes (coins, timers, charts) and the app's footage in a window follow references/custom-scenes.md. Use when asked for a demo video, product video, explainer or ad for a project, hackathon or Devpost submission video, app walkthrough, launch clip, social cut or promo of an app or website someone built. For a pure motion-graphics clip with no app footage, use /hyperframes instead.
---

# /demo-reel

Show the real thing. The footage is the running app, driven by a script, never a mock-up. Everything
around it (title, captions, camera, cuts, end card, music, sound) is built in HyperFrames from one JSON
file, so the video can be rebuilt in minutes when the app changes.

Everything here is free: Chrome, Playwright, FFmpeg, HyperFrames (Apache 2.0), GSAP (bundled, standard
no-charge license), three music tracks under CC BY 4.0 that need a credit line, and sound effects
synthesised in code (no samples, nothing to license). Before installing, upgrading or downloading
anything (a tool, a font, a voice model), read `references/safe-tools.md`: what was vetted, at which
version, and what to avoid.

## Files

| File | What it does |
|---|---|
| `scripts/serve.mjs` | Serves a static web export (`/session` finds `session.html`). `node serve.mjs <dist> <port>` |
| `scripts/record.mjs` | Drives the app from `reel.json`, records `recording.mp4` (a keyframe every second) plus `markers.json` (beat spans, tap spots) |
| `scripts/build-composition.mjs` | Builds the HyperFrames project from `edit.json`: `index.html`, `assets/` (with `mix.wav`), `captions.srt`, `CREDITS.txt`, `build.json` |
| `scripts/audio.mjs` | Beat grid of a track, the synthesised sound effects, mix and master, and an optional voice track (`mixAndMaster({ ..., voice: { clips } })`: each clip trimmed to its speech, the music dipped about 10 dB under it). `node audio.mjs <track>` prints a track's tempo and how sure it is |
| `scripts/check.mjs` | Checks the rendered MP4 against `build.json` and fails on anything wrong |
| `assets/music/` | Sascha Ende "Happy Beats / Business Moves" vol-10 (1:00) and vol-1 (2:44), upbeat; Tanner Helland "Daybreak" (1:54), calmer (`node audio.mjs` reads them as 110, 120 and 120 BPM) |
| `assets/vendor/gsap.min.js` | GSAP 3.14.2, downloaded on the first build (free to use, but not open source, so it is not in the repo) |
| `references/custom-scenes.md` | The hand-built path: files, seek rules, footage in a window, layout checks, the voice steps |
| `references/craft-rules.md` | Story and look rules, giving each video its own look, signs of a template |
| `references/safe-tools.md` | Vetted tools and versions, the Kokoro voice install with file hashes, what to avoid |

Setup, once: `npm i --prefix ~/.claude/skills/demo-reel/scripts` (installs `playwright-core`). Needs
Node 22+, FFmpeg and ffprobe on PATH, and Google Chrome installed (or `CHROME_PATH`). Check with
`npx hyperframes doctor`.

Work in a scratch folder outside the repo (`C:/tmp/<project>-video/`). Nothing here gets committed
unless the user asks.

## 1. Pick the look

The builder's look (below) is the default for a first video of an app. Make a new look when the user
has seen another reel made with this skill, says it looks like a template, or wants an explainer of
their own. List the earlier reel's signatures and replace each one. The default look's are fireflies, a warm
flash on every cut, dash kickers, captions left with the app window right, its end card, the
"Business Moves" tracks and a whoosh on every cut. Write the new look in a `DESIGN.md` (palette,
type, objects, motion, sound, the story beat by beat) and get the user's yes before building. Story
and look rules: `references/craft-rules.md`. When the story needs objects the builder doesn't draw
(coins, timers, charts), build the scenes by hand: `references/custom-scenes.md`.

## 2. The story

Read the project's own words first: the README, a demo script, a pitch or Devpost draft. Pick 5 to 8
beats: the hook, then the product in use (entry, key action, result), then the close. Every caption
says something the project's docs already claim. Numbers on screen come from the repo or the app's
screen, never from you; a number the team hasn't confirmed stays out.

Write each scene as one *read*: the one thing the viewer must take away, in 2 to 7 words, with the key
word marked `*like this*` (drawn in the accent colour). One read at a time; hold after the important
one. Length: 30 to 60 s for a teaser, up to 3 min for a hackathon demo. Hook in the first 3 seconds.
Plan the hero moment (the scene that proves the product) for 60 to 75 % of the way through.

## 3. Run the app with safe data

- Prefer a build that needs no sign-in and no real account: a demo mode, a seed account on a local
  API, or fixtures. Never type real passwords, keys or personal data into a recorded app.
- If the footage is a replay or uses fake data, the video says so on screen (`label` in edit.json).
  A labelled replay of a real recorded session is honest; an unlabelled one is not.
- Expo apps: `npx expo export --platform web --output-dir <scratch>/web-dist`, then
  `node scripts/serve.mjs <scratch>/web-dist 8120`. Check the bundle has no API URL or key you didn't
  mean to ship (`grep -r "localhost\|pk_live" web-dist/_expo`).

## 4. Write the walk (`reel.json`)

Find the controls before scripting them: screenshot each screen and list its buttons, labels and
placeholders (a throwaway Playwright script, or the browser pane). Then:

```json
{
  "url": "http://localhost:8120/",
  "viewport": { "width": 430, "height": 932 },
  "scale": 2,
  "fps": 30,
  "beats": [
    { "name": "start", "steps": [ { "hold": 2500 }, { "click": "Add a recipe", "wait": 1500 } ] },
    { "name": "answer", "steps": [ { "type": "Lemon pasta", "wait": 400 }, { "clickLabel": "Send", "wait": 3500 } ] }
  ]
}
```

Steps: `click` (exact visible text; `"exact": false` for a substring), `clickLabel` (aria-label),
`type` (types like a person into the last textarea, or `"into": "<placeholder>"`; `"delay"` ms per
key), `press`, `hold` (ms). For forms and web pages: `select` (a `<select>` by CSS selector, with
`"value"` or `"label"`), `fill` (a field by CSS selector: click, select what is there, type over it),
`drag` (a range input's thumb to `"value"`, over `"duration"` ms), `scroll` (an eased scroll to a
selector; `"block": "center"`, `"offset"` px) and `point` (move the cursor to a selector without
clicking). `"cursor": true` in reel.json draws a pointer that glides on a gentle arc to each target
before it acts (headless Chrome shows none): use it for desktop web walks, where the viewer needs to
see what is being clicked. `wait` is the pause after a step (default 900 ms). End every beat with
enough wait for the screen to settle and the caption to be read (about 0.5 s + 1 s per 15 letters of
caption): a settled end is also what `hold` stretches in the edit. A phone viewport gets the phone
layout; `scale: 2` makes the footage 860x1864 so text stays sharp, even zoomed. Every click and the tap
before typing is logged with where it landed and draws a tap ring in the footage.

A screen change can paint an empty frame while the next screen's code loads (0.3 s on an Expo web
export). The recorder holds the last real frame over those and says how many it held;
`"keepBlankFrames": true` in reel.json keeps them.

## 5. Record

```bash
node ~/.claude/skills/demo-reel/scripts/record.mjs reel.json capture
```

It prints each beat's span and any console errors. Then check it:

- `ffprobe` duration matches the printed duration (it should, to the frame).
- Pull a frame from the middle of each beat (`ffmpeg -ss <t> -i capture/recording.mp4 -frames:v 1 x.png`)
  and look at them side by side (`hstack`). Every beat shows what its name says.
- A console error in the app is a bug to report, not to film around silently.
- Step through every screen change at 10 fps (`ffmpeg -ss <t> -t 1.6 -i ... -vf fps=10,scale=200:-2,tile=8x2`):
  a layout that jumps for a few frames is an app bug to report. Cut around it frame-exactly (the
  scene before ends with a negative `trimEnd` and `"snap": false`, the next starts with `trimStart`
  after it, and the flash covers the join), and say in the report that you did.
- A walk that fails on a click usually met a new sheet or dialog: screenshot each step of the walk
  without recording (a throwaway Playwright loop) to see it, then add the missing step.

## 6. Edit (`edit.json`) and build

```json
{
  "capture": "capture",
  "format": "landscape",
  "intro": { "lines": ["What is for dinner", "when you only have *ten* minutes?"], "duration": 4 },
  "label": "Real app, sample data.",
  "scenes": [
    { "beat": "start", "trimStart": 0.4, "hold": 0.6, "kicker": "Recipe Box", "caption": "Pick a *dish*.", "sub": "Tonight: pasta." },
    { "beat": "predict", "zoom": true, "hold": 1, "kicker": "First", "caption": "Set your *time*." },
    { "beat": "rest", "rate": 3, "kicker": "Four steps", "caption": "The list ticks itself." },
    { "beat": "result", "hero": true, "hold": 2, "kicker": "Done", "caption": "Dinner in *nine* minutes." }
  ],
  "outro": { "title": "Recipe Box", "line": "Cook it *tonight*.", "url": "example.com", "duration": 4 },
  "theme": { "bg": "#16151a", "ink": "#f4efe8", "muted": "#c9c0b4", "accent": "#f2b84b",
             "fonts": { "serif": "<font>.ttf", "sans": "<font>.ttf", "mono": "<font>.ttf" } },
  "effects": { "fireflies": 18, "sfx": true, "progress": true, "grain": true, "flash": true, "hero": true },
  "music": { "src": "C:/Users/<you>/.claude/skills/demo-reel/assets/music/<track>.mp3", "credit": "Music: Sascha Ende, ende.app (CC BY 4.0)" }
}
```

Paths are relative to edit.json (write `~` out in full). Take the colours from the app's theme file and
the fonts from the app's own font files (an Expo web export has them under `web-dist/assets/`), so the
video looks like the app.

```bash
node ~/.claude/skills/demo-reel/scripts/build-composition.mjs edit.json project
node ~/.claude/skills/demo-reel/scripts/build-composition.mjs edit.json project-vertical --vertical
```

Several recordings (a phone walk, a desktop walk, a production sign-in screen) go in one video:
`"captures": { "phone": "cap-phone", "web": "cap-desktop" }`, and each scene names its `capture`. A
portrait recording plays in the phone, a landscape one in a browser window (`device` overrides).

Scene keys:

| Key | Does |
|---|---|
| `capture`, `beat`, `trimStart`, `trimEnd` | Which recording and which span of it, minus seconds off each end. A negative `trimEnd` runs past the beat's end (to include a tap that starts the next beat) |
| `rate` | Playback speed. Above 1.5 it ramps: slow (1.2x) at both ends, fastest mid-way, averaging `rate` (up to about 5). `"ramp": false` keeps it flat |
| `hold` | Seconds of the settled last frame added at the end (0-4), so a caption gets its reading time without a re-record |
| `cut`, `snap` | `"cut": false` continues the previous shot on the same device (no flash, no whoosh): only the caption changes. `"snap": false` keeps this scene's end exactly where the trims put it (use both for one continuous shot, and to cut around a glitch frame-exactly) |
| `zoom` | `true` flies the camera in on the scene's first tap, `{ "x", "y", "scale", "at", "until" }` (0-1 of the screen; seconds from the scene's start) on a spot. The device stays clear of the captions; a phone stays whole sideways, a browser window may run off the far edge; the scale drops until it fits. Needs 2.65 s |
| `kicker`, `caption`, `sub` | The caption block: one main message, one support line. `*word*` or `*several words*` turns accent-coloured |
| `tech`, `techAt` | One small callout (a dot and a line, secondary to the caption) from `techAt` seconds; `\n` breaks it into two lines |
| `note`, `noteAt` | A small muted line under the rest: a credit, a setup disclosure |
| `cues` | `[{ "at": 6, "sub": "...", "tech": "...", "chapter": "..." }]`: swap the support line or the callout at a moment (`null` clears it), and mark a chapter. Each stays at least 3 s |
| `list`, `listAllAt` | `[{ "at": 3, "text": "What kind of thing is it?", "box": [x, y, w, h] }]`: items rise one by one under the caption (on the nearest beat), each lighting its box on the screen; at `listAllAt` all boxes light together. Measure the boxes from the page's DOM, not by eye |
| `placeholder` | `{ "device": "browser", "title": "Footage needed", "text": "what to record", "duration": 20 }`: a dashed card where footage will go, with the scene's captions running on time, so a cut can be reviewed before every recording exists. Never fake the missing screen |
| `label` | Overrides the disclosure line for this scene (`false` hides it). Placeholders hide it |
| `chapter` | A chapter mark at the scene's start (`chapters.txt`) |
| `hero` | The scene that gets the light sweep and backlight. Default: the scene at 65 % of the runtime. One per video |

The same caption on two scenes in a row (say, one claim over web footage, then over Android footage)
stays on screen across the cut instead of animating in again.

Effects: `fireflies` (count), `sfx`, `progress`, `grain`, `flash` (`flashOpacity`), `hero`, `float` (the
phone's slow bob; turn it off when reading matters more than motion), `island` (`false` gives a neutral
phone frame: the right one for web footage, which is not an iPhone app). `music.lufs` sets the mix
loudness (-14 for a standalone video; about -20 for a quiet bed under someone else's talking-head cut).

What the builder does on its own:

- **Beat sync.** It finds the music's beat (`audio.mjs`; check a new track with `node audio.mjs
  <track>`), starts the track on its first full-volume downbeat, sets the intro to whole bars so the
  phone lands on a downbeat, moves every cut onto a beat (cutting early rather than late), puts the last
  cut on a downbeat and ends the video on one. Title words light up on the eighth notes. An unclear
  beat (onset ratio under 1.5) leaves the cuts where they are and says so; `"sync": false` turns it
  off, `"start": <s>` picks where the track starts.
- **Picture.** Title readable at 0 s (frame 0 is the thumbnail); phone swings in in 3D and floats; a
  warm flash peaks on every cut and hides the jump; the phone pulses on the cut; accent rings open on
  taps; the camera push and pull use `power3.inOut`; captions rise out of a blur word by word and lift
  away before the cut; the end card's name settles from large as its letters rise; film grain at 12
  fps, a vignette, wraps balanced so no word sits alone on a line.
- **Sound.** All synthesised in `audio.mjs`: a whoosh on the phone entrance, soft alternating whooshes
  on cuts and zooms, glassy ticks on taps (quieter in montages), a riser into the end card, a sub hit
  and a shimmer on it. Levels are set against the music's loudness, so they sit the same on any track.
  The mix is gained to -14 LUFS with a look-ahead limiter (sample peaks under -2 dBFS, about -1.8 dBTP)
  and fades out over the end card.
- **Side files.** `captions.srt` (upload it with the video), `chapters.txt` (YouTube format; placeholders
  marked), `CREDITS.txt` (music credit, sound, GSAP, HyperFrames, fonts to check), `build.json` (what
  `check.mjs` verifies against).

The build prints every scene's start, length, speed, zoom and hero, the mix loudness, and warnings. Fix
every warning before rendering:

- *letters need Ns to read*: each caption needs (letters of kicker + caption + sub + callout + list +
  note) / 15 + 1.5 s on screen. Shorten the words or add `hold`.
- *"..." shows Ns*: a cue's support line or callout needs at least 3 s. Move the next cue later.
- *no room to zoom* / *too short to zoom*: pick another spot or a longer scene.
- *recording ends before its beat*: record a little more at the end of the walk.

## 7. Check, look, render

```bash
cd project
export HYPERFRAMES_NO_TELEMETRY=1
npx hyperframes check
npx hyperframes snapshot --at 0,<one time per scene>,<a zoom hold>,<the hero>,<outro + 2>
npx hyperframes render --quality delivery --output ../<name>.mp4
```

- If `npx hyperframes` fails with ETARGET, run the copy npm already cached:
  `node "$LOCALAPPDATA/npm-cache/_npx/<hash>/node_modules/hyperframes/bin/hyperframes.mjs" check`
  (find the hash with `ls $LOCALAPPDATA/npm-cache/_npx/*/node_modules/hyperframes`), with
  `HYPERFRAMES_NO_UPDATE_CHECK=1` as well.
- HyperFrames sends usage stats to PostHog unless `HYPERFRAMES_NO_TELEMETRY=1` is set (its config
  ships with `telemetryEnabled: true`). Set it for every call. Below 0.9.30, never run
  `hyperframes preview` or `init`: they start the Studio server, whose API lets a web page write
  project files (GHSA-r35f-fv69-9424, High). `check`, `snapshot` and `render` do not start it.

- `check` must say "Check passed" with 0 errors. The `nested_structure_needs_subcomposition` and
  `composition_file_too_large` warnings are expected (they are about editing in Studio, and the file is
  generated). Any other warning is a bug in the edit or the builder: fix it.
- Read the snapshot contact sheet: the title fonts are the theme's (not Times), no caption overlaps the
  phone, the zoomed phone is whole sideways and the label is not under it, every caption is fully on
  screen.
- Use `--quality looks` while iterating and `--quality delivery` for the file you hand over. Run the
  render in the background: it takes a few minutes. Render the vertical project the same way for
  Reels, Shorts and TikTok.

## 8. Verify the MP4 before saying it's done

```bash
node ~/.claude/skills/demo-reel/scripts/check.mjs project <name>.mp4
```

It checks size, frame rate and duration against the build, an audio stream, loudness (-14 LUFS +/- 1)
and true peak (at most -1 dBTP), no silence over 1.5 s, no black frames, something bright on frame 0,
and sync (the render's sound cross-correlated with `mix.wav`: within one frame). It exits 1 on any
failure and writes `<name>-sheet.png`: look at it. Then report what passed and what was not checked
(how it sounds and reads to a person, unless someone watched it with sound).

## Music and sound

| File | From | License | Credit line |
|---|---|---|---|
| `happy-beats-business-moves-vol-10/-vol-1` | [latent-spaces/brag](https://github.com/latent-spaces/brag) (MIT repo) | CC BY 4.0, Sascha Ende | Music: Sascha Ende, ende.app (CC BY 4.0) |
| `tanner-helland-daybreak.mp3` | [tannerhelland/free-music](https://github.com/tannerhelland/free-music) (~50 tracks) | CC BY 4.0 | Music: "Daybreak" by Tanner Helland (CC BY 4.0) |
| Sound effects | Synthesised by `audio.mjs` at build time | None needed | none |

A CC BY track needs its credit in the video (`music.credit` puts it on the end card) and in the
description where the video is posted. The builder stops if the track runs out before the video does:
use vol-1 (2:44) for anything over a minute. More free music: the rest of tannerhelland/free-music (CC BY
4.0), or Openverse filtered to CC0. Do not use Mixkit audio (its license bars redistribution and some of
its files have no traceable source) or anything CC BY-SA, NC or "no known restrictions". Pick music by
listening to it first: the bundled tracks have not been listened to by a person for every video.

## Limits

- Web apps only. For a native-only screen, record the phone (`mobile_start_screen_recording` in the
  mobile MCP), then write a `markers.json` by hand with the beat times.
- Voiceover: hand-built projects only (`references/custom-scenes.md`, Voice). It runs offline with
  Kokoro (about 354 MB of model files, downloaded once after the user says yes) and Whisper reads each
  line back. The edit.json builder doesn't place voice lines yet.
- `hold` is a 0.1x slow-down of the last frames: it reads as a freeze only if the screen has settled.
- The builder has been checked with `hyperframes check`, snapshots and `check.mjs` on test files; the
  first full render of a new edit still needs `check.mjs` and a look at the sheet.
