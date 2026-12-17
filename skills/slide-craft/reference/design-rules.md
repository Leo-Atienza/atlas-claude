# Design rules for slides

All sizes assume a 16:9 slide of 13.333 × 7.5 in (960 × 540 pt). For a 10 × 5.625 in slide, multiply point sizes by 0.75.

## Grid and margins

- Outer margin: 0.6 to 0.8 in on all sides. Nothing but full-bleed images and background panels crosses it.
- A 12-column grid inside the margins, gutter about 0.25 in. Text blocks start on a column edge.
- Titles sit at the same top line and left edge on every content slide. Readers notice a title that jumps by 5 pt.
- One spacing scale for gaps, for example 0.15, 0.3, 0.5, 0.8, 1.3 in. No hole on a slide bigger than its content, except on statement and big-number slides, where the space is the point.
- Text line length: at most about 60 characters per line for body text. A text box that spans the full slide width at 18 pt is too wide; use two columns or a narrower box.

## Type scale

| Role | Size | Notes |
|---|---|---|
| Display (title slide, statement slide) | 56 to 80 pt | Leading 0.95 to 1.05, tracking slightly tight |
| Slide title | 32 to 40 pt | States the conclusion, one or two lines |
| Body | 16 to 20 pt | **Floor 14 pt** |
| Label, source, caption | 10 to 12 pt | Uppercase only when short |
| Hero number | 110 to 160 pt | One per slide |

- Keep at least a 1.25 ratio between steps; sizes that are close look like a mistake.
- Drop a weight as size rises: a bold 72 pt title looks heavy; semibold or regular reads better.
- Left-align body text. Centre only a short title or a single statement. Never justify.
- One body size for the whole deck, even on a slide with a single line. Pick the size that would still fit about 12 lines.
- Bullets: at most 3 to 5 per slide, each one line or two. One indent level at most; deep bullet hierarchies hide the finding (Tufte's analysis of the Columbia shuttle slides). When every item fits on one line, drop the bullet characters. A bullet list is one layout among many, not the default.
- The text area can be narrower than the slide, as long as every slide uses the same width.

## Density

| Mode | Words on the slide | Where the detail goes |
|---|---|---|
| Presented (speaker carries it) | about 10 to 45 per slide | Speaker notes |
| Sent (read alone) | up to about 120 per slide, still one takeaway | On the slide, in a clear hierarchy |

Content that does not fit: split the slide. Never reduce body text below the floor and never let text auto-shrink.

## What the research supports

These rules come from studies of how people learn from slides (Mayer's multimedia principles and later meta-analyses), not from taste:
- **Assertion and evidence.** The title is a full-sentence claim; the body is visual evidence for it (a chart, a photo, a diagram), not bullets. In a study of engineering students this gave better understanding and lower effort than topic-plus-bullets slides (Garner and Alley).
- **No decorative images.** Interesting but irrelevant pictures reduce learning (68 studies, effect about −0.33). An image must show something the claim depends on.
- **Labels on the thing.** Put each label on or next to the part it explains, not in a legend or a separate text block (58 comparisons, effect about +0.63).
- **Signal the structure.** One cue (the accent colour, an arrow, a highlight box) shows where to look; it helps most for audiences new to the topic.
- **No script on screen** in presented decks: the speaker's sentences go in the notes; short phrases on the slide are fine. Exceptions: decks sent to be read, and audiences reading in a second language, who benefit from more text.

## Colour

- Build the palette as roles, not a swatch dump: **ground**, **ink** (main text), **muted ink** (secondary text), **accent** (the one thing to look at), optionally **second accent** and **panel** (a slightly different surface).
- Tint the neutrals toward the palette's hue. Pure grey (#808080 family) on a warm palette looks dead; pure black text on pure white is harsher than needed (use a very dark tinted ink, for example #1C1B1A).
- The accent is rare. It marks the key bar, the key number, the key word. About 5% of a slide's area; over about 10% it stops being an accent.
- If the primary and the accent are within about 20 degrees of hue, they are one colour. Give the accent a job the primary does not have, or drop it.
- Contrast on the slide's real background: body text at least 4.5:1, text at 24 pt and up (or 19 pt bold) at least 3:1. Aim higher than the floor: projectors wash out contrast. Muted text built by lowering opacity usually fails; darken the colour instead.
- Text over a photograph needs a solid panel or a dark scrim under it. "It reads on my screen" is not a test.

## Layout families (vary them)

Plan the layout of each slide from this list. Using the same one three times in a row is a defect.

1. **Statement.** One sentence, display size, lots of space. Openers, section starts, the ask.
2. **Big number.** One hero number with a one-line label and a source.
3. **Title + body.** The workhorse. Title on top, 1 to 4 short points or a short paragraph, optional small visual.
4. **Split.** Image or chart on one side (half or two thirds), text on the other. Image goes edge to edge on its side.
5. **Full-bleed image.** Photograph across the whole slide, one line of text on a panel or scrim.
6. **Comparison.** Two columns, before/after, us/them, option A/option B, with the same structure on both sides.
7. **Timeline or process.** 3 to 6 steps along one axis, each a short label.
8. **Chart.** One chart, one message, the title states that message.
9. **Table.** Only when the reader must compare across rows; at most about 6 rows by 5 columns on a slide.
10. **Quote.** A real quote, attributed, large.
11. **Grid of evidence.** 3 to 6 small items (logos the source provides, screenshots, metrics), deliberately unequal if one matters more.
12. **Diagram.** A drawn structure (a map, a flow, a count shown as shapes) that carries the slide's claim, with at most one line of text beside it.

Rhythm across the deck:
- A 10-slide deck uses at least four families.
- After a dense slide, a lighter one.
- A statement, big number or full-bleed slide every 3 to 4 slides resets attention.
- Change the background tone on purpose (a section, the ask), not slide by slide.
- Section divider slides earn their place only in decks over about 15 slides.

## Charts

- One message per chart; the slide title says it ("Costs fell 18% after the switch").
- Label the data directly at the bars or line ends. Drop the legend when direct labels work, drop gridlines, drop the value axis when values are labelled.
- Start with every series in grey, then colour only the one that carries the point in the accent. Remove borders, gridlines and markers.
- When several series are compared as equals and none carries the point alone, run the colour-swap test: if two series could trade colours without changing what the chart says, give them plain category colours from the palette, never red, green or amber. Keep red, green and amber for charts where the colour itself means good, bad or warning, and label those too (SKILL.md step 7, item 9: no meaning by colour alone). A single series stays one colour, plus the accent on the bar that carries the point; never a different hue per bar.
- Plot only the values the source gives (a derived value counts when its arithmetic is shown, SKILL.md step 2). No interpolated or extrapolated points, no smoothed curves through sparse data, no rounding that flatters: round the way the source does, or not at all. Qualitative material (strategy, lessons, process) gets no chart; use a table, a diagram or a statement slide.
- Bar charts start at zero. No 3D charts, no pie charts with more than 4 slices, no donut used as decoration.
- Use native PowerPoint charts when the tool supports them (the user can edit the data). An image of a chart is a fallback.
- Put the source under the chart in the label size.

## Images and icons

- Images the user supplies: check each is usable (resolution, crop, subject) before planning a slide around it.
- Never stretch an image: crop it to the frame's ratio.
- Do not crop through faces, logos or text.
- An icon earns its place only when it carries meaning a word cannot. Generic icons above each heading are a tell. One icon set, one style, one stroke weight per deck.
- No clip art, no stock "handshake" or "lightbulb" imagery, no AI-generated pictures of people presented as real.

## Bans (generated-deck tells)

- Topic titles ("Overview", "Background", "Results", "Conclusion").
- Purple-to-blue or teal-to-purple gradients; glowing blobs; glassmorphism panels.
- Everything centred.
- Grids of identical cards with an icon above each heading; a coloured stripe down the edge of every card; lightbulb-for-ideas and gear-for-process icons.
- Every slide the same density: same title length, same bullet count. Include at least one deliberately sparse slide.
- One font at similar sizes and weights everywhere: hierarchy needs a clear step in size, weight or face.
- Emoji as bullets or decoration.
- Drop shadows, bevels or outlines on everything; WordArt.
- A logo on every slide; a footer with the date and "Confidential" on a class project.
- More than two fonts; more than one accent doing the same job.
- Text over a busy photograph without a panel or scrim.
- Placeholder text, empty placeholders, "Lorem ipsum", "Insert image here".
- "Agenda" slides for decks under about 10 slides; "Thank you!" or "Questions?" as the last slide.
- Animations and transitions used as decoration. If used at all: one simple build per slide, only where it reveals the argument in order.
- Motion that fakes a live state: a pulsing or glowing "live" dot with no live data behind it, a blinking cursor after a title nobody types into.
- Strikethrough as emphasis: a struck-out word followed by the "better" one (struck "cheap", then "affordable"). Strike only a real edit, such as an old price next to the new one.
- Filler copy ("empower", "leverage", "cutting-edge", "seamless", "unlock") and invented precision ("37.4% faster" with no source).
- Working notes leaking onto slides: "Option A", layout names, "Slide 4", file names.

Every ban has a replacement: topic title → the slide's conclusion; card grid → a table, a split, or one item made larger than the rest; gradient → a flat ground from the palette; icon above each heading → no icon and a stronger heading; "Thank you" → the ask with a name, a date or a number; fake live dot → the state in a plain word, or nothing; struck-out word → the new word alone, stressed by size or weight.
