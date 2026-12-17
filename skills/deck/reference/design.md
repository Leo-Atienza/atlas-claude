# Deck design

Decks follow impeccable's rules for type and colour: its font-selection procedure and reflex-font ban (`skills/impeccable/SKILL.md`), and `skills/impeccable/reference/color-and-contrast.md`. This page adds only what is specific to slides.

## Style discovery

Unless a brand or a chosen style exists, build an option board (`skills/impeccable/reference/option-boards.md`) of **three title slides**, each at the real 1920×1080 stage size and holding the deck's real title:

1. a safe reading of the brief,
2. a bolder one,
3. a wildcard.

Any two may share at most one of: layout, type, colour, imagery. Pitch the three in one line each before building them. When the user picks or mixes, write the tokens into `:root` and delete the board.

A brand template given as .pptx/.potx: `deck theme` prints its colours and fonts as tokens. Keep the brand's faces even if impeccable lists them as reflex fonts: an established brand is exempt.

## Fonts by output

| Output | Fonts |
|---|---|
| Browser deck, PDF | Any face vendored next to the deck (`@font-face` with a local `url()`). The PDF embeds what it renders |
| PPTX | PowerPoint names fonts, it does not embed them. Use faces installed on the presenting machine, or accept substitution. The `fonts` list in the pptx result marks the ones that ship with Office (`office: true`) |

When PPTX matters and the design font isn't Office-safe, say so at style time, not at export.

## Type scale at the 1920 stage

| Role | Size | Notes |
|---|---|---|
| Display (title, statement) | 112–160px | Tight leading (0.95–1.05), slight negative tracking |
| Slide title | 64–80px | States the conclusion |
| Body | 32–40px | Floor 28px |
| Label, kicker, source | 20–24px | Uppercase only when short |
| Hero number | 220–320px | One per slide |

Keep at least a 1.25 ratio between steps. Heavier weights at large sizes look clumsy: drop a weight as the size rises.

## One slide, one idea

- The title is the conclusion ("Retention rose after onboarding changed"), not the topic ("Retention").
- `speaker` density: 1–3 points, at most about 45 words. Detail goes in the notes.
- `reading` density: up to about 130 words, still with one takeaway.
- Content doesn't fit: split the slide. Never shrink type to make room.
- Charts: one message per chart. Label the bars directly, drop the gridlines and the value axis, and colour the bar that matters in the accent with the rest neutral.
- Charts plot only what the source gives: every value you put in `data-chart` is in the source named by `data-source`. No interpolated or extrapolated points, no smoothing, no rounding that flatters. Qualitative material (strategy, lessons, process) gets no chart.
- Sources sit on the slide in the meta size, as well as in the ledger.

## Rhythm across the deck

- Never 3 slides in a row with the same layout (`check` warns).
- A full-bleed statement, a hero number or an image slide every 3–4 slides resets attention.
- Change background tone on purpose (sections, the ask), not slide by slide.
- End on the ask or the next step, not on "Thank you" or "Questions?".

## Bans (deck tells)

Purple-to-blue gradients on white. Everything centred. Grids of identical cards with an icon above each heading. Emoji as bullets. Clip-art icons. Drop shadows on everything. Glassmorphism. A logo on every slide. Text over a busy photo without a solid panel or scrim (`check` measures it as LOW_CONTRAST). Lorem ipsum or "TODO" anywhere (`check` fails it).

## Visual review (after `check` passes)

Read `sheet.png`, then each slide at full size where something looks off:

1. Does the eye land on the takeaway first?
2. Are left edges aligned across slides (titles, body, sources)?
3. Do gaps follow one spacing scale, with no hole bigger than the content?
4. Is any image cropped through a face, a logo or text?
5. Do sequences of slides read as one deck (same type, same margins, same accent use)?
6. In dark slides, is muted text still readable on a projector? Projectors wash out contrast, so keep a margin above the floor.
7. Does every rounded box keep its outline round the corners? A child's border inside a rounded `overflow: hidden` wrapper is clipped at the arcs, so the line stops where the curve starts. Put the border and the radius on the same element.
