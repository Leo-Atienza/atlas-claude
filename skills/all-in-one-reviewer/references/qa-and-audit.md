# QA and the independent audit

A reviewer with one wrong key or one wrong number does damage on exam day, so nothing ships on "looks right".
Four layers, in this order.

## 1. Build gates (build.py, automatic)

The build stops on: duplicate question ids; a quiz `ref` whose tab prefix or heading does not exist; a question
that names a slide/session/page number; an MCQ or select-all key out of range; a select-all with fewer than 2 true
options; a list-two item whose label does not match its own regex; a flashcard table that did not parse; a widget
kind that is not registered. It warns on: every select-all having the same number of true options; a topic with no
questions or no quiz-ready answers; a mock shape the bank cannot fill.

## 2. Browser run (qa.py, automatic)

`python3 qa.py out/index.html` drives the page with Playwright at 360 px (phone) and 1100 px: every tab opens, every widget
mounts and draws, no horizontal overflow, no console errors or warnings, flashcards flip and mark; then it answers
every question of every topic with its key (each must score 1, each topic 100%) and a sample of topics with wrong
answers (each must score 0), and checks scores landed in localStorage. Screenshots of the first tabs and every tab
with a widget go to `out/shots/`. Look at them: a contact sheet of 4 at a time is enough to catch a cramped table,
a widget that drew nothing useful, or a wall of text.

If qa.py fails on grading, the question's key or its accepted forms are wrong, not the engine; fix the bank.

## 3. Independent audit (a separate agent that did not write the content)

Run this for anything new: new questions, new review text, new model answers. Spawn one agent per 100 to 150
questions with the Agent tool (or do it in a fresh conversation on claude.ai), and give it:

- `out/bank.md` (every question with its key, readable)
- the source material (the study pack, slides text, posted sample papers) and `facts.json`
- the new review text (export the tabs' HTML to text, or point at the course file)

Ask it to produce a MUST FIX / SHOULD FIX / NIT list, with the question id and the reason, checking:

1. Is the key right according to the source? Re-run any computable claim in Python rather than reasoning about it.
2. Does any accepted-answer list reject a form a reasonable student would write? (Most real findings land here.)
3. Does any matching question have two valid pairings? Any list-two regex that merges two distinct answers or
   matches a wrong one?
4. Does any question depend on something the learner cannot see?
5. Do the numbers in the prose match `facts.json` and the source?
6. Is any model answer missing a point the sample paper's rubric or the slides stress?

Fix every MUST and SHOULD, rebuild, rerun qa.py, and record the findings in the handoff (what was wrong, what
changed). Earlier audits found 2 to 4 MUST FIX items per hundred new questions even after careful writing;
that rate is why the step is not optional.

## 4. Prose pass

If the `ghost` skill is available, run its strict pattern scan on the new prose (`out/bank.md` plus the review text
dumped to markdown): `GHOST_STRICT=1 bash <ghost>/verify.sh --kind doc <file>`. Dash count, Tier A and Tier B
patterns, and jargon should all be 0; opener repeats from question stems ("Which function") are fine.

## Before delivering

- Fonts embedded (run `fonts.sh` once per environment); `index.html` under about 1 MB.
- Open `index.html` yourself once: Home, one topic's Review and Quiz, the Mock start screen.
- Publish `out/artifact.html` (the body without the skeleton) as the artifact and send `out/index.html` as the
  file; same page, two packagings, progress saved separately per browser. Say so in one line.
- Write the handoff (handoff.md) and save the build to the Project.
