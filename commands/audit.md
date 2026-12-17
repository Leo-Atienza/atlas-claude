---
name: audit
description: "Read-only audit of a target (system, project, file, claim) — numbered findings, each with the proof command that establishes it. Never writes; ends waiting for 'implement <numbers>'."
allowed-tools:
  - Read
  - Grep
  - Glob
  - Bash
---

<objective>
Audit $ARGUMENTS (no argument = the current project, or the ATLAS system when CWD is `~/.claude`) and report findings WITHOUT changing anything. This is the mechanical form of CLAUDE.md's Review-vs-Implement rule, created 2026-08-19 after the /insights report counted 6 excessive-changes frictions — files created and validated during read-only asks, requiring restores.
</objective>

<process>

## Hard rules

1. **READ-ONLY.** No Write, no Edit, no file creation, no state-changing Bash (`git add/commit`, `mv`, installs, config writes). Bash is for evidence only: `git status`, `git log`, `ls`, `node --check`, validator runs.
2. **Every finding cites the exact command whose output proves it.** A claim without a runnable proof command is dropped, not hedged into the report.
3. **Completeness claims ("all X", "none remaining", "there are N") require exhaustive enumeration** — never a paginated or default-limited listing (KNOWLEDGE-237). Getting exactly the page size back is evidence of truncation.
4. **ATLAS self-audit** (target under `~/.claude/`): follow `skills/RULES-OPERATIONS.md` § Auditing the ATLAS system itself — `system-snapshot`/ground-truth cache + `system-doctor` FIRST; a green validator is not re-derived by hand.
5. **Negative findings carry their coverage:** "nothing found" states what was NOT swept before it counts as a result.
6. **When the target is a change** (a diff, branch or PR), prove ownership before reporting: `git diff`, `gh pr diff` or `git blame` must show the finding's lines were added or changed by it. Findings on untouched lines are `pre-existing`; list them after the new ones. Read the author's earlier replies first and don't re-raise an item they declined. (rustdesk review rules, v10.22)

## Output

One table, numbered, most severe first (`new` before `pre-existing`):

| # | Severity | Origin | Finding | Proof command |
|---|---|---|---|---|

Origin is `new` or `pre-existing` for a change target (rule 6), `—` for anything else.

At most 15 lines of prose around it. Close with exactly:

**Say `implement <numbers>` (or `implement all`) to proceed with fixes.**

Then STOP — no fixes, no file creation, no "while I'm here" cleanups, regardless of how obvious the fix looks.

</process>
