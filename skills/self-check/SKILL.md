---
name: self-check
description: Self-check of code Claude just wrote or fixed. Turns grill-me and diagnosing-bugs on Claude's own change and adds a blind diff review. Use before ending a turn that changed code, when a bug is reported, when the SELF-CHECK gate fires, or when the user says "double check", "make sure it works" or "no bugs".
---

# Self-check

You wrote the change, so you share its blind spots. This skill makes you the reviewer too: the skills the user would run on you, you run on yourself. Every answer is **evidence**: a command you ran this turn or a `file:line` you read this turn. Recall is not evidence, and a re-read of your own code finds only the bugs you could already see: behaviour is proven by a run.

**Scope.** A self-check repairs broken promises and nothing else. A **promise** is something the user's request, the README, a docstring or a type states. Fix the code where it breaks one. Everything else you notice (behaviour the promises are silent on, missing validation, hardening, a tidier design) goes in your reply as a numbered suggestion, and the code stays exactly as it was: same exports, same return values, same inputs accepted. Behaviour that already exists and that no promise contradicts is in use until the user says otherwise.

Pick the branch by what happened this turn:

| This turn | Run |
|---|---|
| The user reported a bug, failure or slowdown | **Debug**, then **Probe** |
| You changed code, or the user asks you to double check code | **Probe**, then **Grill** |
| The change spans 3+ files or 40+ lines, or touches auth, money, deletion or parsing of outside input | **Probe**, **Grill**, then **Blind** |
| The work is not code | the row in **Other work** |

## Probe

A **probe** is an input chosen to break a promise, with the expected answer written down before the code runs. The suite you wrote passes because it asks what you already thought of; probes ask the rest.

1. **Contract.** List every promise the work makes, one line each, from the user's request, the README, the docstrings and the types. Write the list before you re-read the implementation, so the promises come from the request and the code cannot talk you out of them.
2. **Probes.** For each promise, take every row of the table that can apply and write one input for it, with the answer the promise demands. When you need the code to tell you the expected answer, you are copying the code: go back to the promise.
3. **Run** every probe in one scratch test file inside the project, before you fix anything, so each bug has a **red** run on record. Fix the code with the smallest change that turns the probe green, run again, and keep the red probes as permanent tests. A probe whose expected answer no promise states is a question for the user, not a bug.
4. **Revert check.** A test that was never red proves nothing: tests an agent writes for its own patch often pass on a wrong patch too. For each test you keep for *new* behaviour (not only bug fixes), undo the source change once (a backup copy, or `git stash` in a repo) and watch the test go red, then restore and watch it go green.

| Class | Inputs to try |
|---|---|
| Boundary | first, last, zero, empty, exactly at the limit, one past it; the end of a month or year, a leap day |
| Repeat | the same call twice in a row; the same object or instance reused; calls in another order |
| Together | many calls at once for the same key; a second call that starts while the first is waiting |
| Awkward value | text holding the delimiter, quotes, line breaks or emoji; a name the language already uses; a decimal that binary floats cannot hold; negative; very large |
| Shape | unsorted, reversed, duplicates, a partial or nested option, an optional field left out |
| Distinct | two different inputs that must give different answers; two equal inputs that must give the same one |
| Environment | another timezone or locale, another path style, a clock that moved by less or more than one step |

Done when every promise has a probe that ran, and every red one is fixed and kept as a test.

## Debug

Load the `diagnosing-bugs` skill and follow it with yourself in both seats. Where it says to show the user the ranked hypotheses, write them in your reply and carry on. Done when one command went **red** on the bug before the fix and green after it, and you can show both runs.

## Grill

This is `grill-me` with you as the one being grilled. Map the change as a design tree: each decision you made, and the decisions hanging off it. Ask yourself every question below, in rounds, and answer each with evidence.

1. **Asked vs built.** Restate the user's request in one line. Which output shows the change does that?
2. **Executed.** Which lines of the change has no probe or test reached yet? Run them. Then run the real entry point once (the CLI, the server route, the page, the hook with a piped payload) and keep the command and its key output for the report: unit tests passing is not the program working.
3. **Reach.** Who calls or reads what you changed (code-review-graph when present, else grep)? Does each still work? Run the tests that cover the changed code (code-review-graph `tests_for`, else the matching `*.test.*`), not only the ones you wrote.
4. **Edge walk.** For each branch in the changed code, name every path: empty, null, zero, boundary, error path, second concurrent call. Mark the paths with no handler as candidates. Then read the callers and the language guarantees and keep only the gaps that survive.
5. **Assumed.** Which API behaviour, version, file state or data shape did you take from memory? Look each one up.
6. **Extra.** What did this turn's edits add that no promise needs (a new throw, a new check, a removed export, a changed default)? Revert those edits. Code that was there before this turn stays.
7. **Left behind.** Debug logs, dead code, orphaned imports, TODOs, scratch files.
8. **Weakened.** Did this turn skip, delete or loosen any test, assertion, validator, hook or threshold, or change what a check reads? If yes, undo it, or say so in the report with the reason. A green run after a weakened check is not evidence. (The gate logs these edits as `weakened-test`.)

A gap is work: fix it, re-run the check, ask the question again. A question whose answer is the user's to give (a trade-off, a scope choice) goes in your reply in grill-me format with your recommended answer; carry on with everything that does not depend on it.

Done when the frontier is empty: every question has evidence, or sits under `Not verified` with the reason.

## Blind

Dispatch one fresh `blind-reviewer` subagent (Agent tool, `subagent_type: "blind-reviewer"`, defined in `~/.claude/agents/blind-reviewer.md`: Read, Grep and Glob only, so it cannot edit). It follows [references/blind-review.md](references/blind-review.md) as its instructions. Give it only the diff as its input (`git diff`, or the changed hunks when there is no repo; for a long diff, write it to a file and pass the path). Give it no task description and no project context: its value is that it does not know what you meant.

**Spec check** (same row of the table, after the blind review). The blind reviewer sees the diff but not the goal, so it can't tell you whether the request was met. Dispatch one fresh general-purpose subagent with only the user's request (verbatim) and the outputs of the runs you did (commands and their output, screenshots by path). Don't give it the diff or your summary. Ask it: does this evidence show the request is met, and what does the request need that the evidence doesn't show? Treat each gap like a blind finding.

A blind finding is a claim. Check each against the code, then sort it by **Scope**: a confirmed finding that breaks a promise is a bug, so write its probe, see it red, and fix it. A confirmed finding about anything else is a suggestion for the user, however real it is, and the code stays as it is. List the rejected ones with the reason. Zero findings is a valid result.

## Report

End the reply with one line, written after the work it describes:

`Self-check: <branches run> · <promises probed, how many probes went red> · ran: <the check commands run after the last edit> · fixed: <broken promises repaired, or none> · suggested: <count left for the user, or none> · Not verified: <what no run or read covered, or none>`

The end-of-turn gate (`hooks/self-check-gate.js`) looks for this line on turns that changed code. It also logs, without blocking, a line with no run after the last code edit and nothing under `Not verified:` (`hollow-report`). So run your checks after your last edit, or name what stayed unrun.

## Other work

The same move applies outside code: take the skill built for the user and sit in their seat.

| You produced | Turn inward |
|---|---|
| A plan or design | `grill-me`: ask the frontier, answer facts yourself, send only decisions to the user |
| Web or app UI | `design:design-critique` and `design:accessibility-review` on a screenshot of the running build |
| A skill or agent doc | `writing-for-agents` pruning pass; a behaviour claim needs the blind A/B |
| A deploy or build artifact | `ship-verify` |
| Prose in the user's voice | `ghost` |
| An ATLAS system change | `audit-verify` on the files you touched |

## Sources

`grill-me` and `diagnosing-bugs` (mattpocock/skills, MIT). The revert check, the real-entry-point run, coverage-based test choice, the weakened-check question and the spec check come from the 2026-12-13 research. Blind review and the two-pass edge walk adapted from BMAD-METHOD (MIT, BMad Code LLC) as packaged by tag1consulting/claude-comprehensive-review.
