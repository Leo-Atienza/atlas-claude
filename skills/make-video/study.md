# Study videos and podcasts

The study kind of [make-video](SKILL.md): material to be learned, not marketed (an exam reviewer, notes, slides, a textbook section, a codebase). **Video:** a narrated lesson MP4, 3–8 min (cap about 12; more becomes a numbered series, one objective cluster per episode). **Audio:** a two-host study podcast MP3, 8–20 min.

**Ask first**, skipping what the request already says: **mode** (audio for review on the go, video when the material has structure worth seeing: processes, diagrams, code) · **scope** (which topics; a whole reviewer is a series) · **depth** (first exposure / exam cram / deep understanding). Codebase material: the **entry point** the learner cares about (a feature, a request path, a command).

Machinery in `scripts/`: `make.mjs` (the one command, § 5), `voice.mjs` (narration, both modes), `cues.js` (word-level cues), `lesson.mjs` (video scene builder: grid, icons, fx, validation, build), `master.mjs` (re-level any MP4 to −14 LUFS), tests (`node --test`). Provenance: `NOTICE.md`.

**Source rule.** When the learner gives you their own material (a reviewer, notes, slides), every definition, rule, example and quiz item comes from it. Web examples (scrape with `crwl` / Firecrawl) are allowed only as extra pictures that make a point land, never as new facts; name each one and its URL in `LESSON.md`.

## 1. Read the material as a teacher (both modes)

Before any script, write `LESSON.md` at the project root:

1. **Objectives** — 3–7 per episode, each one observable and starting with a verb the learner could be tested on (define, distinguish, apply, order, trace). Objectives are what the episode promises; everything on screen serves one.
2. **Prerequisites** — what the learner must already know; order objectives so nothing is used before it is taught.
3. **The aha** — the one idea that makes the topic click, and the analogy that carries it.
4. **Misconceptions** — the 2–4 wrong mental models learners usually bring ("a problem is just a big incident"). Each one gets a moment that names it and replaces it.
5. **Acceptance quiz** — 5–10 questions the episode must make answerable. Take them from the source's own quiz or practice questions when it has them (an all-in-one-reviewer page has a Quiz tab); otherwise write them from the objectives. This list is the test in § 5.

Codebase material adds a **chapter order** before the objectives: list the 5–10 core abstractions (each with a one-line analogy), map which uses which, then order them foundational-first and user-facing before internal. Each abstraction becomes one scene or one segment. For a walkthrough, plan a **verified tour**: a fixed list of stops `{file, pattern, message}`, each found by running the narrowest command (grep, the test, the CLI) and annotating the real output, following one journey from public behavior to mechanism to result. Never narrate code you have not opened.

## 2. Video mode — scene plan

Split the running time: **hook 5–10% · context 10–15% · core 60–70% · practice 10–15% · summary 5–10%**. The hook is a question or scenario the episode answers; practice is a worked example or a pause-and-predict moment with a stated reason ("pause: predict which practice handles this"); the summary replays the objectives as answers.

Each scene in `STORYBOARD.md` carries:

- **Purpose** — the objective it serves and how it links to the previous scene.
- **Beats** — 3 per scene; up to 5 in the episode's (at most 3) key scenes. A beat is one **lecture line** (≤10 words, shown on screen) paired 1:1 with one **animation step** and one **narration line**. The only motion on a lecture line is a highlight while its step plays; the step carries the movement.
- **Layout** — a lecture column on the left; the visual area on the right is a 6×6 grid, rows A–F, columns 1–6. Place every object by cell (`B2`, area `A1–C3`); labels sit within one cell of their object. Plans and critiques use cell names, so a fix is a move to a named free cell, not "nudge it left".
- **Misconception moments** — where one is named and replaced, with a contrast example.

Narration is the time budget: a scene lasts as long as its narration lines plus pauses, never the other way round.

### 2b. Show it, don't just print it (`lesson.mjs`)

Each episode is one `episode.mjs` that declares `SCENES` (`{id, title, stage, beats:[{lecture, say, tts?, pause?, fx:[…]}]}`) and calls `episode({here, course, num, subtitle, scenes, voice, speeds, css}).run(cmd)`; `node episode.mjs script` writes `script.json`, `build` writes `project/index.html`. Both commands run `checkScenes` first, so a cue word missing from its narration, a missing element id or a lecture line over 10 words fails in node instead of as a blank frame.

Fx on a cue word (`{w, nth?, d?, …}`): `show` (fade up) · `pop` (scale in, for icons, ticks, labels) · `grow` (bars from their base) · `draw` (SVG strokes with `pathLength="1"`; `arrow()` makes one) · `tw` (any tween, `{sel, from?, to, dur, ease, stagger}`: moves, fills, battery drain) · `strike` · `mark` (highlighter on `.hl` spans) · `good`/`bad` states · `lit`/`dark` (lamps) · `pulse` · `flip` (recall cards) · `hide` · `ring` (pause timer).

A text card is the fallback, not the default. Each example and each misconception gets a picture that moves on the narrated word. Patterns that worked:

| Idea to land | Picture |
| --- | --- |
| A limit gets broken (capacity, load) | bar chart + dashed limit line; the bad bar grows past it and turns red |
| Something moves from one party to another (costs to a provider, ownership) | two boxes, tokens slide across on the word |
| "Which category is this?" | lanes; scenario cards enter top centre and settle into their lane |
| A needs B ("value needs utility and warranty") | three lamps, A and B = result; reuse it in practice with one lamp red |
| One person, several roles | avatar + badges popping per role, matching role cards light up |
| Part visible, part hidden | stack with a dashed "behind the scenes" line, lower layers dim |
| Recap | flip cards, question first; open with a "try each card before it flips" beat and a 1.5 s pause |

From the all-in-one-reviewer skill: its "steps" frames become build-up animations, its "reveal" becomes the pause-and-decide ring, its quiz-ready flashcards become the recap flips.

Gotchas: put `transformOrigin` in the **from** vars of any scale on SVG (GSAP otherwise scales from the SVG's corner); tween colours from `rgba(<same colour>,0)`, not `transparent`, or the mid-tween goes grey; stacked card faces need `data-layout-allow-overlap` for `check`. A motion cued on a scene's last word gets cut by the scene change: cue it a few words earlier or give that beat a `pause` (600–700 ms). An element that moves onto a later sibling with a `good`/`bad` state hides behind its new background: give the mover a `z-index`. Long card titles collide with the `tag tr` badge in half-width cards: drop the tag there.

## 3. Narration (both modes)

**Voice of the script.** Clear, easy to follow, and sounding like a person, not a textbook: talk to "you", use contractions, short sentences with one idea each, a quick question before an answer ("Which part is that? Service provision."), a concrete example right after each term. Simple words, but the exam's exact terms and word-for-word definitions stay exact; say the plain meaning next to them, never instead of them.

Write `script.json` (format in the header of `scripts/voice.mjs`; for a video episode `node episode.mjs script` writes it) with one entry per narration line, each tagged with its `scene`. Then:

```bash
node <skill>/scripts/voice.mjs script.json --lint-only   # cheap check first
node <skill>/scripts/voice.mjs script.json [--mp3]      # podcast; a video episode gets this from make.mjs
```

It voices each line with Kokoro (`npx hyperframes tts`: free, local; needs the `kokoro-onnx` and `soundfile` Python packages — if you keep them in a virtual environment, point `HYPERFRAMES_PYTHON` at its python; word timing needs a local transcription model, here `npx hyperframes models install parakeet`), aligns word timings with the script text winning over what Whisper heard, stitches one track with real decoded durations and per-line `pause_after_ms`, masters the track to −14 LUFS, and writes `timing.json`, `words.json`, `pace.json` and `study-data.js`. Edited lines re-render; the rest are reused.

In a hand-written composition (`lesson.mjs` episodes inline this), animate on spoken words instead of guessed seconds:

```html
<script src="voice/study-data.js"></script><script src="cues.js"></script>
<script>
  const tl = gsap.timeline({ paused: true });
  const { cue, captions } = StudyCues(tl);
  tl.from('#incident-card', { autoAlpha: 0, y: 20, duration: 0.4 }, cue(2, 'interruption'));
  captions(document.querySelector('#captions'));
  window.__timelines['main'] = tl;
</script>
```

Copy `cues.js` into the project (compositions load local files only). `unheard_words` in the run summary lists words Whisper did not hear; check the cue on those before trusting it.

## 4. Audio mode — study podcast

Two hosts: a **teacher** who knows the material and a **curious student** who is meeting it, asks the questions a learner would, restates in their own words, and gets corrected when a misconception surfaces. Map them in `hosts` to two Kokoro voices with a small speed difference (for example `am_michael` 0.9 and `af_heart` 0.95) so they are easy to tell apart, then check `pace.json`.

Write the script in three passes, never one:

1. **Outline** — split `LESSON.md` into 3–12 segments, each sized short / medium / long (about 3 / 6 / 10 exchanges), each tied to objectives.
2. **Segments** — write one segment at a time, passing the transcript so far and whether it is the final segment. The first segment greets and frames the episode without teaching yet; middle segments continue without recapping or re-greeting and let the other host speak first; the final segment summarizes the objectives as answers and signs off. No seam phrases ("after the break", "welcome back").
3. **Rewrite for the voice** — shorten every line to at most 100 characters (split long ones into an exchange), keep fillers ("hmm", "right, so") and short interruptions to the student only, remove anything Kokoro would read aloud wrongly (stage directions like `[laughs]`, markdown, symbols, unexpanded abbreviations), and set `pause_after_ms` where a beat of silence helps (after a question the listener should try to answer: 1200–2000).

Never show the model a fill-in skeleton (`"speaker": "..."`): a copied placeholder voices as the word "dot dot dot". `voice.mjs --lint-only` rejects placeholders, unknown speakers, stage directions and markdown, and warns on long lines, monologues (3+ lines in a row) and seam phrases. Then build with `--mp3`.

## 5. Make, then verify

One command takes a video episode from `episode.mjs` to a delivered file, stopping at the first stage that fails:

```bash
node ~/.claude/skills/make-video/scripts/make.mjs <episodeDir> --deliver "Course-Episode1-Name.mp4"
```

script → voice (fails on any scene outside 120–170 wpm) → build → `npm run check` → `npm run render` → master (−14 LUFS, picture copied, `renders/project_<date>-mastered.mp4` beside its render) → `raea check` (fails on P0/P1) → copy to Downloads (an older copy moves to `C:/tmp/trash`). `--from STAGE` resumes after a fix; `--deliver-anyway` ships past a raea finding you judged false, and the run summary says why.

Then, on the render:

- **Pace** — every scene in `pace.json` is `ok` (120–170 wpm; target 145–155). Kokoro's rate varies by voice and sentence shape (measured 2026-11-09: `am_michael`/`af_heart` at speed 1.0 ran 178–206 wpm on short lines; `af_heart` at 0.85 ran 116–180), so tune `speed` per voice first (start around 0.9), then cut words in a scene still FAST, or add a beat to one still SLOW only if the content needs it.
- **Beat sync** (video) — at each cue, check frames at −0.2 s, 0, +0.1 s and +0.3 s: the beat's element arrives within 0.1 s late / 0.2 s early of its word (medium if not). A narration sentence with no visual change is a high issue.
- **On-screen time** (video) — small text stays readable for at least 2.5 s; an element settles for at least 1 s before it exits; no shot holds completely still for more than 3 s.
- **raea check** (video) — make.mjs runs it; read what it finds. Safe-area and cue findings assume social apps: advice only for 16:9 study. A `sound … stops dead` P1 mid-line is a word ending, not a click (check the 5 ms envelope); one at a clip boundary is real. A frozen hold that survives `lesson.mjs`'s 3% stage push-in is a beat with one early cue and a long tail, or a scene whose stage is empty when it opens: add a second cue (a `mark` on the definition, a `show` on its last clause), or show the first card on the scene's first words.
- **Layout** — `npx hyperframes check` passes; critique in cell vocabulary (`{problem, cell, line, object}`, at most 3 issues per pass, fixes that do not collide).
- **Teaching test (acceptance)** — answer the acceptance quiz from § 1 twice: once from the episode's narration script alone, once from the source. Every question answerable from the source must be answerable from the episode; a miss names the objective the episode failed to teach, and that scene is rewritten before render. Report the score (for example 9/10) in the run summary.
