---
name: monthly-evolution-report
description: Monthly evolution report — knowledge growth, usage analysis, optimization suggestions
---

> **Schedule reality (audit F37, 2026-11-06):** the cron is the intended time, not a guarantee. The desktop app's scheduler fires only while the app is open, so a missed slot runs as a catch-up at the next launch — one morning all seven weekly/monthly tasks ran back to back, sharing the GPU with the pre-digest worker. Write the report assuming it is read days later, and never assume the stated hour or that the other tasks have already run. The Outcome step leaves a dated one-line pointer (status, verdict, report path) in `wiki/personal/suggestions.md`, the one file session-start surfaces, so the report is found.

Monthly Evolution Report — Knowledge System Intelligence

## Tasks

0. **Pre-flight**: run `node ~/.claude/scripts/task-preflight.js monthly-evolution-report` and honor its guard block — anything marked OPEN → skip that portion and flag it; never retry-loop a down dependency.
1. **Run /health**: Execute the full health diagnostic command and capture results.

2. **Knowledge Growth Stats** (paths updated for v8.0.0 vault — KNOWLEDGE-DIRECTORY.md retired):
   - Count entries by category in `~/Documents/Wiki/wiki/engineering/{patterns,solutions,errors,preferences,failures}.md` (each `##`-level entry = one item; the five files map 1:1 to PAT/SOL/ERR/PREF/FAIL)
   - Compare to previous month if data available
   - Calculate growth rate (new topics per week)
   - Identify most active categories

3. **Usage Heat Map + Skill Classification** (absorbed skill-usage-audit, retired 2026-06-09 — it ran on the identical cron and duplicated this step):
   - Run `node ~/.claude/scripts/observability.js --section=skill_usage` for explicit Skill-tool invocations
   - **Capture caveat:** `skill-usage.jsonl` only logs explicit `Skill`-tool calls. Auto-triggered skills never appear here, so "unused" means "no explicit invocation logged" — NOT "never ran". Treat findings as review signals, never proof a skill is dead.
   - Classify each skill in `skills/ACTIVE-DIRECTORY.md`: Alive (invoked <30d) / Dormant (30–90d) / Unused (no logged invocation). Cap each list at 25 entries; append "… +N more" if truncated.
   - Aggregate from session logs: which commands, skills, MCP tools, plugins were used most
   - Unused skills: do not write an Archive / Keep / Refine line per skill. The weekly conductor pass (`usage-report.js --propose`, weekly-maintenance 9d) already files archive proposals from the fused ledger, a better source than this log. Run `node ~/.claude/scripts/proposals.js list` and report the open `inventory` proposals as the archive recommendations. Recommend by hand (advisory only — never archive/delete unattended) only a Dormant skill worth refining or a skill in the wrong tier
   - Identify: which capabilities were NEVER used in the past month

4. **Evolution Activity Summary**:
   - Read the five `wiki/engineering/*.md` category files (same set as step 2)
   - Count entries by category and date
   - Identify patterns with oldest dates (candidate for review/archiving)
   - Highlight any knowledge that hasn't been referenced in 30+ days

5. **Context Efficiency Check**:
   - Verify ENABLE_TOOL_SEARCH is active
   - Check CLAUDE.md line count (target: <160 lines)
   - Count active MCP servers (target: minimize duplicates)
   - Count enabled plugins

6. **Optimization Suggestions**: Based on usage data, suggest:
   - Skills/plugins to disable: the open `inventory` proposals from step 3, not a second list
   - Knowledge entries to promote (local → global)
   - Patterns to mark as "proven" (3+ confirmations)
   - New capabilities to explore based on usage trends

7. **Propose CLAUDE.md updates** — closes the self-improvement loop (added 2026-05-14 per Claude Code Insights report findings):
   - Read these signals from the past 30 days:
     - `~/.claude/logs/tool-failures.jsonl` — recurring failure patterns by tool/error
     - `~/.claude/logs/user-rejections.jsonl` — recurring user denials by tool/pattern
     - `~/.claude/logs/safety-hook-counts.json` — block/ask counts by safety hook
     - Most recent `~/.claude/logs/mcp-health-report-*.md` (output of weekly-mcp-health) — degraded MCP servers
   - For each pattern with **≥3 occurrences** of the same root cause, draft a concrete CLAUDE.md addition or edit:
     - Example: `check_rm_command.block` count grew by ≥3 in 30 days → propose strengthening the rm rule (this happened: 17 blocks led to the 2026-05-14 "Filesystem Safety" CLAUDE.md edit)
     - Example: ≥3 "Docker proposed for personal project" rejections → propose strengthening the project-classification rule
     - Example: ≥3 wrong-path Read failures with same root dir → propose adding that dir to a project-context note
   - Output format: a `## Proposed CLAUDE.md edits` section in the report containing:
     - For each proposal: a unified diff against current CLAUDE.md, the rationale citing exact log evidence (counts + dates + sample lines), and a confidence rating (HIGH if pattern is clear-cut, MEDIUM if heuristic match, LOW if speculative)
   - **Do not auto-apply.** User reviews the diff and applies via `/remember`, manual edit, or the `writing-for-agents` skill. The point is to surface the proposal, not silently rewrite global rules.

8. **Report**: Write a comprehensive report to the user with sections: Growth, Usage, Evolution, Efficiency, Recommendations, **Proposed CLAUDE.md edits** (from step 7).

## Paths (v8.0.0)
- VAULT_PERSONAL: ~/Documents/Wiki/wiki/personal/
- VAULT_ENGINEERING: ~/Documents/Wiki/wiki/engineering/
- VAULT_SESSION_LOG: ~/Documents/Wiki/wiki/session-log/
- SETTINGS: ~/.claude/settings.json
- CLAUDE_MD: ~/.claude/CLAUDE.md

## Unattended guardrails
- Nobody can answer a permission prompt in this run, and one that appears hangs it for good (since 2026-11-06 the hook router no longer auto-approves Bash). Run step 1 (/health) before the other steps: its `allowed-tools` grant covers this turn's later Bash calls. Until then, Bash is `node …`, `python3 …` (allow-listed; bare `python` is not) or read-only commands on `~/.claude` paths, with no `>`/`>>` redirect or `tee` into a file (`2>/dev/null` is fine).
- Read vault files (`~/Documents/Wiki/…`) with the Read, Grep and Glob tools: outside a skill's grant, a Bash command that names a vault path needs approval (headless probe, 2026-11-06).
- No Write/Edit tool calls: `~/.claude` is a protected path that no allow rule pre-approves. The report goes to chat (step 8); files change only through the scripts /health runs, such as `sync-counts.js`.
- No questions: never call AskUserQuestion or wait for an answer. /health's offers and confirmations go into the report as recommendations.

## Outcome — the last step of every run

Always finish with this, also after a skip or a failure ("stop" above means: record the outcome, then stop). Run `node ~/.claude/scripts/task-outcome.js monthly-evolution-report OK "<one-line verdict: the numbers from the summary>"` when every step finished (the verdict and report path become the pointer line in `wiki/personal/suggestions.md`), `node ~/.claude/scripts/task-outcome.js monthly-evolution-report SKIPPED "<why>"` when a guard or a down dependency stopped the run on purpose, or `node ~/.claude/scripts/task-outcome.js monthly-evolution-report FAILED "<why>"` when a step errored. End the final message with the line it prints (`TASK_OK`, `TASK_SKIPPED: <why>` or `TASK_FAILED: <why>`), once, and never as an example.
