---
name: weekly-maintenance
description: Weekly system maintenance — analyze mistakes, health check, observability review, version updates, smoke test, cleanup-engine audit, regression guards
---

> **Schedule reality (audit F37, 2026-11-06):** the cron is the intended time, not a guarantee. The desktop app's scheduler fires only while the app is open, so a missed slot runs as a catch-up at the next launch — one morning all seven weekly/monthly tasks ran back to back, sharing the GPU with the pre-digest worker. Write the report assuming it is read days later, and never assume the stated hour or that the other tasks have already run. The Outcome step leaves a dated one-line pointer (status, verdict, report path) in `wiki/personal/suggestions.md`, the one file session-start surfaces, so the report is found.

Run weekly system maintenance:

0. **Pre-flight:** run `node ~/.claude/scripts/task-preflight.js weekly-maintenance` and honor its guard block — anything marked OPEN → skip that portion and flag it in the summary; never retry-loop a down dependency.
1. Run /analyze-mistakes — review failure patterns from the past week.
2. Run /health — registry integrity, version updates, knowledge staleness.
3. Run /observe — render the full 7-section observability dashboard (§7 is the v9 Delegation panel — flag if delegation escalation >40% or volume trends to ~0). Paste the output into the summary. Also glance at **`/usage`** (per-skill/subagent/MCP attribution, Pro+) — it's the F1b context-cut evidence source. (Replaces the removed `weekly-cleanup-scan` task — section 6 of the dashboard is the cleanup audit.)
4. If /health finds outdated skill packs or CLI tools, show the user and offer to update. Surface the SKILL-PACK CHECK and VERSION CHECK nags even if the session-start hook has already nagged this week.
5. Run `bash ~/.claude/scripts/smoke-test.sh 2>&1 | grep -E "FAIL|WARN|Results|STATUS"` and paste those lines verbatim (the full output gets cut off, which hid which checks failed on 12-07 and 12-14) — must report STATUS: HEALTHY with 0 failures. Report any regressions (including the KNOWLEDGE-059 regression guard).
6. **Counts and skill-count parity: read, do not re-run** (v10.50; step 7 is merged in here). Step 2 already covered both: /health runs the doctor, whose `sync-counts` and `skill-counts` rows check the counts and the four-source skill-count parity, and it runs the `sync-counts.js` write-back; `weekly-validator-sweep` ran the same write-back on its own schedule. Report those two rows from the step 2 output and run nothing again. Only if /health was skipped or failed: `node ~/.claude/scripts/system-doctor.js`, as its own Bash call. Never hand-roll `ls | wc -l` counts — they miscount packs/symlinks and clobber validator-backed values (health.md § count discipline).
8. **Cleanup-engine audit** — scan `logs/cleanup.jsonl` for the last 7 days. Flag any rule with >0 errors and investigate the extracted script (`hooks/cleanup-rules/*.js`) or the config entry (`hooks/cleanup-config.json`). Example:
   ```bash
   grep '"error"' ~/.claude/logs/cleanup.jsonl | tail -20
   ```
9. **Dreaming-lite distillation** (v8.5) — run `node ~/.claude/scripts/transcript-distill-weekly.js` and include its output VERBATIM in the report. It clusters the week's session-transcript distillations (local LLM, frontmatter-only input) into recurring themes, repeated dead-ends, and PROPOSED engineering-vault entries. The proposals are human-in-the-loop: never paste them into the vault yourself — present them; the user accepts/rejects at review. If it reports "skipped (local LLM offline/breaker open)", just include that line; do not retry-loop.
9b. **Recall health check** (v9 Wave 2, E2c) — run `node ~/.claude/scripts/recall-canary-check.js` and include its output. It runs the recall canary suite (`local-llm/evals/recall-canary.json`) against the live semantic index and appends a hit@5 metric to `cache/recall-canary-metric.jsonl` (the A9 scorecard reads it). Cost: local — 0 Claude tokens; it skips itself if Ollama is down (F5 loop-guard). If hit-rate drops below ~90% or a namespace regresses, flag it — the index may need a rebuild (`node ~/.claude/scripts/recall-embed-index.js`) or a canary/keyword fix.

9c. **Sous-chef learning pass** (v9 Wave 3 — A1/A2/A3/A7/A9). Run in order; all are local-LLM/compute (≈0 Claude tokens) and F5 loop-guarded (each skips-and-reports if Ollama is down). Include the scorecard summary line in the report.
   ```bash
   node ~/.claude/scripts/behavior-mine.js --days 28     # A1: mine transcripts → correction candidates
   node ~/.claude/scripts/infer-preferences.js           # A2: candidates → inferred pref pages (LOW; MEDIUM at 3 recurrences)
   node ~/.claude/scripts/instincts.js sync              # A3: MEDIUM prefs + rules the user stated in 2+ places → instincts.md + weekly decay
   node ~/.claude/scripts/automation-candidates.js       # A6: recurring tool sequences → automation proposals
   node ~/.claude/scripts/dream-consolidate.js           # A10: vault dedup / date / stale-HIGH → dream report + proposal
   node ~/.claude/scripts/dream-memory.js --gate         # harness memory dirs: index limits, orphans, dead paths → report + ops + proposal (0 tokens; never applies)
   node ~/.claude/scripts/suggestions.js expire          # A7: drop inbox entries older than 14d
   node ~/.claude/scripts/proposals.js expire            # A4: drop proposals past 30d
   node ~/.claude/scripts/changelog-rotate.js            # keep the live changelog at its newest 12 entries
   node ~/.claude/scripts/agent-hub.js retire --all --apply   # relink other agents' skill folders to the originals (a hard link goes stale when an original is edited)
   node ~/.claude/scripts/scorecard.js                   # A9: write personal/scorecard/YYYY-WW.md
   ```
   New inferred preferences are LOW confidence and NEVER injected; they surface for the user's veto in the monthly evolution report. Do NOT hand-edit the inferred pages or instincts.md — the pipeline manages them. If any step reports "skipped (dependency down)", include the line and move on (no retry loop).

9d. **Conductor pass (v10 U5-1 — the inventory loop's propose step).** Run:
   ```bash
   node ~/.claude/scripts/usage-report.js --propose
   ```
   It compares the fused usage ledger against the active inventory and files A4 proposals (cap 3/run, per-target decline-memory, CLAUDE.md-gate + upstream exemptions) for newly-unused skills (60d, zero fused evidence) and zero-evidence enabled plugins. **Proposals only — never applies anything** (ladder level 1; the pending governance proposal registers the row). Include its one-line summary in the report; the user reviews via `/review-proposals`, and the morning brief already surfaces open proposals. The loop: measure (usage-report) → propose (this step) → approve (the user) → apply (a session) → re-sync (validator-sweep sync-counts) → verify (12 validators).

9e. **Autonomy notes (v10 U5-3, act-and-report — scheduled-task scope only).** Three known-safe remediations run WITHOUT asking, then get one report line each: (1) stale-port kill before starting any app/dev server (CLAUDE.md Bash preflight); (2) breaker-open skip-and-flag when Ollama/embed/MCP dependencies are down (already coded into the scripts — never retry-loop); (3) scheduled-cache refresh (already a SessionStart pre-step, self-healing). Anything beyond these three files a proposal instead of acting.

10. **Vault git checkpoint** (added 2026-07-04 — nothing else owns vault commits; an 8-day gap left the whole v8.14 audit record uncommitted): if `git -C ~/Documents/Wiki status --porcelain` is non-empty, run `git -C ~/Documents/Wiki add wiki/ .gitignore && git -C ~/Documents/Wiki commit -m "weekly checkpoint: knowledge writes through $(date +%F)"`. Stage `wiki/` explicitly — `git add -A`/`.` is blocked by the bash safety hook (cctools), and the vault .gitignore already excludes transcripts/TRASH/graph artifacts from `wiki/`. LOCAL ONLY — never add a remote, never push (pre-push hook refuses; CLAUDE.md vault git rule).
10b. **ATLAS history checkpoint** (v10.58): run `node ~/.claude/scripts/atlas-history.js checkpoint -m "weekly"` and then `node ~/.claude/scripts/atlas-history.js verify`. The history lives in `~/.claude-history.git` (outside `~/.claude`, local only, allow-listed folders, no credential files). Put the checkpoint line in the summary. A `LEFT OUT` list names files the secret scan kept out of the commit: report any name that was not in last week's list. `verify` must print `verify: OK`; anything else goes in the summary as a problem and is not fixed in this run.
11. Summarize: "Weekly maintenance complete. {N} failures analyzed, {N} health issues found, {N} updates available, smoke {PASS|FAIL}, skill-count parity {OK|DRIFT}, cleanup rules {N errors in 7d}, distillation {N proposals|skipped}, recall {hit@5 %}, sous-chef {N candidates/N inferred/N instincts}, vault checkpoint {committed|clean}."

## Session guardrails (Windows / ATLAS)
- NEVER use `rm` in any form — it is hard-blocked and wastes a turn. Stale/temp file cleanup: `mv <path> /c/tmp/trash/$(basename <path>)-$(date +%s)`.
- Run cleanup as its own single Bash call — never chained into `&&` compounds (the safety hook blocks the whole compound).
- No heredocs for file content on Windows, and no Write/Edit tool calls either: nobody can answer a permission prompt in this unattended run, so a call that needs approval hangs it for good (2026-11-02: stalled at /observe on one Write). Every file this task changes is written by the scripts and commands its steps run.
- No questions either: never call AskUserQuestion or wait for an answer. /health's offers and confirmations (updates, stale entries, count-drift edits) go into the summary as recommendations for the user.
- One slow operation per Bash call; if a command may exceed 2 min, split it or pass a larger `timeout`.
- If a dependency is down (Ollama, embed model, MCP server): report the line and move on — never retry-loop.

## Outcome — the last step of every run

Always finish with this, also after a skip or a failure ("stop" above means: record the outcome, then stop). Run `node ~/.claude/scripts/task-outcome.js weekly-maintenance OK "<one-line verdict: the numbers from the summary>" --report ~/Documents/Wiki/wiki/personal/scorecard/<YYYY-WW>.md` when every step finished (the verdict and report path become the pointer line in `wiki/personal/suggestions.md`; the report path is the file this task writes — fill in the date), `node ~/.claude/scripts/task-outcome.js weekly-maintenance SKIPPED "<why>" --report ~/Documents/Wiki/wiki/personal/scorecard/<YYYY-WW>.md` when a guard or a down dependency stopped the run on purpose, or `node ~/.claude/scripts/task-outcome.js weekly-maintenance FAILED "<why>" --report ~/Documents/Wiki/wiki/personal/scorecard/<YYYY-WW>.md` when a step errored. End the final message with the line it prints (`TASK_OK`, `TASK_SKIPPED: <why>` or `TASK_FAILED: <why>`), once, and never as an example.
