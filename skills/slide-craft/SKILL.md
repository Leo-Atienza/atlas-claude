---
name: slide-craft
description: Design layer for PowerPoint decks that look made by a designer, not generated. Use whenever the user asks for a presentation, slide deck, pitch deck, talk slides, a .pptx, or wants an existing deck redesigned, restyled or reviewed for design. Works on top of whatever pptx tooling is available (python-pptx, pptxgenjs, an existing pptx skill), adding the story, a chosen visual direction, a type and colour system, layout rhythm, anti-slop bans and a render-and-look QA loop.
license: MIT
---

# Slide craft

Most generated decks fail the same way: a topic title, five bullets, a stock icon, a blue or purple accent, the same layout twelve times, and nobody looked at the result. This skill fixes that with a fixed order of work. It does not replace the tool that writes the .pptx file; use whatever is available and apply these rules to what it produces.

Read before building:
- [reference/direction.md](reference/direction.md): pick a visual direction that is not the default one.
- [reference/design-rules.md](reference/design-rules.md): type scale, colour, layout, charts, rhythm, bans.
- [reference/pptx-mechanics.md](reference/pptx-mechanics.md): file-level gotchas, editing existing decks, rendering for QA.

## Scope

| Ask | Do |
|---|---|
| New deck, pitch, talk, class presentation | Full workflow below |
| Redesign an existing .pptx | Extract its text and notes first, keep every fact and the order of argument, rebuild the design. Step 0 in pptx-mechanics.md |
| Small edit to a few slides of an existing deck | Edit in place, keep its masters and theme, apply only the review list in step 7 |
| Review a deck's design | Render it, run `scripts/lint_deck.py`, report numbered findings, change nothing |
| Word document, PDF report, poster | Out of scope: these rules are tuned for slides |

## Workflow

**0. Tools.** Check once what exists: `python -c "import pptx"`, `node -e "require('pptxgenjs')"`, and a renderer: `soffice` or `libreoffice` on PATH (on Windows usually `C:\Program Files\LibreOffice\program\soffice.exe`). `--version` can print nothing on Windows, so prove the renderer by converting the first build to PDF. Say what is missing. No renderer means step 6 is done by reading the lint output only, and the hand-off must say the slides were not looked at.

**1. Intake.** Ask only what cannot be inferred, in one message: audience, purpose (inform, persuade, teach, report), length (about one slide per minute of talk), whether it is **presented** (the speaker carries detail) or **sent** (people read it alone), brand or template if any, and the source material. If the user says "just make it", decide these yourself and state the choices in one line.

**2. Facts.** Read the material first. Every number on a slide (percent, money, counts, dates) needs a source you can name: a file and page, a URL, the user's message. A number you derive (5 × $1,200 = $6,000) is fine when its inputs are sourced: show the arithmetic on the slide or in the notes, and check that the title claims only what the arithmetic covers. No source: drop the number or ask. Never invent statistics, quotes, logos or customer names to fill a slide.

**3. Story.** First write the big idea: one sentence that takes a position someone could disagree with and says what is at stake. Then the ghost deck, before any design: one line per slide, each a full sentence stating that slide's conclusion (it becomes the title), plus a few words on the evidence the slide will show. Read the titles alone, in order: they must make the whole argument, one claim per title, no "X and Y" titles, no repeats. Run the portability test on every title (the text version of the swap test in direction.md): a title that could move unchanged into another speaker's or company's deck says nothing about this one, so cut it or replace it with a fact from the source material. Cut any slide that serves no step of the argument. Arc: hook, context, the core (2 to 4 points), the turn (what changes, the risk, the surprise), the ask or next step. In five slides or fewer, fold context into the hook and the turn into the core; the hook and the ask always stay. Order for the audience: decision-makers get the impact and the ask first; engineers get specs, limits and edge cases; a mixed room gets the big picture first and the detail after. Questions the audience is likely to ask get backup slides placed after the ask: the ask stays the last slide you present, and a backup comes up only when someone asks. For 10+ slides, show the outline to the user before designing if they are reachable.

**4. Direction.** A brand template or a stated style wins: use it. Otherwise run the divergence pass in direction.md and commit to one direction in writing: the governing idea, the type pair, the palette with a role for each colour, the layout families you will use. If the user is reachable and the choice is close, offer three title-slide directions in one line each and let them pick.

**5. Build.** Ask or decide the venue: a bright room, a projector in daylight or a printed handout wants a light ground; a dark hall can take a dark one. Set the system first: slide size 16:9 (13.333 × 7.5 in), the colours and fonts as named constants, the margins and grid from design-rules.md. Then build slide by slide from the outline, choosing a layout family per slide on purpose (the rhythm rules say how). Put talking points in the speaker notes, not on the slide.

**6. Check loop.** Run `python scripts/lint_deck.py deck.pptx` and fix every ERROR. Render the deck to images (pptx-mechanics.md, "Render for QA") and look at every slide. Fix, re-render, look again. Stop after three rounds and report what is left. Never shrink body text below the floor to make something fit: cut words or split the slide.

**7. Visual review**, slide by slide on the rendered images:
1. Does the eye land on the conclusion first? Is there one clearly largest element?
2. Can every word be read at the back of a room (body at or above the floor, contrast passes)?
3. Do left edges and top lines align across slides (titles, body, sources)?
4. Is any text clipped, overflowing its box, or touching the slide edge?
5. Is any image stretched, cropped through a face or text, or low resolution?
6. Do three slides in a row share the same layout? Change the middle one.
7. Does the deck read as one system (same fonts, margins, accent use) and pass the mirror test in direction.md?
8. Does every number match wherever it appears (same value, same unit on every slide and in the notes)?
9. Accessibility: every slide has a unique title in its title placeholder, pictures and grouped diagrams have alt text, and no meaning depends on colour alone. Record the measured contrast ratio of body text, not "looks fine".

**8. Hand-off.** Give the file, then two short lists. **Checked:** lint result, slides rendered and looked at, fonts used. **Not checked:** for example the fonts on the presenting machine, how it looks on a projector, anything you could not render.

## Hard rules

- One idea per slide. A title that names a topic ("Market") is a failed title; it states what is true ("The market doubled in two years").
- Body text never below 14 pt at 13.333 in width. Content that does not fit gets split, never shrunk.
- No placeholder text, "Lorem ipsum", "Your text here", "TODO", or empty placeholders left in the file.
- No invented numbers, quotes, logos or testimonials.
- End on the ask or the next step, not on "Thank you" or "Questions?".
- Look at the rendered slides before saying the deck is done. If you could not render, say so.
