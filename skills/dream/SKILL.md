---
name: dream
description: Dream - memory consolidation for ATLAS. One door to every dream script - scan the harness memory dirs, scan the vault, distill session transcripts, apply approved operations. Use when the user says "dream", "run a dream", "consolidate memory", "clean up my memory", "memory is messy", "dedupe memory", when /done or weekly maintenance reaches its dream step, or when a memory-dream or dream-consolidation proposal is under review.
triggers: run a dream, dream pass, consolidate memory, memory consolidation, clean up memory, clean up my memory, memory is messy, dedupe memory, prune memory, memory index too long, stale memories, apply the dream, dream report
---

# Dream

A dream is a pass over stored memory that makes it shorter, truer and easier to find. ATLAS has four scripts for it. Each one reads a different store. Three only report; one writes.

## Pick the script

| Situation | Run | Writes |
|---|---|---|
| Session end (`/done` Step 3), or "is a dream due?" | `node ~/.claude/scripts/dream-memory.js --gate` | report, ops file, one proposal |
| The user asks for a dream now, or for memory cleanup | `node ~/.claude/scripts/dream-memory.js --gate --force`, then the vault row if they mean the wiki too | same |
| Look without leaving a trace | `node ~/.claude/scripts/dream-memory.js --dry` | nothing |
| Vault (`~/Documents/Wiki/wiki/`): duplicates, relative dates, stale HIGH pages, contradictions | `node ~/.claude/scripts/dream-consolidate.js` (`--dry` to preview). Needs Ollama; skips itself when it is down | report, one proposal |
| "What kept coming up this week?" from session transcripts | `node ~/.claude/scripts/transcript-distill-weekly.js` (`--days=N`). Needs Ollama | stdout and `cache/weekly-distill-latest.md` |
| The user approved a memory-dream proposal, or says "apply the dream" | `node ~/.claude/scripts/dream-apply.js <YYYY-MM-DD>` to preview, then the same with `--apply` | `MEMORY.md` indexes only |

Which store a request means: "memory", "MEMORY.md", "what you remember about this project" is the harness memory (`~/.claude/projects/<slug>/memory/`). "Wiki", "vault", "knowledge", "Obsidian" is the vault. Unclear: run both scans, since neither changes anything.

Weekly maintenance already runs the first, fourth and fifth rows. Do not add another schedule.

## Rules

1. **A scan never changes memory.** Only `dream-apply.js --apply` writes, and only index lines.
2. **Read the dry run before `--apply`.** Run the preview as its own command, count the operations, then apply. Never chain the two. Use `--only id,id` when the user approved some of them.
3. **Apply needs the user's yes** for that report. An approval of one report does not cover the next.
4. **`[UNVERIFIED]` is not a fact.** The script could not prove it on disk. Read the files before acting on it.
5. **Supersede, never delete.** A wrong or outdated fact is corrected in place or marked as replaced. A file leaves by `mv` to `TRASH/`, never by deletion.
6. **The gate and the stamp belong to the script.** Do not read or write `cache/dream-last-run` by hand.

## Findings the scripts leave to you

These need judgement, so no operation exists. Fix them by hand when the user asks, one memory dir at a time, and re-run `--dry` after to confirm the count went down.

| Finding | Fix |
|---|---|
| `index-over-limit`, `index-line-long` | Rewrite each index line to `- [Title](file.md) — hook`, under about 150 characters. Move the detail into the fact file. Never drop a link. |
| `no-frontmatter` | Add `name`, `description` and `metadata.type` (user, feedback, project or reference) from what the file says. |
| `dead-path` | Open the fact. A scratch file that was only a pointer: remove the pointer or say where the content went. A moved file: write the new path. A fact that only made sense while the file existed: mark it replaced. |
| `relative-date` | Replace with the absolute date. Use the file's `modified` date as the anchor, and say "about" when the anchor is a guess. |
| `near-duplicate` | Read both. Merge only when they state the same fact; keep the one with the Why and How lines, and link the other to it. Two files that share words but hold different facts stay apart. |
| Vault duplicates, contradictions, stale HIGH | Listed in `personal/_dream/<date>.md`. Apply by hand with a `dream:` commit in the vault. A real disagreement keeps both sides in a `## Contested` section. |

## Where things land

- Reports: `~/Documents/Wiki/wiki/personal/_dream/` (`memory-<date>.md` for harness memory, `<date>.md` for the vault).
- Operations: `~/.claude/cache/dream/ops-<date>.json`. Snapshots taken by apply: `~/.claude/cache/dream/snapshots/<time>/<slug>/MEMORY.md`; copy one back over the live index to undo.
- Proposals: the `/review-proposals` queue. One open memory-dream proposal at a time.
- Run log: `~/.claude/cache/watcher-log.jsonl`, names `dream-memory` and `dream-consolidate`.

## Report to the user

One line per script run: what it scanned, how many findings, how many operations, where the report is. Then what was applied and what was not. Name any script that skipped itself (Ollama down, gate not due, lock held) with the reason it printed.
