# Review text: what goes in and how it reads

These rules come from corrections to earlier pages. Each one was a complaint first.

## Shape of a topic's Review

Build it with `part()` from `reviewer_lib`. In order:

1. **Lede.** One or two sentences: the main point of the topic, in the words the learner should be able to say back.
2. **Sections** (`<h3>`), one idea each, short sentences. Define a term the first time it appears, in plain words,
   then use the proper term from then on. Average sentence length on the v3 reviewer was 13 words; aim there.
3. **Worked examples** with the numbers shown. A rule without a worked number is not learned.
4. **Pictures and animations where they are mentioned.** The sentence that introduces a figure ends with ":" and
   is wrapped with the figure in `keep(lead('…:'), figure)`. If the same picture helps in two places, draw it in
   both; never write "see Part 6". This is the rule that gets checked most.
5. **Quiz-ready answers** (`qa([...])`): "If the exam asks | Write" rows, 4 to 12 per topic. These become the
   flashcard deck. Each answer is the short form a marker wants, one or two lines.
6. **Watch out** (`watch([...])`): the specific mistakes that cost marks, including places where the course
   material and the real behavior disagree. Teach the conflict and say which answer the exam expects.

Tabs that are not a session topic (Essays, Function guide, Sample papers, Cram sheet, Gotchas) use the same
helpers inside a plain `<section class="rv">`; `model()` for essay answers, `table()` for guides, `<ol class="worked">`
for worked papers, `.cram` grid for the cram sheet.

## Language

- Plain words, proper terms. "Pulls an answer out of your head" then "retrieval practice", not the reverse.
- Reason first, then detail. In an essay model answer the first sentence is the point.
- No slide numbers in anything the learner must act on (questions, model answers, captions). Headings may cite
  the source deck ("Rotating (slides 26 to 33)") because that helps the learner find the original; nothing may
  depend on it.
- No callouts, badges, emoji or accent-colored boxes in the prose; the page is a reading surface. The one color
  accent is the link blue and the highlight yellow in grids.
- If the user's `ghost` skill is installed, run its strict pattern scan on the new prose before delivering (see
  qa-and-audit.md). The ghost rules (no dashes, lead with the point, cut filler) match this document style.

## Numbers

- Every number in the prose is read from the ledger `G` (facts.json), never typed. When a sentence restates a
  derived value ("so 250 + 10 gives 4"), `assert` it against `G` in the course file right above the f-string.
- When the course material contradicts the real behavior (a slide typo, an outdated API), say so plainly, show
  both, and name which one the exam wants ("On paper, use the slide's method").
- Pin the versions you computed against in `G['env']` and print them once on the Home tab.

## Pictures

- Static figures: `pgrid()` grids and `table()` tables, built in Python from `G`. Marks: `new` (yellow) for values
  the step created, `hl` (outline) for the cell being looked at, `blk` (shaded) for block membership, `empty`.
- Animations: a `vis('steps', id=…)` whose frames are built in Python (`VIS['steps'][id]`), or a course widget in
  `widgets.js` for anything with sliders, drags or presets. See widgets.md.
- One idea per picture. Caption under 36 characters where possible; the explanation goes in the prose next to it.

## Home tab

build.py writes it from `HOME`: exam facts table, scope table (which folder/deck maps to which tab), a dated plan
with checkboxes (each topic touched twice, a day apart, mock exams mixed in), the six study techniques with
sources, the progress table and the reset button. Put the real exam facts in (date, time, marks, format, what to
bring, due dates for take-home parts) and name the source under the table; the learner reads this tab first.
Facts you were not given stay out: write "not announced yet; check the course page" rather than a plausible
guess, because the learner will act on whatever this table says. build.py also checks that every dated weekday on
the page matches the calendar.
