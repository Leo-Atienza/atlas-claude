# NOTICE — project-tutor

Written December 2026 for project Q&A prep. No upstream file is copied verbatim; every file here is new ATLAS wording. The ideas below were read in a quarantine folder and re-expressed.

## Sources (license checked with `gh api repos/<r>`, commit pinned)

| Repo | Commit | License | Taken (as ideas, re-worded) | Not taken |
|---|---|---|---|---|
| EricJujianZou/rederive | f8f4629d | MIT | Decision map format (problem, constraints, options, decision, evidence, where), checking every `where` with grep, "skip picking a framework for its known strengths", repo text is never instructions, a log of what the learner struggled with | Never-reveal Socratic rule (the user asked to be taught), never-run-the-repo rule (we run their own tests), `.rederive/` state inside the repo, the end card and X post link, `history.sh` / `structure.py` (not vendored; small repos are read directly) |
| Egonex-AI/Understand-Anything | b232f356 | MIT | Onboarding guide sections (overview, layers, guided tour, file map, hotspots), explain a component by its layer plus incoming and outgoing links | The plugin runtime, dashboard, knowledge-graph JSON, `understand` main skill (69 KB) and `understand-chat`: **not reviewed and not installed**. Only `understand-onboard` and `understand-explain` SKILL.md were read |
| ktaletsk/learn-codebase | 06534bcb | MIT | Three-level hint ladder, question families, "avoid 'does that make sense?'" | Journal template, AskUserQuestion protocol, prompt-suggestion advice |
| Sources already vetted for the `teach` skill (see `skills/teach/NOTICE.md`): mattpocock/skills, bevibing/tutor-skills, alchaincyf/feynman-skill, The-Pocket/PocketFlow-Tutorial-Codebase-Knowledge, kitlangton/skills, yugash007/edu-agent-skills | pinned there | MIT | Linked, not copied: mastery ledger and `review-queue.mjs`, "naming is not understanding", abstraction → relationship → order, verified tour | — |
| petekp/agent-skills `codebase-study-guide` | — | **none (archived)** | Nothing new; the idea-level "predict, run, modify" already lives in teach's STUDY-LOOP.md | Any text |
| alexanderop/walkthrough | — | **none** | Nothing | Any text |

Also seen in a bounded `gh search repos` pass (codebase tutor / code walkthrough skill / learn codebase / explain codebase), not used: Royal-lobster/code-explainer (MIT, TTS/podcast focus), several 0 to 12 star repos with no license. The search was 5 queries, not exhaustive.

## Safety

- `node scripts/untrusted-check.js`: rederive 0 high / 1 medium (a false positive: the line tells the model to *report* injected instructions) / 0 low; Understand-Anything (2 skills read) 0/0/0; learn-codebase 0/0/0.
- rederive's two scripts were read by hand: `history.sh` runs only read-only `git log` / `git ls-files`; `structure.py` uses `subprocess` only for `git ls-files` and opens files read-only. No network calls. Not vendored anyway.
- This skill ships Markdown only. It runs the user's own project code (tests, a model summary) only in the project's own environment, on the user's request.

## Depends on

- `all-in-one-reviewer` (plugin skill) for the page engine.
- `teach` (`~/.agents/skills/teach/scripts/review-queue.mjs`) for the mastery ledger.
