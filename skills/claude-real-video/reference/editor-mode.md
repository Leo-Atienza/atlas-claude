# Editor mode: read a video the way an editor does

ATLAS addition to SK-144 (2026-10-27). The ideas come from `taoufik123-collab/claude-watch` (MIT, `7711231e`): the hook microscope, the pacing numbers and the structured report. They run here on crv, so transcription stays local and free, with no API key and no audio upload.

Use it when the user asks about a video's hook, pacing, editing style or retention, or wants to study a creator, an ad or a launch video. For "what does this video say", the plain crv run is enough.

## Steps

All output goes under `C:/tmp/claude-scratchpad/crv-out/<slug>/`.

1. **Main pass.** Pass the user's reason as `--why`, because it sets the lens for the whole report.
   ```bash
   CUDA_VISIBLE_DEVICES=-1 crv "<url-or-file>" -o C:/tmp/claude-scratchpad/crv-out/<slug> --why "<the user's question>" --grid
   ```
2. **Pacing numbers.**
   ```bash
   node ~/.claude/skills/claude-real-video/scripts/pacing.mjs C:/tmp/claude-scratchpad/crv-out/<slug>
   ```
   This gives cuts per minute, mean and median shot length, the three longest shots, and the hook window: cuts, first cut, and words per minute in the first 10 s against the whole video. `--threshold 0.3` is ffmpeg's scene score. Lower it (0.2) for soft cuts and raise it (0.4) when camera motion counts as cuts. `--hook 5` suits Shorts and TikTok.
3. **Hook microscope.** Run this only for videos of 30 s or more. It gives about 2 frames per second over the opening:
   ```bash
   crv "C:/tmp/claude-scratchpad/crv-out/<slug>/source.mp4" -o C:/tmp/claude-scratchpad/crv-out/<slug>/hook --from 0 --to 10 --fps-floor 0.5 --dedup-threshold 2 --frame-width 960 --no-transcribe
   ```
   Pair each hook frame with the `transcript.json` lines that start in the same second.
4. **Look and read.** Read the grids from step 1, every hook frame from step 3, and the transcript.
5. **Answer the user first** in chat, citing timestamps.
6. **Write `report.md`** into the crv folder, using the template below. Fill every section, and write "none" for a section that has nothing.
7. **Offer to keep it, once:** "Save this to the vault?" On yes, run `/wiki-ingest C:/tmp/claude-scratchpad/crv-out/<slug>/report.md`, the vault's only ingest door. Never write into the vault directly, and never delete anything from it.

## Report template

```markdown
---
source: <url or path>
title: <title>
duration: <m:ss>
watched: <YYYY-MM-DD>
intent: <the user's question>
---

# <title>

## TL;DR
3 to 5 bullets, answered through the intent.

## Key moments
- [m:ss] what happens: what is shown, what is said

## Hook (0 to 10 s)
Frame by frame: the visual change, the words said, and when the first cut lands. Name the pattern: question, contrarian claim, in medias res, demo first, result first, pattern interrupt, or none.

## Editorial profile
Cuts per minute, median shot length and speech rate (from pacing.mjs), then one line on the style these imply.

## Quotable lines
3 to 5 lines that stand alone, each with its timestamp.

## Entities
[[kebab-case-slug]] for each person, company, tool or place mentioned.

## Concepts
Each framework, model or named technique, with its gist in one line.
```

## Reading the numbers

- Cut-rate bands depend on genre. Talking-head explainers and ads differ by 5 to 10 times, so compare against a reference video in the same genre rather than an absolute scale.
- One shot with 0 cuts can be correct: it is a single continuous take. Before you call the video static, look at the frames, because camera moves do not count as cuts.
- When the hook's speech rate is well above the whole video's rate, the opening is front-loaded. That is a deliberate retention tactic.
