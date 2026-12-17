# Component Archetypes — stable ids below page level

> Added 2026-09-07 (web-dev upgrade, item D9). Taxonomy and id scheme adapted from `nutlope/hallmark`
> @ `13ac0ec` `component-cookbook.md` (MIT) — its names, our one-liners and routing; the per-archetype
> structural sketches were deliberately not vendored (a competing entry point). Ledger: ../NOTICE.md.

`layout-archetypes.md` names 24 **page** shapes, so "vary the layout" is enforceable. There was no
vocabulary below page level, so "vary the nav" was not — and the nav, the hero shape and the footer
are exactly where the AI fingerprint is most recognisable: the three things a viewer sees on every
page. Ids are stable; they go into the stamp (`parts: H2 N9 Ft5 …`) and `rotation-ledger.mjs check
--parts` warns when a nav/footer/hero id repeats the previous build.

**Two rules that come with the catalog:**

1. **The archetype pick is part of the page shape, not optional chrome.** Never ship a hero archetype
   without picking its nav and footer alongside; state all three before writing markup: *"Previous
   nav: N1b. This build: N9, because the page has two destinations and the absence is the design."*
2. **Within one page, no two sections share an archetype.** Across builds, rotate through the
   "also fits" column deliberately — reaching for the genre default every time is the failure this
   exists to stop.

**Opt-in only, never default** — two patterns that read as templated-editorial tells on SaaS/product
pages (a sharper statement of what AR-09 / AR-11 gesture at): *eyebrow-left / heading-right* (S1) and
*"01." numbered display beside a heading*. Prefer the stacked variant (number on its own line above
the heading, same column). Use S1 only when the brief is genuinely editorial or asks for it by name.

---

## Navigation — N1a … N13

| Id | Shape | Reach for it when |
|---|---|---|
| **N1a** wordmark + 2 links | wordmark left, two text links right, nothing else | the page genuinely has two destinations — otherwise it is the most-recognised AI fingerprint; default away |
| **N1b** SaaS three-section | wordmark · centred 4–6-link cluster (some with dropdowns) · sign-in + filled CTA; frosts on scroll | a real product with real sections; the dense balanced bar |
| **N2** floating chip | one small fixed chip in a corner: wordmark + one action | single-purpose pages, launches, a tool with one CTA |
| **N3** side rail | thin vertical strip: rotated wordmark + section dots | long editorial reads, portfolios, docs with a spine |
| **N4** hidden behind ⌘K | no visible nav; a command palette is the map | keyboard-first developer audiences (ship a visible fallback below 40 rem) |
| **N5** floating pill | detached rounded pill ~`--space-md` from the top, soft blur backdrop | modern-minimal / atmospheric moods where the pill sells the register |
| **N6** newspaper masthead | full-width centred wordmark, issue/date line, double rule beneath | editorial, magazines, newsletters, anything periodical |
| **N7** brutal slab | heavy full-width bar, 2–4 px border-bottom, tracked uppercase links, no radius | poster / brutalist registers, cultural institutions |
| **N8** terminal command | a prompt line whose "links" are flags: `> studio --work --about` | terminal-aesthetic developer tools only (the cursor is allowed *here* because it has purpose) |
| **N9** edge-aligned minimal | wordmark hard-left, one CTA hard-right, vast space between, no link row | luxury, product pages, when absence is the design |
| **N10** scroll-morph | a top bar that morphs into a floating pill past a scroll threshold | long marketing pages that want a quiet start and a compact travelling nav |
| **N11** mega menu | triggers open a full-width multi-column panel; page dims behind a scrim | platforms and hubs with many grouped destinations |
| **N12** banner + retract | a promo banner stacked above the real nav; retracts on scroll-down, returns on scroll-up | commerce, launches, dated announcements (the banner must be *true*) |
| **N13** inline ⌘K pill | a visible search pill in the bar (placeholder + `⌘K` hint) opening a spotlight | search- and docs-heavy products; the visible opposite of N4 |

**Routing by genre** (default → also fits): editorial **N6** → N1a, N9, N12 · modern-minimal **N1b** →
N5, N11, N13, N9 · atmospheric **N5** → N9, N4, N13, N1b · playful **N1b** → N5, N11, N12, N13 ·
terminal/CLI **N8** → N4, N13 · docs **N3** → N13, N1a, N4 · commerce/launch **N12** → N1b, N11, N9.

## Heroes — H1 … H9

| Id | Shape | Reach for it when |
|---|---|---|
| **H1** marquee | one statement fills the fold; no subhead, no CTA in view | the sentence *is* the product; manifestos, studios |
| **H2** split diptych | headline + lede one side, image or product capture the other (7/5 or 6/6, never centred 50/50 with a stock illustration) | one claim + one proof; SaaS, agency, launches |
| **H3** quote-led | a pull-quote with attribution is the hero | borrowed credibility is stronger than the brand's own voice |
| **H4** stat-led | a giant real number with a worded qualifier | a **sourced** metric that carries the argument (an invented one is AR-42/AR-83; no metric → change the hero) |
| **H5** letter | first-person opening, no buttons in the fold | founder notes, small-team products, personal sites |
| **H6** photographic fold | one full-bleed image fills the viewport; caption in a corner | the photograph is the argument (food, place, craft) — AR-47 subject-match applies |
| **H7** demo video clipped by the viewport edge | headline left, demo right, the last ~15 % cut off by the edge | a product whose value is visible in motion; the clip implies "more" |
| **H8** mockup split, browser-framed | headline left, a real screenshot right in a hairline frame (tilt ≤ 3°) | dev tools and apps — a **real** capture, never re-drawn chrome |
| **H9** custom illustration centrepiece | one hand-built SVG (or pure-CSS art) as the single illustrative element | the thing itself can be drawn (the loaf, the instrument) and photography is wrong |

## Section heads — S1 … S5

| Id | Shape | Reach for it when |
|---|---|---|
| **S1** left-margin numbered | narrow left column `01 — LABEL`, wide right column heading + content | **opt-in only** — genuinely editorial / foundry briefs, or asked for by name |
| **S2** hanging | heading floats above the section in negative space; no rule, no border | most brand pages — the quiet default |
| **S3** sticky pinned | heading stays in view while content scrolls beneath | long reference sections, comparison tables (offset by `--banner-height` under a sticky nav) |
| **S4** inline, no break | a small-caps phrase that emerges inside the body flow | long-form prose, letters |
| **S5** bottom-anchored | the label sits *below* the section's content | inverted hierarchy on purpose; galleries, specimens |

## Feature blocks — F1 … F6

| Id | Shape | Reach for it when |
|---|---|---|
| **F1** bento | asymmetric grid of 6–12 tiles in mixed spans | tiles carry genuinely different weights of real content (reflexive bento is AR-45-class slop) |
| **F2** sticky scroll stack | sticky left pane, scrolling right pane cycling through captures | 3–5 related product details worth cinematic pacing |
| **F3** tabular spec sheet | each row a feature: name · value · footnote; hairlines; tabular numerals | comparable content — specs, plans, capabilities |
| **F4** step sequence | numbered stages flowing vertically (`1.0 → 2.0 → 3.0`) | a **real** sequence over time (three round-icon steps that aren't a sequence are AR-11) |
| **F5** annotated screenshot | one capture centre-stage with margin labels or numbered pins | a dense UI whose value is in the details |
| **F6** product card grid | image · name · price · one micro-action per card | a shop floor — products, not features |

## CTAs — C1 … C4

| Id | Shape | Reach for it when |
|---|---|---|
| **C1** outlined chip | bordered transparent button with a verb that names the action | secondary actions; product register |
| **C2** inline form as CTA | the CTA *is* the form — one field + submit beside it | the action is "give us an email / a URL"; newsletters, waitlists (honest reassurance copy, AR-84) |
| **C3** typographic link | a word, an arrow, a 1 px underline; no box | editorial and luxury registers; one per fold |
| **C4** sticky bottom bar | a bar pinned to the viewport bottom with the CTA + one reassurance line | long pages where the action must stay reachable; 44 px floor |

## Proof — T1 … T4

| Id | Shape | Reach for it when |
|---|---|---|
| **T1** pull-quote with marginalia | quote in the wide column, attribution + source in the margin | one strong **real** quote with a linkable source |
| **T2** logo wall, hairline | monochrome logos separated by hairlines, no boxes | 6–8 real customers with permission to show the mark |
| **T3** single huge quote | one quote, set big, a whole section | the quote is better than anything the brand could say |
| **T4** numbered stat strip | 3–5 real stats with qualifiers, tabular numerals | **sourced** numbers only; an "avatar stack + 12k" strip is AR-83 |

## Footers — Ft1 … Ft8

| Id | Shape | Reach for it when |
|---|---|---|
| **Ft1** mast-headed | wordmark + tagline anchor one band; a few links beside; address/licence below | the editorial default |
| **Ft2** inline rule, single line | one line of credits · address · copyright under a hairline | small sites, product pages, modern-minimal |
| **Ft3** index-style category list | 3–4 short small-caps columns of links | a genuine docs root or hub with a sitemap — otherwise the 4-column `Product / Company / Resources / Legal` fingerprint (AR-82); default away |
| **Ft4** dense typographic | one block of small monospace credits / references / licence | colophon energy; editorial, terminal |
| **Ft5** statement | one large display sentence dominates; links and copyright muted beneath | brand-forward closes; atmospheric |
| **Ft6** letter close | `Yours, the team. 2026.` with an optional postscript | letters, founder notes, personal sites |
| **Ft7** newsletter-first | the form is the primary element; everything else 12 px beneath | publications where the subscription *is* the relationship |
| **Ft8** marquee scroll | a slow repeating tagline line (`STUDIO · 2026 ·`) — pausable, reduced-motion still | sport, fashion, brand-forward agencies (AR-62 pause rules apply) |

**Routing by genre:** editorial **Ft1** → Ft2, Ft4, Ft6, Ft7 · modern-minimal **Ft2** → Ft1, Ft5 ·
atmospheric **Ft5** → Ft1, Ft2 · playful **Ft8** → Ft5, Ft3 · terminal **Ft4** → Ft2 · docs **Ft3** → Ft1.

---

## Variation knobs — the second axis of variety

Two pages built on the same archetype must not be identical. Each archetype has 2–3 knobs; pick one
value per knob per build and **state the knob deltas** when an archetype repeats at the user's
request (*"same H2, ratio 7/5 was 6/6, divider hairline was negative space"*). Examples: H1 display
size (xxl · xl) × alignment (left-bias · centred · right-bias) × underlay (none · rule above · rule
below); H2 ratio (7/5 · 6/6 · 5/7) × right side (photo · proof column · pull-quote) × divider; F1 tiles
(4 · 6 · 7 · 9) × spans (regular · irregular · mosaic) × border (hairline · accent corners · none); N5
width × backdrop × anchor; Ft5 sentence width (28 · 38 · 50 ch) × wordmark position × rule. Picking the
same knob values across two builds is the same templating as picking the same archetype.

## Mobile collapse — the rule every archetype obeys

Below **60 rem** multi-column grids collapse to one column, tilts and edge-clips drop (a clipped
H7 at 375 px reads as broken), sticky panes unstick. Below **40 rem** display sizes step down, margin
labels move inline, annotations consolidate into a legend, side-rail and masthead navs collapse
behind a disclosure. Image-bearing grid tracks use `minmax(0, 1fr)`, never bare `1fr`; display
headings get `overflow-wrap: anywhere; min-width: 0`; every hit target ≥ 44 px; `loading="lazy"`
never on the LCP element at any viewport (AR-74). Full rules: `responsive-design.md`.
