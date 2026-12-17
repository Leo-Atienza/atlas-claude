# deck: provenance and vet record

ATLAS-built on 2026-10-28 (SK-162). No candidate repository was installed or vendored, and no code was copied from any of them. The ideas below were re-implemented from reading each repo in quarantine (`C:/tmp/claude-scratchpad/slides-vendor-quarantine/`). Each candidate got a mechanical danger-pattern scan, `scripts/untrusted-check.js`, and a deep read by a separate inspect-only subagent. Nothing from any repo was run.

## Verdicts

| Repository (pinned at read time) | License | Verdict | Why |
|---|---|---|---|
| zarazhangrui/frontend-slides `9906a34d` | MIT | Not installed; ideas harvested | Clean code. Its `export-pdf.sh` serves files with a `..` path-traversal hole and no host bind; `deploy.sh` publishes to Vercel prod without a prompt. No validator, CDN-only fonts, raster PDF, no presenter view. Its `deck-stage.js` looks lifted from a hosted tool, and the template pack's license isn't bundled |
| hugohe3/ppt-master `6fbac39e` | MIT | Rejected | A fail-closed attribution gate stops every CLI unless its frontmatter and license hashes match. Resolves its projects folder to `~/.claude/projects` when installed under `~/.claude/skills`. About 100k lines, heavy Python deps, and about 2.1 MB of Markdown loaded into context |
| op7418/guizang-ppt-skill `c91369c4` | AGPL-3.0 | Rejected (license); generic ideas only | Decks load unpinned `unpkg.com/lucide@latest`. Fluid 100vw slides reflow off 16:9. No PDF or PPTX |
| chuspeeism/dashi-ppt-skill `21dc7e5f` | AGPL-3.0 + proprietary engine | Rejected; unsafe to run | Checks npm and GitHub for a new version on every request and injects that remote text into replies; runs `npm install` from a mirror on its own; starts a detached server that outlives the session. Its PPTX engine is minified and its license forbids reverse engineering, so it was not studied |
| icip-cas/PPTAgent `833cda55` | MIT | Not installed; ideas harvested | Linux/macOS only. Its `html2pptx.js` says it was "Originally based on Anthropic Skills", whose license is proprietary, so that file was not read for code |
| addsumtech/slides_maker `27b4d6c8` | MIT | Rejected | `pip install` on import with no prompt, a GitHub update check on every run, and it tells the agent to run `npx skills add` itself. Its 4 HIGH injection-scan hits were all benign: a transcript-noise filter, test fixtures, and an honesty rule |
| presenton/presenton `3d02d00e` + presenton-claude-plugin `4d62c159` | Apache-2.0 | Rejected | 1.2 GB app. The export engine is a downloaded binary tarball. The Claude plugin sends the full deck HTML and images to `api.presenton.ai` |
| slidevjs/slidev `a42aff28` | MIT | Not installed; design harvested | A framework for developer talks, not a skill fit. Its `pptx-editable` exporter (v53) is the cleanest DOM-to-PPTX design found |

## Harvested ideas (re-implemented, credited in code comments)

| Idea | From | Where here |
|---|---|---|
| Fixed 1920×1080 stage scaled by one transform; slides switched by visibility, so layout never reflows | frontend-slides | `assets/runtime.css`, `runtime.js` `fit()` |
| Three title-slide previews before building | frontend-slides | SKILL.md step 4, via impeccable option boards |
| Speaker vs reading density | frontend-slides | `meta[name=deck-density]`, `LIMITS.words` |
| DOM walk to a pure IR; raster reasons; text line boxes from Range rects; opacity folded into colours; 2% wrap headroom; 60% whole-slide fallback; loss report | Slidev `pptx-editable` | `scripts/lib/snapshot.js`, `scripts/lib/pptx.mjs` |
| Rastered backdrop with the text kept native on top | dashi (concept from its README only) | `isolate(..., { hideText })` in `browser.mjs` |
| Export refused unless a passing QA report matches the current bytes | ppt-master `cli.py`, PPTAgent `core.py` | `gate()` in `deck.mjs` |
| Render the exported PPTX itself and review it | PPTAgent | `verify` (here as an automatic pixel diff, plus Claude reading the flagged pairs) |
| Measured overflow with a fix-by-size ladder | guizang `validate-swiss-deck.mjs` (rules only) | `fixHint()` in `checks.mjs` |
| Presenter window with stable slide ids, separate from playback | guizang | `runtime.js` presenter (postMessage with a source check, which guizang lacked) |
| Leftover placeholder detection | dashi | `PLACEHOLDER` in `checks.mjs` |
| Numbers on slides must appear in the source | slides_maker `trace_composed.py` | the claims ledger + `UNSOURCED_FIGURE` |
| Text-on-image contrast measured from render pixels | slides_maker `lint_deck.py` | `textContrast()` in `pixels.js` (here for every text block, not only text over images) |
| Blind read-back from slide images alone | slides_maker `blind_read.py` | SKILL.md step 7 |
| Talk time at 130–150 wpm | slides_maker `check_talk_time.py` | `OVER_TIME` / `UNDER_TIME` at 140 wpm |

## Where it goes further than all of them

- One authored file gives three outputs (browser with a presenter window, vector PDF, editable PPTX), all from one measurement pass.
- The PPTX is rendered by PowerPoint and diffed per slide against the HTML automatically. PPTAgent reviews a LibreOffice render by eye, and ppt-master renders only its SVGs.
- Contrast is judged on the rendered backdrop for every text block.
- Every figure must trace to a source, mechanically.
- Charts and tables are native in the PPTX by default (ppt-master needs a flag; slides_maker rasterises simple charts).
- The skill's Markdown is 16 KB (SKILL.md plus both references), against 2.1 MB (ppt-master) and 1.8 MB (slides_maker), measured with `wc -c` on the quarantine clones.

## Dependency

`pptxgenjs@4.0.1` (MIT), pinned exactly in `scripts/package.json` and installed locally with `--ignore-scripts`. `npm audit` reports 2 high advisories in `image-size` (DoS through the JXL/HEIF/ICNS parsers). Neither is reachable: the built `pptxgenjs` dist never imports `image-size` (its only call site is commented out), and this skill passes images as PNG data. The `https` dependency is an empty package; Node's builtin `node:https` is what loads. Playwright is resolved from the global npm root, the same way as `impeccable/scripts/shot.mjs`. The PPTX render step reuses `scripts/convert-pptx-to-pdf.py` (SK-132) and Poppler's `pdftoppm`.

## Verification at build

- `node --test scripts/deck.test.mjs`: 12/12 pass. 9 unit tests, plus 3 end-to-end: `bad.html` raises every code it declares; runtime keys, deep link and presenter sync; `demo.html` passes check, then gated PDF (8 pages), PPTX, import read-back and theme.
- `demo.html` PPTX rendered by PowerPoint: drift per slide 1.1–4.6% of pixels, none flagged at 8%. The render images of the chart, table and image slides were inspected by eye.
- `node scripts/untrusted-check.js skills/deck`: 18 files, 0 high, 0 medium, 0 low.
- `node scripts/system-doctor.js` after registration: 15/15 validators green, 60 active skills.

## Later harvest: slide and anti-slop distill (ATLAS 10.68.0, 2026-11-24)

Six candidates were vetted in quarantine by an earlier session (`scripts/untrusted-check.js`: 0 danger patterns, 0 injection findings on the five that passed; jwynia/agent-skills was rejected for having no LICENSE file). None was installed. Ideas were paraphrased; no text or code was copied. Licences confirmed with `gh api repos/<o>/<r>/license`.

| Source (pinned) | License | Idea | Where here |
|---|---|---|---|
| getsentry/skills `presentation-creator` @ `a582c51e` | Apache-2.0 | Entrance animations start only on the active slide (its `.anim` class); the fix here is our own CSS rule with the finished look as the base style, not its `opacity: 0` base | `assets/runtime.css`, `reference/authoring.md`, `assets/starter.html`, the builds e2e test and `fixtures/builds.html` |
| getsentry/skills `presentation-creator` @ `a582c51e` | Apache-2.0 | Charts plot only source values; qualitative material gets no chart (rule only: its own chart code generates data) | `reference/design.md` § One slide, one idea |
| petergyang/no-ai-slop @ `000650b1` | MIT | Portability test for titles and takeaways | `SKILL.md` step 3 |
| owl-listener/designer-skills `presentation-deck` @ `9a6930cf` | MIT | Order by audience; backup slides for expected questions | `SKILL.md` steps 3 and 7 |
| yetone/kill-ai-slop @ `f6e2ae32` | Apache-2.0 | Border that dies at the corner; keyframe `transform` replacing a centring transform | `reference/design.md` review item 7, `reference/authoring.md` |

`scripts/scan.mjs` in yetone/kill-ai-slop was not run: it loads arbitrary modules through `--rules`.
