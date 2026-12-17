---
name: ui-ux-catalog
description: "Searchable design-intelligence catalog: 84 UI styles, 192 industry palettes, 73 font pairings, 83 real-site design systems, 27 family DESIGN.md + 8 remix arbitrations, the AI-tells catalog, per-stack guidelines, motion tiers, UX guidelines, chart types. Consult DURING impeccable shape/craft for candidates and reference vocabulary — never an entry point for building UI; impeccable's font procedure and bans always win."
user-invocable: true
argument-hint: "[query] [--domain styles|colors|typography|landing|products|motion|ui-reasoning|ux-guidelines|charts|icons] [--stack <name>]"
license: MIT (nextlevelbuilder/ui-ux-pro-max-skill). See NOTICE.md.
---

# ui-ux-catalog — Layer 2 (CATALOG) of impeccable's three-layer precedence

This skill is **reference data, not a design authority**. In impeccable's three-layer precedence it sits in the middle:
Layer 1 — **PROCEDURE** (impeccable's SKILL.md + reference/) decides *how* design choices are made; Layer 2 — **CATALOG**
(this skill) supplies *candidates* — palettes, pairings, style vocabularies, reasoning rules; Layer 3 — **DEFAULTS**
(trained reflexes) lose to both. You never open this skill to "build a UI" — you open it mid-shape or mid-craft when
you need grounded options to feed into impeccable's procedures.

## PRECEDENCE (non-negotiable)

1. **Font ban-filter:** any returned row containing a font on impeccable's `reflex_fonts_to_reject` list
   (`skills/impeccable/SKILL.md`, e.g. Inter, Playfair Display, DM Sans, Space Grotesk, Syne, Outfit, Lora,
   Cormorant…) is **REJECTED** and the query re-run (raise `--max-results`, or re-query with different terms).
2. **The catalog never overrides impeccable's font-selection procedure.** Surviving pairings are *candidates* entering
   Step 3 of that procedure — they still face the brand-words cross-check and can still lose to a non-catalog font.
3. **Palette hexes are never pasted raw.** Adapt them into OKLCH and tint neutrals toward the brand hue per
   `skills/impeccable/reference/color-and-contrast.md`. Catalog hexes anchor hue/role decisions only.

## Data inventory (actual row counts, verified at vendoring)

| CSV | Rows | Contents | Query when… |
|---|---|---|---|
| `data/styles.csv` | 84 | UI styles (glassmorphism→brutalism): colors, effects, CSS keywords, checklists, a11y | you need a style vocabulary or implementation checklist for a brief |
| `data/colors.csv` | 192 | Per-industry palettes as full token sets (Primary/Accent/Muted/Destructive…) | you need hue anchors for a product category |
| `data/typography.csv` | 73 | Font pairings: heading+body, mood keywords, CSS import, Tailwind config | you want pairing candidates (ban-filter applies) |
| `data/google-fonts.csv` | 1,923 | Google Fonts metadata: classification, axes, subsets, popularity | you need fonts by language subset, axis, or classification |
| `data/free-apis.csv` | 516 | Free APIs callable from a browser with no key (no auth, HTTPS, CORS), 42 categories; public-apis/public-apis, MIT (v10.22) | a demo or prototype needs real data instead of lorem ipsum (AR-42). Make one test request first: the list has dead entries |
| `data/products.csv` | 192 | Product categories → recommended style + landing pattern + palette focus | starting shape for an unfamiliar product domain |
| `data/ui-reasoning.csv` | 192 | Per-category decision rules, anti-patterns, style priorities | you want the "why" behind a category recommendation |
| `data/landing.csv` | 34 | Landing-page patterns: section order, CTA placement, conversion notes | structuring a marketing/landing page |
| `data/ux-guidelines.csv` | 125 | UX do/don't rules with code examples + severity | auditing interaction/navigation/accessibility choices |
| `data/charts.csv` | 25 | Data-type → chart-type mapping, a11y grades, library picks | choosing a visualization |
| `data/icons.csv` | 105 | Icon names → library + import code (Phosphor etc.) | picking icons consistently |
| `data/app-interface.csv` | 30 | Web app-interface rules (ARIA, focus, forms) | building dense app UI |
| `data/react-performance.csv` | 44 | React/Next perf rules (waterfalls, memo, RSC) | React perf sanity check |
| `data/motion.csv` | 17 | Motion tiers → duration + easing + GSAP snippet + perf notes | you need a grounded duration/easing pair for a trigger |

### Real design systems — `data/design-md/` (83 sites)

A second corpus, from a different upstream (`voltagent/awesome-design-md`, MIT — see NOTICE.md). One markdown
file per real site — Linear, Stripe, Apple, Ferrari, WIRED, Vercel, Notion… — each carrying the full extracted
token set: named colors with roles, complete type hierarchy with tracking and leading, component states,
spacing scale, elevation, do/don't guardrails.

Where the CSVs give you *per-industry* palettes, this gives you *one real product's whole system*, at far
higher fidelity. Reach for it when a brief needs a concrete reference point ("what does a serious fintech type
scale look like", "how does an editorial-tech site handle dark surfaces") rather than a generic candidate row.

```bash
rg -i "editorial|dark|monochrome" data/design-md/INDEX.md   # 1. pick from the index
sed -n '1,60p' data/design-md/linear.app.md                 # 2. open exactly one; frontmatter = colors + type
```

### Aesthetic families + remixes — `data/design-md-families/` (27 + 8, added 2026-09-07)

A third corpus, from a third upstream (`rohitg00/awesome-claude-design` @ `7f60ee5`, MIT — see NOTICE.md).
Where `design-md/` *extracts* one real system, these are **hand-written per aesthetic family** (editorial ·
terminal · warm · data-dense · cinematic · playful · glass · brutalist · indie), each closing with an
*Agent Prompt Guide* that states `Bias:` and `Reject:` in one line — the vocabulary for "which family does
this brief belong to". The eight `remix/` files do something nothing else here does: they **arbitrate**
two parents explicitly — which parent wins hero, which wins app surfaces, and why — with the creative
tensions documented and a traced token count per parent. `INDEX.md` carries the **family picker** (three
questions → one forced family + the family to AVOID) and the **remix arbitration rules**; the arbitration
step now lives in `wiki/web-dev/design-synthesis.md` between recombine and prove.

```bash
rg -i "warm|terracotta|serif" data/design-md-families/INDEX.md     # 1. pick a family, then a file
sed -n '1,80p' data/design-md-families/warm/claude.md              # 2. open exactly one (~5–8 KB)
```

### The AI-tells catalog — `data/tells/unslop-ui-TELLS.md` (added 2026-09-07)

`claudiusararu/unslop-ui-skill` `TELLS.md` @ `f954aaf` (MIT), verbatim: ~100 rows of *tell → why it reads as
AI → fix* across nine categories (type, colour, surfaces, layout, components, imagery, icons, copy, motion),
opening with the root cause every row instances — **uniformity + unconsidered defaults**. The rows that were
genuinely new *and* greppable became impeccable detectors AR-76–86; read the file for the rest when a
build "passes every detector and still reads generated" — it names the softer tells (Title Case everywhere,
the metronomic sentence rhythm, the mirrored "X so you can Y" pairs) that no regex carries.

**Always go through `INDEX.md` first.** Files average ~30 KB; opening several blind is pure context burn.

> These are live trademarked identities — reference **vocabulary**, never clone targets. The precedence rules
> at the top of this file apply to them exactly as they apply to the CSV rows: banned fonts are still banned,
> and hexes are adapted into OKLCH per impeccable's `reference/color-and-contrast.md`, never pasted raw.

### Stack guidelines (`--stack <name>`, 10 files, one shared schema)

All ten share the same columns, so any `--stack` query behaves identically. Each row carries `Status` and
`Verified At` — treat an old `Verified At` as a prompt to re-verify against live docs before asserting, per
CLAUDE.md's verify-before-assert rule.

| Stack | Rows | Stack | Rows |
|---|---|---|---|
| `react-native` | 51 | `javafx` | 75 |
| `react` | 66 | `threejs` | 53 |
| `nextjs` | 61 | `swiftui` | 50 |
| `shadcn` | 68 | `jetpack-compose` | 52 |
| `astro` | 53 | `html-tailwind` | 59 |

Stacks upstream ships that were deliberately **not** vendored (off-stack for this machine, per the user-context
adoption filter): `vue`, `angular`, `svelte`, `nuxtjs`, `nuxt-ui`, `laravel`, `flutter`, `avalonia`, `uno`,
`uwp`, `winui`, `wpf`. Add one only when a real project needs it.

## Query interface

```bash
cd ~/.claude/skills/impeccable/reference/catalog
python scripts/search.py "<query>" [--domain <d>] [--stack <name>] [--max-results N] [--json]
```

BM25-ranked, top-3 by default, auto-detects domain if `--domain` omitted. **Actual `--domain` keys** (the
argument-hint above uses friendly names; the script uses these): `style` (styles.csv), `color` (colors.csv),
`typography` (typography.csv), `google-fonts`, `product` (products.csv), `landing`, `motion` (motion.csv),
`ux` (ux-guidelines.csv), `chart` (charts.csv), `icons`, `react` (react-performance.csv), `web` (app-interface.csv),
`api` (free-apis.csv, v10.22).
`ui-reasoning.csv` has **no search domain** — grep it directly (below). Read-only: the scripts write nothing, ever.

> **`motion` is CANDIDATES, not authority.** impeccable's `reference/motion-design.md` owns whether a thing
> animates at all (the frequency gate) and the house duration/easing tables; `motion.csv` rows are grounded
> starting values that still lose to it. Same Layer-2 precedence as every other domain here.

### Pure-grep fallback (no Python needed)

Read the header first (`head -1 data/<file>.csv`) to learn columns, then:

```bash
rg -i "fintech|banking"      data/colors.csv             # industry palette rows
rg -i "glassmorphism|bento"  data/styles.csv             # style rows
rg -i "elegant|luxury"       data/typography.csv         # pairing rows
rg -i "^[0-9]+,SaaS"         data/products.csv           # category rows (No,Product Type,…)
rg -i "healthcare"           data/ui-reasoning.csv       # decision rules + anti-patterns
rg -i "scroll|sticky"        data/ux-guidelines.csv      # UX do/don't
rg -i "time-series|funnel"   data/charts.csv             # chart selection
rg -i "arrow|menu"           data/icons.csv              # icon imports
rg -i "Family$|^Manrope,"    data/google-fonts.csv       # font metadata by family
```

Rows are long; pipe through `| head -5` and trim to the columns you need.

## Worked examples

**1. Industry palette → OKLCH adaptation.**
`python scripts/search.py "fintech banking trust" --domain color` → row gives `Primary #2563EB, Accent #F97316, Muted #F1F5F9…`.
Do NOT paste. Convert the primary to OKLCH (`#2563EB` ≈ `oklch(0.546 0.245 263)`), rebuild the scale around that hue,
and tint every neutral (background, muted, border) toward hue ~263 per `reference/color-and-contrast.md` — pure-gray
neutrals are banned there. The catalog contributed the *hue/role decision* (trust-blue primary, warm CTA accent), not the values.

**2. Style vocabulary for a brief.**
Brief: "calm meditation app". `python scripts/search.py "meditation calm wellness" --domain product` → recommends a style +
palette focus; follow with `--domain style` on the named style to pull its `AI Prompt Keywords`, `CSS/Technical Keywords`,
and `Implementation Checklist`. Use those as shaping vocabulary inside impeccable's shape step — the checklist becomes
craft-phase acceptance criteria, not a substitute for them.

**3. Font-pairing candidates → ban-filter → shortlist.**
`python scripts/search.py "elegant luxury editorial" --domain typography -n 5` → suppose it returns
*Classic Elegant (Playfair Display + Inter)*, *Bodoni Moda + Manrope*, *Cormorant Garamond + Karla*.
Apply the ban-filter: Playfair Display, Inter, Cormorant Garamond are all on `reflex_fonts_to_reject` → rows 1 and 3
REJECTED; re-run or widen `-n` until you have clean rows. Shortlist: *Bodoni Moda + Manrope* survives — it now enters
impeccable's font-selection procedure as one candidate among others, where the brand-words cross-check has final say.

## Provenance

Vendored from `nextlevelbuilder/ui-ux-pro-max-skill` @ `07f4ef3` (tag v2.5.0, MIT) with `search.py` patched to be
read-only. Full file list, exclusions, and patch log: `NOTICE.md`.
