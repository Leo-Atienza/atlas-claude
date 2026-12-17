# NOTICE — claude-real-video (SK-144)

Vendored into the ATLAS skill system via `skill-vet` (SK-140) on 2026-07-20.

| | |
|---|---|
| **Source** | `github:HUANGCHIHHUNGLeo/claude-real-video` |
| **Pinned SHA** | `3fc1872dba1ba85ee534a3faa812231cef501e97` |
| **License** | MIT (real `LICENSE` file, © 2026 LeoAido) — passes the hard gate |
| **Upstream author** | LeoAido / HUANGCHIHHUNGLeo |

## Vendored files

| File | Origin | Adaptation |
|---|---|---|
| `SKILL.md` | `skills/claude-real-video-for-agents/SKILL.md` | frontmatter only: renamed `claude-real-video`, added `license` + `metadata.vendored_from` + `sk_id`, prepended one ATLAS routing note. Body verbatim. |
| `LICENSE` | repo-root `LICENSE` | verbatim |

## Excluded (deliberately not vendored)

- `src/`, `pyproject.toml` — the `crv` runtime is installed via **pip** (`claude-real-video[fast]`), not vendored. Version 0.7.15 at pin.
- `install-skill.sh` — the upstream multi-platform installer. **Inspected, not run** (skill-vet rule); it is benign bash (`set -euo pipefail`, `cp -r` copies, an interactive `rm -rf` on overwrite that our `cctools-safety-hooks` would block anyway) but unnecessary once vendored manually.
- `skills/claude-real-video/` (the human-facing skill variant), `marketing/`, `benchmark/`, `.github/`, tests.

## Runtime (installed, not vendored)

- `python -m pip install "claude-real-video[fast]"` → `crv` 0.7.15 + **faster-whisper** (CTranslate2, no torch) — chosen over `[whisper]`/openai-whisper for machines without a big GPU. `crv` auto-prefers faster-whisper (`core.py:_have_faster_whisper`, `device="auto"`).
- Requires **ffmpeg/ffprobe** on PATH (ffmpeg 8.1.2 present).
- On Windows the console script lands in your user Python `Scripts` folder; add it to PATH, or use `python -m claude_real_video`.

## Safety verification

- Danger-pattern scan (`curl|bash`, `eval`, `exec`, network `fetch/require` of URLs, telemetry env): **clean** in the vendored SKILL.md and the pip package's transcription path.
- CLI prints a soft upsell line (`crv-pro → https://leoaido.com/crv-pro/`) but makes **no network call** in the free path; video processing is fully local.
- The generated `MANIFEST.txt` wraps transcripts in an explicit untrusted-content security boundary (prompt-injection defense) — a plus, not a risk.
- End-to-end verified 2026-07-20: (1) frames — synthetic 6s clip → 4 deduped keyframes + contact sheet (`--no-transcribe`); (2) transcription — SAPI-TTS speech clip → transcript matched the known sentence exactly.
- **Transcription device note (verified):** crv calls `WhisperModel(device="auto", compute_type="auto")`. On a machine with an NVIDIA GPU but no CUDA runtime, `auto` picks the GPU and fails to load (`cublas64_12.dll not found` — CUDA runtime DLLs not installed). Fix baked into SKILL.md: prefix transcription runs with `CUDA_VISIBLE_DEVICES=-1` to force CPU int8 (fast for base/small). Optional GPU path: `pip install nvidia-cublas-cu12 nvidia-cudnn-cu12`. Not set globally (would disable CUDA for other apps).

## ATLAS additions (2026-10-27)

Not from upstream. Written in ATLAS after vetting `taoufik123-collab/claude-watch` @ `7711231e4c47e5d4e06bcf5326c4abf5b70ab4a9` (MIT, LICENSE file verified). That repo was held, not vendored, because crv already covers it with local transcription and no key. Its three useful ideas were rebuilt here, and no code was copied:

| File | What it is |
|---|---|
| `scripts/pacing.mjs` | ffmpeg scene scan on crv's `source.*`: cuts per minute, shot lengths, hook-window cuts and speech rate from crv's `transcript.json`. Node, no deps |
| `scripts/pacing.test.mjs` | 6 tests, one an ffmpeg end to end on a three-shot synthetic clip with known cuts |
| `reference/editor-mode.md` | Editor-mode steps: crv pass, pacing, hook microscope (crv `--from 0 --to 10 --fps-floor 0.5`), the report template, and ingest through `/wiki-ingest` only |

`SKILL.md` changed in its frontmatter description (editor-mode trigger) and in its ATLAS routing note only. The body is still verbatim.

- 2026-11-13 (ATLAS v10.44): the Installation section of SKILL.md (prerequisites per OS, pip install, copy-into-other-agents steps, about 60 lines) was replaced by a pointer. crv is installed here and the install-skill.sh it named was never vendored.
