# NOTICE — Vendored Third-Party Code

## Source

- **Repository:** https://github.com/nextlevelbuilder/ui-ux-pro-max-skill ("UI/UX Pro Max" / "Antigravity Kit")
- **Commit:** `07f4ef3ac2568c25a3b0c8ef5165a86abc3e56e4`
- **Tag:** `v2.5.0`
- **License:** MIT — Copyright (c) 2024 Next Level Builder (full text in `LICENSE`, copied verbatim from repo root)
- **Vendored:** 2026-06-11, from quarantine copy at `C:/tmp/claude-scratchpad/vendor-quarantine/nextlevelbuilder-ui-ux-pro-max-07f4ef3/`, per vet report `_extracts/uipromax-vet-report.md` (vetted 2026-06-10, verdict SAFE with one required patch set)
- **Upstream subtree:** everything below was taken from `src/ui-ux-pro-max/`

## Vendored files (16)

| Local path | Upstream path | Modified? |
|---|---|---|
| `data/app-interface.csv` | `src/ui-ux-pro-max/data/app-interface.csv` | No |
| `data/charts.csv` | `src/ui-ux-pro-max/data/charts.csv` | No |
| `data/colors.csv` | `src/ui-ux-pro-max/data/colors.csv` | No |
| `data/google-fonts.csv` | `src/ui-ux-pro-max/data/google-fonts.csv` | No |
| `data/icons.csv` | `src/ui-ux-pro-max/data/icons.csv` | No |
| `data/landing.csv` | `src/ui-ux-pro-max/data/landing.csv` | No |
| `data/products.csv` | `src/ui-ux-pro-max/data/products.csv` | No |
| `data/react-performance.csv` | `src/ui-ux-pro-max/data/react-performance.csv` | No |
| `data/styles.csv` | `src/ui-ux-pro-max/data/styles.csv` | No |
| `data/typography.csv` | `src/ui-ux-pro-max/data/typography.csv` | No |
| `data/ui-reasoning.csv` | `src/ui-ux-pro-max/data/ui-reasoning.csv` | No |
| `data/ux-guidelines.csv` | `src/ui-ux-pro-max/data/ux-guidelines.csv` | No |
| `data/stacks/react-native.csv` | `src/ui-ux-pro-max/data/stacks/react-native.csv` | No |
| `scripts/core.py` | `src/ui-ux-pro-max/scripts/core.py` | **Yes (v10.22, 2026-10-21) — one `api` entry in `CSV_CONFIG` and one keyword list in `detect_domain` for `data/free-apis.csv`** |
| `scripts/search.py` | `src/ui-ux-pro-max/scripts/search.py` | **Yes — patched (see patch log)** |
| `LICENSE` | `LICENSE` (repo root) | No |

`SKILL.md` and this `NOTICE.md` are original local files, not from upstream.

## Excluded files (per vet report)

- `src/ui-ux-pro-max/data/_sync_all.py` — maintainer tool; rewrites colors.csv + ui-reasoning.csv in place
- `src/ui-ux-pro-max/data/design.csv` — 108 KB Chinese-language reference doc, never loaded by any script
- `src/ui-ux-pro-max/data/draft.csv` — 108 KB backup/reference doc, never loaded by any script
- `src/ui-ux-pro-max/scripts/design_system.py` — design-system generator with file-write capability (`--persist` path); out of read-only scope
- `src/ui-ux-pro-max/templates/` (all), `cli/`, `.claude/`, `.claude-plugin/`, `.factory/`, `.shared/`, `preview/`, `cat-feeding-app/`, `screenshots/`, `docs/`, `README.md`, `CLAUDE.md` — installer machinery, npm CLI, bundled unrelated skills (incl. a network-fetching script), and repo docs; none travel

## Patch log — `scripts/search.py` (3 patches, 2026-06-11)

1. **Dropped the design_system import** — removed `from design_system import generate_design_system, persist_design_system` (design_system.py is not vendored).
2. **Removed design-system/persistence CLI surface** — deleted the `--design-system`, `--project-name`, `--format`, `--persist`, `--page`, `--output-dir` arguments and the entire `if args.design_system:` block (including the persistence-confirmation prints). Also fixed the stale `--stack` help text (`html-tailwind, react, nextjs` → `react-native`).
3. **Fixed the stale module docstring** — removed persistence usage lines and the `--design-system` invocations; corrected the domain list to the actual `CSV_CONFIG` keys (`style, color, chart, landing, product, ux, typography, icons, react, web, google-fonts`) and the stack list to `react-native`; documented the script as read-only.

**Post-patch property:** the vendored code has zero file-write capability. `search.py` only prints to stdout; `core.py` only opens CSVs in read mode (`open(filepath, 'r')`). Verified by full read of both files + `python -m py_compile` + smoke query on 2026-06-11.

---

# Refresh — 2026-10-21 (v10.22, harvest finding 48)

- **Commit:** `3eccfd8d7748` (upstream HEAD on 2026-10-21; `src/` and `.claude/skills/ui-ux-pro-max/` copies checked identical). License unchanged.
- **Replaced as-is** (each was byte-identical to its previous pin, so no local edit is lost): `data/colors.csv`, `data/products.csv`, `data/ui-reasoning.csv` (161 → 192 rows: 31 more product types; `ui-reasoning.csv` gains `Reasoning` and `Confidence` columns, which no search domain reads), `data/stacks/react.csv` (61 → 66 rows: the React 19 Actions rows).
- **`data/ux-guidelines.csv`:** upstream's 119 rows (the context-aware rewrites: durations, easing, 44 pt / 48 dp targets, focus in modals) plus the **6 ATLAS rows** that had been appended to the old copy without a record here (muted-text contrast, weight ladder, hierarchy levers, filter matches layout, resting link affordance, outcome framing), renumbered 120–125. 125 rows.
- Screened with `hooks/lib/untrusted.js` (0 injection, 0 hidden text). `styles.csv` was **not** refreshed: upstream added 7 columns, which needs a `core.py` check first.

# Refresh — 2026-08-19 (second vendoring pass)

## Source (updated pin)

- **Commit:** `8a1a6d857332da32252d77365da90c3f6293b47b` (was `07f4ef3ac2568c25a3b0c8ef5165a86abc3e56e4`)
- **License:** MIT, unchanged — `Copyright (c) 2024 Next Level Builder`, verified byte-identical at the new SHA.
- **Upstream subtree moved:** `src/ui-ux-pro-max/` → `.claude/skills/ui-ux-pro-max/`. Paths below use the new layout.
- **Quarantine:** `C:/tmp/claude-scratchpad/design-vendor-quarantine/nextlevelbuilder-ui-ux-pro-max-skill/`

## Added files (10)

| Local path | Upstream path | Modified? |
|---|---|---|
| `data/motion.csv` | `.claude/skills/ui-ux-pro-max/data/motion.csv` | No |
| `data/stacks/react.csv` | `…/data/stacks/react.csv` | No |
| `data/stacks/nextjs.csv` | `…/data/stacks/nextjs.csv` | No |
| `data/stacks/shadcn.csv` | `…/data/stacks/shadcn.csv` | No |
| `data/stacks/astro.csv` | `…/data/stacks/astro.csv` | No |
| `data/stacks/html-tailwind.csv` | `…/data/stacks/html-tailwind.csv` | No |
| `data/stacks/javafx.csv` | `…/data/stacks/javafx.csv` | No |
| `data/stacks/threejs.csv` | `…/data/stacks/threejs.csv` | No |
| `data/stacks/swiftui.csv` | `…/data/stacks/swiftui.csv` | No |
| `data/stacks/jetpack-compose.csv` | `…/data/stacks/jetpack-compose.csv` | No |

## Refreshed file (1)

- `data/stacks/react-native.csv` — replaced with the `8a1a6d85` version. Same 51 rows; upstream added three
  columns (`Applies To`, `Status`, `Verified At`). **Reason:** `_STACK_COLS` is shared by every stack, so a
  single stack carrying a different header would be the only inconsistent file in the set. Old copy moved to
  `C:/tmp/trash/` (never deleted), per the filesystem-safety rule.

## Deliberately NOT vendored (user-context adoption filter)

Upstream ships 22 stack CSVs; 12 are off-stack for this machine and were skipped rather than bloating the
catalog with never-triggering data: `vue`, `angular`, `svelte`, `nuxtjs`, `nuxt-ui`, `laravel`, `flutter`,
`avalonia`, `uno`, `uwp`, `winui`, `wpf`.

Also still excluded, for the same reasons as the first pass: `data/_sync_all.py`, `data/design.csv`,
`data/draft.csv`, `scripts/design_system.py`, and all installer/marketplace machinery. Newly seen at this SHA
and also skipped: `data/catalog-summary.json`, `data/data-provenance.json`, `data/google-font-licenses.json`,
`data/phosphor-icons-upstream.json` — maintainer bookkeeping, never read by `core.py`.

## Patch log — round 2 (2026-08-19)

`scripts/core.py` (3 patches — the first modifications this file has received; it was previously as-is):

1. **`CSV_CONFIG` + `"motion"` domain** — added the entry for `motion.csv` with upstream's own
   `search_cols`/`output_cols`. Upstream's `UNTRUNCATED_COLS` set was **not** ported: it exists to protect
   code snippets from upstream's display truncation, and this vendored copy has no truncation logic at all
   (verified — the only slice is `ranked[:max_results]`, a result-count limit). Porting it would be dead code.
2. **`STACK_CONFIG` + 9 stacks** — one line each. `AVAILABLE_STACKS` derives from this dict and
   `search.py` derives its `--stack` choices from `AVAILABLE_STACKS`, so the CLI surface updated itself.
3. **`detect_domain` + motion keywords** — `motion, easing, duration, stagger, gsap, keyframe, parallax,
   tween, spring, scrolltrigger, scroll-trigger, micro-interaction, microinteraction, transition`. Chosen to
   not collide with any existing domain's keyword list — in particular `animation` and `scroll` were
   deliberately left out because they already belong to `ux`, and adding them would make the `max()` tie-break
   order-dependent. Verified: motion queries route to `motion` while `ux`/`typography`/`color` queries still
   route correctly.

`_STACK_COLS.output_cols` gained `Applies To`, `Status`, `Verified At` so upstream's freshness metadata
actually surfaces. Safe for any CSV lacking them: `_search_csv` builds rows via
`{col: row.get(col, "") for col in output_cols if col in row}`.

`scripts/search.py` (1 patch): stale `--stack` help text listed only `react-native`; now lists all ten.

**Post-patch property re-verified 2026-08-19:** still zero file-write capability. `core.py` has exactly one
`open()` and it is read-mode; imports are stdlib-only (`csv`, `re`, `pathlib`, `math`, `collections`) with no
network or exec surface; `search.py` adds only `argparse`, `sys`, `io`. Confirmed by `python -m py_compile`
on both files, a grep sweep for write/delete/network patterns (zero hits), and a smoke query against all 10
stacks plus the new `motion` domain (all returned rows).

---

# Second upstream — `data/design-md/` (added 2026-08-19)

This skill now vendors from **two** independent upstreams. They are kept in separate trees with separate
licence files so provenance never blurs:

| Tree | Upstream | Licence file |
|---|---|---|
| `data/*.csv`, `scripts/` | `nextlevelbuilder/ui-ux-pro-max-skill` | `LICENSE` (skill root) |
| `data/design-md/` | `voltagent/awesome-design-md` | `data/design-md/LICENSE` |

## Source

- **Repository:** https://github.com/voltagent/awesome-design-md
- **Commit:** `8147538b4226ae41e2487a9179e3bcc1f68e8554`
- **License:** MIT — `Copyright (c) 2026 VoltAgent`, copied verbatim to `data/design-md/LICENSE`
- **Vendored:** 2026-08-19 from `C:/tmp/claude-scratchpad/design-vendor-quarantine/voltagent-awesome-design-md/`
- **Refreshed:** 2026-10-21 (v10.22, harvest finding 48) to `3b605329240c`: 9 sites added (aljazeera, dji, jobright,
  mercury, mydealz, nerdwallet, oracle, oura, sap; each screened for injection and hidden text); `1win` deliberately
  skipped (a betting brand, listed in `build-index.mjs` `SKIP`); `claude-ai.md` renamed `claude.md` to follow
  upstream's rename (content byte-identical); the 74 existing files unchanged. Now 83 sites.

## Vendored files (85)

- **83 × `<slug>.md`** — each is upstream's `design-md/<slug>/DESIGN.md`, copied verbatim and renamed to
  `<slug>.md` so the corpus is one flat greppable directory instead of 83 nested dirs.
- **`INDEX.md`** — generated locally, not from upstream.
- **`build-index.mjs`** — original local file; regenerates `INDEX.md`. Kept next to the corpus so a future
  refresh is one command instead of hand-editing 83 rows.

Regenerate after any refresh:

```
node data/design-md/build-index.mjs <upstream-README.md> data/design-md
```

It **exits non-zero on any mismatch** between README rows and files on disk — that guard is the point, and it
already earned itself: upstream ships a `slack` DESIGN.md with no README row (its own badge reads 73 against
74 directories). That file is real and complete, so it is carried in the generator's `EXTRAS` list with a
description taken from its own frontmatter. Note upstream labels it an *"inspired interpretation"* rather than
a direct extraction; the index says so too.

## Excluded files

- `design-md/<slug>/preview.html`, `preview-dark.html` — visual swatch catalogues; they need a browser to be
  worth anything and the tokens they render are already in the `DESIGN.md`.
- `design-md/<slug>/README.md` — per-site upstream blurb, superseded by `INDEX.md`.
- Repo root `README.md`, `CONTRIBUTING.md`, `.github/` — repo/sponsor machinery, does not travel.

## Safety verification (2026-08-19)

Corpus is **pure markdown — zero executable files** (`find … ! -name "*.md"` returned 0 before `LICENSE` and
the generator were added). The danger-pattern sweep (`curl … | sh`, `eval(`, `exec(`, `child_process`,
`base64 -d`, `wget`, URL `require`/`fetch`, telemetry) returned exactly two hits, both inspected line-by-line
and both benign: `ollama.md:420` and `opencode.ai.md:409` each *describe*, in backticked prose, the install
command rendered inside that site's hero install-pill component. Documentation of a UI element, not an
instruction to execute anything.

## Usage constraint (not optional)

These are live trademarked visual identities. They are reference **vocabulary** — grounding for "what does a
serious fintech type scale actually look like" — never clone targets, and the Layer-1 precedence at the top of
`SKILL.md` (font ban-filter, OKLCH palette adaptation, impeccable's absolute bans) applies to them exactly as
it applies to the CSV rows.

---

# Refresh — 2026-09-07 (third vendoring pass: two data corpora, no code)

## Third upstream — `rohitg00/awesome-claude-design` → `data/design-md-families/`

- **Repository:** https://github.com/rohitg00/awesome-claude-design
- **Commit:** `7f60ee5` (2026-04-23)
- **License:** MIT — Copyright (c) 2026 Rohit Ghumare (full text copied verbatim to `data/design-md-families/LICENSE`)
- **Vendored:** 2026-09-07 from a scratch clone (SHA verified with `git rev-parse` before copying)
- **Upstream subtree:** `design-md/` only — 27 family-framed `DESIGN.md` files in 9 families (`brutalist/ cinematic/ data-dense/ editorial/ glass/ indie/ playful/ terminal/ warm/`) + 8 arbitrated remixes (`remix/`). Copied verbatim (`cmp`-checked on a sample). `INDEX.md` is ATLAS-generated (`gen-families-index.mjs`, scratch) and carries two synthesis sections: the family-picker questions and the remix arbitration rules, distilled from upstream `prompts/family-picker.md` and `prompts/remix-two-brands.md` — those prompt files themselves did not travel.
- **Excluded:** `prompts/` (the `break-default-aesthetic` prompt is strictly weaker than impeccable's 87 detectors; the rest address the Claude Design product, which is not used here), `recipes/`, `showcase/`, `assets/`, `README.md`, `CONTRIBUTING.md`.
- **Overlap note:** 15 of the 27 sites also exist by name in `data/design-md/` (voltagent extraction corpus). Different documents — a family framing with an Agent Prompt Guide vs a measured token extraction — kept in separate directories with separate licences.
- **Safety verification:** corpus is pure markdown, zero executables (`find ! -name "*.md"` → 0 before LICENSE was added); the danger-pattern sweep (`curl`, `wget`, `npx`, `<script`, `javascript:`, prompt-injection phrasings) returned 0 hits.

## Fourth upstream — `claudiusararu/unslop-ui-skill` → `data/tells/`

- **Repository:** https://github.com/claudiusararu/unslop-ui-skill
- **Commit:** `f954aaf` (2026-06-28)
- **License:** MIT — Copyright (c) 2026 Claudiu Sararu (full text copied verbatim to `data/tells/LICENSE`)
- **Vendored:** 2026-09-07, one file: `TELLS.md` → `data/tells/unslop-ui-TELLS.md`, byte-identical (`cmp`). A ~100-row *tell → why → fix* catalog across 9 categories with a sources list.
- **Why data, not a skill:** the skill itself is a competing entry point to impeccable and would fail the non-redundancy gate (the standing 2026-08-19 decision on `vibecoded-design-tells` applied to this different repo). The rows that were both new and mechanically detectable became impeccable detectors AR-76–86 (+ AR-50 / AR-70 extensions); the rest are read here as vocabulary.
- **Excluded:** `examples/`, `README.md`.

## Usage constraint (unchanged)

Both corpora are reference **vocabulary** — the family corpus is a set of live trademarked identities and is never a clone target (impeccable AR-87). Layer-1 precedence (font ban-filter, OKLCH adaptation, absolute bans) applies exactly as it does to the CSV rows.

## Other sources

| Local path | Source | Notes |
|---|---|---|
| `data/free-apis.csv` | public-apis/public-apis `README.md` @ `339ab55dc853` (2026-10-21), MIT © 2022 public-apis (text in `data/free-apis.LICENSE`) | Generated (v10.22, harvest finding 49): the rows with Auth = No, HTTPS = Yes and CORS = Yes, 21 sponsored APILayer rows dropped; columns Category, API, Description, URL. |
