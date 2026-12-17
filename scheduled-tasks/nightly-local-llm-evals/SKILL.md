---
name: nightly-local-llm-evals
description: Weekly (Sat 03:30) full golden-set eval of every local-LLM task across its candidate models → local-llm/routing.json (2-case lead to switch). Weekly since 2026-11-27: the grown sets take ~26 min. Consumers: delegation engine, crun, digest worker, draft-commit.
---

Run the ATLAS local-LLM routing eval exactly once. Use the Bash tool for every command; one line of chat output at most; no file edits beyond the log named below; no summaries; no follow-up work.

Nobody can answer a permission prompt during this run, and one that appears hangs it for good (2026-11-06: `run-evals.mjs --routing 2>&1 | tee …; echo …` waited on an approval all day). So run every command exactly as written, each as its own Bash call: no pipes, `tee`, `>`/`>>` redirects, `;`/`&&` chains or `$(…)`. Append each log line with this command, which adds the `<ISO timestamp>` itself (pass only the text after it):
`node -e "require('fs').appendFileSync(require('os').homedir() + '/.claude/logs/local-llm-evals.log', new Date().toISOString().slice(0, 19) + 'Z ' + process.argv[1] + String.fromCharCode(10))" "<text>"`

0. Pre-flight: run `node ~/.claude/scripts/task-preflight.js nightly-local-llm-evals` and honor its guard block. If it reports Ollama down, append one line `<ISO timestamp> skipped: <reason>` to `~/.claude/logs/local-llm-evals.log` (create the file if missing) and stop. A single model's breaker being OPEN is NOT a reason to skip: run-evals.mjs leaves that model out of its tasks by itself and scores the rest (v10.31, audit F30 — the old "any breaker OPEN → stop" rule froze routing.json for ten days). Never retry-loop a down dependency.

1. Run `node ~/.claude/local-llm/evals/run-evals.mjs --routing` as a BACKGROUND Bash command (run_in_background: true). Since 2026-11-27 the full sets take about 2,000,000 ms (33 min; 10.71.2 measured 1,999,636), longer than any foreground Bash call allows (600,000 ms max). Do not run it in the foreground, do not run a cut-down or short-cases version, and do not poll or sleep: wait for the completion notification, then read its output. The run writes routing.json itself. Success = the output contains `routing → local-llm/routing.json`.

2. On success append ONE line to `~/.claude/logs/local-llm-evals.log`: `<ISO timestamp> ok — ` followed by the script's `## Routing` picks compressed to `task=model(score,latency)` pairs separated by ` · `. If the output contains any `changed:` lines (a task's model moved vs the previous routing.json), append each of those lines too — that is the only interesting event.

3. On failure do NOT debug and do NOT retry: append `<ISO timestamp> error: <first line of the error>` to the same log and stop.

## Outcome — the last step of every run

Always finish with this, also after a skip or a failure ("stop" above means: record the outcome, then stop). Run `node ~/.claude/scripts/task-outcome.js nightly-local-llm-evals OK` when every step finished, `node ~/.claude/scripts/task-outcome.js nightly-local-llm-evals SKIPPED "<why>"` when a guard or a down dependency stopped the run on purpose, or `node ~/.claude/scripts/task-outcome.js nightly-local-llm-evals FAILED "<why>"` when a step errored. End the final message with the line it prints (`TASK_OK`, `TASK_SKIPPED: <why>` or `TASK_FAILED: <why>`), once, and never as an example.