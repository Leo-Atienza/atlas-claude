---
name: "all-in-one-reviewer"
description: "Build the user's \"all-in-one reviewer\": one self-contained HTML study page with a tab per topic, each split into Review (plain-language teaching, worked numbers, pictures and animations, flashcards) and Quiz (shuffled, graded, in the real exam's question formats), plus a Home tab (exam facts, dated plan, study techniques, progress) and a Mock exam in the real paper's shape. Use whenever the user asks for a reviewer, study guide, \"all in 1\" page, exam, midterm, final or quiz prep, \"help me study\", \"test me on each topic\", an interactive quiz per topic, or a combined page from earlier reviewers, for any course or subject, even \"same as my last page but for X\". Ships the engine, content helpers, a gated build script and Playwright QA. Composes with docforge (cheat sheets, pocket cards) and ghost. Not for a plain document or PDF with no quiz: use docforge.\n"
metadata:
  author: ATLAS
  version: "1.2"
  changelog: "1.1: derived=True tabs (Essays/Cram reuse ids, excluded from the mock pool); weekday-vs-date gate; no invented exam facts rule; list2 cross-match gate; countdown plural fix. Evaluated on 3 prompts vs no-skill baseline: 100% vs 81% assertions. 1.2: phone-first by default (phone, 360 px: 17px text, 44px taps, wide tables scroll in their box), soft colour family per topic group (topic `group`/`hue`), META extra_css hook, qa.py checks 360 px font and tap size."
---

# All-in-one reviewer

One page the learner lives in until the exam. Every topic gets a tab; every tab teaches first (Review) and tests
second (Quiz); Home holds the facts, the plan, and the progress; Mock mixes everything in the real paper's shape.
Every number on the page was computed, not typed; every question was graded by a script and audited by someone
who did not write it. That standard is what made the first pages useful, so the skill keeps it.

## What the skill ships

```
assets/engine/   quiz_engine.js  app.js  vis_core.js  page.css   (fonts/ after fonts.sh)
assets/build/    build.py  qa.py  reviewer_lib.py  fonts.sh  anki_export.py
templates/       course_template.py  facts_template.py  widgets_template.js
references/      content-style.md  question-formats.md  widgets.md  study-techniques.md  qa-and-audit.md  handoff.md
```

You write three things per course: `facts.py` (the ledger), `course.py` (review text, quiz bank, Home, VIS),
and optionally `widgets.js`. Everything else is the engine; don't copy or fork it, call it.

## Workflow

### 1. Gather, before writing a line of content

- Read the Project: handoff files from earlier sessions (`claude/<course>-*/handoff.md`), study packs, extracted
  slide text, posted sample papers, earlier quiz banks. Earlier reviewer text that the user liked is reused verbatim,
  not rewritten.
- Past chats (`conversation_search`) for the exact request wording and corrections.
- The course site if the user gives a link and permission (Claude in Chrome): announcements set the exam date, format,
  marks and scope; the Quizzes folder holds the sample papers. Save what you extract to `src/` as text.
- Pin down: exam date/time (for the countdown and plan), the paper's question shape (for `META['mock']`), the
  scope (which sessions → which tabs), and anything the user said about style (light mode, simple words, no slide
  numbers are standing rules).
- If none of that exists (a new course, a subject with no prior pages, no project), ask the user for the source
  material and the exam format in one question, then start from `templates/` with what they give you. Missing
  exam facts are not a reason to stall: build with `exam: None` and a placeholder plan, and say what is missing.

### 2. Ledger first (`facts.py` → `facts.json`)

Compute every number that will appear: worked examples, exact outputs, counts, distances, dataset sizes. Run the
real library or formula; pin versions in `G['env']`. See `templates/facts_template.py`. If a behavior might differ
across versions the course could be using, probe both (for example the last two major versions) and teach the
difference.

### 3. Content (`course.py`, split into `content_*.py` / `quiz_bank_*.py` when long)

Start from `templates/course_template.py`. Read `references/content-style.md` before the review text and
`references/question-formats.md` before the bank; both are short and every rule in them was a complaint first.
The non-negotiables:

- Review per topic: lede → sections with worked numbers → pictures where they are mentioned (`keep(lead(), fig)`)
  → `qa([...])` quiz-ready answers (become flashcards) → `watch([...])`.
- Numbers come from `G`; restated values are `assert`ed next to the sentence.
- Plain words, proper terms, short sentences. No slide/session numbers in anything the learner acts on.
- Questions in the course's own formats, the posted sample questions included word for word, right answer first in
  MCQ (the page shuffles), varied select-all counts, every `why` a reason, every `ref` a real heading.
- Derived tabs (Essays, Function guide, Sample papers, Cram sheet, Gotchas) are filters over the one bank plus
  their own review text, not second copies; pass `derived=True` so the id gate and the mock pool treat them right.
- Exam facts on Home come only from the source (announcement, syllabus, the user's message). Anything not given
  (marks, what to bring, aids allowed, room) is written as "check the course announcement", never invented. A
  confident wrong "no calculator" on the Home tab is worse than a blank.
- Widgets: `vis('steps', id=…)` with Python-built frames for anything "watch it fill in"; `widgets.js` for sliders
  and drags (`references/widgets.md`). Each must check itself against the ledger.
- Colours: give related tabs the same `group` (e.g. all data tabs, all model tabs, all drill tabs; the auto Mock
  tab takes `META['mock']['group']`). Each group gets one of six soft colour families, so the learner can tell
  where they are at a glance. Without groups every tab gets the next colour, which is busier; set groups.
- Home: real exam facts, scope map, a dated plan (each topic twice, a day apart, mock when two-thirds are done),
  the default six techniques, progress. `references/study-techniques.md` explains the mapping.

### 4. Build and QA

```
python3 facts.py
python3 <skill>/assets/build/build.py course.py          # gates: ids, refs, slide numbers, keys, widgets
python3 <skill>/assets/build/qa.py out/index.html         # Playwright at 360 px and 1100 px: tabs, widgets, overflow, font and tap size, every key, wrong answers
```
Run `bash <skill>/assets/build/fonts.sh` once per environment so the page embeds Atkinson Hyperlegible (it falls
back to system fonts with a note otherwise). Look at `out/shots/` (phone width): the user studies on a phone, so the
phone view is the main view, not an afterthought. Page-specific CSS goes in a file named by `META['extra_css']`,
never in a `<style>` block smuggled through `extra_sections`. Then the independent audit of everything new
(`references/qa-and-audit.md`): a separate agent, `out/bank.md` plus the sources, MUST/SHOULD/NIT, fix, rebuild,
rerun. If `ghost` is installed, run its strict scan on the new prose.

### 5. Deliver and hand off

- Publish `out/artifact.html` as the artifact (light mode page; the viewer adds the skeleton) and send
  `out/index.html` as the file. Same page, two packagings; progress is per browser and does not sync; say so once.
- Tell the user in a few lines: what the page holds (tabs, question count), what was verified, where to start tonight.
- Write `handoff.md` and save `build/` + `src/` text files to the Project under `claude/<course>-<exam>/`
  (`references/handoff.md` has the template and the restore check). Do this before the session ends, every time.

## Follow-ups that come next

- "Cheat sheet" / "pocket card" / "quiz-ready answers as a PDF": build from the same course content with
  `docforge` (letter PDF, or a phone-sized card with a letter print sheet). Prioritize the hard, specific items;
  function guide on one side, key facts on the other, if they ask for the earlier card shape.
- "Add the coding part": a new tab or a separate page from the same engine; practice tasks, hints, self-check list.
- Republish after a fix: `Artifact publish` of `out/artifact.html` with the existing url; a quiz in progress
  survives via the hot snapshot.
- "Put the flashcards in Anki" / "spaced repetition that lasts": `python assets/build/anki_export.py out/index.html`
  writes a tab-separated file Anki imports natively (File > Import), one subdeck per tab, named by tab title.
  With Anki and the AnkiConnect add-on running, `--push` previews the add (new vs duplicate counts) and changes
  nothing; only `--push --yes` adds, after the user says yes to that count. Works on any page this skill built.
- "Make a video / podcast I can study with": the `make-video` skill (study kind) turns the page's topics into a
  narrated lesson video or a two-host study podcast and uses this page's quiz as its acceptance test.

## Standing decisions (from the user, don't relitigate)

Light mode only, warm off-white paper, soft topic colours. Phone first:
the user reads on a phone (360 x 780 CSS px), so text stays 16px or more and nothing scrolls sideways.
Simple words with proper terms. Pictures where they are mentioned, repeated if needed, never
"see Part N". No slide numbers in questions. Reuse text they liked rather than rewriting it. Flashcards replace the
static answer tables by default (table one click away). Mock keeps section order; everything else shuffles.
Be thorough and double-check everything.
