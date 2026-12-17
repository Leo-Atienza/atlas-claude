# NOTICE: mascot (SK-156)

A router skill over four lanes. Three are vendored skills; `svg-engine` is ATLAS's own,
built on the MIT engine of a web app that isn't a skill. Vendored 2026-10-21 at the user's
request (*"add this skill into the app and web dev systems"*; *"for the not a skill ones,
just copy and take it as reference and build our own as a skill"*).

## Sources

| Lane | Source | Pinned SHA | License |
|---|---|---|---|
| `page-mascot/` | https://github.com/nilbuild/page-mascot | `76a44ed9180063bf4852b9dd724b656f4a828ac7` | MIT (`page-mascot/LICENSE`) |
| `ip-as-logo/` | https://github.com/s1dashu/ip-as-logo-skill | `acb834c717bcd0a487c49732d08397ba280d690b` | MIT (`ip-as-logo/LICENSE`) |
| `mascot-maker/` | https://github.com/ahkamboh/mascot-maker | `99f09c0fa3187c05fe7e07871ce6b62d16affae1` | MIT (`mascot-maker/LICENSE`) |
| `svg-engine/engine/` | https://github.com/ExtraBinoss/Maskot (`src/mascot/engine/`), ported from Bloub by Jérémy Perret | `2825887abd292caa5dd46e8014f65481857fc183` | MIT (`svg-engine/engine/LICENSE` Bloub, `svg-engine/LICENSE-maskot.md` Maskot) |

Every repo has a real `LICENSE` file at its root (checked with `gh api repos/<o>/<r>/license`
plus the file itself).

## Vendored files

| Path | Origin |
|---|---|
| `SKILL.md`, `NOTICE.md` | ATLAS (router and this ledger) |
| `page-mascot/guide.md` | upstream `skills/page-mascot/SKILL.md`, verbatim (renamed so it isn't loaded as a separate skill) |
| `page-mascot/mascot.tsx`, `reference/`, `scripts/` | upstream `skills/page-mascot/`, verbatim |
| `ip-as-logo/guide.md` | upstream `SKILL.md`, verbatim (renamed) |
| `mascot-maker/guide.md` | upstream `SKILL.md`, verbatim (renamed) |
| `mascot-maker/references/`, `templates/stage.html`, `examples/*.html` | upstream, verbatim |
| `mascot-maker/scripts/render.mjs` | upstream, plus **one ATLAS patch**: an extra Playwright candidate from `npm root -g` (Windows keeps global packages there; without it the render failed with "Playwright not found") |
| `svg-engine/engine/*.ts`, `engine/LICENSE`, `engine/NOTICE.txt` | Maskot `src/mascot/engine/`, verbatim, `*.test.ts` excluded |
| `svg-engine/LICENSE-maskot.md`, `NOTICE-maskot.txt` | Maskot `LICENSE.md`, `NOTICE.txt` |
| `svg-engine/mascot.ts` | ATLAS: `frameToSvg()` is a string port of Maskot's `BeamySvg.tsx`, plus `createMascot()` and the `mountMascot()` browser runtime |
| `svg-engine/scripts/*.mjs`, `guide.md`, `package.json` | ATLAS: exporter (SVG, transparent PNG), TS resolve hook, self-check, guide |

## Excluded

- **page-mascot:** `site/` and the root `vite.config.ts` (the demo site's build, which carries an analytics plugin), `characters/` (156 MB of sprite sources, still reachable pinned at the SHA above), `.github/`, the npm package build.
- **ip-as-logo:** `README.md` (promo for ipaslogo.com), `ip-as-logo-wall.webp`.
- **mascot-maker:** `install.sh` and `install/` (they `rm -rf` a destination and append to AGENTS.md or `.cursor/rules`), `assets/` (11 MB of demo media), `branding/`, `package.json`, `AGENTS.md`, `CONTRIBUTORS.md`.
- **Maskot:** the React studio app, `figures.ts` and `thinking-orbs/` (extra motions), the player/timeline, `mascot-video.tsx` and the Mediabunny WebM export (MPL-2.0), fonts, tests, CI.

## Safety verification

- **Prompt injection.** `node scripts/untrusted-check.js skills/mascot`: 52 files, 1 high, 0 medium, 0 low. The high is `SN-INJ-007` at `page-mascot/scripts/generate.py:282`, a presence check for `OPENAI_API_KEY` before `OpenAI()` is built. The key goes only to the official `openai` SDK, at its default endpoint, and only on the opt-in "draw a new character" route. The skill tells the agent to ask the user to set it. Accepted.
- **Danger patterns** (`curl|sh`, `eval`/`exec`, `child_process`/`subprocess`, base64 decode, outbound URLs, telemetry):
  - page-mascot: `mascot.py` runs its sibling scripts with `subprocess.run([sys.executable, ...])`, no shell. `generate.py` decodes the base64 image the OpenAI API returns. Network: OpenAI (opt-in), and the guide's `curl` downloads of the WebP sheets from koboyo.com (author-hosted images, not code).
  - mascot-maker: `render.mjs` runs `ffmpeg` and Playwright's Chromium locally via `spawnSync`. The ATLAS patch adds a constant `npm root -g`. No network.
  - ip-as-logo: markdown only.
  - svg-engine: pure computation. The engine reads no DOM, network or environment; `mountMascot` touches only the element it's given. Option strings are attribute-escaped before `innerHTML` (the self-check asserts it).
- **Install side effects.** None. No installer ran during vetting. Repos were shallow-cloned into `C:/tmp/claude-scratchpad/mascot-vendor-quarantine/` and copied file by file.

## Smoke tests (Windows 11, Node 24.19, Python 3.13)

- svg-engine: `self-check.mjs` 176 renders OK. Gallery of 12 looks exported and screenshotted. Transparent 512 px PNG (corner alpha 0). Headless Chromium: animates, the eyes follow the pointer both ways, `setState("burst")` shows particles, `destroy()` empties the host, `prefers-reduced-motion` gives settled stills that still follow the pointer, zero console errors. `currentColor` and `var(--x)` resolve in Chromium.
- mascot-maker: `examples/clawd.html` rendered to PNG and GIF (after the patch).
- page-mascot: `mascot.py fox --skip-generate` on upstream's fox sheets built both WebP sheets and passed its own verify (overlap 90.9 %, shift 0.00 px).
- ip-as-logo: not run (needs an image generator; markdown only).

## Quality score (SkillNet five dimensions)

| Dimension | Score | Note |
|---|---|---|
| Safety | pass | see above |
| Completeness | high | four distinct outputs: live vector UI mascot, illustrated React mascot, generated logo/icon image, Unicode-block media |
| Executability | high | every lane with code ran here; ip-as-logo depends on whichever image tool is connected |
| Maintainability | medium | single-maintainer repos (stars at vet time: page-mascot 1171, mascot-maker 2, Maskot 1); svg-engine is ATLAS-owned, so the engine pin only moves on purpose |
| Trigger quality | high | one router description, one trigger per branch; the three upstream descriptions are kept out of the skill list by the `guide.md` rename |
| Cost-Awareness | high | the router SKILL.md is ~4 KB; each lane's guide (8–17 KB) loads only when that lane is chosen |

## Refresh

Re-clone each source into quarantine at a newer SHA, re-run the safety steps above, diff the
vendored files, and re-apply the `render.mjs` patch if upstream hasn't fixed Windows lookup.
For svg-engine, re-run `svg-engine/scripts/self-check.mjs` after any engine update.
