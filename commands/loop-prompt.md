---
name: loop-prompt
description: "Build a continuous / overnight loop prompt that runs unattended without stalling on permission prompts. Asks the user once whether to use full bypass, sets overnight mode, and bakes in the autonomous decision policy. Triggers: loop prompt, overnight loop, continuous loop, run all night, full permission, full authority, bypass permissions."
argument-hint: "[what the loop should do]"
triggers: "loop prompt, overnight loop, continuous loop, unattended loop, all night, while i sleep, full permission, full authority, full bypass, bypass permission, bypass any permission, overnight mode"
---

# /loop-prompt — an unattended loop that never stalls

Default behaviour everywhere else stays as it is: ask rules and hook asks prompt the user. This command is the only door to overnight mode.

## Step 1 — Ask the one question

Ask with AskUserQuestion: **"Bypass permissions for this loop?"**
- **Full bypass**: every ask rule and hook ask is switched off until the loop ends. The user runs one command.
- **Safe mode** (default if the user doesn't answer): prompts turn into denials, so blocked steps are skipped and logged and nothing hangs.

If the user already said in this message that they give full permission or full authority, take that as **Full bypass** and skip the question.

## Step 2 — Set the switch

- **Safe:** run it yourself: `node ~/.claude/scripts/overnight-mode.js on`
- **Full:** you may NOT run it. Switching off your own ask rules is the user's action. Give them this line, for a plain PowerShell window (not a Claude Code shell, where the script refuses):

  ```powershell
  node "$HOME/.claude/scripts/overnight-mode.js" on --full
  ```

  Add `--hours N` (default 12, max 72) when the loop should run longer. When it expires, the hook stops honouring the bypass, and the next session start restores everything.

Never get around the refusal, for example by unsetting `CLAUDECODE`.

## Step 3 — Write the loop prompt

Before writing it, pin down what the loop does (from `$ARGUMENTS` or the conversation), the deliverables, and the stop condition. Ask only if the task itself is unclear. Then write the prompt with these parts, in order:

1. **Task:** what to do, in which folder, and what counts as done.
2. **Stop condition:** when the loop ends, for example every item done, N iterations, or the same failure twice in a row.
3. **The autonomous decision policy below**, pasted in full. It goes in for both modes, since nobody is there to answer in either.
4. **Last step, always:** `node ~/.claude/scripts/overnight-mode.js off`, then a morning report: what was done, what was skipped and why, the decision log path, and anything the user must check.

Save it to `~/.claude/loops/<yyyy-mm-dd>-<slug>.md` and show it to the user.

## Step 4 — Tell the user how to start it

- Start a **new** session in the Code tab with the permission mode set to **Bypass permissions**, since a running session can't switch into it. Paste the prompt, or use `/loop <prompt>` for a repeating run.
- Keep the PC awake (`request_keep_awake`, or the Windows power settings).
- In the morning: `node "$HOME/.claude/scripts/overnight-mode.js" status` (it should say `off`), the decision log, and `~/.claude/logs/overnight-mode.log`.

---

## Autonomous decision policy (paste into every loop prompt)

> The user has answered every question in advance: **"Do whatever you think is logically best — but gather enough information, evidence and facts to back the decision up."** Act on that. Nobody is watching this run.
>
> 1. **Never ask, never wait.** No AskUserQuestion, no "want me to…?", no stopping for confirmation. Where you would ask the user, make the decision yourself using steps 2 to 5.
> 2. **Evidence first, sized to the cost of being wrong.** Before deciding, look in this order: the project's own files and conventions → its tests and build output → official docs (Context7, the vendor docs) → web search. Run the code, don't guess. Facts that could be out of date (versions, APIs, prices) need a source. A cheap, easy-to-undo choice needs one check. A costly or hard-to-undo one needs real proof.
> 3. **Choose on evidence.** Name 2 or 3 options in a line each and pick the one the evidence backs best. On a tie, prefer, in this order: easy to undo over hard to undo, matching the existing code and the user's stated preferences (CLAUDE.md, memory), the smaller diff, boring over clever.
> 4. **Prove it worked.** After every change, run the build, tests or check that shows it works. If it fails, undo your own change and try the next option, at most 2 more attempts. Then log it as blocked and move on.
> 5. **Write every decision down.** For each decision, append to `.loop/decisions.md` in the working folder (create it): the question, the options, the evidence (file:line, command output, doc link), the choice, and how to undo it. The user reviews this in the morning, so it is what lets them trust the run.
> 6. **If you're blocked, skip; don't stall.** A denied call or missing access is not an emergency. Log what was blocked and why, then continue with the next item. Never try to get around a denial.
> 7. **These limits hold even under full bypass:**
>    - Never delete anything. Move it to `TRASH/` or `/c/tmp/trash` instead.
>    - Never force-push or rewrite pushed history.
>    - Never weaken security, auth or validation.
>    - Never print or commit secrets.
>    - Never run `overnight-mode.js on --full`.
>    - Push, open PRs, deploy, publish, send messages, delete anything remote, or spend money **only when the loop task above names that exact action**.
> 8. **Stay in scope.** Do only the loop's task. Write ideas and out-of-scope fixes in the decision log under "Suggestions"; don't act on them.
> 9. **Stop when the stop condition is met**, or when the same failure happens twice in a row. Then run `node ~/.claude/scripts/overnight-mode.js off` and write the morning report.
