---
name: done
description: "End the session: handoff (build, commit, push, handoff doc), quick reflect, conditional dream, summary and a continuation prompt. `/done compact` is the mid-session checkpoint before a context compaction."
argument-hint: "[compact]"
---

# /done — End session

Wrap up this session completely. Execute every step automatically.

## Compact mode — `/done compact` (ex `/compact`, v10.30.0)

A mid-session checkpoint, not an ending: run only this block, then stop. Claude Code's own `/compact` is a built-in, so the ATLAS verb is this one.
1. Todos → `~/.claude/cache/precompact-todos-{YYYY-MM-DD}.md` (In Progress / Pending / Completed; skip silently when there are none).
2. `.planning/STATE.md` present → note phase, status, velocity.
3. 5–10 line summary → `~/.claude/cache/compact-summary-{YYYY-MM-DD-HHmm}.md`: what was being worked on, key decisions, files modified, branch + git status, the immediate next action after compaction.
4. Report the two paths in one line and tell the user to run the built-in `/compact`. The PreCompact hooks (`precompact-reflect.sh` learning capture, `compact-checkpoint.js` verbatim checkpoint of the user's words) fire on their own — no manual learning capture here.

---

If plan mode is active when /done is invoked, call ExitPlanMode immediately — the ritual itself is the plan — then execute.

---

## Step 0 — Scope check (current session vs bulk close-out)

If the request targets multiple/stale/previous sessions ("close out all my sessions", "end the old sessions", "clean up my sessions"), this is a **bulk close-out**, not a current-session ritual: list sessions via `mcp__ccd_session_mgmt__list_sessions`, identify stale/unclosed ones, archive each via `mcp__ccd_session_mgmt__archive_session`, and report the tally. No per-session confirmation, no investigation beyond the listing. Then continue with Steps 1–6 for the *current* session only if it is also ending.

## Step 1 — Auto-handoff (commit, push, handoff doc)

Run `/handoff` automatically. This commits all pending changes, pushes, and prints the session handoff block. Do not ask — just execute it. Run its Steps 1–4 only: its memory update and its status summary are Steps 2 and 5 here (they used to be printed twice, v10.44).

## Step 1b — Verified / Not verified block (mandatory, in chat AND in the handoff block)

Close the session's claims the way `/ship-verify` closes a shipping claim (`skills/ship-verify/SKILL.md` § Step 2). Write these two lines to the user in chat and put the same two lines in the `Verify` / `Not Verified` sections of the handoff block Step 1 printed:

```
Verified:     <what this session actually exercised, with evidence — commands run and their results, tests at count N, a URL that answered 200, a file at a path with its mtime>
Not verified: <every claim the session's work makes that no check above proved — or the word nothing, written out>
```

Rules: `Not verified:` is never omitted (an absent line is indistinguishable from an unexamined one); negative conclusions ("unreachable", "not supported") belong in it unless the sweep that produced them is named under `Verified:`; a fix that was only run through its own unit test, never in the real app, goes under `Not verified:`. The SessionEnd handoff writer (`hooks/session-handoff.js`) scans the transcript for these two lines and stamps every dated handoff `verified_block: present | INCOMPLETE | MISSING` — a session that ends without them is flagged in `~/.claude/handoffs/<slug>/<timestamp>.md` (v10.31, audit F28: 0 of 192 handoffs carried a `Not verified` line).

## Step 2 — Quick Reflect (automatic, never skip)

Capture what matters from this session. This is a simplified version — focus on mistakes and key learnings only.

### a. Check for mistakes (G-ERR)
Review the session for any mistakes made, wrong assumptions, bugs hit, or near-misses.
For each mistake found:
1. Write the body (what went wrong + root cause + correct approach — no H2, no metadata line) to a scratch file with the Write tool, then append through the writer, which allocates the global next `KNOWLEDGE-NNN` id, emits the `**Date** | **Type** | **Tags**` line and re-validates the vault: `node ~/.claude/scripts/knowledge-append.js --type error --title "<title>" --tags "#a #b" --related "KNOWLEDGE-NNN" --body-file <path>` (protocol: `~/.claude/scripts/progressive-learning/KNOWLEDGE-WRITE.md`). Never hand-append with a heredoc — that is how KNOWLEDGE-270/271 landed without the metadata line and turned another session's doctor red ([10.15.3]).
2. Exit 2 with "already has this title" means an entry covers it — update that entry in place instead of adding one.
3. If the mistake has a recognisable error string or command, end the body with a `**Trigger**:` line (KNOWLEDGE-WRITE.md §3b): the hooks then serve the fix when that error or command comes up again, and count each repeat. For an existing entry: `node ~/.claude/scripts/lessons.js add KNOWLEDGE-NNN '<trigger>'`.

### b. Check for significant patterns or solutions
If a genuinely reusable pattern (G-PAT) or solution (G-SOL) was discovered:
1. Same writer with `--type pattern` or `--type solution` — it picks `patterns.md` / `solutions.md` itself
Only capture what would genuinely help future sessions. Skip if nothing notable.

### c. Update project state
If `.planning/STATE.md` exists → update progress.

## Step 3 — Conditional Dream (automatic, skip if recent)

Run `node ~/.claude/scripts/dream-memory.js --gate` and relay its one line of output.
- The script owns the gate (24 h since the last dream AND 5 sessions since), the run-lock and the `~/.claude/cache/dream-last-run` stamp. Do not check or write the stamp yourself.
- "not due" → say so and move on.
- When it runs it scans the harness memory dirs (`~/.claude/projects/*/memory/`), changes nothing, and files a report plus one proposal. Do not apply anything here: `node ~/.claude/scripts/dream-apply.js <date>` is a `/review-proposals` step.

> The `dream` skill (`skills/dream/SKILL.md`) is the one door to every dream script: which to run, how to apply, how to fix what the scripts only report. The vault side is `scripts/dream-consolidate.js` (weekly-maintenance). The v8-era skill in `skills/_archived/dream/` is history, not the live one.

## Step 4 — End-of-session hooks (automatic, the last tool call)

Run `node ~/.claude/scripts/session-end.js --from-done` with a 180000 ms Bash timeout and relay its one line of output in the summary. It runs the three SessionEnd writers now (dated handoff, vault session-log entry, vault transcript) for this session, found through `CLAUDE_CODE_SESSION_ID`. Run it after Steps 1–3 so the handoff block and the `Verified:` / `Not verified:` lines are already in the transcript it reads.

`/done` is the end of the session; archiving is not part of it and the user is never told to archive (v10.64: the user may want to go back into it). SessionEnd still fires when the app closes or archives the session, and the same script skips that run unless the user typed a prompt after this one. If the user comes back to the session and works on, the next `/done` or the eventual close writes a second dated handoff and refreshes the transcript. Exit 1 ("CLAUDE_CODE_SESSION_ID is not set") → say so in the summary; the writers then run at close, as before v10.64.

## Step 5 — Session summary (the one closing summary)

After the handoff block, outside its fence.

```
Session complete — copy the handoff block above to continue.

Done: [what was accomplished]
Left for next time: [what's pending, if anything]
Learnings captured: [IDs if any, or "none"]
Build / tests: [pass/fail, N passing] · Committed: [hash or "nothing to commit"] · Pushed: [branch or "no"]
End-of-session hooks: [the session-end.js line]
```

## Step 6 — One continuation block (print it, don't ask)

The handoff block from Step 1 is the continuation prompt: its `Resume Prompt` section is what the user pastes into
the next session. Do not print a second block (until v10.44 a `HANDOUT` block repeated the same project, done,
next-up, files and resume lines). The block always goes out in chat without asking. "No hand-offs" from the user means no hand-off FILES
or message drafts; the chat block still goes out. When the session ran in a repo with parallel sessions, the
block's `Context Sessions` section lists them (title + session id) so the next session can digest them with the
`session-digest` skill.

---

**Plain English triggers**: "done", "wrap up", "that's it for today",
"end session", "I'm done", "goodbye", "closing out", "that's all"
