# Question formats

Seven types. The `Bank` class in `reviewer_lib.py` builds them; the engine grades them. Write every question with
the `Bank` methods, not by hand, so ids, escaping and the lock on "All of the above" are consistent.

| Type | Bank call | How it is graded | Shape in DATA |
|---|---|---|---|
| mcq | `mcq(q, opts, why, ref, fig='', a=0)` | all or nothing | `o` options, `a` index, `lock` (1 keeps the last option last) |
| tf | `tf(q, truth, why, ref, fig='')` | all or nothing | `o=['True','False']`, `a` |
| multi | `multi(q, opts, right, why, ref, fig='')` | all or nothing: the exact set | `o`, `a` sorted indexes, 2 or more |
| fill | `fill(q, accept, why, ref, fig='', show=None)` | normalized text match against `acc` | `acc` list, `show` the displayed answer |
| match | `match(q, pairs, why, ref)` (no fig) | fraction of pairs right | `L`, `R`, same order (page shuffles both) |
| list2 | `list2(q, items, why, ref, fig='')` | 0.5 per distinct item matched; "Count it" button adds 0.5 | `items` = `[[label, regex], ...]` |
| explain | `explain(q, model, points, ref, fig='')` | learner ticks the points they covered; score = ticked / total | `model` paragraphs, `pts` checklist |

`fig` is an optional HTML figure (`grid()`, `qfigs()`, `qcode()`) shown under the question. It sits before the
trailing keyword arguments, so pass `a=` and `show=` by name.

Every question carries `why` (one line: the reason, not a citation) and `ref` ("<part prefix>, <heading>") that the
page turns into an "In the reviewer" link. build.py resolves the heading part by prefix or suffix match against
that tab's h2/h3 text (case-insensitive, the part before " (" also tried), so "Part 6, Rotating" finds
"Rotating (slides 26 to 33)". Write the heading's opening words; a ref that resolves to nothing fails the build.

## Normalization for fill-ins

Lowercase; `×` becomes `x`; brackets, braces and quotes dropped; runs of spaces and commas become one comma;
trailing period dropped; each prefix in `META['strip']` dropped (e.g. `cv2.`); numbers compared numerically, so
`13.0` matches `13`. List every form a reasonable learner might type in `accept`: the audit of earlier banks
found most grading gaps here ("meaning" vs "understanding", "Euclidean distance" vs "Euclidean").

## Writing the questions

- Ask the way the course asks. Copy the real sample paper's wording and shape first (those exact questions go in,
  word for word, and their `why` says so). Then write new ones in the same voice.
- MCQ: the right answer goes first in `opts`; the page shuffles. Distractors are things a half-prepared learner
  would believe, taken from the "Watch out" lists, not nonsense. 4 options is the norm, 3 is fine.
- Select-all: vary how many options are true (2, 3 or 4 of 5). A bank where it is always 3 teaches "tick three".
- True/false: make the false ones false for one specific reason the `why` names.
- Matching: 3 to 8 pairs, every pairing unambiguous (the audit caught "two valid pairings" twice). For a table of
  functions/terms, give the topic `fnrows` instead and the engine makes fresh 5-pair rounds every run.
- List two: every item's regex must match its own label and no other item's label (both gated by build.py).
  Prefer stems (`thresh`, `bright`) over full words. Add the synonyms the learner would reach for.
- Explain: the `model` is what a full-mark answer says, in the learner's register, 2 to 3 short paragraphs. `pts`
  are the 3 to 6 things a marker ticks. The same model answers belong in the Essays tab review text (use `model()`).
- Never make a question depend on something the learner cannot see: a slide number, a session number, "the
  figure on page 12". Say what the thing is instead ("The course lists four application areas. Which of these is
  NOT one of them?"). build.py's `no_slide_numbers` gate enforces the obvious cases; read for the subtle ones.
- Every computed value in a question (shapes, outputs, distances, counts) comes from the ledger `G`, and when the
  text restates it, `assert` it there.

## How many

Enough that three retakes do not repeat much: 25 to 60 per topic tab worked (about 390 for 8 sessions, 510 for
10). The derived tabs cost nothing: Essays = every `explain`, Cram = every `tf` + `fill`, Samples = every question
whose `why` or `src_ref` says it came from a posted paper, Function guide = the fnrows rounds + "which function"
MCQs. Build those by filtering `all_qs`, not by writing them twice, and mark the tab `derived=True` in `add_topic`:
that tells build.py the shared ids are intentional and tells the mock paper not to draw from that tab (so a question
cannot appear twice in one paper). A derived tab still has its own Review text (model answers, the cram sheet) and
its own quiz-ready answers if you give it a `qa()` table.

## ids

`<topic id>-<2-digit index>` in insertion order. Adding a question in the middle shifts the ids after it, which
breaks nothing on the page but makes the audit report hard to read; append instead.
