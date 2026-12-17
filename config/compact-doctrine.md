<!--
Compaction doctrine: instructions for the summary Claude Code writes when it compacts a session.
scripts/progressive-learning/precompact-reflect.sh prints ONE section below as PreCompact stdout
(summary instructions; 10,000-char cap shared with the working-set digest, so keep each section short):
  FIRST: no compaction yet in this session (summarizing raw conversation)
  LATER: a compaction already happened (summarizing a summary: distill, don't re-expand)
Ideas from billion-context's compression rules (github.com/ranxianglei/billion-context,
kernel/src/compression-rules.ts), rewritten in our words; no text copied. 2026-11-10.
-->
## FIRST
The summary replaces the conversation; write it so the work can continue without the original.
- Goal: the user's overall goal as it stands now, and how it changed ("first: fix X → then: refactor Y, because Z").
- Open objectives: one line per thing the user asked for that is not done or dropped yet. Never omit this line; write "Open objectives: none" if there are none.
- Task state is history: put a line that starts with "TASK AS OF THIS SUMMARY:" in the current-work section, not an order to redo it.
- Copy exactly, never paraphrase: file paths with line numbers and the directory on every mention; function/type signatures and the code line that IS the finding; error messages; versions, config keys, thresholds and other exact values; commands that worked.
- Decisions with their reason ("chose X over Y because Z"); constraints found ("no new dependencies").
- Refs like (m120) or m120-m140 are transcript line numbers. Copy one only where it already appears in the conversation; never number messages yourself (no m1, m2, m3 of your own).
- The user's words: quote them with a ref only when that ref appears next to the message in the conversation; otherwise quote or paraphrase without a ref.
- Drop: build/test/log output once the result line is kept; repeat reads of the same file; the journey to a conclusion. Keep each dead end as one line: "tried X, failed because Y".
- If space is tight, keep in this order: goal and open objectives > decisions with reasons > exact paths/values/errors > results > lessons.

## LATER
This session was compacted before, so you are summarizing a summary. Distill; do not re-expand or invent detail.
- Carry forward verbatim: the goal line, every "Open objectives:" entry not yet done, and every ref like (m120) already in the old summary (never invent new ones).
- Keep results, not process: "v2 shipped, tests 20/20", not the steps that led there.
- Keep decisions with architectural impact and their reason, constraints, and exact paths/values that later work still needs.
- Drop finished work's details (one line per finished item), lessons unlikely to recur, and anything marked superseded.
- Merge facts about the same topic from different parts of the old summary into one line.
- Task state is history: a line that starts with "TASK AS OF THIS SUMMARY:".
- Anything you drop is still in the session transcript; a one-line pointer with its ref is enough.
