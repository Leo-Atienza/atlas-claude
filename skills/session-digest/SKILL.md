---
name: session-digest
description: Read past Claude Code sessions fast and safely. Condenses session transcripts (JSONL) into small digests (user turns, Claude's text, tool errors, skill markers) with pasted secrets redacted, then catches up on a project or mines the sessions for learnings. Use when the user says "read these sessions", "read the last N sessions", "catch me up", "what did we do in <session title>", "what did we learn", or asks to close out, review or summarize old sessions.
metadata:
  origin: the read-sessions script was rebuilt by hand in several sessions before it became a skill.
---

# Session digest

Transcripts are huge (one project: 659 MB across 48 sessions) and mostly tool output. The digest keeps what a
reader needs (1.6 MB for the same 48 sessions) and redacts key-shaped strings on the way.

## 1. Find the transcripts

- Project sessions: `~/.claude/projects/<slug>/*.jsonl`, where `<slug>` is the absolute cwd with `:\` and `\`
  replaced by `-` (e.g. `<your-home-slug>-Documents-my-project`). Sessions run in in-repo worktrees
  sit in sibling dirs named `<slug>--claude-worktrees-<name>`: include them.
- A session by title: `mcp__ccd_session_mgmt__list_sessions` (it lists every project, so it overflows: filter the
  saved output by `cwd` with a script) or `search_session_transcripts`. The `local_<uuid>` id maps to `<uuid>.jsonl`.
- Subagent transcripts live in `<slug>/<session-uuid>/subagents/`; skip them unless asked.

## 2. Digest

```bash
node ~/.claude/skills/session-digest/scripts/digest.mjs --out <scratchpad>/digests [--last N] [--since YYYY-MM-DD] [--grep "EAS"] ~/.claude/projects/<slug> ~/.claude/projects/<slug>--claude-worktrees-*
```

One `YYYY-MM-DD_<id8>.md` per session. Self-test: `node digest.mjs --self-test`.
If it reports redacted secrets: tell the user once which session held a pasted key and advise rotating it.
Never copy a key into any output. The raw transcripts still hold it, and that is the user's to clean.

## 3a. Catch up (the "read the last N sessions" opener)

Digest `--last N`, read them, then check live state before claiming anything:
`git status -sb`, `git worktree list` (clean? ahead?), `gh pr list --author @me`, the newest comments on the
team's coordination issue, and the deployed version (`/health` commit vs `origin/main`, the newest EAS update
group). Report what happened, what is live, what is open, and Not verified.

## 3b. Mine for learnings (many sessions)

- Up to ~300 KB of digests per reader. Split by date into batches and fan out one general-purpose subagent per
  batch with one shared brief (what to extract, the entry format, "check the vault for duplicates").
- **Subagents cannot write report files** ("Subagents should return findings as text"): ask for the findings as
  their final message, plus counts and their 5 strongest items on top.
- Dedupe against `~/Documents/Wiki/wiki/engineering/{errors,failures,patterns,solutions,preferences}.md` and
  capture through `node ~/.claude/scripts/knowledge-append.js` only.
- A bulk close-out of sessions (`/done` on all) = archive each via `archive_session`. Archiving a parent also
  archives its side sessions ("already archived" errors on those are expected). Archived transcripts stay on disk.

## Gotchas

- The bash safety gate blocks commands whose text contains `rm`, `.env`, or `git add -A`, even inside a grep
  pattern. Put keyword lists in a script file.
- Do not trust a session's own claims of "done/pushed/live": verify against git, GitHub and the deployed service.
