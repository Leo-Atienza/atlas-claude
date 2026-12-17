---
name: observe
description: "Render the 7-section ATLAS observability dashboard (tool health, safety hooks, skill usage, scheduled tasks, action graph, cleanup, delegation)."
allowed-tools:
  - Read
  - Bash
---

<objective>
Refresh the scheduled-tasks cache, then render the full 7-section dashboard from existing telemetry. This is the time-series complement to `/health`'s point-in-time diagnostic — run it whenever you want to see how the system is actually behaving.
</objective>

<process>

## 1. Refresh the scheduled-tasks cache

Section 4 of the dashboard reads `~/.claude/cache/scheduled-tasks-latest.json`. Rewrite it from the scheduler's on-disk state with the script session-start already runs:

```bash
node ~/.claude/hooks/refresh-scheduled-cache.js
```

It is fail-open: if the scheduler state can't be found, the old cache stays and section 4 shows when it was last refreshed. Don't write the cache with the Write tool — in an unattended scheduled run that Write waits on a permission prompt nobody answers (weekly-maintenance stalled here on 2026-11-02).

## 2. Render the dashboard

Invoke the emitter. Pipe stdout directly to chat — **do not** reformat, summarize, or truncate:

```bash
node ~/.claude/scripts/observability.js
```

Flags you can pass through on request:
- `--json` — machine-readable output (for piping into other tools).
- `--section=<name>` — restrict to one section. Valid: `tool_health`, `safety_hooks`, `skill_usage`, `scheduled_tasks`, `action_graph`, `cleanup`.

Capability-line conversion (which `CAPABILITIES:` suggestions were then used, unprompted, or never): `node ~/.claude/scripts/build-capability-index.js --report --days 30`.

## 3. Flag anything that warrants action

After the table renders, add a short `## Signals` block below the dashboard **only if** any of the following are true:

- A tool in section 1 has `streak ≥ 3` — suggest investigating that tool or temporarily disabling the MCP server if applicable.
- Section 3 reports any skill in the "Unused (≥30d)" list that has never been used since its creation — suggest the "Skill archive" flow in `/review-proposals` as a potential follow-up (there is no `/skill-archive` command). Caveat: the usage log only captures explicit Skill-tool calls; auto-triggered skills look unused here.
- Section 4 has a task marked `⚠ drift` — suggest re-triggering it via `mcp__scheduled-tasks__update_scheduled_task` or investigating the cron.
- Section 6 reports any cleanup rule with errors in the last 7 days — point at `hooks/cleanup-runner.js` or the rule's extracted script. It also shows the size of `~/atlas-runs/` by folder: only `spikes/` has a cleanup rule, so a growing `backups/` is for the user to decide.
- Section 7 shows candidates (large outputs that went through Claude) far above delegations, or "tokens kept off Claude" near zero for the week — the local pipeline is idle: check `logs/local-llm-warm.jsonl` (did the session-start warm-up fire?), `cache/ollama-breaker.json` (breaker open?), and that `crun` resolves on PATH. The `delegation_idle` drift channel proposes the same when ≥ 20 candidates meet < 5 delegations.

If nothing is actionable, omit the Signals block entirely. The raw table is the deliverable.

</process>
