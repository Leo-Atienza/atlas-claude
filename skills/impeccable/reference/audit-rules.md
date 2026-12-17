# Audit Rules — Deterministic Anti-Slop Detector Pass

Purpose: a deterministic, mechanical detector sweep run on UI code before it is ever shown.
Run it at **craft Step 4a** (immediately after the Step 4 visual-iteration build, before
presenting anything). Also the mechanical pre-pass referenced by the **polish pass (`polish-pass.md`, `/impeccable polish`)**
and **design-check (SK-127)**. **Zero hits on BLOCK rules are required before presenting.**
ADVISORY hits must be fixed or explicitly justified in the delivery notes.

Rules adapted from pbakaus/impeccable @ 1863a44b23bfcf28e5990c0068a0603995ab1e29 (Apache-2.0). Full ledger: ../NOTICE.md

**True rule count: 110** — 41 adapted from upstream (22 slop / 15 quality / 4 provider-gated;
upstream IDs kept in backticks) + 7 ATLAS additions (AR-42, AR-43–46 and AR-48 = the 2026 tells in
section G, and AR-47 hero-subject-mismatch, added 2026-07-17) + 22 mechanical gates distilled from
hallmark and taste-skill (AR-49–70 = section H, added 2026-08-19) + 5 mechanism gates from the
2026-09 upgrade (AR-71–75 = section I: stamp, token contract, LCP/INP) + 11 TELLS.md deltas
(AR-76–86 = section J, unslop-ui `f954aaf`) + 1 eyeball rule (AR-87 product-clone, in the
Visual-judgment subset) + 3 data-robustness detectors (AR-88–90 = section K, emilkowalski/skills
break-ui `2d22863`, added 2026-10-19) + 6 real-build bugs (AR-91–96 = section L, juliobsz/skills) and
2 animation-cost detectors (AR-97–98 = section M, emilkowalski/skills), added 2026-10-21, + 8 WCAG 2.2 detectors (AR-99–106 = section N, jakubkrehel/skills + addyosmani/web-quality-skills), added 2026-11-06, + 4 rendered-output tells (AR-107–110 = section O, yetone/kill-ai-slop + mengto/skills), added 2026-11-24. Severity mapping: BLOCK = upstream standard severity; ADVISORY = upstream `advisory`
or an ATLAS heuristic that needs runtime confirmation. The 4 upstream provider-gated rules
(3 `--gpt`, 1 `--gemini`) are included because their patterns generalize beyond one model;
origin is marked on each. Split: **83 mechanically detectable** (Grep sheet below),
**11 runtime/eyeball-only** (Visual-judgment subset below — AR-68, AR-69 and AR-87 are pure
eyeball rules; AR-55, AR-57 and AR-109 do have grep locators, but the locator only finds candidates and the
actual judgement is read by eye). NB several current-year tells are
ALREADY covered — badge-above-H1 = AR-09, numbered "01/02/03" rows = AR-11, and the
Space Grotesk / Geist / Instrument Serif fonts are each already a BLOCK under AR-14.

**Root cause, stated once** (from unslop-ui's `TELLS.md`, adopted 2026-09-07): **uniformity +
unconsidered defaults** — one card recipe, one button pair, one font, one radius, one shadow, one
centred-section template, one accent at one lightness, applied to every piece of content. Every
rule below is an instance of it. This file stays *negative* on purpose; the positive counterweight
— the liveliness dials, the six-axis critique, the decision ledger — lives in
[build-ledger.md](build-ledger.md) and runs **before** this sweep, so a known weakness never enters it.

---

## A — AI-tells

- **AR-01** `side-tab` BLOCK — = BAN 1, see SKILL.md `<absolute_bans>`. Detector: one side border ≥2px wider than the other sides, non-neutral color (RGB channel spread ≥30); a left/right side fires at `radius > 0` OR `width >= 3`.
- **AR-02** `border-accent-on-rounded` BLOCK — Detector: top/bottom accent border on a rounded element, `radius > 0 && width >= 2`.
  Fix: remove the border or the border-radius.
- **AR-03** `gradient-text` BLOCK — = BAN 2, see SKILL.md `<absolute_bans>`. Detector: `background-clip: text` (incl. `-webkit-`) with a gradient within ±200 chars, or `bg-clip-text` + `bg-gradient-to-*` on the same line.
- **AR-04** `ai-color-palette` BLOCK — Detector: text chroma ≥50 at hue 260–310 on h1–h3 or ≥20px text; gradient stops at hue 260–310 (purple) or 160–200 (cyan); neon text (chroma ≥80, those hues) on background luminance <0.1; known hex tells (grep sheet).
  Fix: distinctive intentional palette — no purple/violet gradients, no cyan-on-dark.
- **AR-05** `cream-palette` BLOCK — Detector: body/html background where `min(r,g,b) >= 209` AND `r >= g >= b` AND `6 <= (r - b) <= 48`; Tailwind `bg-amber-50/100`, `bg-orange-50/100`, `bg-yellow-50`, `bg-stone-50/100/200`; token names `--paper/--cream/--sand/--bone/--linen/--parchment`.
  Fix: background from a deliberate palette, not the safe warm off-white.
- **AR-06** `dark-glow` BLOCK — Detector: dark page background (all RGB channels <100, or Tailwind `bg-{gray|slate|zinc|neutral|stone}-{800,9xx}`) AND a `box-shadow` whose color has channel spread ≥30 and blur >4px.
  Fix: subtle purposeful lighting, or skip the dark theme.
- **AR-07** `icon-tile-stack` BLOCK — Detector: previous sibling of h1–h6 that is 32–128px on both axes, aspect 0.7–1.4, visible bg/border, radius < width/2 (excludes circular avatars), containing a smaller `<svg>`/icon.
  Fix: side-by-side icon + heading, or icon in flow without its own container.
- **AR-08** `italic-serif-display` BLOCK — Detector: italic serif h1 (h2 if ≥48px) at ≥48px, face in the known-serif set or stack ending in generic `serif`.
  Fix: set roman or use a non-serif display face (a genuine editorial register may justify it — judge context).
- **AR-09** `hero-eyebrow-chip` BLOCK — Detector: tiny label directly above the h1, text 2–60 chars, font-size ≤14px; branch A: uppercase + letter-spacing ≥1.6px; branch B: weight ≥700 + chromatic accent color.
  Fix: drop the eyebrow, fold the kicker into the headline, or make it a breadcrumb.
- **AR-10** `repeated-section-kickers` ADVISORY — Detector: ≥3 eyebrow-style labels (AR-09 gates) above h2–h6 across one page.
  Fix: stronger structure, artifacts, imagery, or a deliberate named brand system.
- **AR-11** `numbered-section-markers` ADVISORY — Detector: ≥3 distinct zero-padded numbers (01–12) in page text with ≥2 sequential steps.
  Fix: numbers only when the section IS a real sequence; otherwise a different cadence.
- **AR-12** `gpt-thin-border-wide-shadow` ADVISORY (upstream gated `--gpt`) — Detector: ≥2 visible borders each ≤1.5px (alpha ≥0.28) + box-shadow max blur ≥16px (alpha ≥0.12).
  Fix: commit to one — defined edge OR soft elevation, never both as decoration.
- **AR-13** `repeating-stripes-gradient` ADVISORY (upstream gated `--gpt`) — Detector: `repeating-linear/radial/conic-gradient` used as surface decoration.
  Fix: deliberate texture or plain surface.

## B — Typography

- **AR-14** `overused-font` BLOCK — Detector: primary face in the monoculture set: Inter, Roboto, Open Sans, Lato, Montserrat, Arial, Helvetica, Fraunces, Instrument Sans/Serif, Geist (+Sans/Mono), Mona Sans, Plus Jakarta Sans, Space Grotesk, Recoleta.
  Fix: run SKILL.md `<font_selection_procedure>` (brand fonts allowed on their own domains).
- **AR-15** `single-font` BLOCK — Detector: exactly one non-generic family across the whole page (page ≥20 elements / file ≥20 lines; generic tokens excluded).
  Fix: pair a distinctive display face with a refined body face.
- **AR-16** `flat-type-hierarchy` BLOCK — Detector: ≥3 distinct font sizes whose max/min ratio < 2.0.
  Fix: fewer sizes, more contrast (≥1.25 between steps).
- **AR-17** `oversized-h1` BLOCK — Detector: h1 ≥72px AND text ≥40 chars (runtime also requires viewport dominance: height ≥28vh or area ≥25%).
  Fix: set long headlines smaller or tighten the copy (punchy 1–2-word headlines at that size are fine).
- **AR-18** `extreme-negative-tracking` BLOCK — Detector: letter-spacing ≤ -0.05em on text >20 chars (Tailwind `tracking-tighter` = -0.05em, exactly at the line).
  Fix: tighten display type optically (-0.02 to -0.03em), not destructively.
- **AR-19** `tight-leading` BLOCK — Detector: line-height/font-size ratio < 1.3 on non-heading text >50 chars.
  Fix: 1.5–1.7 for body text. Heading/display line-height of 1.05–1.2 is correct typography, NOT a violation — the grep cannot tell headings from body, so heading-vs-body is a visual-judgment call: confirm any hit by eye and only rewrite leading on body copy.
- **AR-20** `justified-text` BLOCK — Detector: `text-align: justify` without `hyphens: auto`.
  Fix: left-align body text, or enable `hyphens: auto`.
- **AR-21** `tiny-text` BLOCK — Detector: body content <12px with >20 chars (skips sub/sup/code/kbd/caption/figcaption and UI contexts: buttons, nav, footer, badge/chip/pill/tag/label/meta, uppercase labels).
  Fix: ≥14px body minimum, 16px ideal.
- **AR-22** `all-caps-body` BLOCK — Detector: `text-transform: uppercase` on non-heading text >30 chars.
  Fix: reserve uppercase for short labels and headings.
- **AR-23** `wide-tracking` BLOCK — Detector: letter-spacing > 0.05em on non-uppercase text >20 chars.
  Fix: wide tracking only for short uppercase labels.
- **AR-24** `line-length` BLOCK (runtime-only) — Detector: text element rendering >~80 chars/line (estimate `rect.width / (fontSize * 0.5)`, threshold lineMax+5; applies to p/li/td/th/dd/blockquote/figcaption).
  Fix: `max-width: 65ch`–`75ch` on text containers.

## C — Layout & spacing

- **AR-25** `nested-cards` BLOCK (runtime-only) — Detector: card-like element (shadow|border + radius|bg, ≥10 chars text, not positioned/popover) with a card-like ancestor; only the innermost is flagged.
  Fix: flatten — spacing, typography, dividers instead of nested containers.
- **AR-26** `monotonous-spacing` BLOCK — Detector: ≥10 spacing values (padding/margin/gap px, rem×16, Tailwind scale ×4) rounded to 4px buckets; one bucket >60% of all values AND ≤3 unique non-zero values.
  Fix: tight groupings for related items, generous separations between sections.
- **AR-27** `cramped-padding` BLOCK — Detector: text inside a visible boundary with padding below threshold — vertical: max(4px, fontSize×0.3); horizontal: max(8px, fontSize×0.5) — or a container whose text-bearing children sit flush (≤2px padding, no child insulation ≥4px) against a visible border/bg.
  Fix: ≥8px (ideally 12–16px) padding inside bordered/outlined/colored containers.
- **AR-28** `body-text-viewport-edge` BLOCK (runtime-only) — Detector: `<p>`/`<li>` >40 chars, width >50% viewport, rect.left <16px or rect.right > viewport−16px, no own bg, not in nav/header.
  Fix: container with ≥16px (ideally 24–32px) horizontal padding, or `max-width` + `mx-auto`.
- **AR-29** `text-overflow` BLOCK (runtime-only) — Detector: element with direct text where `scrollWidth − clientWidth ≥ 16px` and no scroll region on itself or ancestors.
  Fix: let text wrap, constrain widths, or a deliberate scroll affordance; test heading copy at every breakpoint.
- **AR-30** `clipped-overflow-container` BLOCK — Detector: `overflow: hidden|clip` (non-scroll) container wrapping an absolute/fixed descendant that escapes or implies escape (negative/100% inset); skips carousels/marquees/sliders and decorative children.
  Fix: `overflow: visible`, native `<dialog>`/popover API, `position: fixed`, or a portal.

## D — Accessibility

- **AR-31** `low-contrast` BLOCK (runtime-only) — Detector: WCAG AA failure — contrast < 4.5:1 body, < 3:1 large text (≥24px, or ≥18.67px bold ≥700); effective bg resolved by ancestor walk, gradient worst-case stop.
  Fix: bump body color toward the ink end of the ramp.
- **AR-32** `gray-on-color` BLOCK — Detector: achromatic text (chroma <20, luminance 0.05–0.85) on chromatic bg (chroma ≥40; every gradient stop chromatic).
  Fix: darker shade of the background's own hue, or transparency of the text color.
- **AR-33** `skipped-heading` BLOCK — Detector: heading level jumps >1 in document order (h1 → h3 with no h2).
  Fix: sequential heading hierarchy — screen readers navigate by outline.
- **AR-34** `broken-image` BLOCK — Detector: `<img>` with empty/`#`/whitespace src, or no src attribute at all.
  Fix: real images, generated assets, or remove the tag.

## E — Motion

- **AR-35** `bounce-easing` BLOCK — Detector: animation-name matching bounce/elastic/wobble/jiggle/spring; Tailwind `animate-bounce`; overshoot `cubic-bezier` with y1 or y2 outside [-0.1, 1.1].
  Fix: exponential ease-out (quart/quint/expo) — real objects decelerate smoothly.
- **AR-36** `layout-transition` BLOCK — Detector: `transition`/`transition-property` listing width/height/min-/max- variants/padding/margin (a bare `all` is NOT flagged).
  Fix: transform + opacity; `grid-template-rows` for height animation.
- **AR-37** `image-hover-transform` ADVISORY (upstream gated `--gemini`) — Detector: `img…:hover { transform: scale|rotate|translate|matrix|skew }` or Tailwind `hover:scale-/rotate-/translate-/skew-` on an `<img>` class (incl. group-hover).
  Fix: animate the card's background, border, or shadow — never the image, never via the image's parent.

## F — Content

- **AR-38** `em-dash-overuse` BLOCK — Detector: ≥5 em-dashes (— or `--` followed by non-space) in stripped body text (upstream prose says "more than two"; the code threshold is 5 — 5 governs).
  Fix: commas, colons, periods, parentheses.
- **AR-39** `marketing-buzzword` BLOCK — Detector: any of 28 SaaS phrases in body text (streamline your, empower your, supercharge your, unleash your/the power, leverage the power, built for the modern, trusted by leading/the world, best-in-class, industry-leading, world-class, enterprise-grade, next-generation, cutting-edge, transform your business, revolutionize, game-changer/changing, mission-critical, best of breed, future-proof, seamless experience, seamlessly integrate, drive engagement/growth/results, harness the power).
  Fix: a specific verb and noun that says what the product literally does.
- **AR-40** `aphoristic-cadence` BLOCK — Detector: ≥3 total per page of manufactured contrast `Not a/an X. Y.` OR short rebuttal `Sentence. No/Just y.`
  Fix: make the specific claim instead — once is fine; the pattern is the tell.
- **AR-41** `theater-slop-phrase` ADVISORY (upstream gated `--gpt`) — Detector: `\b\w+\s+theater\b` in body text.
  Fix: say plainly what the thing does or does not do.
- **AR-42** `placeholder-copy` BLOCK (ATLAS addition) — Detector: lorem-ipsum text, bracketed placeholders (`[placeholder]`, `[TODO]`, `[your X here]`), or TODO/FIXME/TBD stand-in copy in rendered text.
  Fix: write the real copy before presenting — this is the teeth of the real-content rule; never ship stand-in text.

## G — 2026 tells (ATLAS additions)

Net-new patterns the upstream 41 + AR-42 don't reach. All ADVISORY (heuristic + runtime-confirmed), so they never block on a false positive. Deliberately NOT added: a "Space Grotesk + Instrument Serif + Geist triad" rule — each face is already an AR-14 BLOCK on its own, so a triad rule would be redundant.

- **AR-43** `caps-label-overuse` ADVISORY — Detector: ≥5 elements per page with uppercase styling on SHORT text (≤30 chars — the length AR-22 deliberately does NOT block). One or two genuine labels are fine; a page peppered with tiny all-caps chips is the 2026 tell.
  Fix: reserve uppercase for 1–2 real labels; vary the cadence (sentence-case kickers, weight, size).
- **AR-44** `emoji-nav-icon` ADVISORY — Detector: an emoji glyph used as a UI icon inside `<nav>`/`<aside>`/sidebar/menu markup. Emoji-as-icon reads as unfinished and renders inconsistently across platforms.
  Fix: one real icon family (Lucide / Phosphor / Tabler), single stroke weight — see imagery-and-assets.md.
- **AR-45** `identical-feature-card-grid` ADVISORY (runtime/eyeball) — Detector: ≥3 sibling cards each = icon + heading + blurb, same size, in one row/grid (the interchangeable "feature-card wall"). AR-07 flags a single icon-tile; this is the *repetition*, which needs the rendered DOM to confirm uniformity.
  Fix: vary the cards (bento sizes, real imagery, different content shapes), or drop the grid for prose + one strong artifact.
- **AR-46** `dark-muted-low-contrast` ADVISORY — Detector (two-step, like AR-06): a dark surface (`bg-{gray|slate|zinc|neutral|stone}-{900,950}`, or an all-channel-<60 bg) AND muted body text at `text-{…}-{400,500,600}`. The most-measured 2026 dark-mode tell: muted gray on near-black drops below AA.
  Fix: lift muted text toward the light end on dark surfaces; confirm ≥4.5:1 at runtime (AR-31).
- **AR-48** `no-imagery` ADVISORY — Detector (**rendered output — never page source**): a complete rendered page carrying **zero** depictive imagery — no `<img>`/`<picture>`/`<video>`/`<canvas>`, no CSS `background-image: url(…)`, and no `<svg>` at illustration scale (≥64px on either axis; icon-size SVGs do NOT rescue a page). Icons and pure CSS/gradient decoration are not imagery. **Run it on built HTML or the live DOM.** Source-grepping page files is measurably wrong for any component-composed app: verified 2026-08-18 on a real Next project, a grep over `app/**/page.tsx` flagged 6 of 8 pages while the imagery actually lived in composed components — the same check over `.next/server/app/*.html` correctly cleared the two pages that render images and flagged the five that genuinely don't. **Exclude framework error pages** (`_not-found`, `_global-error` and equivalents) — imageless is correct there. The complaint this encodes: a page with no screenshot, illustration, photo, or logo reads as generic and machine-made regardless of how clean its type and spacing are — every other rule here is *negative* (don't do X), so a page can pass the other 47 and still fail this one. **ADVISORY, never BLOCK**: dashboards, dev tools, docs, and anything with no photographable subject legitimately run text-only — `imagery-and-assets.md` sanctions abstract SVG/CSS composition for exactly those. Confirm the context before acting.
  Fix: add the real artifact — product screenshot, the actual thing, a commissioned or sourced photo, or an illustration-scale SVG composition per `imagery-and-assets.md` (which also carries the non-negotiable attribution rule: no attribution, no image). One strong image beats three decorative ones.

## H — mechanical gates (distilled 2026-08-19)

Twenty-two detectors distilled from two external anti-slop rule-sets — `nutlope/hallmark` (MIT, `13ac0ec`)
and `Leonxlnx/taste-skill` (MIT, `dfb6f9f`). Neither skill was vendored: both are competing *entry points* to
impeccable and adopting either wholesale would create two authorities for one job. What travelled is only the
part this file exists for — rules stated as something you can **count or grep**, not taste assertions.

Rules already covered upstream were deliberately dropped rather than restated: gradient text (AR-03), AI-purple
(AR-04), Inter-as-default (AR-14), nested cards (AR-25), animating layout properties (AR-36), em-dashes
(AR-38), placeholder names (AR-42), emoji-as-icon (AR-44), the feature-card wall (AR-45). Where a source rule
*extends* an existing one rather than duplicating it, the entry says so.

Numbering continues at AR-49. AR-47 (`hero-subject-mismatch`) and AR-48 (`no-imagery`) were already taken —
AR-47 lives in the Visual-judgment subset rather than a lettered section, which is easy to miss when scanning
for the next free id. Check *both* places before adding a rule.

- **AR-49** `transition-all` BLOCK — Detector: `transition: all`, `transition-property: all`, or Tailwind `transition-all`. Explicitly the case AR-36 excludes ("a bare `all` is NOT flagged") — so this is a gap, not a duplicate. `all` animates every animatable property including layout ones, which is both a jank source and an admission nobody chose what should move.
  Fix: name the properties — `transition: opacity 150ms, transform 150ms`.
- **AR-50** `uniform-hover-scale` ADVISORY — Detector: the same hover-scale utility (`hover:scale-105`, `hover:scale-110`, or a CSS `:hover { transform: scale(…) }` with an identical factor) on ≥3 elements that are not siblings in one list. One scale on one interactive family is a decision; the same scale on cards *and* buttons *and* logos is a reflex.
  Fix: differentiate — cards lift by shadow/border, buttons compress on `:active`, media stays still (AR-37). **Extended 2026-09 (TELLS.md):** the `hover:-translate-y-1 hover:shadow-lg` *lift* on every card is the same reflex in another costume — same threshold (≥3 non-sibling elements sharing one lift); reserve motion for genuinely clickable elements.
- **AR-51** `stacked-hover-effects` ADVISORY — Detector: a single `:hover` rule changing ≥3 of {transform, box-shadow, background, color, border-color, filter}. Piling channels reads as unfinished, not rich.
  Fix: one primary channel plus at most one supporting one.
- **AR-52** `focus-ring-transition` BLOCK — Detector: `outline`, `outline-color`, `outline-offset`, or `box-shadow` named in a `transition`/`transition-property` on a rule that also carries `:focus-visible`/`:focus`. A focus ring that fades in delays the one signal a keyboard user needs immediately.
  Fix: transition nothing on focus; let the ring appear instantly. Transition the hover channel instead if you want motion.
- **AR-53** `zero-chroma-neutral` ADVISORY — Detector: `oklch(<L> 0 <H>)` or `oklch(<L> 0)` on a surface/neutral token. Pure-grey neutrals read as flat and un-art-directed next to hue-tinted ones.
  Fix: tint every neutral toward the brand anchor hue — chroma ≥0.005. **Genre-scoped (2026-09):** in the `modern-minimal` genre ([build-ledger.md](build-ledger.md) § 3 — the Stripe / Linear / ElevenLabs school) zero-chroma neutrals are legitimate and this rule is a no-op; in every other genre it stands. The stamp's `genre:` decides mechanically — no judgment call.
- **AR-54** `off-scale-spacing` ADVISORY — Detector: `padding`/`margin`/`gap` with a px value not divisible by 4 and not `1px`/`2px` (hairlines). An arbitrary `padding: 17px` means the value was typed, not chosen from a scale.
  Fix: snap to the spacing scale. If a value genuinely needs to be off-scale, it needs a comment saying why.
- **AR-55** `input-state-incomplete` BLOCK — Detector (any ONE fails): (a) `border-width` differs between an input's default and its `:focus`/`:hover`/error rule — changes must go to color/outline/shadow, since width shifts layout; (b) the focus indicator is built from `border` rather than `outline`; (c) an input and its sibling submit button have different declared heights; (d) a helper/error text slot with no reserved `min-height` (an appearing error shoves the page down); (e) `:disabled` signalled by `opacity` alone, without `cursor: not-allowed` and the real `disabled`/`aria-disabled` attribute.
  Fix: see `interaction-design.md`. Inputs are where almost-right UIs are most visibly almost-right.
- **AR-56** `overflow-hidden-page-edge` BLOCK — Detector: `overflow-x: hidden` (or `overflow: hidden`) on `html` or `body`. `hidden` makes the element a scroll container, which silently breaks `position: sticky` and fixed descendants; `clip` does not.
  Fix: `overflow-x: clip` on **both** `html` and `body`. Then confirm no horizontal scroll appears anywhere from 320px to 1920px — a page that scrolls sideways on one breakpoint is broken, not "mostly fine".
- **AR-57** `flex-row-stretch-baseline` ADVISORY — Detector: a `display:flex` row mixing elements of different intrinsic height (button + text, icon + label, `<mark>` + body) with no `align-items` declared. The default is `stretch`, which quietly makes a button taller than the text beside it.
  Fix: `align-items: center` on the row, `line-height: 1` on the intrinsic-height items.
- **AR-58** `font-family-overload` BLOCK — Detector: >3 distinct `font-family` values on one page. Display + body + one outlier (wordmark / hero stat / pull-quote) is the ceiling. Same family at different weights counts once; mono counts as a family whenever it appears outside code.
  Fix: drop the fourth back to the body or display face. Complements AR-15 (`single-font`) from the opposite side — one face is under-designed, four is undisciplined.
- **AR-59** `italic-heading` BLOCK — Detector: `font-style: italic` (or Tailwind `italic`) on `h1`–`h6`, a hero/section title class, a wordmark, or an `<em>`/`<i>` *inside* a heading. **Extends AR-08**, which fires only on italic *serif* display at ≥48px; the tell is broader than serif and broader than the hero — the single italicised emphasis-word inside an otherwise upright headline is its most common form.
  Fix: headings are roman. Emphasis comes from weight, accent colour, or a drawn underline. Italic stays in running body copy.
- **AR-60** `italic-descender-clip` BLOCK — Detector: an italic word containing `g j p q y` inside a display-size heading whose rule sets `leading-none`, `leading-[1]`, or `line-height: 1`. Italic descenders overshoot the em box and get clipped by the element's own bounds — the kind of defect that survives review because it only shows on certain words.
  Fix: `line-height: 1.1` minimum on the wrapper, plus ~`0.25rem` bottom padding reserve. Then look at it.
- **AR-61** `undescribed-decorative-svg` BLOCK — Detector: an `<svg>`, `<canvas>`, or decorative `<figure>` with no `aria-hidden="true"`, no `aria-label`, no `<title>`, and no `role`. Hand-built CSS/SVG art needs either an accessible name or an explicit hide; screen readers otherwise announce nothing or announce noise.
  Fix: `aria-hidden="true"` when purely decorative; a real `aria-label`/`<title>` when it carries meaning.
- **AR-62** `carousel-no-pause` BLOCK — Detector: auto-advancing content (`setInterval`/`setTimeout` driving a slide/banner/stat index, an `animation` on a marquee track, or an autoplay carousel prop) with no pause-on-hover **and** pause-on-focus, and no pause control. This is WCAG 2.2.2 (Pause, Stop, Hide), not a preference.
  Fix: pause on hover and on focus, or ship a visible pause control. Honour `prefers-reduced-motion` as well.
- **AR-63** `pure-black-white-base` ADVISORY — Detector: `#000`/`#000000`/`black` or `#fff`/`#ffffff`/`white` used as a page or large-surface background. Pure black raises halation against light text; pure white is the un-chosen default.
  Fix: near-black/near-white tinted toward the brand hue. **Genre-scoped (2026-09):** pure `#fff` paper is legitimate in the `modern-minimal` genre — the stamp's `genre:` decides, mechanically; true-black OLED-intent designs remain a stated exception in any genre. Elsewhere it stands.
- **AR-64** `scroll-cue` BLOCK — Detector: rendered copy matching `scroll` used as an instruction — `Scroll`, `Scroll down`, `Scroll to explore`, `↓ scroll`, or a bare chevron/arrow labelled with it. Users know how to scroll; the cue exists only to fill the bottom of an over-tall hero.
  Fix: delete it. If the fold genuinely hides that content exists, fix the hero height instead (see AR-65).
- **AR-65** `viewport-height-hero` BLOCK — Detector: `h-screen`, `min-h-screen`, or `height/min-height: 100vh` on a hero or full-height section. On mobile Safari `100vh` excludes the retracting address bar, so the section jumps as the user scrolls.
  Fix: `100dvh` (`min-h-[100dvh]`). Use `min-height`, never `height`, so content taller than the viewport still fits.
- **AR-66** `scroll-event-listener` BLOCK — Detector: `addEventListener('scroll'` or `onScroll` used to drive animation or layout. Scroll events fire off the compositor and on the main thread; they are the standard cause of janky scroll-linked motion.
  Fix: `IntersectionObserver` for enter/exit, CSS scroll-driven animations (`animation-timeline`) where supported, or ScrollTrigger / `useScroll` — see `scroll-storytelling.md`.
- **AR-67** `version-label-decor` ADVISORY — Detector: rendered copy matching a version or build stamp used decoratively — `v1.4.2`, `Build 0048`, `BETA`, `V0.6`, `INVITE-ONLY` — in a hero, footer, or nav of a marketing page. Borrowed product-surface texture that says nothing true.
  Fix: delete, unless the page genuinely *is* a launch or changelog and the number is real.
- **AR-68** `duplicate-cta-intent` ADVISORY — Detector: ≥2 CTAs on one page whose labels resolve to the same intent — "Get in touch" + "Let's talk", "Get started" + "Start free". Repetition of intent under different words reads as indecision and splits the click.
  Fix: one primary intent per page, repeated verbatim if it must appear twice. A genuine second intent gets genuinely different words.
- **AR-69** `split-header-explainer` ADVISORY — Detector: a section header laid out as a two-column row with a large headline left and a small explanatory paragraph right (a flex/grid row whose only children are a heading and a short `<p>`). One of the most-repeated LLM section headers.
  Fix: stack them — headline, then the line beneath it. Reserve the two-column split for content that is genuinely parallel.
- **AR-70** `premium-consumer-palette` ADVISORY — Detector: the warm-artisan default — background in `#f5f1ea #f7f5f1 #fbf8f1 #efeae0 #ece6db #faf7f1 #e8dfcb` **and** an accent in the brass/clay/oxblood/ochre family `#b08947 #b6553a #9a2436 #9c6e2a #bc7c3a #7d5621`, typically with espresso near-black text `#1a1714 #1a1814 #1b1814`. **Extends AR-05**, which catches the warm off-white *background* alone; the tell is the full three-part combination, which is what every LLM reaches for on cookware / wellness / artisan / heritage / DTC-home briefs.
  Fix: pick a different family and commit — cold luxury (silver/chrome/smoke), forest (deep green + bone + amber), or anything the brand actually justifies. Rotate between projects; reusing one palette across every premium-consumer build makes each brand invisible. **Sage axis (2026-09, TELLS.md):** the *anti*-purple "calm" combo — a `#faf8f4`-class cream ground + a **sage** secondary (`#a3b18a #9caf88 #b5c4a0 #8a9a7b #a8b5a0`-adjacent) + charcoal — is its own template now. Same ADVISORY when the ground half hits with a sage secondary; same fix — a less-defaulted secondary (terracotta, ochre, oxblood, ink-blue) and real value contrast. The rotation ledger's `palette-family` axis is the cross-project half of this rule.

## I — 2026-09 mechanism gates (ATLAS additions)

Five gates that make the 2026-09 mechanisms enforceable — memory ([build-ledger.md](build-ledger.md)),
the token contract ([design-contract.md](design-contract.md)) and the performance budget
(`scripts/check-perf-budget.mjs`, craft step 4e). Numbering continues at AR-71; AR-47 and AR-48 still
live outside the lettered sections (see the section-H note) — check both places before adding a rule.

- **AR-71** `stamp-missing` BLOCK — Detector: the build's primary stylesheet carries no `/* impeccable · archetype: … */` (page) or `/* impeccable · component: … */` (component) comment block. A build with no stamp has no memory: the next run cannot rotate against it and the ledger cannot record it. `rotation-ledger.mjs record` exits 1 on it.
  Fix: write the stamp per `build-ledger.md` § 1 — archetype · genre · register · palette-family · fonts · parts · dials · critique · gates — then `record`.
- **AR-72** `token-improvisation` BLOCK — Detector: a colour literal (`#hex`, `oklch()`, `oklab()`, `rgb()`/`rgba()`, `hsl()`/`hsla()`, `color-mix()`) or a bare `font-family: "<face>"` declared **outside** the token block (`:root`, `@theme`, `[data-theme=…]`, `.dark`, the `prefers-color-scheme` block); Tailwind arbitrary values `bg-[#…]` / `text-[oklch(…)]` / `font-[…]` count. The single most-measured tell of the 2026-09 sweep (19 invented hex values → 0 once a contract governed the build).
  Fix: lift the value into the token block as a named variable, then reference it (`var(--color-warning)`); on a contract-managed project, stop and ask instead (`design-contract.md` § 2).
- **AR-73** `lcp-element-hidden-at-load` BLOCK — Detector: an `opacity: 0` / `clip-path` / `visibility: hidden` / `transform: translate…` entrance (an `animate-*` / `data-reveal` / `.io` reveal class, `@starting-style`, an IntersectionObserver-gated class) on an element that could be the largest in **any** viewport — the hero image/video, the h1, the first section's dominant block. LCP is breakpoint-relative (KNOWLEDGE-185): an element harmless on desktop can BE the mobile LCP, and any entrance on it eats seconds under throttle. The highest-yield perf rule in the sheet.
  Fix: the LCP candidate at every breakpoint renders at full opacity on first paint; choreograph the *siblings* around it, or animate a decorative layer, never the largest element.
- **AR-74** `lcp-media-deprioritised` BLOCK — Detector: the hero `<img>`/`<picture>`/`next/image` `<Image>` carries `loading="lazy"`, lacks `fetchpriority="high"` (JSX `fetchPriority`; Next 16 docs: `loading="eager"` or `fetchPriority="high"`, or `preload` for a single LCP image — `priority` is deprecated since Next 16), or a `<video>` hero has no `poster`; the LCP resource is not discoverable in the initial HTML (JS-injected `data-src`, a CSS `background-image` hero photo).
  Fix: `fetchpriority="high"` + eager on the one LCP image, `preload` where the framework needs it, a `poster` on every hero video, the resource in the initial HTML.
- **AR-75** `unbounded-main-thread-work` ADVISORY — Detector: a `for` / `while` / `.map` / `.forEach` / `.filter` / `.reduce` over an array of unbounded size inside a click / input / keydown / submit handler with no `scheduler.yield()` / `requestIdleCallback` / `startTransition` break; a synchronous `JSON.parse` of a large payload, or a layout read (`getBoundingClientRect`, `offsetHeight`) inside a loop, in a handler. INP is a main-thread metric — the most-failed vital (~43 % of sites over 200 ms) — and this is where it is lost; Lighthouse cannot see it.
  Fix: yield every ~50 ms of work (`await scheduler.yield()`, `setTimeout(0)` on Safari), `startTransition` for non-urgent React state, virtualise long lists, batch DOM reads; measure INP in the field after deploy (`check-perf-budget.mjs --inp`).

## J — TELLS.md deltas (adopted as data 2026-09-07)

Eleven detectors promoted from `claudiusararu/unslop-ui-skill` `TELLS.md` (MIT, `f954aaf`) — a
~100-row *tell → why it reads as AI → fix* catalog across nine categories, vendored verbatim as data
at `skills/impeccable/reference/catalog/data/tells/unslop-ui-TELLS.md`. The skill itself was **not** adopted (a
competing entry point — the standing non-redundancy decision). Diffed row by row against AR-01–AR-75:
most rows were already covered, usually as a grep pattern where the catalog states prose. What
travelled is only the genuinely new *and* mechanically detectable rows; two rows extended incumbents
instead (AR-50 lift, AR-70 sage).

- **AR-76** `balance-everywhere` ADVISORY — Detector: `text-wrap: balance` / Tailwind `text-balance` on ≥3 distinct selectors, or on a global `h1, h2, h3 …` rule. Balance on *every* heading makes pyramids and stranded last lines.
  Fix: balance only 2–3-line headings; `text-wrap: pretty` for body; control wrap with a measure.
- **AR-77** `heading-forced-break` BLOCK — Detector: a `<br>` inside `<h1>`–`<h3>`. A break hand-placed for one breakpoint breaks wrong at every other.
  Fix: constrain with `max-width: <n>ch` and let it wrap; `white-space: nowrap` only on a true keep-together pair.
- **AR-78** `narrow-left-subtitle` ADVISORY — Detector: `max-w-md` / `max-w-lg` (or `max-width` ≤ 36rem) on a **left-aligned** `<p>` / lede (no `mx-auto`, `text-center`, `margin-inline: auto`) in a hero or section head — the artificially narrow floating column.
  Fix: let left-aligned body run to the container's content width; reserve a max-width measure for *centred* text.
- **AR-79** `semibold-ceiling` ADVISORY — Detector: the heaviest `font-weight` on the page is 600 (`font-semibold`) — no 700–900 anywhere — or everything is 500 (`font-medium`). Nothing tops the hierarchy; the inverse is flat mush.
  Fix: real weight contrast — body 400, headings 700–800 (or a display face whose *width / optical size* carries the contrast).
- **AR-80** `non-tabular-numerals` ADVISORY — Detector (two-step): rendered figures (`$` prices, `%`, `×`, grouped thousands, timers) exist on the page AND no `font-variant-numeric: tabular-nums` / Tailwind `tabular-nums` applies to them or an ancestor. Proportional figures wobble and misalign in columns (the Vercel guidelines carry the same rule).
  Fix: `tabular-nums` on stats, prices, tables, timers.
- **AR-81** `mixed-icon-libraries` BLOCK — Detector: ≥2 of `lucide-react`, `@heroicons/react`, `@phosphor-icons/react`, `@tabler/icons-react`, `react-icons`, `@iconify/react`, `@radix-ui/react-icons`, `hugeicons-react` imported in one app. Two stroke grammars on one surface read as assembled, not designed.
  Fix: exactly one icon family per project (`imagery-and-assets.md`); a project-wide `Icon` wrapper makes a second import impossible.
- **AR-82** `template-footer` ADVISORY — Detector: a `<footer>` whose column headings resolve to the literal set `Product` · `Company` · `Resources` · `Legal` (≥3 of the 4), typically with a social-icon row and `© <year> … All rights reserved`. Built whether the site has 5 pages or 500.
  Fix: size the footer to the site — Ft1 / Ft2 / Ft4 / Ft5 / Ft6 / Ft7 / Ft8 in `component-archetypes.md`; Ft3 only on a genuine docs root or hub.
- **AR-83** `social-proof-brag` ADVISORY — Detector: a numeric brag in a social-proof block — an avatar stack + `+12k`, or copy matching `Join 10,000+ developers`, `50,000+ happy customers`, `Trusted by industry leaders`. ADVISORY because a *sourced* figure is legitimate; an unsourced one escalates to AR-42 / `copy-verification.md` (BLOCK) — round vanity numbers are the fabrication tell.
  Fix: real users with a checkable source, a true odd number, or cut the block.
- **AR-84** `newsletter-reassurance` ADVISORY — Detector: rendered copy `No spam. Unsubscribe anytime` (or `We respect your privacy`) beside an email input. The reflexive reassurance says nothing about *this* newsletter.
  Fix: a concrete reason to subscribe ("one letter a month: the loaf schedule and nothing else") — specific reassurance, or none.
- **AR-85** `comparison-circle-icons` ADVISORY — Detector: ≥3 occurrences of a `rounded-full` (or `border-radius: 50% | 9999px`) element wrapping a check / x icon (`Check`, `X`, `✓`, `✕`, `lucide-check`) in a comparison table or feature list — green-check / red-x circles on every row.
  Fix: restrained checkmarks, real values in the cells, a quiet dash for absent.
- **AR-86** `single-global-transition` ADVISORY — Detector: one `transition-duration` / `duration-<n>` value accounts for >80 % of the page's transitions — typically `duration-300 ease-in-out` (or `transition: … .3s ease-in-out`) applied globally. One timing for taps, cards and page-level moves reads as untuned.
  Fix: a timing scale — fast taps (100–150 ms), medium cards (200–300), slower page-level (300–500) — with the named easings (`motion-design.md` § Duration) and one `--motion-scale` knob, not one duration.

Porting notes: page-level analyzers (AR-06, 10, 11, 15, 16, 26, 38, 39, 40) evaluate complete
pages, not fragments — run them per full HTML file. Dedup findings with the same rule + snippet
within 2 lines. Border/color/motion checks skip safe tags (blockquote, nav, a, input, pre, code,
span, td/th/tr, li, button, hr; borders re-allow `label`) — review grep hits against that list.

## K — data-robustness detectors (emilkowalski/skills break-ui, 2026-10-19)

Code that looks right with demo data and breaks on real data. Build the data that proves it with
[stress-data.md](stress-data.md); these three find the commonest causes in source.

- **AR-88** `naive-initials` ADVISORY — Detector: `.charAt(0)`, `[0][0]` or `split(…).map(… [0])` building initials or capitalising a name. A code unit is not a letter: `🦊 Fox` gives `�`, `Jo` gives `J`, `… Montgomery III` gives `CI`.
  Fix: graphemes from `Intl.Segmenter`, first + last word, a fallback icon when there is no name.
- **AR-89** `hardcoded-plural` ADVISORY — Detector: a count interpolated straight before a plural noun, `${n} items` or `{count} members`, with no plural logic. A count of 1 reads "1 members".
  Fix: `Intl.PluralRules` (or the i18n library's plural form), or separate strings per count.
- **AR-90** `truncation-no-full-text` ADVISORY — Detector: `text-overflow: ellipsis`, Tailwind `truncate` or a line clamp on text that has no `title`, tooltip, or other place that shows the full value.
  Fix: a `title` attribute or tooltip plus the full value in a detail view; middle-truncate file names and emails, never truncate numbers.

## L — bugs found in real builds (juliobsz/skills `quality.md`, MIT, 2026-10-21)

Each of these shipped in a real test build and passed a normal review. Ideas re-implemented; the greps locate candidates, and AR-95/96 need eyes.

- **AR-91** `scroll-stuck-follower` ADVISORY — Detector: a cursor-follow or hover-preview element that hides only on `pointerleave` / `mouseleave`. When the page scrolls under a still pointer, no pointer event fires, so the preview stays stuck on screen.
  Fix: on scroll (or Lenis' `scroll` event) re-check `document.elementFromPoint(lastX, lastY)` and hide it once the pointer is no longer over the target.
- **AR-92** `hover-only-instruction` ADVISORY — Detector: copy that tells the reader to hover ("Hover a day to open it", "hover to see the team"). A touch screen has no hover, so the instruction and often the content behind it are unreachable.
  Fix: "Tap or hover", and make the content reachable by tap and by keyboard focus.
- **AR-93** `lenis-short-page-progress` ADVISORY — Detector: an animation driven by `lenis.progress`. On a page that can't scroll, Lenis reports progress `1` (`limit === 0`), so the page loads in its end state.
  Fix: `lenis.limit > 0 ? lenis.progress : 0`, and test the shortest page and a tall viewport.
- **AR-94** `vw-word-break` ADVISORY — Detector: display type sized in large `vw` units (10vw and up) with no `clamp()`. A four-letter word at 26vw breaks mid-word at 390 px.
  Fix: `clamp(min, Nvw, max)` sized so the longest word fits at 360 px, with `word-break: keep-all` on display type; check at 390 px.
- **AR-95** `fixed-corner-overlap` ADVISORY (eyes) — Detector: a `position: fixed` corner control (chat bubble, sound toggle, back-to-top, menu button) covering text or a CTA at 390 px.
  Fix: reserve its height at the end of the page, or hide it while content scrolls under it.
- **AR-96** `ink-ignores-section` ADVISORY (eyes) — Detector: fixed text (logo, nav, scroll cue) keeps one colour while section backgrounds alternate light and dark, so it vanishes over one of them.
  Fix: switch the ink per section (an IntersectionObserver sets `data-ink` on the header), or `mix-blend-mode: difference` for pure black-or-white ink.

## M — animation cost (emilkowalski/skills `animation-performance`, MIT, 2026-10-21)

Two properties that look harmless and repaint every frame. The full diagnosis order is the motion review's `perf` mode (`motion-review/reference/performance.md`).

- **AR-97** `animated-box-shadow` ADVISORY — Detector: a transition or keyframes on `box-shadow`. It repaints the element every frame.
  Fix: put the shadow on a pseudo-element and animate its `opacity`, or use `filter: drop-shadow()`.
- **AR-98** `large-animated-blur` ADVISORY — Detector: a `blur()` above 20px on an animated `filter` or `backdrop-filter`. Its cost grows with the radius, and it stutters first on phones.
  Fix: keep the blur static and animate `opacity`, or stay at 20px or less.

## N — WCAG 2.2 gaps (jakubkrehel/skills `better-accessibility` + addyosmani/web-quality-skills, MIT, 2026-11-06)

The mechanical half of [accessibility.md](accessibility.md). Every grep here except AR-103 only locates candidates; the confirmation each one needs is in the list at the end of this file. The runtime axe pass (`verify-browsers.mjs --a11y`) complements them on the rendered page.

- **AR-99** `drag-only-operation` BLOCK — Detector: drag code (`draggable`, `onDrag*`, a drag-and-drop library such as `@dnd-kit/*`, `react-dnd`, `@hello-pangea/dnd`, `react-beautiful-dnd` or `sortablejs`, a Motion `drag` prop, `setPointerCapture`) whose result no click or tap path reaches. WCAG 2.5.7 Dragging Movements (AA); keyboard support alone does not satisfy it.
  Fix: move buttons, a "Move to…" menu, tap-then-place, a track click or a number input that reaches the same result (`accessibility.md`).
- **AR-100** `label-not-in-name` BLOCK — Detector: an `aria-label` on a button or link that also shows text, where the label does not contain that text. WCAG 2.5.3 Label in Name (A).
  Fix: drop the `aria-label` so the visible text names it, or start the label with the visible words.
- **AR-101** `focus-ring-lost` BLOCK — Detector: the outline removed on focus (`outline: none | 0` in a `:focus` rule; Tailwind v4 `focus:outline-none` / `focus-visible:outline-none`, which is `outline-style: none`) with no outline-based replacement. With no replacement at all it fails 2.4.7 Focus Visible (AA); a `box-shadow` / `ring-*` replacement still vanishes in forced-colors mode, which forces `box-shadow` to `none`.
  Fix: an `outline` ring (`outline-hidden` in Tailwind v4, `outline: 2px solid transparent` in CSS) under any ring; see `component-scope.md` § 3.
- **AR-102** `live-region-misuse` ADVISORY — Detector (either fails): (a) a `role="status" | "alert" | "log"` or `aria-live` element rendered conditionally together with its message (`{msg && <div role="status">…`), which is often not announced; (b) `aria-live="assertive"` or `role="alert"` carrying a success or info message. WCAG 4.1.3 Status Messages (AA). ADVISORY because announcement behaviour varies by browser and screen reader.
  Fix: one empty region in the initial markup whose text changes; `role="status"` for non-urgent news, `role="alert"` for urgent errors only.
- **AR-103** `positive-tabindex` BLOCK — Detector: `tabindex` / `tabIndex` above 0 (attribute, JSX, or `el.tabIndex =`). It reorders the whole page's Tab sequence and risks 2.4.3 Focus Order (A).
  Fix: correct the DOM order; use only `0` and `-1`.
- **AR-104** `aria-hidden-focusable` ADVISORY — Detector: `aria-hidden="true"` on a focusable element, or on a container (`div`, `section`, `nav`, `li`…) with something focusable inside. Keyboard users land on controls the screen reader cannot announce.
  Fix: remove it, or make the subtree `inert` so it leaves the Tab order too.
- **AR-105** `role-without-keyboard` BLOCK — Detector: a `div` / `span` / `li` / `td` / `p` / `img` / `svg` with a widget role (`button`, `link`, `tab`, `menuitem*`, `option`, `switch`, `checkbox`, `radio`, `slider`, `treeitem`) and no `onKeyDown` / `onKeyUp` / `onKeyPress` on the tag. WCAG 2.1.1 Keyboard (A).
  Fix: the native element (`<button>`, `<a href>`, `<input type="checkbox">`), or the role's full key handling.
- **AR-106** `auth-transcription-forced` BLOCK — Detector (any one): one-digit inputs (`maxLength={1}`) used as split code boxes; `autocomplete="off"` on a password field; `onPaste` calling `preventDefault`. WCAG 3.3.8 Accessible Authentication (Minimum) (AA); preventing re-entry in the copied format is failure F109.
  Fix: one code input with `autocomplete="one-time-code"` that accepts a full paste; `autocomplete="username"` / `"current-password"` on login fields; paste allowed everywhere.

## O — rendered-output tells (yetone/kill-ai-slop + mengto/skills, 2026-11-24)

Four tells that are correct line by line and wrong once rendered or watched. All ADVISORY: each grep only locates candidates, and the confirmation is in the list at the end of this file. Ideas paraphrased from yetone/kill-ai-slop `references/` @ `f6e2ae32` (Apache-2.0) and mengto/skills `no-ai-design-slop/ARTICLE.md` @ `e7df6eb7` (MIT); provenance in [../NOTICE.md](../NOTICE.md).

- **AR-107** `fake-liveness` ADVISORY — Detector: motion that claims a live state nobody feeds. (a) A status dot or badge that pulses, pings or glows (`animate-ping`, `animate-pulse` on a small round element, a keyframes breathing `opacity`, `scale` or `box-shadow` on it) with no live data or changing state behind it, typically "● Live" in a hero pill. (b) A blinking caret on text the visitor cannot edit. A static status dressed as live reads as theatre, and the user learns to ignore real signals.
  Fix: a small flat dot plus a word, coloured only when the state matters or changes; no dot at all when nothing is live. A caret only on a real input. Skeleton loaders that pulse while data loads are fine.
- **AR-108** `decorative-strikethrough` ADVISORY — Detector: `line-through` (CSS or Tailwind), `<s>`, `<del>` or `<strike>` on text that is not a real edit: the struck word with the "better" word after it ("~~Build~~ Ship"). Same reflex as the italic emphasis word (AR-59): the words aren't trusted to carry weight, so something is drawn on them.
  Fix: write the new word alone and let size, weight or a line break carry the stress. Strike only real edits: revision history, an old price beside the new one, a finished to-do item.
- **AR-109** `border-clipped-at-corner` ADVISORY — Detector: a rounded wrapper with `overflow: hidden | clip` (Tailwind `rounded-* overflow-hidden`), or a `clip-path: inset(… round …)`, around a child that draws its own 1px border or dividers. The child's square stroke falls outside the rounded clip at each corner, so the outline runs along the straight edges and stops at the arcs.
  Fix: border and radius on the same box: move the border onto the clipping wrapper and keep only dividers inside. If the lines really are dividers, run them straight edge to edge and drop the radius.
- **AR-110** `keyframe-transform-clobber` ADVISORY — Detector: an element placed with a static `transform` (typically `translate(-50%, -50%)` centring) that also runs a keyframes setting `transform` without restating that translate. A keyframe `transform` replaces the whole property, so the element jumps off-centre and a spinner orbits instead of turning in place. Tailwind v3 hits it with `-translate-x-1/2 … animate-spin`, because v3 translate utilities live in `transform`; v4 moved them to the separate `translate` property, which composes with it.
  Fix: animate the separate `translate`, `rotate` and `scale` properties, which compose with `transform`; or centre with a wrapper (grid `place-items: center`); or restate the translate in every keyframe (`translate(-50%, -50%) rotate(360deg)`). Watch one full cycle.

---

## Grep sheet

**MANDATORY CANARY — run BEFORE trusting any zero-hit result.** A clean sheet is only valid if the toolchain demonstrably detects a violation:

```bash
echo 'border-left: 4px solid red' | rg 'border-(left|right):\s*[2-9]px'   # MUST print the line
```

**If the canary does not match, the toolchain is broken (rg missing, shimmed, or exiting 127) and ALL zero-hit results are VOID — do not present them.** Known trap: in Claude Code, `rg` can be a shell *function* (a shim to the bundled ripgrep) that child bash scripts do not inherit — running the sheet via a saved script file silently 127s every rule and reports a false-clean ZERO. Run the sheet in the interactive shell, never via a child script.

```bash
# Helpers — run from the project root. S = source+styles; C = rendered-copy files.
S() { rg -n "$@" -g '!node_modules' -g '*.{css,scss,html,js,jsx,ts,tsx,vue,svelte,astro,mdx}' .; }
C() { rg -n "$@" -g '!node_modules' -g '*.{html,md,mdx,jsx,tsx,vue,svelte,astro}' .; }

# A — AI-tells
S '\bborder-[lrse]-([4-9]|\d{2,})\b'                                  # AR-01 Tailwind (>=1 also fails if same line has \brounded)
S 'border-(left|right)\s*:\s*([3-9]|\d{2,})px\s+solid'                # AR-01 CSS (>=1px fails if rule has border-radius; skip neutral colors)
S 'border-inline-(start|end)(-width)?\s*:\s*([3-9]|\d{2,})px'         # AR-01 logical properties
S 'border(Left|Right)\s*[:=]\s*.([3-9]|\d{2,})px solid'               # AR-01 JSX inline style
S '\brounded\S*.*\bborder-[tb]-[1-9]\b|\bborder-[tb]-[1-9]\b.*\brounded'  # AR-02 Tailwind
S 'border-(top|bottom)\s*:\s*([3-9]|\d{2,})px\s+solid'                # AR-02 CSS (fails only if rule also sets border-radius)
S '(-webkit-)?background-clip\s*:\s*text'                             # AR-03 (fails if gradient within +/-200 chars)
S '\bbg-clip-text\b'                                                  # AR-03 Tailwind (fails if same line has bg-gradient-to-)
S '#(7c3aed|8b5cf6|a855f7|9333ea|7e22ce|6d28d9|6366f1|764ba2|667eea)\b'   # AR-04 hex tells
S '\bfrom-(purple|violet|indigo)-\d+\b.*\bto-(purple|violet|indigo|blue|cyan|pink|fuchsia)-\d+\b'  # AR-04 gradient
S '\btext-(purple|violet|indigo)-\d+\b'                               # AR-04 (fails on lines with <h[1-3] or text-[2-9]xl)
S '\bbg-(amber|orange|yellow)-(50|100)\b|\bbg-stone-(50|100|200)\b|--(paper|cream|sand|bone|linen|parchment)\b'  # AR-05 (verify hex via warmth formula)
S '\bbg-(gray|slate|zinc|neutral|stone)-(800|9\d{2})\b'               # AR-06 step 1 (step 2: box-shadow chroma spread >=30 AND blur >4px)
S -U 'class="[^"]*\brounded[^"]*"\s*>\s*<svg[\s\S]{0,300}?<h[1-6]'    # AR-07 heuristic (confirm geometry at runtime)
S 'font-style\s*:\s*italic'                                           # AR-08 CSS (fails when face is a known serif at >=48px display size)
S '\bitalic\b.*\bfont-serif\b.*\btext-[5-9]xl\b'                      # AR-08 Tailwind
S -U '\buppercase\b[^"]*\btracking-(wide|wider|widest)\b[\s\S]{0,200}?<h1'  # AR-09 (>=3 hits per page also fires AR-10)
S 'text-transform\s*:\s*uppercase;?\s*letter-spacing\s*:\s*0\.(0[5-9]|[1-9])'  # AR-09 CSS branch
C -P '(?<![.\d])0[1-9]\b'                                             # AR-11 zero-padded copy markers (01/02...); needs -P (PCRE2 lookbehind); lookbehind excludes decimals like 0.05 -> "05" (fails at >=3 distinct values forming a run)
S 'border\s*:\s*1(\.5)?px\s+solid'                                    # AR-12 (fails if box-shadow blur >=16px co-occurs)
S 'repeating-(linear|radial|conic)-gradient\s*\('                     # AR-13

# B — Typography
S 'font-family\s*:\s*.?.?(Inter|Roboto|Open Sans|Lato|Montserrat|Arial|Helvetica|Fraunces|Geist( Sans| Mono)?|Mona Sans|Plus Jakarta Sans|Space Grotesk|Recoleta|Instrument (Sans|Serif))\b'  # AR-14 CSS
S 'fonts\.googleapis\.com/css2?\?family=(Inter|Roboto|Open\+Sans|Lato|Montserrat|Fraunces|Plus\+Jakarta\+Sans|Space\+Grotesk|Instrument\+(Sans|Serif)|Mona\+Sans|Geist)\b'  # AR-14 Google Fonts
S 'font-family\s*:\s*([^;}]+)'                                        # AR-15 harvest — dedupe non-generics; fail if set size == 1
S 'font-size\s*:\s*[\d.]+(px|rem|em)|\btext-(xs|sm|base|lg|[2-9]?xl)\b'   # AR-16 harvest — fail if >=3 sizes and max/min < 2.0
S 'font-size\s*:\s*([7-9]\d|\d{3,})px|\btext-[789]xl\b'               # AR-17 on h1 (then confirm text >=40 chars)
S 'letter-spacing\s*:\s*-0?\.(0[5-9]|[1-9])\d*em|\btracking-tighter\b'    # AR-18
S 'line-height\s*:\s*(0?\.\d+|1(\.[0-2]\d*)?)\s*[;}!]|\bleading-(none|tight|[3-5])\b'  # AR-19 unitless <1.3 (confirm long non-heading text)
S 'text-align\s*:\s*justify|\btext-justify\b'                         # AR-20 (passes only with hyphens: auto in the same rule)
S 'font-size\s*:\s*(\d|1[01])px\b|font-size\s*:\s*0?\.[0-6]\d*rem|text-\[(\d|1[01])px\]'  # AR-21
S 'text-transform\s*:\s*uppercase|\buppercase\b'                      # AR-22 (fails on non-heading copy >30 chars)
S 'letter-spacing\s*:\s*0?\.(0[6-9]|[1-9])\d*em|\btracking-(wide|wider|widest)\b'  # AR-23 (fails on non-uppercase body text >20 chars)

# C — Layout & spacing
S '(padding|margin)(-(top|right|bottom|left))?\s*:\s*\d+px|gap\s*:\s*\d+px|\b(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap)-\d+\b'  # AR-26 harvest — 4px buckets; fail if one bucket >60% AND <=3 unique non-zero
S 'padding\s*:\s*0(px)?\s*[;}]|\bp-0\b'                               # AR-27 heuristic (only on elements also declaring border/bg; confirm at runtime)
S 'overflow(-[xy])?\s*:\s*(hidden|clip)'                              # AR-30 (fails when wrapping absolute/fixed child with negative inset)

# D — Accessibility
S '\btext-(gray|slate|zinc|neutral|stone)-\d+\b.*\bbg-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+\b'  # AR-32
S -U '<h1[\s>][\s\S]*?<h3[\s>]'                                       # AR-33 heuristic (fails if no <h2 between; DOM walk is exact)
S "<img\b[^>]*\bsrc\s*=\s*(\"\"|''|\"#\"|'#')"                        # AR-34 empty/# src
S -P '<img\b(?:(?!\bsrc\s*=)[^>])*>'                                  # AR-34 no-src variant (needs --pcre2)

# E — Motion
S '\banimate-bounce\b|animation(-name)?\s*:\s*[^;]*\b(bounce|elastic|wobble|jiggle|spring)\b'  # AR-35
S 'cubic-bezier\('                                                    # AR-35 overshoot — fail if 2nd/4th arg outside [-0.1, 1.1]
S 'transition(-property)?\s*:\s*[^;{}]*\b((max-|min-)?(width|height)|padding|margin)\b'  # AR-36 (skip lines whose value list contains \ball\b)
S -U '\bimg\b[^,{}]*:hover\b[^{}]*\{[^}]*\btransform\s*:\s*(scale|rotate|translate|matrix|skew)'  # AR-37 CSS
S '<img\b[^>]*class\s*=\s*"[^"]*\b(group-)?hover:(scale|rotate|translate|skew)-'  # AR-37 Tailwind

# F — Content (rendered copy only — ignore hits inside code comments)
C -c '\x{2014}'                                                       # AR-38 count per file; fail at >=5 (also `--` followed by non-space). Use \x{2014}, never a literal em dash: literal multibyte patterns get mangled by Windows/msys codepage argv conversion and silently match nothing
C -i 'streamline your|empower your|supercharge your|unleash (your|the power)|leverage the power|built for the modern|trusted by (leading|the world)|best-in-class|industry-leading|world-class|enterprise-grade|next-generation|cutting-edge|transform your business|revolutioniz|game.chang|mission-critical|best of breed|future.proof|seamless experience|seamlessly integrate|drive (engagement|growth|results)|harness the power'  # AR-39
C '\bNot an? [a-z][^.!?]{1,40}[.!]\s+[A-Z][^.!?]{1,60}[.!]|\b[A-Z][^.!?]{4,80}[.!]\s+(No|Just)\s+[a-z][^.!?]{2,60}[.!]'  # AR-40 (fail at >=3 combined per page)
C -i '\b\w+\s+theater\b'                                              # AR-41
C -i 'lorem ipsum|\bdolor sit amet\b'                                 # AR-42 lorem-ipsum
C -i '\[(placeholder|todo|tbd|insert [^\]]{1,40}|your [^\]]{1,40} here)\]'  # AR-42 bracketed placeholder
C '\b(TODO|FIXME|TBD)\b'                                              # AR-42 TODO-copy in rendered text

# G — 2026 tells (ATLAS additions)
S -c 'text-transform\s*:\s*uppercase|\buppercase\b'                  # AR-43 count per file; ADVISORY at >=5 SHORT (<=30-char) labels (the >30-char hits are AR-22's BLOCK)
S -U -P '<(nav|aside)\b[\s\S]{0,3000}?[\x{1F300}-\x{1FAFF}]'         # AR-44 emoji-as-nav-icon; \x{} ranges ONLY + PCRE2 (-P) — a literal emoji argv gets codepage-mangled and silently matches nothing
S 'text-(gray|slate|zinc|neutral|stone)-(400|500|600)\b'            # AR-46 step 2 dim muted text — ADVISORY if the page also hits the AR-06 dark-bg line; confirm <4.5:1 at runtime (AR-31)

# H — mechanical gates (distilled 2026-08-19)
S 'transition(-property)?\s*:\s*all\b|\btransition-all\b'            # AR-49 (this is exactly the case AR-36 excludes)
S -c 'hover:scale-\d+|:hover\s*\{[^}]*transform:\s*scale'            # AR-50 count; ADVISORY at >=3 non-sibling elements sharing one factor
S -U ':hover\s*\{[^}]*\}'                                            # AR-51 inspect hits: ADVISORY when one rule changes >=3 of transform/box-shadow/background/color/border-color/filter
S -U 'transition[^;]*\b(outline|box-shadow)\b[^;]*;[\s\S]{0,300}?:focus'  # AR-52 focus ring must not fade in; also check the reverse order (:focus rule declaring a transition)
S 'oklch\(\s*[\d.%]+\s+0\s'                                          # AR-53 zero-chroma neutral (confirm it is a surface/neutral token, not an intentional monochrome system)
S -P '(padding|margin|gap)[^:;]*:\s*(?!1px|2px)\d+px' -g '*.{css,scss}'  # AR-54 then filter to values not divisible by 4; needs -P for the lookahead
S -U 'input|textarea|select'                                         # AR-55 locate inputs, then read the five sub-checks by eye — border-width shift, border-as-focus-ring, height mismatch, unreserved helper slot, opacity-only disabled
S -U '(html|body)[^{]*\{[^}]*overflow(-x)?\s*:\s*hidden'             # AR-56 must be `clip`, not `hidden` (hidden breaks position:sticky descendants)
S 'font-family\s*:|--font-[a-z-]+\s*:'                               # AR-58 count DISTINCT families per page; BLOCK at >3
S 'font-style\s*:\s*italic|\bitalic\b'                               # AR-59 BLOCK on any heading/wordmark hit (broader than AR-08); AR-60 if the italic word has a g/j/p/q/y descender
S 'leading-none|leading-\[1\]|line-height\s*:\s*1\b'                 # AR-60 pair with an italic descender in display type
S -U -P '<(svg|canvas)\b(?![^>]*(aria-hidden|aria-label|role=))'     # AR-61 decorative art with no accessible name and no explicit hide. -P is REQUIRED: the negative lookahead is a regex PARSE ERROR on rg's default engine, and a parse error exits without matching — which reads as a clean zero unless you check
S -U 'display\s*:\s*flex|\bflex\b.*\bitems-\w+'                      # AR-57 locate flex rows, then ADVISORY on any mixing intrinsic-height children (button+text, icon+label) with no align-items declared
S "addEventListener\(\s*['\"]scroll['\"]|onScroll"                   # AR-66 use IntersectionObserver / scroll-driven CSS / ScrollTrigger instead
S 'setInterval|animation:[^;]*(marquee|scroll|ticker)'               # AR-62 auto-advancing content; BLOCK unless it pauses on BOTH hover and focus (WCAG 2.2.2)
S '\b(h-screen|min-h-screen)\b|(min-)?height\s*:\s*100vh'            # AR-65 use 100dvh; min-height, never height
S -i '#(000|fff|000000|ffffff)\b|:\s*(black|white)\s*;'              # AR-63 pure base surface (ADVISORY — a committed monochrome register is legitimate)
C -i '\bscroll( down| to explore)?\b'                                # AR-64 scroll cues in rendered copy (filter out prose that legitimately discusses scrolling)
C -P '\bv\d+\.\d+(\.\d+)?\b|\bBuild \d{3,}\b|\b(BETA|INVITE-ONLY)\b' # AR-67 decorative version/build stamps
S -i '#(f5f1ea|f7f5f1|fbf8f1|efeae0|ece6db|faf7f1|e8dfcb)\b'         # AR-70 warm-artisan background half
S -i '#(b08947|b6553a|9a2436|9c6e2a|bc7c3a|7d5621)\b'                # AR-70 brass/clay/oxblood accent half — ADVISORY when BOTH halves hit (background alone is AR-05)

# I — 2026-09 mechanism gates
rg --files-without-match 'impeccable . (archetype|component):' app/globals.css src/index.css 2>/dev/null   # AR-71 INVERTED — prints the primary stylesheet only if it has NO stamp. Spell the flag out: `-L` is --follow, not --files-without-match. `.` stands in for the middle dot: never type it literally (codepage-mangled argv matches nothing). `rotation-ledger.mjs record` is the same check with an exit code
S -P '(?<![\w-])(#[0-9a-f]{3,8}\b|(oklch|oklab|rgba?|hsla?|color-mix)\()' | rg -v '(tokens|globals|theme)[^:]*\.css:'   # AR-72 colour literals outside the token files (filter by pipe — a `-g '!…'` before S's own include glob is overridden, later globs win) — then drop hits inside :root / @theme / [data-theme] / .dark blocks and anchors (#faq); Tailwind arbitrary values: \b(bg|text|border|from|to|ring|fill|stroke)-\[(#|oklch|rgb|hsl)
S 'font-family\s*:\s*.?[A-Z][A-Za-z ]+' | rg -v '(tokens|globals|theme)[^:]*\.css:'   # AR-72 bare font-family outside the token block; `font-family: var(--font-…)` does not match and is the fix
S 'opacity\s*:\s*0\b|\bopacity-0\b|visibility\s*:\s*hidden|clip-path\s*:\s*(inset|polygon|circle)'   # AR-73 locate entrances, then confirm the element could be the LCP in ANY viewport (hero media, h1, first dominant block) — KNOWLEDGE-185
S -P '<(img|Image|picture|video)\b(?=[^>]*\b(hero|banner|cover|lcp)\b)(?=[^>]*loading="lazy"|(?![^>]*((?i:fetchpriority)="high"|\bpriority\b|\bpreload\b|loading="eager"|poster=)))'   # AR-74 hero media lazy / unprioritised / video without poster (`<Image` = next/image; `priority` still exempts but is deprecated, prefer `fetchPriority="high"`) — needs -P; a hero image is any img in the first section, class names are only the locator
S -U -P 'on(Click|Input|KeyDown|Submit|Change)\s*=[\s\S]{0,400}?\.(map|forEach|filter|reduce)\(|addEventListener\(["\x27](click|input|keydown|submit)["\x27][\s\S]{0,400}?\b(for|while)\b'   # AR-75 loops inside input handlers — ADVISORY; passes when a scheduler.yield / requestIdleCallback / startTransition break is present

# J — TELLS.md deltas (2026-09)
S 'text-wrap\s*:\s*balance|\btext-balance\b'                         # AR-76 ADVISORY at >=3 distinct selectors or a global h1–h6 rule
S -U -P '<h([1-3])\b[^>]*>(?:(?!</h\1>)[\s\S]){0,300}?<br\s*/?>'      # AR-77 <br> inside an h1–h3 — needs -P (backreference inside the lookahead)
S -P '<p\b(?![^>]*(mx-auto|text-center))[^>]*\bmax-w-(sm|md|lg)\b'    # AR-78 narrow LEFT-aligned lede; CSS form: max-width ≤ 36rem on a p with no margin-inline: auto
S -o 'font-weight\s*:\s*[5-9]00|\bfont-(medium|semibold|bold|extrabold|black)\b' | sort | uniq -c   # AR-79 harvest — ADVISORY when the heaviest weight on the page is ≤600 or everything is 500
C '\$\d|\d+\s?%|\b\d{1,3}(,\d{3})+\b|\d+\s?×'                        # AR-80 step 1 locate figures; step 2: S 'tabular-nums|font-variant-numeric' must return ≥1 hit for the page, else ADVISORY
S -o "from ['\"](lucide-react|@heroicons/react[a-z0-9/]*|@phosphor-icons/react|@tabler/icons-react|react-icons/[a-z0-9]+|@iconify/react|@radix-ui/react-icons|hugeicons-react)['\"]" | sed 's/.*from //' | sort -u   # AR-81 BLOCK at >=2 distinct families
S -U -P '<footer\b[\s\S]{0,4000}?\bProduct\b[\s\S]{0,2000}?\bCompany\b[\s\S]{0,2000}?\b(Resources|Legal)\b'   # AR-82 the 4-column template footer — confirm they are column headings, not body copy
C -i 'join \d[\d,.]*k?\+? ?(developers|teams|users|founders|customers)|\d{1,3}(,\d{3})+\+ ?(happy )?(customers|users|teams)|trusted by (industry leaders|\d)|\+\d+k\b'   # AR-83 numeric brag in social proof — ADVISORY; unsourced → AR-42 BLOCK
C -i 'no spam\.? ?unsubscribe (at )?any ?time|we respect your privacy'   # AR-84 reflexive newsletter reassurance
S -c -U 'rounded-full[^>]*>\s*<(svg|[A-Za-z]*(Check|X|Cross)[A-Za-z]*)\b'   # AR-85 count per file; ADVISORY at >=3 circles wrapping a check/x in a comparison or feature list (CSS form: border-radius 50%/9999px on the wrapper)
S -o '\bduration-\d+\b|\b\d*\.?\d+m?s\b' | sed 's/^[^:]*:[0-9]*://' | sort | uniq -c | sort -rn   # AR-86 harvest of every duration (Tailwind + CSS); ADVISORY when one value is >80 % of all transitions/animations — `duration-300` and `.3s` are the same value, count them together

# K — data robustness
S '\.charAt\(0\)|\[0\]\[0\]|\.split\([^)]*\)\.map\([^;]{0,40}\[0\]'   # AR-88 naive initials — confirm it builds initials or capitalises a name
S '(\$\{|\{)[A-Za-z_$][\w.$]*\}\s?(items|members|users|people|days|hours|minutes|seconds|results|files|comments|messages|tasks|projects|reviews|followers|views)\b'   # AR-89 confirm no plural logic (Intl.PluralRules, ICU, n === 1 ?) covers it
S 'text-overflow\s*:\s*ellipsis|class(Name)?=["{][^"}]*\b(truncate|line-clamp-\d)\b|-webkit-line-clamp'   # AR-90 locate truncation; confirm the element or a wrapper has no title / tooltip / full value elsewhere

# L — real-build bugs; M — animation cost
S -l -U -P --multiline-dotall '\A(?!.*elementFromPoint).*(pointerleave|mouseleave)'   # AR-91 files with a leave handler and no elementFromPoint re-check (no xargs: the rg shim is a shell function); confirm the element follows the pointer
C -i '\bhover (over|to|a|an|the|on|each|any)\b'                           # AR-92 hover-only instruction in copy
S 'lenis\??\.progress\b|\{\s*progress\s*\}\s*\)?\s*=>'                    # AR-93 progress-driven animation; confirm a limit > 0 guard
S 'font-size\s*:\s*\d{2,}(\.\d+)?vw|text-\[\d{2,}(\.\d+)?vw\]'           # AR-94 large vw type with no clamp()
S 'transition(-property)?\s*:[^;]*box-shadow|box-shadow[^;]*\b(transition|animate)'   # AR-97 animated box-shadow (keyframes: also check @keyframes bodies)
S 'blur\(\s*(2[1-9]|[3-9]\d|\d{3,})(\.\d+)?px\s*\)'                       # AR-98 blur above 20px; confirm it animates

# N — WCAG 2.2 gaps (2026-11-06). Every line except AR-103 only locates: confirm per the list at the end of this file.
S -P '\bdraggable\b|\bonDrag(Start|End|Over)?\b|\b(useDrag|useDrop|useDraggable|useDroppable|useSortable|DndContext|DragDropContext|Draggable|Droppable)\b|from\s+["\x27](react-dnd|@dnd-kit/[\w-]+|@hello-pangea/dnd|react-beautiful-dnd|sortablejs|react-sortablejs)["\x27]|<motion\.\w+[^>]*\bdrag\b|setPointerCapture'   # AR-99 drag code — BLOCK unless a click/tap path reaches the same result
S -P '<(button|a|Link|summary)\b[^>]*\baria-label=["\x27{][^>]*>\s*[^<\s{][^<]*<'   # AR-100 aria-label beside visible text — BLOCK when the label does not contain that text
S '\b(focus|focus-visible|focus-within):outline-none\b'                   # AR-101 Tailwind v4 (outline-style: none) — passes only with an outline-based replacement; v3's outline-none was the transparent outline and passes
S -U ':focus[\w-]*[^{]*\{[^}]*\boutline\s*:\s*(none|0)\b'                 # AR-101 CSS — confirm the replacement is an outline, not box-shadow alone
S -U -P '(&&|\?)\s*\(?\s*<\w+[^>]*\b(role=["\x27](status|alert|log)["\x27]|aria-live=)'   # AR-102 (a) live region mounted together with its message
S -P 'aria-live=["\x27{]+assertive|role=["\x27]alert["\x27]'              # AR-102 (b) assertive regions — confirm each carries an urgent error
S -P '\btab[iI]ndex\s*=\s*\{?\s*["\x27]?[1-9]'                            # AR-103 positive tabindex (attribute, JSX, el.tabIndex =)
S -P '<(button|a|input|select|textarea|summary|div|section|aside|nav|ul|ol|li|header|footer|main|form|dialog)\b[^>]*\baria-hidden=["\x27{]+true'   # AR-104 confirm the element is focusable or wraps something focusable
S -U -P '<(div|span|li|td|p|img|svg)\b(?=[^>]*\brole=["\x27](button|link|tab|menuitem|menuitemcheckbox|menuitemradio|option|switch|checkbox|radio|slider|treeitem)["\x27])(?![^>]*\bonKey(Down|Up|Press)\b)[^>]*>'   # AR-105 widget role with no key handler on the tag; -U is required for multi-line JSX tags
S -P '\bmax[lL]ength=\{?["\x27]?1["\x27]?\}?(?!\d)'                       # AR-106 one-digit boxes — confirm a pasted full code fills every box
S -P 'type=["\x27]password["\x27][^>]*auto[cC]omplete=["\x27]off|auto[cC]omplete=["\x27]off["\x27][^>]*type=["\x27]password'   # AR-106 password autofill switched off
S -P 'onPaste=\{[^}]*preventDefault|onpaste=["\x27]return false'          # AR-106 paste blocked

# O — rendered-output tells (2026-11-24). Every line only locates: confirm per the list at the end of this file.
S 'animate-(ping|pulse)\b'                                                 # AR-107 confirm a status dot or badge with no live data (skeleton loaders pass)
S -i '@keyframes\s+[\w-]*(blink|caret|cursor|ping|pulse|glow|breathe)'    # AR-107 confirm a fake live dot, or a caret on text nobody can edit
S -i 'line-through'                                                        # AR-108 CSS + Tailwind strike
C '<(s|del|strike)[\s>]'                                                   # AR-108 strike elements in rendered copy
S 'rounded-[\w\[\]./-]+[^"\x27`]{0,80}overflow-(hidden|clip)|overflow-(hidden|clip)[^"\x27`]{0,80}rounded-[\w\[\]./-]+'   # AR-109 Tailwind clip wrapper; confirm a child draws a border or divide-*
S -U -P '\{[^{}]*border-radius[^{}]*overflow\s*:\s*(hidden|clip)|\{[^{}]*overflow\s*:\s*(hidden|clip)[^{}]*border-radius'   # AR-109 CSS clip wrapper; same confirmation
S 'clip-path\s*:\s*inset\([^)]*round'                                      # AR-109 rounded clip-path over a bordered element
S 'translate\(\s*-50%\s*,\s*-50%\s*\)'                                     # AR-110 centring transform; confirm the element also runs keyframes that set transform
S -P -e '-translate-[xy]-1/2\b[^"\x27`]*\banimate-|\banimate-[\w-]+[^"\x27`]*-translate-[xy]-1/2\b'   # AR-110 Tailwind v3 only (v4 translate utilities use the translate property)

# AR-48 — the ONE INVERTED check in this sheet: it lists files that MATCH NOTHING.
# Run it on BUILT output, never on source. Build first (`next build`, `astro build`, etc.), then
# point it at the emitted HTML. Source-grepping app/**/page.tsx gives false candidates whenever
# imagery lives in a composed component — measured, see the AR-48 entry above.
rg --files-without-match -U -P '<(img|picture|video|canvas)\b|background-image:\s*url\(|<svg[^>]{0,400}?(width|height)="(6[4-9]|[7-9][0-9]|[1-9][0-9]{2,})' .next/server/app/*.html   # AR-48 — substitute the project's real build-output glob (dist/**/*.html for Astro/Vite). Then drop framework error pages (_not-found, _global-error) and confirm text-only isn't legitimate for what remains (dashboard / dev tool / docs)
# CANARY NOTE: a broken rg prints nothing, which on an inverted check reads as "every page has
# imagery" — a false CLEAN, not a false alarm. The mandatory canary above governs this line too,
# and AR-71 above (the other inverted check) — a missing rg prints no filename, which reads as "stamped".
```

## Visual-judgment subset

These rules have no faithful static pattern — verify them by eye or live DOM (Claude Browser
screenshot / browser inspect) on the rendered page:

- **AR-24** line-length — paragraphs visibly wider than ~80 chars/line; look for prose containers with no `max-width`/`max-w-*ch`.
- **AR-25** nested-cards — a shadowed/bordered rounded box sitting inside another; flatten the innermost.
- **AR-28** body-text-viewport-edge — body copy touching the left/right viewport edge (<16px gutter) at any breakpoint.
- **AR-29** text-overflow — clipped or horizontally escaping text, especially long headings at narrow widths.
- **AR-31** low-contrast — squint test plus a contrast checker on body text vs effective background (4.5:1 body, 3:1 large per AR-31 thresholds).
- **AR-45** identical-feature-card-grid — ≥3 interchangeable icon+heading+blurb cards in a row at the same size; vary them (bento) or replace the grid with prose + one strong artifact.
- **AR-47** hero-subject-mismatch — the hero image/video must DEPICT what the adjacent headline/copy claims (the solar-company-hero-showing-windmills tell). Name what the image literally shows, compare to the claim: a specific product claim over generic stock ("person at laptop", unrelated scenery) is a fail. Eyeball-only — check the rendered hero, at minimum on the home page and any landing page. (Added 2026-07-17 from the design-brief deltas; the top image-complaint in the source QA threads.)

- **AR-68** duplicate-cta-intent — read every CTA label on the page and resolve each to an *intent*, not a string. "Get in touch" and "Let's talk" are one intent in two costumes; so are "Get started" and "Start free". Two labels for one intent splits the click and reads as indecision. One primary intent per page, repeated verbatim if it appears twice.
- **AR-69** split-header-explainer — a section header built as a two-column row, big headline left and a small explanatory paragraph right. Grep can find flex/grid rows but cannot tell this shape from a legitimately parallel two-column block, so it is an eyeball call. Stack them unless the two columns are genuinely peer content.
- **AR-87** product-clone — does the page, as a whole, read as a *named* product's site (Linear, Vercel, Stripe, Notion, Apple, Ollama) rather than its own? Squint at the hero, nav and card language together; if you can name the product it resembles and the user never asked for that resemblance, it is a clone. The model defaults to cloning popular products because those patterns dominate training data (anti-slop R-30, adopted 2026-09-07); `reference-sites.md` says *study the move, never the pixels*, and `build-ledger.md` § 4 names its anchors as taste references, not targets. An explicit ask ("make it feel like Linear") is exempt and gets recorded in `.impeccable.md`. Pair with the logo-swap test (`build-ledger.md` § 6). Eyeball-only — check the rendered home page and the nav/footer chrome together (`component-archetypes.md`).

Additionally, these grep-detected rules need a manual confirmation step after a hit:
AR-05 (warmth formula on hex), AR-06 (shadow chroma + blur), AR-08 (display size), AR-15/AR-16/AR-26
(set-size, ratio, histogram math on the harvest), AR-17 (text length), AR-38/AR-40 (counts),
AR-43 (count ≥5 AND short), AR-44 (emoji is actually used as an icon), AR-46 (dark bg co-occurs; confirm contrast at runtime),
AR-48 (inverted, and runs on BUILT output not source — drop framework error pages, then confirm text-only isn't legitimate for this page type),
AR-50 (same factor on ≥3 NON-sibling elements), AR-51 (count the changed channels in the hit rule), AR-53 (hit is a surface/neutral token, not a committed monochrome system),
AR-54 (px value not divisible by 4), AR-55 (read the five input sub-checks by eye), AR-57 (row actually mixes intrinsic heights),
AR-58 (count DISTINCT families, not declarations), AR-59/AR-60 (hit is a heading, and the italic word carries a g/j/p/q/y descender),
AR-62 (does it pause on BOTH hover and focus), AR-63 (a committed monochrome/OLED register is legitimate),
AR-64 (prose legitimately discussing scrolling is not a scroll cue), AR-67 (the version is real and the page is a launch/changelog),
AR-70 (BOTH the background and the accent halves hit — background alone is AR-05; the sage variant counts as an accent half),
AR-72 (the literal sits outside a :root / @theme / [data-theme] / .dark block and is not an anchor/id), AR-73 (the element could be the largest in ANY viewport),
AR-74 (the media is the hero / first-section image, not a below-the-fold one), AR-75 (the loop is over an unbounded collection and no yield/idle/transition break exists),
AR-76 (count of distinct selectors, or a global heading rule), AR-78 (the paragraph is genuinely left-aligned in a hero/section head),
AR-79 (max weight from the harvest), AR-80 (figures exist AND no tabular-nums reaches them), AR-81 (DISTINCT packages, not import lines),
AR-82 (the words are footer column headings), AR-83 (the figure is unsourced — sourced figures pass), AR-85 (the circles wrap check/x icons in a comparison), AR-86 (share of one duration across all transitions), AR-88 (it builds initials or capitalises a name),
AR-89 (no plural logic covers the string), AR-90 (no title, tooltip or full value elsewhere),
AR-91 (the element follows the pointer), AR-93 (no `limit > 0` guard), AR-95 and AR-96 (eyes only: screenshot at 390 px and with the header over each section), AR-98 (the blur animates),
AR-99 (no click or tap path reaches the same result), AR-100 (the label does not contain the visible text), AR-101 (no outline-based indicator remains; a Tailwind v3 project's `outline-none` passes),
AR-102 (the region mounts with its message, or an assertive region carries a non-error), AR-104 (the element is focusable or wraps something focusable), AR-105 (no key handler is attached elsewhere — a hook or `addEventListener`),
AR-106 (a pasted full code fills every box, or a password manager still fills the field),
AR-107 (no live data or changing state feeds the dot, or the caret sits on text nobody can edit; a pulsing loading skeleton passes), AR-108 (the strike is decoration, not a real edit, an old price or a finished item),
AR-109 (zoom a screenshot on one corner: the stroke stops where the arc starts), AR-110 (the element that carries the centring transform also runs keyframes that set `transform` without restating it; watch one full cycle).
