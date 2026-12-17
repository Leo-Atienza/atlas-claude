# Code Mode hand-off (Desktop sessions)

Claude Code's Code Mode (experimental, v2.1.323+) has Claude write JavaScript that makes many tool calls in one go. It runs only in an interactive terminal `claude`, never in a Claude desktop-app session. Every desktop session, in any folder, uses it automatically by handing work to a Code Mode terminal session in the background. Docs: https://code.claude.com/docs/en/code-mode.

## Who this applies to

- **Applies:** a session that has the `mcp__terminal__run_in_terminal` tool (the desktop app's Terminal panel).
- **Never applies:** a Code Mode worker (its prompt says "You are a Code Mode worker", and `ATLAS_CODE_MODE_WORKER=1`), subagents, `claude -p` runs, scheduled tasks, and terminal sessions. These do the work themselves and never hand off.

## What to hand off

- **Hand off:** work that takes several related tool calls, such as edits that repeat across files, searches whose results need filtering, batches of commands, audits and sweeps.
- **Keep here:**
  - conversation, questions answered from what is already known, and one-off reads or edits;
  - anything that needs Claude in Chrome, computer use, the built-in browser, artifacts, sessions or other desktop-only tools;
  - anything that needs the user mid-task (approvals of purchases, sends, deletions);
  - work whose context cannot fit in a brief.

## Steps

1. **Brief.** Write a self-contained brief to `C:/tmp/claude-scratchpad/code-mode/task-<YYYYMMDD-HHMMSS>.md` (stamp from `date`) with the Write tool. The worker sees none of this chat, so include the goal, the files and folders, the constraints (read-only or not, what not to touch), and what done looks like.
2. **Start.** Call `mcp__terminal__run_in_terminal` with no `cwd` (the tool accepts only the session's main folder there), a `title` like `code mode: <short task>`, and this exact line. The second path is the folder the work happens in, as a full absolute path. If a path contains `'`, write it as `''` inside the quotes:
   (write your real home folder in full: the approval hook matches the exact path)

   `& 'C:\Users\<you>\.claude\scripts\code-mode-run.ps1' 'C:\tmp\claude-scratchpad\code-mode\task-<stamp>.md' '<work folder>'`
3. **Check the banner.** Call `read_terminal` with `wait_for_output_ms: 15000`.
   - **`Code Mode (experimental) is on`:** go on to step 4.
   - **A Code Mode confirmation screen:** ask the user to pick "Yes, turn on Code Mode" in that tab.
   - **"Accessing workspace … Is this a project you … trust?":** the terminal CLI hasn't been opened in this folder before. Trusting it is the user's call: ask them to pick "Yes, I trust this folder" in that tab. This happens once per folder.
   - **`isn't available`, `Not logged in`, or a `/login` message:** close the tab, do the work in this session, and tell the user the reason in one line. Sign-in is the user's step (`claude auth login` in PowerShell).
4. **Wait.** Run a background Bash wait, with `run_in_background: true`:
   `for i in $(seq 1 120); do [ -f "<result path>" ] && exit 0; sleep 5; done; exit 1`
   That waits 10 minutes per round. The worker session itself has no time limit; Code Mode's 10-minute limit applies to each piece of code it runs. Do not poll.
5. **Collect.**
   - **Exit 0:** read `<task>.result.md`.
   - **Exit 1:** `read_terminal` the tab.
     - **Still working** (a spinner, or `esc to interrupt`): start the wait again. Never close a working tab.
     - **Waiting on a prompt:** show the user what is on screen. A hidden permission prompt is the usual cause.
     - **Idle with no result file:** show the user the screen and ask whether to stop the worker. If they say yes, list the files it touched.
6. **Close.** Once the result file exists, or the user has chosen to stop the worker, close the tab with `stop_terminal_tab` (`close: true`). Interactive `claude` never exits by itself. The app refuses to close a tab the user has typed in (for example, after they answered the trust prompt). In that case, ask them to close it.
7. **Verify.** The worker's report is a claim. Re-read the files it changed and run the checks before telling the user it is done.

## Costs and limits

- Two models run per hand-off: this session and the worker.
- `hooks/code-mode-autoapprove.js` (PreToolUse on `mcp__terminal__run_in_terminal`) approves only the exact hand-off line above, so hand-offs show no approval card. Any other terminal command still asks. Keep the line exactly as written, or the card comes back. It also requires the work folder to be an absolute drive path that uses only letters, digits, spaces and `_ . , ( ) \ -`. A folder with any other character, such as a quote, `&` or non-ASCII, still runs after the user approves the card. There is no blanket allow rule for `run_in_terminal`.
- Code Mode sessions have no Claude in Chrome, computer use or Remote Control. They resume only with Code Mode on.
