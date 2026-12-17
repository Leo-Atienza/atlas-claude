# Safe tools for demo videos

Checked 2026-12-03 (licences, OSV and GitHub advisories, latest releases, and the code where noted). These facts go stale: before installing or upgrading anything, re-check its licence, advisories and latest release, and ask the user before any download.

## In use

| Tool | Licence | Rules |
|---|---|---|
| HyperFrames CLI | Apache-2.0 | GHSA-r35f-fv69-9424 (High): a web page can write files through the Studio server; fixed in 0.9.30. Below 0.9.30 run only `check`, `lint`, `snapshot` and `render` (only `preview` and `init` start Studio). Set `HYPERFRAMES_NO_TELEMETRY=1` and `HYPERFRAMES_NO_UPDATE_CHECK=1` on every command. If `npx hyperframes` fails with ETARGET, run the cached bin: `node "$LOCALAPPDATA/npm-cache/_npx/<hash>/node_modules/hyperframes/bin/hyperframes.mjs"` |
| playwright-core | Apache-2.0 | 1.55.1 or later (older installers skipped TLS checks) |
| GSAP 3.14.2 (bundled) | GSAP standard no-charge licence | Its licence names websites, apps and digital interfaces, not video: an open question, not a known problem |
| FFmpeg, ffprobe | system install | none |
| Music in `assets/music/` | CC BY 4.0 | credit in the video and where it's posted (SKILL.md, Music and sound) |
| faster-whisper (read-back check) | MIT | load models from the local Hugging Face cache with `local_files_only=True` and `HF_HUB_OFFLINE=1` |

## Voice: Kokoro, run offline

| Part | Version | Licence | Checked |
|---|---|---|---|
| kokoro-onnx | 0.6.1 | MIT | Installed code read: no network calls, no pickle (`np.load` with the default `allow_pickle=False`), no eval or subprocess; ctypes loads espeak-ng |
| Kokoro-82M weights | v1.0 | Apache-2.0 | ONNX, so no pickle. Trained partly on output from closed voices |
| espeakng-loader | 0.2.4 | MIT wrapper around the GPL espeak-ng DLL (9 MB) | loads its bundled DLL with ctypes |
| phonemizer | 3.6.0 | GPL-3.0+ | only the espeak backend runs; the festival backend (subprocess) is never called |
| joblib (phonemizer dependency) | 1.2.0 or later | BSD-3-Clause | PYSEC-2022-288 fixed in 1.2.0 |

The GPL parts are tools run at build time. The video carries only their audio output, so nothing GPL ships.

Model files, from the `model-files-v1.1` release of github.com/thewh1teagle/kokoro-onnx. Check size and SHA-256 after every download:

| File | Bytes | SHA-256 |
|---|---|---|
| `kokoro-v1.0.onnx` | 325,505,369 | `beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a` |
| `voices-v1.0.bin` | 28,214,398 | `bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d` |

The `model-files-v1.0` release's onnx is a different file (325,532,387 bytes, no published digest): don't mix the two.

Install into a venv, wheels only, pinned:

```bash
python -m venv --system-site-packages C:/tmp/claude-scratchpad/tts-venv
C:/tmp/claude-scratchpad/tts-venv/Scripts/python -E -P -m pip install --only-binary=:all: kokoro-onnx==0.6.1 espeakng-loader==0.2.4 phonemizer==3.6.0 "joblib>=1.2.0"
```

Put the model files in their own new, empty folder. `-I` hides the user site-packages, so a venv that reuses an installed numpy and onnxruntime from there runs with `-E -P` instead (same protection against modules planted beside the script or in the working folder). Installing numpy and onnxruntime into the venv as well lets `-I` work, for about 27 MB more.

## Passed a check, not used yet

| Item | Licence | Note |
|---|---|---|
| GSAP SplitText, DrawSVG, MorphSVG | GSAP standard | same package as the core |
| D3 scale, shape, interpolate, format, array | ISC | draw once, animate with GSAP |
| Rough.js | MIT | needs a fixed non-zero `seed`, or the wobble differs between render workers |
| Newsreader, Source Serif 4, IBM Plex, JetBrains Mono, Fraunces | OFL-1.1 | self-host the files |
| Lucide (ISC), Tabler (MIT), Phosphor (MIT) icons | as listed | copy single SVGs |
| whisper.cpp | MIT | word timings for captions; its Windows zip is built by CI and wasn't checked against the source |
| Kenney audio | CC0 | UI ticks |
| lottie-web light build, local JSON | MIT | the full build runs `eval`; avoid the LottieFiles player (OSV MAL-2024-10301) |
| three.js | MIT | only for one 3D shot |
| Manim CE | MIT | set `notify_outdated_version = False` |

## Avoid

- d3-transition: runs its own clock, so seeked renders drift.
- roughViz: never sets a seed.
- Rive: loads its WASM from unpkg by default.
- Theatre.js: inactive since 2024; AGPL studio.
- XTTS-v2 and F5-TTS: non-commercial licences. Most Piper voices: research-only or non-commercial (libritts_r is CC BY 4.0). Chatterbox: pins torch 2.6.0 (GHSA-63cw-57p8-fm3p) and about 3 GB of weights.
- Mixkit audio: its licence bars redistribution.
- New, unvetted clones (Screenize, aidemo, supercut, reelbird and the like).
- Reference only, never install: Cap (AGPL), asciinema and agg (GPL), Screenity (GPL), Remotion (paid for companies over 3 staff; in-browser renders send telemetry), Kap, terminalizer, Motion Canvas, Revideo.

## Use with care

- Freesound and OpenGameArt: per-file licences; use the CC0 filter only.
- Free Music Archive: CC BY tracks only, with credit; BY-SA would put the video under BY-SA.
- Pixabay: no credit needed, but stop using a file if anyone claims it.
- CC BY music synced to video counts as an adaptation: the credit is still needed.
- Pin versions at least a week old.
