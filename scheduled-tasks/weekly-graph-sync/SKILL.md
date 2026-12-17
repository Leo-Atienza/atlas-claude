---
name: weekly-graph-sync
description: Weekly incremental refresh of the Obsidian-vault knowledge graph via graphify --update, then dedup duplicate-label nodes in graph.json (keeps wiki/graph/ canvas + graphify-out/graph.json in sync)
---

> **Schedule reality (audit F37, 2026-11-06):** the cron is the intended time, not a guarantee. The desktop app's scheduler fires only while the app is open, so a missed slot runs as a catch-up at the next launch — one morning all seven weekly/monthly tasks ran back to back, sharing the GPU with the pre-digest worker. Write the report assuming it is read days later, and never assume the stated hour or that the other tasks have already run. The Outcome step leaves a dated one-line pointer (status, verdict, report path) in `wiki/personal/suggestions.md`, the one file session-start surfaces, so the report is found.

Weekly incremental refresh of the personal knowledge graph over the Obsidian vault, keeping wiki/graph/ (Obsidian canvas + per-node notes) and wiki/graphify-out/graph.json in sync as the vault grows.

CRITICAL — working directory: run EVERY graphify/python command with the working directory set to ~/Documents/Wiki/wiki (the vault root) — graphify writes outputs relative to the cwd, so running elsewhere would put the graph in the wrong place. Set it inside python, never with a Bash `cd`: every graphify python3 snippet starts with `import os; os.chdir(os.path.expanduser('~/Documents/Wiki/wiki'))`. The vault is outside this session's working directories, so a `cd` there needs approval every time, even with an allow rule (checked with headless probes on 2026-11-06).

UNATTENDED — nobody can answer a permission prompt in this run, and one that appears hangs it for good (2026-11-02: graphify's extraction subagents raised Write/Edit asks on `.graphify_chunk_1.json`/`_2.json`; since 2026-11-06 the hook router no longer auto-approves Bash, so only allow-listed commands run without a prompt). Use only these shapes:
- Vault work: one `python3 -c "import os; os.chdir(os.path.expanduser('~/Documents/Wiki/wiki')); …"` per Bash call, with nothing before or after it. `python3` is allow-listed and bare `python` is not, so every `python` in the graphify skill's PowerShell snippets becomes `python3`. No `cd`, pipes, `>`/`>>` redirects, `tee`, `$(…)`, heredocs (their backslashes arrive halved), `cp`, `mv` or `Remove-Item`: python reads, writes, copies and moves the files itself (`Path.read_text`/`write_text`, `shutil`) and prints only what the report needs. Reading a vault file otherwise means the Read, Grep or Glob tool; a Bash command that names a vault path needs approval.
- Scripts: the `node …` and `python3 …` commands exactly as the steps below give them (`node` is allow-listed too).
- Write/Edit: only `~/Documents/Wiki/wiki/.graphify_chunk_<N>.json` (allow rule `Edit(~/Documents/Wiki/wiki/.graphify_chunk_*.json)` in `~/.claude/.claude/settings.local.json`). No other file is written with those tools.
- No questions: never call AskUserQuestion or wait for an answer. The corpus scope is fixed (below), so graphify's >200-files "which subfolder?" question is answered with "."; skip its closing "Want me to trace it?" offer.

Corpus scope is fixed by wiki/.graphifyignore (knowledge + personal namespaces: concept, entity, source, synthesis, engineering, personal; excludes session-log/ transcripts, the graph/ and graphify-out/ output dirs, and root nav files). Do NOT change the scope.

Steps:
0. Pre-flight: run `node ~/.claude/scripts/task-preflight.js weekly-graph-sync` (from ~/.claude) and honor its guard block — anything marked OPEN → skip that portion and flag it; never retry-loop a down dependency.
1. Incremental detect from the vault dir:
   python3 -c "import os; os.chdir(os.path.expanduser('~/Documents/Wiki/wiki')); from graphify.detect import detect_incremental; from pathlib import Path; import json; print(json.dumps(detect_incremental(Path('.'))))"
   If new_total is 0, report "Knowledge graph in sync — no changed files this week" and STOP (no LLM needed, cheap).
2. If files changed, run the graphify --update pipeline by invoking the graphify skill (Skill tool, skill="graphify") on path "." with flags: --update --obsidian --obsidian-dir graph. Incremental update re-extracts ONLY the changed files (a few semantic subagents at most), merges into graphify-out/graph.json, re-clusters, and regenerates the Obsidian artifacts in graph/ plus graphify-out/graph.html + GRAPH_REPORT.md. If graphify-out/graph.json is missing (first run / reset), do a full build instead (drop the --update flag), then continue.
   Run the skill under the UNATTENDED rules above. Every extraction subagent's prompt adds: read the files with the Read, Grep and Glob tools only (no Bash), then write the fragment JSON with the Write tool to `~/Documents/Wiki/wiki/.graphify_chunk_<N>.json` (its chunk number). The main session merges the chunk files with python3 and writes nothing with Write/Edit. Skip the skill's closing report and offer: step 5 is this task's report.
   End step 2 by moving graphify's temp files out of the vault, in place of the skill's `Remove-Item` lines (`.graphify_*` never matches the `.graphifyignore` scope file):
   python3 -c "import pathlib, shutil, time; v = pathlib.Path('~/Documents/Wiki/wiki').expanduser(); t = pathlib.Path('C:/tmp/trash'); t.mkdir(parents=True, exist_ok=True); s = str(int(time.time())); n = [shutil.move(str(p), str(t / (p.name + '-' + s))) for p in v.glob('.graphify_*') if p.is_file()]; print(len(n), 'graphify temp files moved to C:/tmp/trash')"
3. Dedup the data layer. graphify's chunked extraction emits the same concept as several nodes with different ids; this merges them by label in graph.json so `/graphify query` and the atlas-kg-sync bridges do not double-count:
   node ~/.claude/scripts/graphify-dedup.js
   It only rewrites `graphify-out/graph.json` (the authoritative data layer the atlas-kg bridges read). The Obsidian canvas + per-node notes are graphify's to render and keep cosmetic duplicates, fixable only upstream in graphify. Report the node/link reduction it prints.
3a. Refresh the atlas-kg bridges against the graph this run just rebuilt (v10.50: the `atlas-kg-sync` task used to rely on firing an hour after this one, and on 2026-11-02 and 2026-11-08 it ran before this step finished):
   node ~/.claude/scripts/atlas-kg-vault-sync.js
   Idempotent and local (no model call); it rewrites `wiki/personal/atlas-kg-view.md`. Include its bridge counts in the report.
4. Refresh the /recall semantic index (v8.5 — must run AFTER step 3 so node labels are deduped; incremental by mtime, so unchanged weeks embed ~nothing):
   node ~/.claude/scripts/recall-embed-index.js
   It prints "N entries (M embedded, K unchanged)". If it reports the Ollama breaker open or the embed model missing, just include that line in the report — recall degrades to lexical ranking until the next run; do not retry-loop.
4a. Refresh the /deep-recall semantic index (audit 2026-11-06: nothing rebuilt it after 2026-07-20, so deep recall missed 5,747 of 7,163 notes), with a 600000 ms timeout:
   python3 ~/.claude/scripts/semantic/recall_semantic.py index
   No `cd` needed: the script pins the vault path itself. Incremental: only notes whose mtime or size changed are re-embedded (the 2026-11-06 full catch-up embedded 5,749 notes in 631 s; a normal week is a fraction of that). It prints "N notes | M cached, K to embed" and a recall@10 line; include both in the report. If Ollama or `qwen3-embedding:0.6b` is down it stops with a connection error — include that line and move on, do not retry-loop.
4b. **Auto-link pass** (v9 Wave 4, A11) — run AFTER the index refresh so neighbours are current:
   node ~/.claude/scripts/auto-link.js --days 7
   For each vault page touched this week that lacks one, it appends a "## See also (auto)" section of ≤3 nearest-neighbour `[[wikilinks]]` (cosine noted). Append-only, never edits body; wiki-lint reports low-confidence ones for pruning. Cost: 0 Claude tokens. Include its one-line count in the report.
5. Report concisely: the graph diff (new nodes/edges), total node/edge/community counts, the dedup reduction, the bridge counts from step 3a, the embed-index line from step 4, the semantic-index lines from step 4a, and confirm graph/graph.canvas was regenerated.

Rules: the vault is LOCAL-ONLY git — NEVER `git push` (a pre-push hook enforces this; do not bypass). Advisory/maintenance only — report what changed; never delete vault content.

## Session guardrails (Windows / ATLAS)
- NEVER use `rm` in any form — it is hard-blocked and wastes a turn. Temp-file cleanup is the one python3 call at the end of step 2, run as its own Bash call.
- No heredocs, and no Write/Edit outside the chunk files (UNATTENDED above).
- One slow operation per Bash call; if a command may exceed 2 min, split it or pass a larger `timeout`.
- If a dependency is down (Ollama, embed model, MCP server): report the line and move on — never retry-loop.

## Outcome — the last step of every run

Always finish with this, also after a skip or a failure ("stop" above means: record the outcome, then stop). Run `node ~/.claude/scripts/task-outcome.js weekly-graph-sync OK "<one-line verdict: the numbers from the summary>"` when every step finished (the verdict and report path become the pointer line in `wiki/personal/suggestions.md`), `node ~/.claude/scripts/task-outcome.js weekly-graph-sync SKIPPED "<why>"` when a guard or a down dependency stopped the run on purpose, or `node ~/.claude/scripts/task-outcome.js weekly-graph-sync FAILED "<why>"` when a step errored. End the final message with the line it prints (`TASK_OK`, `TASK_SKIPPED: <why>` or `TASK_FAILED: <why>`), once, and never as an example.
