---
name: make-video
description: Make a video start to finish, or fix a finished one. Plan, narrate, build and render with HyperFrames, master the sound to -14 LUFS, and check the export with raea before it ships. Use for a study or lesson video or study podcast from a reviewer, notes or a codebase; a narrated explainer; a pitch or promo; a story piece; or a video that is too quiet, sits frozen, or has cues off its words. Demos recorded from a real running app go to /demo-reel.
---

# make-video

ATLAS's video layer. HyperFrames draws and renders; this skill decides what to make, holds every video to one floor, and finishes it: master, check, critique, deliver. It is not the all-in-one-reviewer (that builds study HTML pages; a reviewer page is a good *source* for a study video).

## 1. Pick the kind

| Kind | It works when | Build with |
|---|---|---|
| **study** — lesson video or study podcast | the learner can answer the source's quiz from the episode alone | [study.md](study.md): `lesson.mjs` + `make.mjs`, one command to a delivered MP4 |
| **explain** — how something works, for viewers who aren't studying it | the viewer could repeat the one loop it shows | `hyperframes` skill → `/faceless-explainer` or `/general-video` |
| **pitch** — promo, ad, launch | a stranger stops, believes one thing, knows the one action | `hyperframes` → `/product-launch-video`; real app footage → `/demo-reel` |
| **edit** — clean up a raw recording (screen capture, demo, talk) | the viewer cannot tell it was edited: no retakes, cue words, pauses or flashes | [edit.md](edit.md): ffmpeg cut list from the transcript, `scripts/edit/` |
| **story** — film, trailer, music video | the viewer feels one named feeling and wants more | `hyperframes` → `/general-video`, or `/music-to-video` when a song leads |

For every kind except study, read the `hyperframes` skill before writing composition HTML: it owns the authoring contract. Study episodes get their HTML from `lesson.mjs`. An edit uses no HyperFrames: read edit.md, which replaces § 2; the floor and § 4 still apply (its own master replaces `master.mjs`).

## 2. Plan before anything renders

Name who it's for and the one sentence they should believe or be able to do afterwards. Then a storyboard, one row per scene: on screen · narration · what the scene lands. Show it to the user before rendering unless they said to go ahead. Study adds `LESSON.md` first (objectives, misconceptions, acceptance quiz: study.md § 1).

Kind rules:
- **explain** — one real project through one loop, each scene one step (25–45 words); say only what is on screen as it is said; end on the finished result, not a logo.
- **pitch** — a reason to keep watching inside two seconds; one belief; one proof only this product has, shown at the moment it is claimed; one action at the end, on screen long enough to act on; it must still argue its case muted.
- **story** — name the feeling in a word or two first; one world (colour, light, camera, type); every shot on a subject; cameras still moving through the cuts; cut to the song's beat map, never a fixed tempo; pick the poster frame and build toward it.

## 3. The floor

Every video, checked on the render, not the code:

- **Cues land on their words**, timed from word timings (`words.json`), never by eye.
- **Every name the voice says is on screen** as it is said.
- **Nothing holds still for 3 s** unless the stillness is the point.
- **Reading time:** about 0.3 s a word, at least 1 s for anything read; study text stays 2.5 s.
- **Text fits** its card and the frame, at 3:1 contrast or better.
- **No more than 3 flashes a second.**
- **The mix:** −14 LUFS integrated (±1), true peak at or under −1 dBTP, the voice clear over everything.
- **Facts come from the source or the brief**; names are spelled as the source spells them.
- **Each version renders beside the last**, never over it.
- **You looked:** stills at the moments that matter, and the whole export.

One move on every beat, template captions (white bold with one yellow word, a zoom on every sentence), stacked effects and wide empty frames all make the work weaker: give each beat the move its idea needs.

## 4. Finish

1. **Master.** A HyperFrames render does not keep the narration's level (−11.6 to −18.2 LUFS measured from a −14.4 file). `node ~/.claude/skills/make-video/scripts/master.mjs <render.mp4> <out.mp4>` re-levels to −14 LUFS and copies the picture. Study: `make.mjs` does this.
2. **Check.** `~/.raea/bin/raea.exe check <out.mp4> --shape 16:9` (or `9:16 --platform tiktok|reels|shorts`) must end "nothing to fix", or each P0/P1 is fixed or written down as a false positive with its reason. On social shapes the safe-area findings are real; on 16:9 desktop they are advice. It finds loudness, frozen holds, flashing, sudden sound cuts; with `--words` it also times cues.
3. **Critique** as a first-time viewer, each answer ranked:
   - *open* (pitch, story, explain): do the first two seconds raise something the rest answers?
   - *point*: after one watch, could the viewer say the point in one plain sentence?
   - *shown*: when the voice claims something, is it on screen, working?
   - *loop* (explain, study): does each step need only the steps before it?
   - *land*: does it end on a payoff, a next action, or the objectives as answers?
   - *pace*: does each shot last as long as what it holds, and no longer?
   - *read*: is every word that matters large, sharp and on long enough?
   - *sound*: is the voice clear, with effects marking moments rather than filling space?

   **P0** the piece fails (floor defect, wrong fact, the point doesn't land) · **P1** the viewer would stop watching or believing here · **P2** it costs attention · **P3** finishing touches. Done means no P0 or P1 left.
4. **Deliver** to `~/Downloads/`, moving any older copy to `C:/tmp/trash` first. Report the length, what passed, and what nobody verified (for example: not watched end to end with sound).

## raea

Installed at `~/.raea` (0.1.1-rc1, release SHA256 checked; not on PATH, its own skill not copied in). Its checker works on any MP4. Its renderer (React/TSX on the GPU, about 140 fps) is not used here; HyperFrames stays the engine. For deeper craft on one topic, `raea.exe guide motion|timing|words|sound|layout` prints its guide (license FSL-1.1-ALv2: read it for ideas, write our own words).
