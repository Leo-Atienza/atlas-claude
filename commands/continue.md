---
name: continue
description: "Pick up interrupted work: find this project's handoff or .planning/STATE.md, restore context, show Done/Next/Blocked, then start the next action. Triggers: continue, resume, where were we."
argument-hint: "[handoff-file-path]"
---

# /continue — pick up exactly where the last session left off

Execute autonomously. Do not ask what to do unless the state found is ambiguous.

> `/resume` was folded into this command (v10.30.0): Claude Code's built-in `/resume` is the session picker, so the ATLAS verb for "restore my work" is `/continue`.

## Step 1 — Find the state

Check in this order and stop at the first hit:
1. `$ARGUMENTS`, when given — a handoff file path.
2. `~/.claude/handoffs/<cwd-slug>.md` — the per-project handoff `session-stop.sh` writes on every Stop; `<cwd-slug>` is the working directory with `/`, `\` and `:` replaced by `_` (dated snapshots under `~/.claude/handoffs/<slug>/`, archive in `wiki/session-log/handoffs/`).
3. `.planning/STATE.md` in the working directory or any parent (legacy GSD).
4. Legacy only: the newest `~/.claude/sessions/handoff-*.md` — pre-v8, usually stale.
5. Nothing found → ask one question: "What project or directory should I resume from?"

A legacy `.flow/state.yaml` means the archived flow system; read it as plain YAML for context (the manifest offers the restore, never do it unasked).

## Step 2 — Restore context

From the handoff or state file:
- `cd` to its `cwd`; check the git `branch` matches.
- Read referenced plan files (`plan_state`, `.planning/`, `plans/`, ROADMAP.md / PLAN.md).
- Restore the todo list from `todo_state`.
- Note what is complete, in progress, blocked, and the `immediate_next_action`.

Verify before acting: `git status` for uncommitted changes, the listed modified files still exist, test status if the handoff noted one. If `chain_depth_exceeded: true`, warn that five auto-continuations were reached.

## Step 3 — Present status

```
Done:    [what is already complete]
Next:    [the specific next task]
Blocked: [anything that needs the user's decision, or "nothing"]
```

## Step 4 — Execute the next action

Begin `immediate_next_action` without waiting — never start over:
- plans exist but are not executed → run the next phase;
- a phase needs planning → plan it (EnterPlanMode for large scopes), then execute;
- executed but unverified → run the verification (tests, `/ship-verify`);
- everything complete → offer `/done`;
- pending todos → offer one.

Quality gates apply automatically (tests, security scan). The consumed handoff stays on disk — it is history, never delete it.

---

**Plain English triggers**: "continue", "resume", "pick up where we left off", "what were we doing", "let's continue", "back to work"
