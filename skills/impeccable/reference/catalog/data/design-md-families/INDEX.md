# DESIGN.md family corpus — index

> 27 family-framed `DESIGN.md` files in 9 aesthetic families + 8 remix arbitrations, vendored verbatim
> from [rohitg00/awesome-claude-design](https://github.com/rohitg00/awesome-claude-design) @ `7f60ee5`
> (MIT © 2026 Rohit Ghumare — LICENSE alongside; see ../../NOTICE.md § 2026-09-07). This INDEX and
> its two sections at the bottom are ATLAS synthesis, not upstream text. Everything about the
> Claude Design product surface was deliberately not taken.

A second corpus beside `../design-md/` (74 extracted real-site systems). The difference: these are
**hand-written per aesthetic family**, each ending in an *Agent Prompt Guide* that states `Bias:` and
`Reject:` in one line — vocabulary for *which family* a brief belongs to, where the extracted corpus
answers *what one real system measures*. Fifteen sites appear in both by name; the files are different
documents (a family framing vs an extraction) and both stay.

**Read a file only after picking it here** (~5–8 KB each). **Layer-2 precedence applies, and it is
not optional**: reference vocabulary, never clone targets (AR-87) — every one is a live trademarked
identity. impeccable's font ban-filter and absolute bans still win; hexes are adapted into OKLCH per
`reference/color-and-contrast.md`, never pasted raw. The genre in `build-ledger.md` § 3 maps onto
these families roughly as: editorial → editorial / warm / indie · modern-minimal → editorial /
data-dense · atmospheric → cinematic / terminal / glass · playful → playful / brutalist.

```bash
rg -i "warm|serif|terracotta" ~/.claude/skills/ui-ux-catalog/data/design-md-families/INDEX.md   # 1. pick
sed -n "1,80p" ~/.claude/skills/ui-ux-catalog/data/design-md-families/warm/claude.md          # 2. open exactly one
```

## Editorial minimalism — `editorial/`

*calm neutrals, one surgical accent, information density that reads like a designed document.*

| File | System | Character |
|---|---|---|
| `editorial/linear.md` | Linear — Editorial Minimalism | Reference DESIGN.md for calm-neutral SaaS with one surgical purple accent. |
| `editorial/vercel.md` | Vercel — Editorial Grayscale | Reference DESIGN.md for grayscale-only editorial. No accent. Geometry and type carry the entire identity. |

## Terminal-core — `terminal/`

*monospace-led, near-black paper, CLI grammar as brand.*

| File | System | Character |
|---|---|---|
| `terminal/ollama.md` | Ollama — Terminal-Core | Reference DESIGN.md for monochrome, mono-everywhere, CLI-first aesthetic. |
| `terminal/opencode.md` | OpenCode AI — Terminal Native | Reference DESIGN.md for OSS terminal coding agent: near-black canvas, off-white text, phosphor-green action, IBM Plex Mono everywhere, hard edges. |
| `terminal/warp.md` | Warp — Modern Terminal-Core | Reference DESIGN.md for terminal-aesthetic with chromatic warmth. Mono-first, but neon teal and coral break the ascetic. |

## Warm editorial — `warm/`

*cream paper, serif headlines, terracotta-class accent, generous measure.*

| File | System | Character |
|---|---|---|
| `warm/claude.md` | Claude (Anthropic) — Warm Editorial | Reference DESIGN.md for a terracotta-on-cream editorial aesthetic. Drop into Claude Design → scaffolds the full system. |
| `warm/mercury.md` | Mercury — Banking Editorial Warmth | Reference DESIGN.md for fintech that wants to feel calm and considered, not chrome-and-glass cold. Cream canvas, indigo action, dashboard density that still reads like editorial. |

## Data-dense pro — `data-dense/`

*dashboards and docs where scanability wins; tight scales, tabular numerals.*

| File | System | Character |
|---|---|---|
| `data-dense/clickhouse.md` | ClickHouse — Data-Dense Pro | Reference DESIGN.md for dashboard-first, chart-heavy, saturated-on-charcoal dev-tool aesthetic. |
| `data-dense/datadog.md` | Datadog — Observability Density | Reference DESIGN.md for monitoring dashboards: deep navy chrome, royal-purple brand, warm-cool categorical chart palette tuned for stacked time series at 1px tick precision. |
| `data-dense/mongodb.md` | MongoDB — Data-Dense Atlas | Reference DESIGN.md for developer database UIs: forest-green leaf brand, deep slate chrome, dashboard-first density with marketing surfaces in light editorial. |
| `data-dense/posthog.md` | PostHog — Friendly Data-Dense | Reference DESIGN.md for analytics products that don't want to feel cold. Saturated cobalt + warning yellow on white. Hedgehog-tier personality without losing chart density. |

## Cinematic dark — `cinematic/`

*full-bleed image plates, oversized display, film-poster restraint.*

| File | System | Character |
|---|---|---|
| `cinematic/bmw.md` | BMW — Editorial Performance Blue | Reference DESIGN.md for luxury automotive editorial that needs to feel engineered. White slabs, full-bleed performance photography, BMW corporate blue rising into a deeper blue at active states, restrained Helvetica-grade typography. |
| `cinematic/cohere.md` | Cohere — Enterprise AI Gradient | Reference DESIGN.md for enterprise-AI brands that need to feel premium, dark, and quietly futuristic. Ink canvas, Unica grotesque type, saturated coral-to-violet brand gradient deployed as backdrop and accent rule, full-pill buttons, generous oversized display. |
| `cinematic/ferrari.md` | Ferrari — Chiaroscuro Rosso Corsa | Reference DESIGN.md for performance brands that need to feel theatrical. High-contrast black-and-white frames cut by Rosso Corsa red, sharp 0-radius components, FerrariSans across the entire page, photography that treats the car as sculpture. |
| `cinematic/lamborghini.md` | Lamborghini — Black Cathedral Gold | Reference DESIGN.md for hyper-luxury that needs to feel forged. True-black canvas, oversized LamboType nameplates at 120px+, hexagonal angle motifs, single warm-gold accent for primary actions, photography lit like a vault. |
| `cinematic/minimax.md` | MiniMax — Cinematic Lab | Reference DESIGN.md for AI-lab cinematic: pure black canvas, neon-lime accent on charcoal chrome, geometric DM Sans / Outfit type, pill-shaped CTAs. |
| `cinematic/nvidia.md` | NVIDIA — Cinematic Compute | Reference DESIGN.md for GPU-vendor cinematic: chrome-black canvas, signature green action, video-led hero, hard-edged grotesque headlines. |
| `cinematic/renault.md` | Renault — Aurora Pop Geometric | Reference DESIGN.md for European mobility brands that need to feel modern and warm at once. Paper-white canvas with full-bleed aurora gradients (yellow → magenta → cyan), the diamond logomark as primary geometric anchor, NouvelR across the page, restrained 4px corner softening on inputs only. |
| `cinematic/runway.md` | RunwayML — Cinematic Dark | Reference DESIGN.md for film-grade dark UI, oversized type, motion-forward hero sections. |
| `cinematic/tavus.md` | Tavus — Cinematic Conversational AI | Reference DESIGN.md for video-AI products that need to feel premium and human at once. Cream off-white canvas with deep ink contrast, one warm pink accent, oversized display serif intercut with a compact display grotesque. |

## Playful colour — `playful/`

*multi-accent, rounded, motion that responds; consumer and education.*

| File | System | Character |
|---|---|---|
| `playful/canva.md` | Canva — Design Platform Playful | Reference DESIGN.md for design tools that need to feel friendly and full-spectrum without sliding into kitsch. Canva-purple action, periwinkle and sky support tones, generous radii, gradient surfaces used as backdrops not buttons. |
| `playful/figma.md` | Figma — Playful Color | Reference DESIGN.md for multi-color, rounded, illustration-friendly SaaS. |
| `playful/toss.md` | Toss — Playful Fintech | Reference DESIGN.md for Korean-fintech playful: Toss Blue against bright white, Toss Product Sans paired with Noto Sans KR, generous radii, friendly mood, mobile-first density. |

## Glass / soft-futurism — `glass/`

*translucent surfaces over calm backdrops — the ONE-panel exception to the glass ban.*

| File | System | Character |
|---|---|---|
| `glass/apple.md` | Apple — Glass / Soft-Futurism Reference | Reference DESIGN.md for premium consumer software with translucent surfaces. SF Pro everywhere, system tints sparingly, vibrancy materials over solid fills. |
| `glass/arc.md` | Arc Browser — Glass / Soft-Futurism | Reference DESIGN.md for frosted translucency, pastel gradients, soft geometry. |

## Neon brutalist — `brutalist/`

*hard borders, loud type, deliberate ugliness as identity.*

| File | System | Character |
|---|---|---|
| `brutalist/the-verge.md` | The Verge — Neon Brutalist | Reference DESIGN.md for hard-edge editorial publishing with saturated single-hue accent. |

## Cult / indie picks — `indie/`

*small-team products with a strong hand-set voice.*

| File | System | Character |
|---|---|---|
| `indie/granola.md` | Granola — Cult / Indie | Reference DESIGN.md for warm-glass AI notetaker aesthetic. Not in VoltAgent's catalog. Worth cloning. |

## Remixes — two parents, arbitrated — `remix/`

*each file names which parent wins each axis and why, plus the documented creative tensions.*

| File | System | Character |
|---|---|---|
| `remix/granola-x-criterion.md` | Granola × Criterion — Premium Notes With Gravitas | Remix. Granola's warm cream + frosted glass + Criterion Collection's film-archive editorial rigor. For premium consumer apps that want to feel like a curated library, not a productivity tool. |
| `remix/linear-x-claude.md` | Linear × Claude — Editorial SaaS with a Soul | Remix example. Linear's surgical density + Claude's warm editorial restraint. Inherits Linear geometry, swaps accent to terracotta, keeps Inter for UI but adds Tiempos for headlines. |
| `remix/mercury-x-linear.md` | Mercury × Linear — Surgical Density On Warm Paper | Remix. Mercury's cream-canvas fintech warmth + Linear's surgical UI density. For B2B finance dashboards, billing consoles, and treasury tools that need Linear-grade information density without losing the trust-broadcasting warmth Mercury earned. |
| `remix/notion-x-duolingo.md` | Notion × Duolingo — Friendly Education SaaS | Remix. Notion's warm neutral document surface + Duolingo's saturated greens, rounded corners, and tactile feedback. For learning platforms, courses, and education tools that want to feel like a serious workspace and a friendly tutor at once. |
| `remix/ollama-x-elevenlabs.md` | Ollama × ElevenLabs — CLI Tool With A Cinematic Hero | Remix. Ollama's pure terminal monochrome + ElevenLabs' cinematic dark gradients and electric-blue motion. For CLI / OSS tool landing pages that want the hero to feel like a product film, then settle into terminal density below the fold. |
| `remix/stripe-x-a24.md` | Stripe × A24 — Fintech Pitch With Personality | Remix. Stripe's grid + A24's poster boldness. For pitch decks, investor sites, premium fintech that needs to feel less corporate. |
| `remix/vercel-x-pitchfork.md` | Vercel × Pitchfork — Editorial Docs With An Opinion | Remix. Vercel's grayscale-only restraint + Pitchfork's `#ff5d1f` orange and editorial serif. For docs, changelogs, and developer-marketing pages that want to read like a magazine review without losing technical credibility. |
| `remix/warp-x-sentry.md` | Warp × Sentry — Developer Dashboard With Warmth | Remix. Warp's mono grid + Sentry's lilac purple. Dashboards that don't read as funeral parlors. |

## The family picker — three questions, one forced answer (synthesis of upstream `prompts/family-picker.md`)

Ask, in order, and do not recommend until all three are answered:

1. Is the product **read-heavy** (docs, articles, long-form) or **scan-heavy** (dashboards, tables, dense UI)?
2. Who is the **primary user** — developer, designer, creator, consumer, or prosumer?
3. Does the brand need to feel like it took **courage**, or should it feel **familiar and trustworthy**?

Then output exactly this, and **force one family**:

```
RECOMMENDED FAMILY: <name>   WHY: <two sentences tying the answers to the family>
REFERENCE 1 / 2:   <two files above>
ALTERNATIVE:       <second-best family>
AVOID:             <the family that would be WRONG here, with a one-sentence reason>   ← the line that carries the information
```

Variations worth using: *competitive mode* (Q4 "who are your three closest competitors?" → recommend the family that *differentiates*) and *budget mode* (Q4 team size → match family complexity to capacity). The pick feeds impeccable's costume decision tree as a **brief**, never as output.

## The remix arbitration — which parent wins each axis, and why (synthesis of upstream `prompts/remix-two-brands.md` + the 8 remix files)

Combining two references is where slop collages come from. The remix files avoid it by **arbitrating explicitly** before rendering — the missing step between "recombine" and "prove" in `wiki/web-dev/design-synthesis.md`:

1. **Typography from A or B, not both** — justify the pick (one parent's display, one parent's UI face at most).
2. **Colour: neutrals from one parent, accent from the other.** Never two accents — pick one, and say what it *preserves* (`stripe-x-a24.md`: "Stripe purple stays as primary CTA across both modes — replacing it kills the fintech trust signal").
3. **Spacing: the stricter scale wins.**  4. **Radii: whichever fits the chosen typography.**  5. **Depth: the more restrained parent.**
6. **Per component, name which parent contributed which token, and why.**
7. **Merge both Do/Don't lists, remove contradictions, and record what remains as *creative tensions* for the team** — including the surface split that resolves them ("confine the poster contribution to hero / case-study / about; never dashboard, pricing, or compliance copy").
8. **End with the traced token count per parent** ("Parent DNA: A 22 · B 19 → 54 / 46 %"). If one parent is under ~30 %, it is a garnish, not a parent — drop it or the remix is a costume swap.

The output must read as a third brand that could stand on its own, not a blend.
