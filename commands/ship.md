---
description: "Commit, push and open a pull request for the current branch, using the handoff skill's staging and commit rules."
---

# /ship — Commit, push, and open PR

1. **Commit and push** exactly as `skills/handoff/SKILL.md` § Step 2 says: stage by name (never `git add -A`), draft the message with `node ~/.claude/scripts/draft-commit.js` and review it, plain `git push` (`-u origin HEAD` for a new branch), never `--force`. On the default branch, create a branch first.
2. **Open the pull request** with `gh pr create`: title = the commit subject, body = what changed, why, and how it was checked. No auto-merge unless the user asked.
3. **Close with the verdict lines** of `skills/ship-verify/SKILL.md` § Step 2 (`Verified:` / `Not verified:`), and the PR link.

Rules for commits and PRs: `skills/RULES-GIT.md`. To deploy and check production instead, use `/verified-deploy`.

---

**Plain English triggers**: "ship it", "push this", "create a PR",
"submit PR", "push and PR", "ship", "release this"
