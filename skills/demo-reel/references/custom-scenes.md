# Custom scenes: an explainer ad built by hand

Use this path when the story needs objects the edit.json builder doesn't draw (coins, timers, charts, a cost that counts up) or a look of its own. The builder path in SKILL.md is for app walks with captions; both end with the same checks.

## Files

One HyperFrames project folder, plus build scripts beside it (never inside it, so the render never serves them):

| File | Holds |
|---|---|
| `DESIGN.md` (beside) | the look and the story, beat by beat; the user approves it before any code (`craft-rules.md`) |
| `make-data.mjs` (beside) | computes every number from the project's own data and writes `project/data.js`; nothing on screen is typed by hand |
| `project/index.html` | the stage: every object, hidden at first. `#root` carries `data-composition-id`, `data-duration`, `data-width`, `data-height`, `data-fps`. Footage clips are `<video>` with `data-start`, `data-duration`, `data-media-start`, `data-playback-rate`, `data-track-index`; the mix is one `<audio>` |
| `project/timing.js` | `window.T`: every key time. The one source for picture, sound, captions and voice |
| `project/copy.js` | `window.COPY`: every on-screen word. Headlines mark the highlight as `[words]`; a headline's optional `say` overrides how the voice reads it |
| `project/objects.js` | builders for repeated objects, and the seeded random (`mulberry32`) |
| `project/scenes.js` | one paused GSAP timeline, registered as `window.__timelines["main"] = tl` |
| `finish.mjs` (beside) | loads timing.js and copy.js in a `vm` context (`ctx.window = ctx`), then writes `assets/mix.wav` (through `scripts/audio.mjs`: music, synthesised cues, voice), `build.json`, `captions.srt`, `CREDITS.txt` and `voice/lines.json` |
| `make-voice.py`, `check-voice.py` (beside) | the voiceover and its read-back check (below) |

## Steps

1. Write DESIGN.md and get a yes.
2. `node make-data.mjs`.
3. Build the stage, objects and scenes. Run `hyperframes check` and snapshots after each scene, not at the end.
4. `node finish.mjs` (mix, build.json, captions, credits).
5. Voice, if wanted (below), then `node finish.mjs` again.
6. `check`, snapshots, `render`, then `scripts/check.mjs project <file>.mp4` (SKILL.md: "Check, look, render" and "Verify the MP4").

## Seek rules

HyperFrames renders in parallel Chrome workers, and each one seeks the timeline. A frame must depend only on its time:

- Set start states with `gsap.set` at build time; change things only with tweens on the timeline.
- One writer per property. Shared state (a countdown, a ring) lives in a proxy object, and the proxy's `onUpdate` draws from it.
- Never overlap yoyo tweens on one property: they drift between workers. Pulses use absolute keyframes.
- Random scatter uses the seeded `rng(seed)`, never `Math.random`.
- Camera zooms pivot on a point: `{ x: px * (1 - s), y: py * (1 - s), scale: s }` with the camera's transform-origin `0 0`. Panning to a centre drifts.
- An exit takes everything the entrance brought. Headline words that rise out of their masks while the highlight bars stay leave blank coloured blocks; shrink the bars with the words.
- Never edit project files while a render runs: workers load the page separately and can mix old and new frames.

## Footage in a window

- Play footage in a window: `clip-path: inset(... round 16px)` on the footage layer plus a separate bordered frame element, above the progress strip. Fade bands over the edges cut text mid-line; don't use them.
- Cap a zoom at the scale where the page's labels still fit the window (1.846 in one ad), and aim it with the pivot formula.
- Into footage, use a match cut: fade the world out first, then fade the footage in.
- Clips that continue one recording: the next clip's `data-media-start` is the last one's media start plus its duration times its playback rate, so the page doesn't jump.

## Layout

- Type floor 28 px. Muted ink on light paper needs alpha 0.68 or more (0.6 fails contrast on #f8f2e7).
- Counters use the sans font with `font-variant-numeric: tabular-nums`; a mono font puts a full cell around commas.
- Measure label widths from a snapshot before spacing a row of labels (a 28 px mono price is about 17.75 px a character).
- Slider end labels sit beside the track ends, so the thumb never covers them. Markers that fall onto a line start below any label row they would cross. A stack's name appears with its first coin.
- After moving anything, read the check's `text_occluded` info lines and snapshot every scene that uses that space: a move that fixes one crowding can cover something else.
- Check opt-outs: `data-layout-ignore` (also hides the element's motion from the dead-stretch check, so put it on labels, not containers), `data-layout-allow-overlap`, `data-layout-allow-occlusion`, `data-hold`. Lints to expect: `template_literal_selector`, `negative_z_index`.

## Voice

1. Install Kokoro as in `safe-tools.md` (ask before downloading the model files).
2. `node finish.mjs` writes `voice/lines.json`: each headline part a beat after it appears, and the end card's title and line.
3. `<venv>/Scripts/python -E -P make-voice.py <kokoro-v1.0.onnx> <voices-v1.0.bin> [voice=af_heart] [speed=1.0]` writes `voice/<id>.wav` and `voice/made-with.json`.
4. `HF_HUB_OFFLINE=1 python -E -P check-voice.py [small.en]` reads each clip back with Whisper and prints `ok` or `DIFF`. Read every DIFF: numbers and letters ("5" and "five", "AI" and "A.I.") differ in spelling only. Fix a misread word with the headline's `say`.
5. `node finish.mjs` again. `audio.mjs` trims each clip to its speech, sets it against the music's loudness, dips only the music about 10 dB under it, and warns when a clip runs into the next one.
6. Credit the voice on the end card ("AI voice: Kokoro") and in CREDITS.txt.

## Checking the render

- `check.mjs` works on a hand-built project when `build.json` has `width`, `height`, `fps`, `total`, `lufsTarget`, `impactAt`, `outroStart` and `scenes`, and `assets/mix.wav` exists.
- 1 fps contact sheets: `ffmpeg -i v.mp4 -vf "fps=1,scale=480:-2,tile=4x3" sheet%02d.png`. Tile k sits near k + 0.5 s; with `-ss S` before `-i`, near S + 0.5 + k.
- Frame jumps: signalstats YDIF per frame. Spikes on a downscaled copy can be encoder noise, so confirm each with a boosted grey difference of the two frames before calling it flicker.
- Grab the frame just before and after every headline change and clip switch: exits and cuts are where leftovers show.
- The Browser pane can't run JS on a local-file tab; measure layout with HyperFrames snapshots.
