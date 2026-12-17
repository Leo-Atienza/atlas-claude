# NOTICE — make-video skill (ATLAS)

Built 2026-11-09 (v10.37.0) from the study-video / study-podcast harvest sweep, at the user's request ("Implement all").
First a HyperFrames route (`references/routes/study-explainer`); moved to its own skill 2026-11-10 (v10.37.4) when
The user asked for one video-making skill with study videos as one kind. Code below lives in `scripts/`.

All sources were read in quarantine (`C:/tmp/claude-scratchpad/study-{video,podcast,learn}-vendor-quarantine/`);
nothing was installed or run from them. Each passed `scripts/untrusted-check.js` (no high findings in any skill or
prompt text; the only highs were scripts reading their own API keys from env).

## Code adapted (permissive license, LICENSE file verified)

| Here | Source @ pin | License | What changed |
|---|---|---|---|
| `voice.mjs` `alignWords` | DixitRam/codebase-explainer-video `skills/codebase-explainer-video/scripts/words.mjs` @40b50c25 | MIT (© 2026 Dixit Ram) | Pure function, returns unheard words, guards an empty split remainder; per-line transcription via the local CLI instead of a temp copy; Windows-safe paths (`fileURLToPath`) |
| `cues.js` | same repo, `styles/cues.js` @40b50c25 | MIT | Takes the composition's own timeline (HyperFrames registers it in `window.__timelines`) instead of owning one; reads `STUDY_WORDS` / `STUDY_TIMING`; clearer errors; no Playwright `seek`/`done` hooks |
| `voice.mjs` `buildConcat` | lfnovo/podcast-creator `src/podcast_creator/core.py` `_build_concat_filter` @592e6358 | MIT | Ported to Node; per-line gap lengths instead of one fixed gap |

## Ideas re-expressed (no code or prompt text copied)

| Idea | Source @ pin | License |
|---|---|---|
| Pace check per scene (words per minute, FAST/SLOW) | digitalsamba/claude-code-video-toolkit `templates/concept-explainer-short/gen_vo.py` @f3d83c66 | MIT |
| Lecture line ≤10 words paired 1:1 with an animation step; 3 beats per section, 5 in up to 3 key sections; 6×6 cell grid with a lecture column; critic issues by cell | showlab/Code2Video `prompts/stage2.py`, `stage3.py`, `stage4.py` @1142d8e1 | MIT |
| Teaching test: quiz answerable before vs after the lesson | showlab/Code2Video TeachQuiz (`prompts/stage5_unlearning.py`, `src/eval_TQ.py`) | MIT |
| Scene purpose (objective + link to the previous scene); hook / context / core / practice / summary time split; pauses with a stated teaching reason | TIGER-AI-Lab/TheoremExplainAgent `task_generator/prompts_raw/` @e9ece5db | MIT |
| Objectives, prerequisites, the "aha", misconceptions before any scene | adithya-s-k/manim_skill `skills/manim-composer` @cef04501 | MIT |
| Beat-sync and on-screen-time checks (late/early arrival, sentence with no visual change, text hold, still-shot limit) | Vincentwei1021/anything2explainer `reference/agent-qc-rules.md`, `reference/lessons.md` @735c79c8 | **PolyForm Noncommercial 1.0.0 — idea only, no text or code taken** |
| Verified code tour (stops of file + pattern + message, narrowest command first) | kitlangton/skills `code-walkthrough` @0cace2ae | MIT |
| Abstraction → relationship → chapter order for codebases | The-Pocket/PocketFlow-Tutorial-Codebase-Knowledge `nodes.py` @05b24cbb | MIT |
| Two-pass outline → per-segment podcast writing with transcript-so-far and a final-segment flag; speaker profiles; no fill-in skeletons | lfnovo/open-notebook `prompts/podcast/` + `docs/7-DEVELOPMENT/podcasts.md` @a6b572eb | MIT |
| Host roles, intro / middle / final chunk instructions, transcript validation before TTS | souzatharsis/podcastfy `conversation_config.yaml`, `content_generator.py`, `text_to_speech.py` @053b54a0 | Apache-2.0 |
| Short lines (≤100 chars), different host speeds | gabrielchua/open-notebooklm `prompts.py`, `utils.py` @704569b9 | Apache-2.0 |
| A separate rewrite pass for the voice engine; teacher / curious-learner roles | meta-llama/llama-cookbook NotebookLlama `Step-2`, `Step-3` notebooks @2f22a9eb | MIT |

## Local setup this route needs (done 2026-11-09)

- Kokoro: `kokoro-onnx` + `soundfile` in an isolated venv `~/.venvs/kokoro` (Python 3.12, via `uv`);
  point `HYPERFRAMES_PYTHON` at its `Scripts/python.exe`.
- Word timing: `npx hyperframes models install parakeet` (on-device Parakeet TDT 0.6B v3; whisper.cpp is not on PATH).

## Tests

`node --test` in `scripts/` (offline: alignment, layout, pace, concat graph, lint, transcribe output parsing).
Live check 2026-11-09: a 3-line podcast (two hosts) and a 3-line video script built end to end on Windows 11
(narration.wav/.mp3, words.json with an acronym kept from the script where Parakeet misheard it).

## lesson.mjs (2026-11-09)

Code is ours. Ideas only: the logic-gate picture of value (utility AND warranty) from abhinavpmp.com, "Understanding ITIL
Value through Utility and Warranty"; steps / reveal / flashcard patterns from the all-in-one-reviewer skill; the hotel-robe
goods-vs-access example from itsmprofessor.net, "What Is A Service Offering?". Icons are drawn
for this file (24-unit line icons), not copied from an icon set.

## raea (2026-11-10)

shinyobjectz/raea @ v0.1.1-rc1, license FSL-1.1-ALv2. **Ideas only, re-expressed; no text or code copied.** From its
`craft/floor.md`, `craft/rubric.md` and `craft/modes/{explain,pitch,story}.md`: a verify list checked on the render
(reading time per word, nothing still for 3 s, -14 LUFS, cues from word times), the per-mode questions with P0-P3
ranking, and the explain / pitch / story mode rules in SKILL.md. Its `raea check` binary is run as an external tool
(installed at `~/.raea`, release SHA256 checked), not vendored.
