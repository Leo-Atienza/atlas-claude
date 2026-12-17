---
name: weekly-wiki-lint
description: Weekly wiki health check — broken wikilinks, stale pages (>90 days), orphan pages, and the ingest backlog (raw drops not yet compiled)
---

> **Schedule reality (audit F37, 2026-11-06):** the cron is the intended time, not a guarantee. The desktop app's scheduler fires only while the app is open, so a missed slot runs as a catch-up at the next launch — one morning all seven weekly/monthly tasks ran back to back, sharing the GPU with the pre-digest worker. Write the report assuming it is read days later, and never assume the stated hour or that the other tasks have already run. The Outcome step leaves a dated one-line pointer (status, verdict, report path) in `wiki/personal/suggestions.md`, the one file session-start surfaces, so the report is found.

Run /wiki-lint on the personal Obsidian wiki at ~/Documents/Wiki/wiki/.

This is the weekly automated health check for the wiki knowledge base. Run it by invoking the Skill tool with skill="wiki-lint" (defined at ~/.claude/commands/wiki-lint.md — it runs the persisted checker `node ~/.claude/scripts/wiki-lint.js`; never write ad-hoc scan code).

Pre-flight first: run `node ~/.claude/scripts/task-preflight.js weekly-wiki-lint` and honor its guard block (known false-positive classes, open breakers) — never retry-loop a down dependency.

Unattended run: nobody can answer a permission prompt, and one that appears hangs the run for good (since 2026-11-06 the hook router no longer auto-approves Bash; the `wiki-lint` skill grants Bash for this turn, but not file writes). So no Write/Edit tool calls, no `>`/`>>` redirects or `tee` into a file, and no `cd` into the vault: it is outside the working directories, so that `cd` needs approval whatever the rules say. Read vault files such as `log.md` with the Read tool. The wiki-manage LINT step "Append to log.md" is this one command (fill in the date and the issue count):
`node -e "require('fs').appendFileSync(require('os').homedir() + '/Documents/Wiki/wiki/log.md', process.argv[1] + String.fromCharCode(10))" "| <YYYY-MM-DD> | lint | - | <N> issues found |"`

wiki-lint checks for:
1. Broken wikilinks — [[Target]] references that point to non-existent pages
2. Stale pages — pages with last_modified older than 90 days that may need review
3. Orphan pages — pages with no incoming wikilinks (isolated from the graph)

Then, separately, check the **ingest backlog** — raw sources clipped into `~/Documents/Wiki/raw/` that were never compiled into a `wiki/source/` page (so the raw knowledge silently drifts out of sync with the wiki):
- Run: `cd ~/.claude && node scripts/wiki-ingest-pending.js --report`
- It lists raw drops not referenced by any source page (the same raw↔source linkage wiki-lint uses). Compile is human-in-the-loop (`/wiki-ingest <file>` runs the emphasis step), so treat the list as a reminder — do NOT auto-compile.

After running wiki-lint:
- Report a summary: counts of broken links / stale pages / orphan pages found
- If any broken links are found, list them with the source page and the missing target
- If any stale pages are found, list them so the operator can decide whether to update or archive
- If any orphan pages are found, list them — they may need wikilinks added from other pages
- Include the **ingest backlog**: the count of raw sources awaiting `/wiki-ingest` (list them with age), or "ingest backlog: clear"
- If all checks pass (0 issues) and the ingest backlog is clear, report "Wiki health: all clear" and today's date

Keep the report concise — one section per check type, bullet list format.

## Session guardrails (Windows / ATLAS)
- NEVER use `rm` in any form — it is hard-blocked and wastes a turn. Stale/temp file cleanup: `mv <path> /c/tmp/trash/$(basename <path>)-$(date +%s)`.
- Run cleanup as its own single Bash call — never chained into `&&` compounds (the safety hook blocks the whole compound).
- No heredocs for file content, and no Write/Edit tool calls (unattended run — see above).
- One slow operation per Bash call; if a command may exceed 2 min, split it or pass a larger `timeout`.
- If a dependency is down (Ollama, embed model, MCP server): report the line and move on — never retry-loop.

## Outcome — the last step of every run

Always finish with this, also after a skip or a failure ("stop" above means: record the outcome, then stop). Run `node ~/.claude/scripts/task-outcome.js weekly-wiki-lint OK "<one-line verdict: the numbers from the summary>"` when every step finished (the verdict and report path become the pointer line in `wiki/personal/suggestions.md`), `node ~/.claude/scripts/task-outcome.js weekly-wiki-lint SKIPPED "<why>"` when a guard or a down dependency stopped the run on purpose, or `node ~/.claude/scripts/task-outcome.js weekly-wiki-lint FAILED "<why>"` when a step errored. End the final message with the line it prints (`TASK_OK`, `TASK_SKIPPED: <why>` or `TASK_FAILED: <why>`), once, and never as an example.
