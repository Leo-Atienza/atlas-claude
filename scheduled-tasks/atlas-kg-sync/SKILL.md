---
name: atlas-kg-sync
description: Weekly hygiene + vault sync of the atlas-kg operational graph — prune expired/orphan triples, then regenerate wiki/personal/atlas-kg-view.md with fresh bridges into the graphify knowledge graph.
---

> **Schedule reality (audit F37, 2026-11-06):** the cron is the intended time, not a guarantee. The desktop app's scheduler fires only while the app is open, so a missed slot runs as a catch-up at the next launch — one morning all seven weekly/monthly tasks ran back to back, sharing the GPU with the pre-digest worker. Write the report assuming it is read days later, and never assume the stated hour or that the other tasks have already run. The Outcome step leaves a dated one-line pointer (status, verdict, report path) in `wiki/personal/suggestions.md`, the one file session-start surfaces, so the report is found.

Weekly maintenance + vault integration for atlas-kg, the operational temporal knowledge graph at ~/.claude/atlas-kg/ (captured by the session-start/session-stop hooks). This is the companion to the weekly-graph-sync task: that one keeps the knowledge graph (wiki/graph/, wiki/graphify-out/) current; this one keeps the operational graph hygienic and mirrors it into the vault, cross-linked to the knowledge graph. It does not depend on when weekly-graph-sync runs: that task refreshes the bridges itself right after it rebuilds the graph (its step 3a), and this one bridges against whatever `graph.json` is on disk.

Unattended run: nobody can answer a permission prompt, and one that appears hangs the run for good (the 2026-11-08 run hung 49 minutes on an improvised `cd … && git log … | grep` call). Run only the commands written below, each as its own Bash call, exactly as written: no `cd`, pipes, `>`/`>>` redirects, `tee`, `;`/`&&` chains or `$(…)`, and no Write/Edit tool calls. Do not inspect the vault with git or any other command; everything to report is in the two commands' output. Both scripts resolve `~/.claude` and the vault from the home directory, so the working directory does not matter.

Steps:
0. Pre-flight: run `node ~/.claude/scripts/task-preflight.js atlas-kg-sync` and honor its guard block — anything marked OPEN → skip that portion and flag it; never retry-loop a down dependency.
1. Hygiene — wire the existing prune (no-op when nothing has expired; safe and idempotent):
   node ~/.claude/hooks/atlas-kg.js prune
   It expires-then-collects stale triples, removes orphan/git-derivable entities, and dedups active triples. Report the count it prints.
2. Vault sync — regenerate the operational-graph view + bridges:
   node ~/.claude/scripts/atlas-kg-vault-sync.js
   It reads atlas-kg/{entities,triples}.json + wiki/graphify-out/graph.json, recomputes exact bridges (authoritative) and candidate anchors (advisory, denoised), and writes wiki/personal/atlas-kg-view.md (atomic, idempotent). If the graphify graph is missing it still writes the view, just without bridges.
3. Report concisely: entity/triple counts (active vs expired), the prune result, exact-bridge and candidate-anchor counts, and confirm wiki/personal/atlas-kg-view.md was regenerated. If exact bridges rose above 0, call it out — it means the operational and knowledge graphs converged on a shared entity.

Rules: advisory/maintenance only. The vault is LOCAL-ONLY git — NEVER git push (a pre-push hook enforces this; do not bypass). Never hand-edit atlas-kg-view.md (it is generated) and never delete atlas-kg source data — prune is the only mutation, and only of expired/orphan rows.

## Session guardrails (Windows / ATLAS)
- NEVER use `rm` in any form — it is hard-blocked and wastes a turn. Stale/temp file cleanup: `mv <path> /c/tmp/trash/$(basename <path>)-$(date +%s)`.
- This task writes no files by hand and needs no cleanup: no heredocs, no Write tool.
- One slow operation per Bash call; if a command may exceed 2 min, split it or pass a larger `timeout`.
- If a dependency is down (Ollama, embed model, MCP server): report the line and move on — never retry-loop.

## Outcome — the last step of every run

Always finish with this, also after a skip or a failure ("stop" above means: record the outcome, then stop). Run `node ~/.claude/scripts/task-outcome.js atlas-kg-sync OK "<one-line verdict: the numbers from the summary>" --report ~/Documents/Wiki/wiki/personal/atlas-kg-view.md` when every step finished (the verdict and report path become the pointer line in `wiki/personal/suggestions.md`; the report path is the file this task writes — fill in the date), `node ~/.claude/scripts/task-outcome.js atlas-kg-sync SKIPPED "<why>" --report ~/Documents/Wiki/wiki/personal/atlas-kg-view.md` when a guard or a down dependency stopped the run on purpose, or `node ~/.claude/scripts/task-outcome.js atlas-kg-sync FAILED "<why>" --report ~/Documents/Wiki/wiki/personal/atlas-kg-view.md` when a step errored. End the final message with the line it prints (`TASK_OK`, `TASK_SKIPPED: <why>` or `TASK_FAILED: <why>`), once, and never as an example.
