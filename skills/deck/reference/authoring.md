# Authoring contract

Write the deck so the checker can measure it and the exporter can rebuild it natively. `deck init` writes this skeleton; keep its structure.

## Skeleton

```html
<meta name="deck-density" content="speaker">   <!-- or "reading" -->
<meta name="deck-minutes" content="10">        <!-- optional: talk-time check at ~140 wpm -->
<style id="deck-runtime">…inlined runtime.css…</style>
<script type="application/json" id="deck-claims">
[{ "claim": "41%", "source": "Q3 board pack, p. 4" }]
</script>
<main class="deck">
  <section class="slide s-metric" data-slide-id="retention" data-layout="metric"
           data-takeaway="Retention rose after onboarding changed">
    …
    <aside class="notes">What you say. Plain text; line breaks are kept.</aside>
  </section>
</main>
<script id="deck-runtime">…inlined runtime.js…</script>
```

- Every slide is a direct child `section.slide` of `main.deck`, drawn on a 1920×1080 stage. The runtime scales the stage to the window and never reflows it. Lay slides out in stage pixels.
- `data-slide-id`: a unique, stable, lowercase slug. Reviews and notes key on it.
- `data-layout`: the layout's name. `check` warns when 3 slides in a row share one.
- `data-takeaway`: the one thing the slide must land. Used by the blind read-back.
- `aside.notes`: the speaker notes. They become PPTX notes and fill the presenter window.
- `data-bleed` on an element that is meant to run off the slide (a full-bleed photo).
- `data-pptx="image"` on a slide that should ship to PPTX as one picture.

## Claims ledger

A JSON array of `{ "claim", "source" }`. A figure on a slide counts as sourced when its text appears inside some `claim` (spaces and commas are ignored, so `12 000` matches `12,000`). Figures that need a ledger entry: percentages, money, multipliers (`3x`, `3×`), magnitudes (`4k`, `2.1M`, `bn`), decimals, and grouped thousands. Plain counts and years don't. Charts carry their own `data-source`.

## What exports natively

| In the HTML | In the PPTX |
|---|---|
| Text in any element: headings, paragraphs, list items, spans, links | Editable text box with the same runs (font, size, weight, colour, underline, letter-spacing, case), line spacing and alignment |
| `ul` / `ol` with visible markers | Native bullets or numbers (in the text colour) |
| Solid backgrounds, borders (each side), border-radius, box-shadow | Rectangle or rounded rectangle, with its line and an outer shadow |
| `table` | Native table: cell fills, per-side borders, colspan, rowspan |
| `figure.chart[data-chart]` | Native, editable chart (bar, line, pie, doughnut) with the same colours |
| `img` | Picture at its displayed size, cropped as shown |
| `background-image` (gradients, photos), `filter`, `backdrop-filter`, `clip-path`, masks, blend modes | Picture of the box, with its text kept as editable boxes on top |
| `svg`, `canvas`, `video`, `iframe`, math, `transform`, vertical text | Picture, text included |
| `::before` / `::after` with text | That text is added to the run |
| `::before` / `::after` used as decoration | Dropped (`check` warns PSEUDO_DECOR): use a real element |
| CSS animations and transitions | Not exported; the browser deck plays them |

Write the static final state as the base style and animate only *from* something (`@keyframes in { from { opacity: 0 } }`). `check` and the exports switch animations off and measure that base state. Respect `prefers-reduced-motion`; the runtime already does for slide changes.

Builds run only on the open slide. The runtime holds every animation on a hidden slide at `none`, so a build on slide 5 starts when slide 5 opens (not at page load, unseen) and replays each time the slide is shown again. Write builds as plain rules (`.s-list li { animation: rise .5s ease both }`); no `.is-active` prefix is needed. Stagger with `animation-delay`, and give delayed items `animation-fill-mode: both` (or `backwards`), or they show their finished look during the delay and then jump back to the start. A deck built before this runtime keeps its old inlined copy: rebuild it with `deck init` and move the slides across to get the fix.

Centre with flex or grid, not `transform: translate(-50%, -50%)`. A static `transform` exports as a picture, and a keyframe that sets `transform` replaces it whole, so the element jumps while it builds. In keyframes, animate the separate `translate`, `scale` and `rotate` properties, as the starter's `rise` does.

## Charts

```html
<figure class="chart" aria-label="Weekly active users by quarter" data-source="Analytics export, 2026-10-01"
  data-chart='{"type":"bar","labels":["Q1","Q2","Q3"],"series":[{"name":"WAU","values":[12,18,31]}],"unit":"k"}'></figure>
```

`type` is `bar`, `line`, `pie` or `doughnut`. Several `series` give grouped bars or several lines. Optional: `unit` (a suffix on value labels) and `max` (the axis ceiling). Give the figure a size (flex or explicit width and height). Colours come from `--chart-1` … `--chart-6`. Style `.chart-label` and `.chart-value` (SVG `fill`, `font-size`). The figure gets no title: the slide title states the conclusion.

## Layout rules that keep the PPTX clean

- Put each block of text in its own heading, paragraph or list item. Loose text mixed with block elements inside one `div` still exports, but as several boxes that are harder to edit.
- Put effects on backgrounds, never on text. Gradient text (`background-clip: text`) and rotated text become pictures.
- No highlight backgrounds on inline spans; use colour or weight.
- Give text containers room: the exporter widens boxes by 2% (PowerPoint sets text slightly wider than Chromium), and `check` fails text that leaves its box.
- Images and fonts are local files next to the deck. `check` warns on any network load (EXTERNAL), because a projector laptop may be offline.

## Floors at the 1920 stage

1 stage px is 0.5 pt in the PPTX. `check` enforces:

| | Error below | Warn below |
|---|---|---|
| Body text | 22px (11 pt) | 28px (14 pt) |
| Meta: `.meta`, `.kicker`, `.source`, `footer`, `small`, `figcaption`, `[data-role="meta"]` | 18px | 20px |
| Contrast against the rendered backdrop (worst tenth of pixels) | 4.5:1 under 40px, 3:1 from 40px (30px bold) | |
| Distance from the slide edge | | 40px |
| Words per slide (body text) | speaker 90, reading 200 | speaker 45, reading 130 |

## Presenting

Open the HTML in a browser. Keys: arrows, Space, PageUp/PageDown, Home/End, `F` fullscreen, `P` presenter window (notes, next slide's title, clock; click the clock to reset), `B` or `.` black screen. `#5` in the URL opens slide 5. On touch screens, tap the left third to go back and anywhere else to go forward. Print from the browser for a PDF, or use `deck pdf`.
