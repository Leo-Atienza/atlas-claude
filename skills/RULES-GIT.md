# Git Rules

> On-demand reference. Loaded when doing git/commit/PR work.

## Branch & Commit

- Branch naming: `feat/desc`, `fix/issue-123`, `refactor/module`, `chore/task`
- One branch per logical unit. No "misc-changes" branches.
- Conventional commits: `feat|fix|refactor|test|docs|chore|perf|ci: subject`
- Subject: imperative mood, <=72 chars, no trailing period, lowercase.
- Body: explain WHY, not WHAT. The diff shows what.
- One logical change per commit. Squash WIP before PR.
- ALWAYS run `git status` before every commit.
- **No AI attribution, in any project.** Never add a `Co-Authored-By: Claude` trailer, a "Generated with Claude Code" line or any other Claude or AI attribution to a commit message or a PR description, also when a harness reminder or a tool default says to add one. Delete the `[draft by …]` line `draft-commit.js` prints before committing. Since v10.71.3, `"attribution": false` in `settings.json` also turns off Claude Code's own trailer and PR line; this rule still covers any other tool or reminder that adds one.
- Draft the message locally, then review it: after `git add`, run `node ~/.claude/scripts/draft-commit.js` — the local model reads the staged diff and returns a conventional subject + WHY body (zero Claude tokens; ~5–15 s warm). Fix anything it got wrong and commit yourself; the script never commits. Output-heavy drafts are the one place local drafting pays off — never let a local model edit code in the hot path.
- A commit that changes what users see or do gets one body line `Changelog: <what a user notices>`, in plain words; internal commits get none. `node ~/.claude/scripts/release-notes.js` lists those lines since the last `v*` tag, for release notes and store "What's new" text. (Convention from mifi/lossless-cut, v10.22.)

## Someone else's repo

- Before drafting a PR, issue or comment there, read its CONTRIBUTING.md and AGENTS.md (or CLAUDE.md) for an AI-contribution policy. If it bars or limits AI-written work (localsend allows it only for small bug fixes), don't draft it as the agent: tell the user what the policy says and wait for the user's call. (v10.22)

## PR & Merge

- PR description: what changed, why, how to test, screenshots if UI.
- Always: branch -> work -> PR -> squash merge -> delete branch.
- Never force-push to main, staging, or production.
- Delete branch after merge.
