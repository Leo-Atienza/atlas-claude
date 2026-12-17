# Handoff and project layout

The user works across sessions and resumes from a terse command. A reviewer build is several thousand lines of content
and scripts; the handoff is what makes the next session able to republish, extend (a Part 2, a cheat sheet, a new
exam) or fix a question without rebuilding from memory.

## Where things live

```
/home/claude/<course>-<exam>/
  build/      course.py, facts.py, facts.json, widgets.js, content_*.py, quiz_bank_*.py   (yours)
              + copies of the skill's assets/build/*.py and assets/engine/* if you changed them (you shouldn't)
  src/        source copies: study pack .md, extracted slide text, posted sample papers' text, older banks (.json)
  out/        index.html, artifact.html, qa.html, data.json, headings.json, bank.md, shots/
```

Split content across files when a file passes about 1,000 lines: `content_s1_8.py`, `content_ml.py`,
`quiz_bank_a.py` and so on, each exposing functions the course file calls. Keep `course.py` as the one place that
assembles TOPICS and HOME.

## Save to the Project (claude.ai Projects tool)

Text files only (`project_write` with `local_path`), under `claude/<course>-<exam>/`:
`handoff.md`, `build/*.py`, `build/*.js`, `build/facts.json`, `src/*.md`, `src/*.json`. Fonts are binary; the
handoff says how to restore them (`fonts.sh`). The skill itself lives in the user's skill library, so don't copy
it into the project; name its version in the handoff.

On restore, write each file with `project_read` → `Write`, then verify fidelity: `python3 -c "import ast;
ast.parse(open('build/course.py').read())"` for every .py, `node --check` for every .js. A corrupted round-trip is
cheaper to catch now than after a build that fails ten minutes in.

## handoff.md template

```
# <COURSE> <exam> prep: handoff (<date>, <time>)

## State
- Exam facts: when, format, marks, scope, due dates for take-home parts. Source of each fact.
- Published artifact "<title>", version N (label "..."): <url>. Same page sent as <file> (<size>).
- The user's request(s), dated, in their words where they decide something.
- Build: paths (build/, src/, out/). Skill: all-in-one-reviewer <version>.

## What the page is
- Tabs, in order, and what each holds. Question counts per tab, flashcard counts, widget list per tab.
- Which content was reused from an earlier page unchanged, and which is new (file names).
- Derived tabs and how they are built (filters over all_qs).

## Verified
- Ledger: how many facts, which library versions, how computed.
- qa.py result (widths, counts, timings). Screenshots viewed.
- Independent audit: who (agent), what was checked, MUST/SHOULD/NIT counts, what changed.
- Ghost scan result if run.

## Decisions
- Each non-obvious choice and why (one line each). Light mode only. No slide numbers. Mock keeps section order.

## Open items
- What the user has not confirmed, what is planned next (Part 2 coding prep, cheat sheet), known nits.

## Rebuild (new session starts empty)
1. project_read each file under claude/<course>-<exam>/ into /home/claude/<course>-<exam>/{build,src}; ast.parse check.
2. Skill assets: <skill>/assets/build/{build.py,qa.py,reviewer_lib.py}; bash <skill>/assets/build/fonts.sh once.
3. Env: python3 -m pip install --break-system-packages beautifulsoup4 playwright <course libs>; python3 -m playwright install chromium if needed.
4. cd build && python3 facts.py && python3 <skill>/assets/build/build.py course.py && python3 <skill>/assets/build/qa.py out/index.html
5. Republish: Artifact publish of out/artifact.html with url <url>.
```

Write the handoff at the session boundary, after a major deliverable, and whenever context gets long enough to
lose detail. Include the actual artifacts (the files in the Project), not just the notes; prose summaries alone
have not been enough to resume cleanly.
