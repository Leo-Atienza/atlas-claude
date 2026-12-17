---
name: weekly-validator-sweep
description: Run /system-doctor every Sunday 03:30 — refresh ground-truth snapshot, run the validator self-test, run the sync-counts write-back (A4 proposal on anchor miss), append run to logs/validator-sweep.jsonl, emit DRIFT advisory on regression.
---

> **Schedule reality (audit F37, 2026-11-06):** the cron is the intended time, not a guarantee. The desktop app's scheduler fires only while the app is open, so a missed slot runs as a catch-up at the next launch — one morning all seven weekly/monthly tasks ran back to back, sharing the GPU with the pre-digest worker. Write the report assuming it is read days later, and never assume the stated hour or that the other tasks have already run. The Outcome step leaves a dated one-line pointer (status, verdict, report path) in `wiki/personal/suggestions.md`, the one file session-start surfaces, so the report is found.

# Weekly Validator Sweep

Sunday 03:30 — first of the Sunday maintenance train (before `weekly-mcp-health` + `weekly-graph-sync` at 04:00, `atlas-kg-sync` at 05:00, `weekly-wiki-lint` at 08:00; `weekly-maintenance` runs Monday 09:00; `memory-dream-weekly` was retired in v8.0.0). Runs `scripts/system-doctor.js --json`, appends a one-line summary to `logs/validator-sweep.jsonl`, and emits a DRIFT advisory if the result regressed since last sweep.

## Steps

Unattended run: nobody can answer a permission prompt, and one that appears hangs the run for good (since 2026-11-06 the hook router no longer auto-approves Bash). Run each command as its own Bash call, exactly as written: no pipes, `>`/`>>` redirects, `tee` or `;`/`&&` chains; read every result from the command's output, never from a file you wrote. No Write/Edit tool calls: `~/.claude` is a protected path that no allow rule pre-approves, so step 7 appends through node.

0. **Pre-flight:** run `node ~/.claude/scripts/task-preflight.js weekly-validator-sweep` and honor its guard block — never retry-loop a down dependency.
1. **Refresh the ground-truth snapshot first** so SessionStart advisories pick up this week's state:
   `node ~/.claude/scripts/system-snapshot.js`
2. **Run the validator self-test** — validates the validators themselves (extraction-logic unit tests + a crash/shape smoke test of every validator in the manifest):
   `node ~/.claude/scripts/test-validators.js`
   If it exits non-zero a validator's own logic has regressed; treat this as HIGHER priority than live drift, because a broken validator makes the green board untrustworthy. Report the failing case(s).
3. **Run the count write-back (v10 U4-1 — no longer a dry run)** — sync the snapshot-backed counts into SYSTEM_VERSION/README/ARCHITECTURE/REFERENCE:
   `node ~/.claude/scripts/sync-counts.js`
   - Exit 0: counts can now never drift longer than a week, mechanically. Include the "N field(s) updated" line in the report.
   - Non-zero exit (ANCHOR MISS = a doc's format drifted so a count can no longer be written): do NOT hand-edit the doc. File an A4 proposal with the miss detail instead:
     `node ~/.claude/scripts/proposals.js add config-hygiene "sync-counts anchor miss: <file>/<anchor>" "<paste the miss output; fix = restore the anchored format or update the anchor regex in sync-counts.js + validate-skill-counts.js together>" --evidence "weekly-validator-sweep $(date +%F)"`
   Capture the exit code + output for step 8.
4. Run `node ~/.claude/scripts/system-doctor.js --json` and read the result from its output.
5. Read previous sweep result from the last line of `logs/validator-sweep.jsonl` (if exists).
6. Compute regression: any validator that was `ok` last week but `!ok` this week.
7. Append the new result to `logs/validator-sweep.jsonl` with a timestamp: one JSON line shaped like the previous one, containing no `'`, passed to
   `node -e "require('fs').appendFileSync(require('os').homedir() + '/.claude/logs/validator-sweep.jsonl', process.argv[1] + String.fromCharCode(10))" '<the JSON line>'`
8. If `failures > 0` OR regression list is non-empty OR the self-test failed OR sync-counts exited non-zero (anchor miss — proposal filed):
   - File the failing or regressed validators (and any failed self-test case) as one A4 proposal, the channel step 3 uses — drift-proposer has no CLI mode, it only runs its session-start scan (audit 2026-11-06). The sync-counts anchor miss already has its proposal from step 3; don't file it twice:
     `node ~/.claude/scripts/proposals.js add config-hygiene "validator-sweep: <failing or regressed validator ids>" "<doctor detail per validator; failing self-test cases>" --evidence "weekly-validator-sweep <YYYY-MM-DD>"`
   - Print the advisory to stdout for the user to see, with the `added <slug>` or `not added: <reason>` line it prints.
9. Otherwise, log a green check and exit silently.

The snapshot refresh in step 1 keeps `cache/system-ground-truth.json` fresh enough that the SessionStart `system-doctor-advisory.js` hook never trips a "snapshot is Nd old" stale-warning.

## Why this exists

The system has a full validator roster behind the `/system-doctor` aggregator (count lives in the doctor's own manifest — never hardcode it here). Without a recurring run, drift can accumulate silently. This task makes drift visible weekly, and since v10 also *repairs* count drift mechanically via the sync-counts write-back.

## Manual run

```
node ~/.claude/scripts/system-doctor.js
```

## Logs

- `logs/validator-sweep.jsonl` — one line per sweep, append-only.

## Outcome — the last step of every run

Always finish with this, also after a skip or a failure ("stop" above means: record the outcome, then stop). Run `node ~/.claude/scripts/task-outcome.js weekly-validator-sweep OK "<one-line verdict: the numbers from the summary>" --report ~/.claude/logs/validator-sweep.jsonl` when every step finished (the verdict and report path become the pointer line in `wiki/personal/suggestions.md`; the report path is the file this task writes — fill in the date), `node ~/.claude/scripts/task-outcome.js weekly-validator-sweep SKIPPED "<why>" --report ~/.claude/logs/validator-sweep.jsonl` when a guard or a down dependency stopped the run on purpose, or `node ~/.claude/scripts/task-outcome.js weekly-validator-sweep FAILED "<why>" --report ~/.claude/logs/validator-sweep.jsonl` when a step errored. End the final message with the line it prints (`TASK_OK`, `TASK_SKIPPED: <why>` or `TASK_FAILED: <why>`), once, and never as an example.
