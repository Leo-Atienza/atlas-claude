---
name: weekly-mcp-health
description: Weekly MCP server health audit — flag silently degrading tools (browser preview, firecrawl, obsidian), surface fallback recommendations, propose disables. Never auto-disables.
---

> **Schedule reality (audit F37, 2026-11-06):** the cron is the intended time, not a guarantee. The desktop app's scheduler fires only while the app is open, so a missed slot runs as a catch-up at the next launch — one morning all seven weekly/monthly tasks ran back to back, sharing the GPU with the pre-digest worker. Write the report assuming it is read days later, and never assume the stated hour or that the other tasks have already run. The Outcome step leaves a dated one-line pointer (status, verdict, report path) in `wiki/personal/suggestions.md`, the one file session-start surfaces, so the report is found.

# Weekly MCP Health Audit

Run weekly. Closes the gap where MCP servers (browser preview, firecrawl, obsidian) silently degrade and Claude keeps trying them — wasting turns on tools that have been broken for days.

Pre-flight first: run `node ~/.claude/scripts/task-preflight.js weekly-mcp-health` and honor its guard block (frozen-streak semantics, open breakers) before reading tool-health.json.

Unattended run: nobody can answer a permission prompt, and one that appears hangs the run for good (since 2026-11-06 the hook router no longer auto-approves Bash). Run each command as its own Bash call, exactly as written: no pipes, `>`/`>>` redirects, `tee`, `;`/`&&` chains or `$(…)`. `claude mcp list` is allow-listed only as that exact text (`Bash(claude mcp list)` in `~/.claude/.claude/settings.local.json`); every other command is `node …` or read-only (`grep`, `tail`, `head`) on a path inside `~/.claude/`. Read `~/.claude.json` (it sits outside `~/.claude/`, so a Bash command naming it needs approval) with the Read tool or `node`. No Write/Edit tool calls: `~/.claude` is a protected path that no allow rule pre-approves, so Task 7 saves the report through node.

## Why this exists

The Claude Code Insights report (2026-05-13) surfaced this pattern indirectly via "Tool/env instability" friction: MCP servers degrade quietly, and Claude keeps calling them for days.

CLAUDE.md tells Claude to use the in-app browser preview (`mcp__Claude_Browser__*`) for visual UI verification. When that tool is unavailable, the verification step silently fails — and the Stitch design friction recurs. That is the standing reason this audit runs.

**Read the founding evidence as history, not as a live worklist.** The original 2026-04/05 table (Claude_Preview screenshot/eval, MCP_DOCKER fetch, obsidian, firecrawl_scrape at `consecutive_streak: 3`) is fully resolved as of the 2026-07-26 audit — firecrawl last failed 2026-06-03, obsidian has 1 lifetime failure, and the entire `mcp__Claude_Preview__*` namespace was renamed to `mcp__Claude_Browser__*` (its 8 dead entries / 70 phantom failure records were pruned from tool-health.json on 2026-07-26). Derive every finding from the live snapshot in Task 2. If a name in this file no longer appears in `tool-health.json`, it is gone, not silent.

## Tasks

1. **Probe live connection status FIRST** — `tool-health.json` cannot see this class of failure:

   ```bash
   claude mcp list
   ```

   **Why this runs before anything else.** Every task below reads `tool-health.json`, which
   records failures of tools that were *called*. A server that fails to **connect** exposes no
   tools, so it is never called, so it never logs a failure — it is invisible to that entire
   method. The 2026-08-09 run reported "0 critical, 0 degraded, 0 watch" while `obsidian` and
   `plugin:github:github` were both dead on arrival. Config inventory has the same gap:
   `cache/system-ground-truth.json` lists which servers are *registered*, never whether they
   answer. `claude mcp list` is the only probe that actually connects.

   Classify each line of the output:
   - **`✔ Connected`** → healthy. No action.
   - **`✘ Failed to connect`** → **critical, report every one.** Get the root cause before
     recommending anything: the server's own command (e.g. `uvx <package>`) prints the traceback.
     This unattended run can't run it (not allow-listed), so put the exact command in the report
     for the user to run by hand. An unpinned dependency that resolved to a new major version is the most
     common cause here — `mcp-obsidian` declares `mcp>=1.1.0`, uv resolved `mcp 2.0.0`, and the
     removed `Server.list_tools` API killed it at import. The fix was pinning the args to
     `--with "mcp<2"`, not removing the server. Prefer a pin over a removal whenever the package
     itself still works.
   - **`! Needs authentication`** → expected for OAuth servers in a non-interactive run. Only a
     finding if it persists when the user is signed in.
   - **`claude-design` failing** → **never report as broken.** CLAUDE.md is explicit: that means
     consent is ungranted, not breakage.

2. **Read tool health snapshot** (use forward-slash Windows path — Node's `require` doesn't resolve `/c/...`):
   ```bash
   node -e "
   const fs = require('fs');
   const os = require('os');
   const path = require('path');
   const healthPath = path.join(os.homedir(), '.claude', 'logs', 'tool-health.json');
   const h = JSON.parse(fs.readFileSync(healthPath, 'utf8')).tools;
   const NOW = Date.now();
   const D7 = 7 * 24 * 3600 * 1000;
   const D2 = 2 * 24 * 3600 * 1000;
   const flagged = [];
   for (const [name, t] of Object.entries(h)) {
     const last7 = (t.failures || []).filter(f => NOW - new Date(f).getTime() <= D7).length;
     const last48h = (t.failures || []).some(f => NOW - new Date(f).getTime() <= D2);
     const streak = t.consecutive_streak || 0;
     if (last7 >= 5 || streak >= 3 || last48h) {
       flagged.push({ name, last7, streak, last_failure: t.last_failure, is_mcp: !!t.is_mcp });
     }
   }
   flagged.sort((a, b) => b.last7 - a.last7 || b.streak - a.streak);
   console.log(JSON.stringify(flagged, null, 2));
   "
   ```

3. **Categorize each flagged tool:**
   - **Critical (consecutive_streak ≥ 3 OR last_failure < 24h)**: tool is currently broken. Recommend immediate restart/disable.
   - **Degraded (≥5 failures in last 7d)**: tool is unreliable. Recommend fallback or restart.
   - **Watch (last failure 24-48h ago)**: tool may be recovering. Note but don't act.
   - **Frozen (streak ≥ 3, zero failures in 7d)**: idle, not broken. Report in a separate table; take no action.
   - **Dead name (tool no longer exists in any connected server or the renamed namespace)**: phantom signal. Recommend pruning the entry from `tool-health.json` (back up to `tool-health.json.bak-{date}` first) so it stops surfacing every week.
   - Non-MCP tools (`Bash`, `Read`, `Glob`, `StructuredOutput`) appear in this log too. Check whether the failures are the tool breaking or the invoked command failing on its own terms (`ENOENT`, non-zero exit from a script that ran fine) — the latter is not a health finding.

4. **Special-case the browser preview** (the report's Stitch friction):
   - If `mcp__Claude_Browser__computer`/`navigate`/`read_page` has ≥3 failures in last 7d, **read the failure messages in `tool-failures.jsonl` before recommending anything** — the count alone does not distinguish a broken server from a closed pane.
   - **Sort the failures by root cause first:**
     - `the Browser pane is not displayed…` → pane closed in the desktop UI. **Only the user can open it.** Not server breakage; recommend no restart/disable. (CLAUDE.md § Visual verification; `hooks/preview-health-gate.js` already injects this diagnosis at call time.)
     - `navigation to http://localhost:… denied or failed` / `Cannot find module` / unknown launch.json server name → caller-side, app not running or misconfigured. Not a server fault.
     - Genuine MCP transport errors (`connection closed`, `client is closing: EOF`, tool absent) → real server instability; restart/fallback warranted.
   - Only the third bucket justifies changing the `design-check` default. Report the bucket split explicitly so the count is never mistaken for breakage.
   - `skills/design-check/SKILL.md` Step 2 already fires a ≥3-failure fallback ladder, headed by headless `shot.mjs` (no pane, no dev server, no Docker). That ladder is correct for pane-closed weeks — surface it, don't re-litigate it.

5. **Special-case firecrawl** (historic recurring failure — verify before acting). Firecrawl is the claude.ai connector (`mcp__<connector-id>__firecrawl_search` and `__firecrawl_scrape`): no local key file, no `.mcp.json` entry, no crawl tool.
   - Only act if firecrawl_search OR firecrawl_scrape has `consecutive_streak ≥ 3` **AND** a failure inside the last 7d. A high streak with a months-old `last_failure` is a frozen streak per the pre-flight guard — report it as idle, not broken.
   - If genuinely live: read the error text in `tool-failures.jsonl` first. `402` / `Insufficient credits` / `out of credits` means the Firecrawl account is out of credits: recommend the user check the plan on firecrawl.dev, and count the `firecrawl-402-gate` rows in `logs/user-rejections.jsonl` to confirm the session gate stopped the calls after the first 402. Otherwise fall back to crawl4ai `crwl` (free local CLI, v8.20.0 — covers scrape/crawl; invocation in REFERENCE.md § Firecrawl MCP), then WebFetch + Playwright; WebSearch for `firecrawl_search`, which has no local equivalent. Switching the connector off is done in claude.ai's connector settings, not in any local config.

6. **For each flagged MCP server, generate action items**:
   ```markdown
   ### {server-name}
   - Failures (7d): {count} | Streak: {streak} | Last: {last-failure}
   - Recommendation: {restart | disable | fallback | watch}
   - Action: {specific command or config change}
   - Affected workflows: {list any skills that depend on this server}
   ```

7. **Output format**: a single markdown report saved to `~/.claude/logs/mcp-health-report-{YYYY-MM-DD}.md` AND printed to chat. Save it with this one single-line Bash call: one single-quoted argument per report line (an empty line is `''`; write an apostrophe inside a line as `’`). No heredoc: the heredoc form is not covered by the `Bash(node:*)` allow rule and hung the 2026-11-08 run on a permission prompt.
   ```bash
   node ~/.claude/scripts/save-report.js mcp-health-report-<YYYY-MM-DD>.md '<report line 1>' '<report line 2>' '<report line 3>'
   ```
   Include:
   - Summary line: "MCP HEALTH: {N} unreachable, {N} critical, {N} degraded, {N} watch"
     (`unreachable` comes from Task 1 and is counted even when the server has zero logged
     failures — that combination is the signature of a dead server, not a healthy one.)
   - Per-tool action items (above)
   - Suggested CLAUDE.md additions if recurring patterns warrant (e.g., "always use Playwright for screenshots, the browser preview is unreliable")

8. **Do NOT auto-disable** any MCP server. Always require user confirmation. Print:
   > Reply with: `disable <server>` to disable in .mcp.json | `restart <server>` for restart instructions | `defer <server>` to revisit next week | `dismiss all` to ignore.

## Paths

- TOOL_HEALTH: `~/.claude/logs/tool-health.json`
- TOOL_FAILURES: `~/.claude/logs/tool-failures.jsonl` (raw event log)
- MCP_CONFIG (two registries, check BOTH):
  - user scope — `~/.claude.json` → `mcpServers` (global; where the live servers are registered — count them there, the number changes).
    Holds plaintext credentials in each server's `env` block — read key *names*, never values.
  - project scope — `~/.claude/.mcp.json` → `mcpServers` (only visible from CWD=~/.claude;
    intentionally empty since the 2026-07-14 F4 prune).
  - `~/.claude/settings.json` does **not** hold `mcpServers` — it carries `enabledPlugins`, and a
    plugin can ship its own MCP server (that is how `plugin:github:github` enters `claude mcp list`).
- DESIGN_CHECK_SKILL: `~/.claude/skills/design-check/SKILL.md` (Step 2 references browser-preview health)
- REPORT_OUT: `~/.claude/logs/mcp-health-report-{date}.md`

## Cross-references

- Companion to [`weekly-maintenance`](../weekly-maintenance/SKILL.md) — that one runs `/observe` which already shows tool-health summary, but doesn't propose specific MCP actions or update skills based on findings.
- Output feeds into [`monthly-evolution-report`](../monthly-evolution-report/SKILL.md) Step 7 (proposed CLAUDE.md updates).

## Outcome — the last step of every run

Always finish with this, also after a skip or a failure ("stop" above means: record the outcome, then stop). Run `node ~/.claude/scripts/task-outcome.js weekly-mcp-health OK "<one-line verdict: the numbers from the summary>" --report ~/.claude/logs/mcp-health-report-<YYYY-MM-DD>.md` when every step finished (the verdict and report path become the pointer line in `wiki/personal/suggestions.md`; the report path is the file this task writes — fill in the date), `node ~/.claude/scripts/task-outcome.js weekly-mcp-health SKIPPED "<why>" --report ~/.claude/logs/mcp-health-report-<YYYY-MM-DD>.md` when a guard or a down dependency stopped the run on purpose, or `node ~/.claude/scripts/task-outcome.js weekly-mcp-health FAILED "<why>" --report ~/.claude/logs/mcp-health-report-<YYYY-MM-DD>.md` when a step errored. End the final message with the line it prints (`TASK_OK`, `TASK_SKIPPED: <why>` or `TASK_FAILED: <why>`), once, and never as an example.
