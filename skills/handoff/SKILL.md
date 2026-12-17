---
name: handoff
description: "End-of-session handoff: detect and run the build and tests, commit (draft-commit.js message), push, print the handoff block (the SessionEnd hook saves the dated copy to ~/.claude/handoffs). Triggers: handoff, wrap up and push, done for the day."
metadata:
  sk_id: SK-110
  note: commands/handoff.md (an 8-line wrapper) was retired 2026-11-05; /handoff is this skill
---

# /handoff — End-of-session ritual with build verification

Execute every step automatically. Do not ask — just do it.

**Called from `/done`:** run Steps 1–4 and stop. `/done` does the learning capture (its Step 2) and prints the one closing summary (its Step 4), so Steps 5 and 6 here would repeat them.

---

## Step 1 — Pre-flight verification

1. Detect the project's build and test commands:
   - Check `package.json` for `build` and `test` scripts
   - If no `package.json`, check for `Makefile`, `pyproject.toml`, or other build systems
2. Run the build command (e.g., `npm run build`). If it fails, **stop and report the errors**. Do not proceed to commit.
3. Run the test command (e.g., `npm test`). If tests fail, **stop and report failures**. Do not proceed to commit.
4. Record the test count and pass rate for the commit message.
5. **Keep the exact invocations and what they printed** — verbatim commands, not paraphrases. These become the handoff block's `Verify` section in Step 3, so the next session can re-run precisely what was run here. Note anything the run could *not* cover (a platform you can't build on, a path with no test) — that becomes `Not Verified`.

If no build/test system exists, skip this step and note it in the summary — and say so explicitly in the `Verify` section (`no build step — static files`) rather than dropping the section.

## Step 2 — Commit and push

1. Run `git status` in the current directory
2. If there are uncommitted changes:
   - Stage by name, never `git add -A` / `git add .`: tracked files this session changed (`git add -u -- <paths>`), plus new files this session created. List any other untracked file in the handoff block instead of committing it (another session's work, scratch, secrets). Always exclude `.env`, credentials, secrets, `node_modules`.
   - Draft the conventional commit message locally: `node ~/.claude/scripts/draft-commit.js` (the local model reads the staged diff; zero Claude tokens). Review the draft — fix scope, wrong claims, missing WHY — then use it. If the script exits non-zero (Ollama down, breaker open), write the message yourself.
   - Include test count and pass rate in the commit body (e.g., `Tests: 57/57 passing`)
   - Push the current branch with plain `git push` (`git push -u origin HEAD` when it has no upstream yet); never `--force`. If the push is rejected (diverged remote), stop and report it rather than pulling or forcing.
3. If no changes, skip to Step 3

## Step 3 — Print handoff (copy-paste block)

Print the handoff directly in chat as a single fenced markdown code block so the user can copy it and paste it into the next session. **Do not write to disk** — the SessionEnd hook (`hooks/session-handoff.js`) saves the dated record to `~/.claude/handoffs/<slug>/<timestamp>.md` and quotes the session's `Verified:` / `Not verified:` lines into it. The block must be self-contained — the next session will see only what's inside the fence.

Print exactly this format (fill in the sections from this session's work):

```markdown
# Session Handoff — [Date]

## Project
[project name] | [branch] | [stack summary]

## Verify
> Run these before trusting anything below. A failure here means this handoff is stale — believe the failing command, not the prose.
- `[build command]` → [expected: exit 0, artifact at path]
- `[test command]` → [expected: N/N passing]
- `[url / artifact check]` → [expected: HTTP 200, or file exists with fresh mtime]

## Not Verified
- [anything asserted below that no check above proves — or `nothing`]

## Changes Made
- [bullet list of what was done, with file paths]

## Files Modified
[list of key files changed]

## Commits
- [commit hashes and messages from this session]

## Pending Items
- [anything left unfinished or flagged for next session]

## Key Decisions
- [a choice made this session that the next one must keep to, and why]

## Ruled Out
- [an approach tried or considered and rejected, and why — so the next session does not try it again]

## User Constraints (verbatim)
- "[the user's own words for each limit or preference set this session]"

## Open Questions
- [a question asked and not yet answered — unfinished, even if the work looks done]

## Context Sessions
- [only when parallel sessions worked in this repo: each one's title + session id, for the `session-digest` skill]

## Suggested Skills
- [skills the next session should load first, e.g. `impeccable`, `ship-verify`]

## Knowledge Extracted
- [any patterns, mistakes, or decisions worth remembering]

## Resume Prompt
> "Continue [project] work. [1-sentence context]. Start with [first task]."
```

Sizing: keep the block tight — aim for under ~80 lines. Prune sections that are empty (e.g. no commits this session → drop the Commits section entirely rather than leaving "- none"). The Resume Prompt is mandatory and should be the last section. Point to commits, files and specs by path or hash instead of restating them. **Redact before printing:** never put a key, token, password, connection string or personal data in the block; name the env var or file instead. (Ruled Out / User Constraints / Open Questions: checkpoint contract from DeepSeek-Bot's context plan, Apache-2.0; Suggested Skills + redaction from mattpocock/skills handoff, MIT — 2026-10-19.)

**Three sections are exempt from pruning: `Verify`, `Not Verified`, and `Resume Prompt`.**

- **`Verify`** carries the exact commands from Step 1 — the ones that were actually run, with what they printed as the expectation. Not a description of how to test; the literal invocations. A handoff without them hands the next session a set of claims and no way to re-check them, so the first sign that something rotted is a confusing failure ten steps later instead of a red line at minute one. This is what makes the block self-auditing: when the flow silently changes, the failing command names the stale line for you.
- **`Not Verified`** is the same contract as `/ship-verify` Step 2 — write `nothing` rather than deleting the heading, because a missing section and an examined-and-clean one look identical to the next session. Anything the build/test run couldn't cover belongs here: platforms not run, paths not exercised, claims taken from a tool's success message.
- If the project has no build or test command at all, say so explicitly (`no build step — static files`) instead of dropping `Verify`. "Nothing to run" is information; silence isn't.

## Step 4 — Wiki update (conditional)

If the project has a `wiki/` directory, append a session entry to `wiki/session-log.md` with date, summary of changes, and pending items.

## Step 5 — Memory update (conditional)

If anything genuinely novel was learned this session (new pattern, mistake to avoid, user preference), save it to memory. Otherwise skip.

## Step 6 — Summary

After printing the handoff block, print a short status line (outside the fence) so the user can verify at a glance:

```
Handoff ready — copy the block above.
Build: [pass/fail]
Tests: [count] passing, [count] failing
Committed: [hash] — [message]
Pushed to: [branch]
Pending: [count] items for next session
```

---

**Plain English triggers**: "handoff", "wrap up and push", "end of session",
"create handoff", "session done push it", "done for the day"
