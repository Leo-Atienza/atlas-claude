---
description: Health-check the Obsidian wiki (broken wikilinks, stale pages, orphans, phantom index rows, ingest backlog) — report only, never auto-fix. Router to wiki-manage LINT mode.
allowed-tools:
  - Bash
  - Read
  - Grep
  - Glob
---

Run the **`wiki-manage`** skill (SK-101) in **LINT mode**: `node ~/.claude/scripts/wiki-lint.js` is the one lint engine, `node ~/.claude/scripts/wiki-ingest-pending.js --report` the backlog check; the procedure, the after-script steps and the report-only rule live in [skills/wiki-manage/SKILL.md](../skills/wiki-manage/SKILL.md) § Mode 3.
