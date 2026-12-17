---
name: reflect
description: "Deep learning capture: mine the whole session for patterns, solutions, errors and preferences and write them to the vault engineering/personal files with IDs. /done runs the quick version; run this for a long or lesson-heavy session."
allowed-tools:
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - Bash
  - MultiEdit
---

<objective>
Extract ALL learnings from this session and write them into the Progressive Learning System.

Every session must leave the system smarter — no exceptions, no matter how small the session.
This is the evolution mechanism. You are always growing.
</objective>

<constants>
KNOWLEDGE_DIR   = ~/Documents/Wiki/wiki/engineering/_index.md
KNOWLEDGE_PAGES:
  patterns    = ~/Documents/Wiki/wiki/engineering/patterns.md     (G-PAT)
  solutions   = ~/Documents/Wiki/wiki/engineering/solutions.md    (G-SOL)
  errors      = ~/Documents/Wiki/wiki/engineering/errors.md       (G-ERR)
  preferences = ~/Documents/Wiki/wiki/engineering/preferences.md  (G-PREF)
  failures    = ~/Documents/Wiki/wiki/engineering/failures.md     (G-FAIL)
GLOBAL_PERSONAL = ~/Documents/Wiki/wiki/personal/

LOCAL_MEMORY = <cwd>/.claude/memory  (per-project Progressive Learning; only if not already in ~/.claude)
</constants>

<process>

## Phase 1 — Session Analysis

Review EVERYTHING that happened this session. Extract learnings in these categories:

| Category | Code | Capture |
|----------|------|---------|
| Pattern | PAT | Reusable code/architecture/workflow approaches that worked well |
| Solution | SOL | Specific solutions worth reusing — include code snippets with fences |
| Mistake | ERR | Wrong assumptions, bugs introduced, near-misses — what went wrong AND the fix |
| Preference | PREF | User preferences discovered or confirmed through behavior/statements |
| Failed Approach | FAIL | Things tried that didn't work — include WHY it failed so it's never retried |

**Scope classification:**
- **GLOBAL (G-)**: Applicable across any project
- **LOCAL (L-)**: Specific to this project only

**Sensitive data filter — ALWAYS apply:**
- Generalize: client names → "client", API keys → "[redacted]", specific URLs → "internal API"

**Even for trivial sessions**, capture at minimum a session log entry.

## Phase 1.5 — Session Profile (Usage Intelligence)

Capture a usage profile for this session to build a heat map over time:

```
### Usage Profile
- **Commands invoked**: {list of slash commands used, e.g., /gsd:quick, /reflect}
- **Skills loaded**: {list of SKILL.md files read, e.g., impeccable, typescript-guru}
- **MCP tools used**: {list of MCP servers called, e.g., Context7, GitHub, Preview, Memory Graph}
- **Plugins active**: {plugins that contributed, e.g., commit-commands, code-review}
- **Agents spawned**: {count and types, e.g., 3x Explore, 1x Plan}
- **Primary domain**: {e.g., frontend, backend, devops, config, debugging}
- **Complexity**: {trivial | low | medium | high}
- **Delegation self-check** (v9 B8): {which sub-tasks this session SHOULD have gone to `local_llm_agent` but didn't? — file/grep summaries, classification, extraction, boilerplate, bounded single-doc Q&A. If any, note them so the delegation reflex sharpens; the `/observe` §7 Delegation panel shows the running rate.}
```

This profile goes into the report (Phase 7). After 10+ sessions, patterns emerge showing which tools provide real value.

## Phase 2 — Read Existing Knowledge

Read the Knowledge Directory to understand what's already captured:

```
Read: {KNOWLEDGE_DIR}
```

If working in a project directory (not ~/.claude), also check:
```
Glob: <cwd>/.claude/memory/INDEX.md
```

## Phase 3 — Duplicate & Conflict Detection

For EACH new learning, scan existing entries in the relevant vault engineering file (`~/Documents/Wiki/wiki/engineering/<type>.md`):

1. **Scan by name and tags** — look for entries about the same topic via `grep "^## KNOWLEDGE-" ~/Documents/Wiki/wiki/engineering/<type>.md`
2. **If duplicate found**: Update the EXISTING H2 entry inline instead of creating a new one. Bump the `**Date**` line.
3. **If contradiction found**: Update the existing entry with the corrected information. Add a note: `**Updated {date}**: {what changed and why}`. Flag the update in the session report.
4. **If no conflict** — proceed to write

## Phase 3.5 — Knowledge Evolution

Before writing new entries, apply evolution mechanics to EXISTING knowledge:

### a) Pattern Confirmation

Check if any existing entries were **reused or confirmed** this session:
- If an existing pattern/solution was applied and worked → note confirmation in the Knowledge Page entry
- After 3+ confirmations across sessions, add `**Maturity**: proven` to the entry — only when the entry also names a check that passed and an approach that was ruled out (v10.22, the same gate as self-evolve step 0); otherwise leave it unproven and add the missing piece first
- Proven patterns get priority in future routing decisions

### b) Solution Refinement

If a previously captured solution (G-SOL-xxx) was reused and IMPROVED this session:
- Update the entry in its Knowledge Page with the improved version
- Add: `**Updated {date}**: {what changed}`

### c) Anti-Pattern Detection (Saves)

If a previously captured mistake (G-ERR-xxx) was **almost repeated** but caught by the knowledge system:
- Note it in the session report — this validates the system is working

### d) Cross-Project Knowledge Transfer

If a LOCAL pattern (L-PAT-xxx) from a previous project proved useful in a different project:
- Promote it to GLOBAL (G-) scope
- Add entry to the relevant `~/Documents/Wiki/wiki/engineering/<type>.md`
- Add `**Promoted from**: {original_L_ID} in {project}` to the entry

## Phase 4 — Generate IDs and Write Topic Files

For each NEW learning (not a duplicate, not a conflict):

### a. Get Next ID

The writer allocates it — the global numeric max across all 5 vault files, incremented by 1 (`~/.claude/scripts/progressive-learning/KNOWLEDGE-WRITE.md` §1). Manual fallback only when node is unavailable: `grep -h "^## KNOWLEDGE-" ~/Documents/Wiki/wiki/engineering/*.md | sed -E 's/^## (KNOWLEDGE-[0-9]+).*/\1/' | sort -V | tail -1`.

### b. Append to vault engineering file

Write the body to a scratch file (Write tool) and append through the writer — it emits the H2, the metadata line and the `---` separator from the format below, then re-validates the vault: `node ~/.claude/scripts/knowledge-append.js --type <pattern|solution|error|preference|failure> --title "<name>" --tags "#a #b" --related "KNOWLEDGE-NNN" --body-file <path>`. Never hand-append with a heredoc (KNOWLEDGE-270/271 landed without the metadata line that way, [10.15.3]). Local `INDEX.md` L- entries stay hand-written. An error, failure or solution with a recognisable error string or command also gets a `**Trigger**:` line in its body (KNOWLEDGE-WRITE.md §3b), so the hooks serve it at the point of use and count each repeat. The writer picks the file:

- G-PAT → ~/Documents/Wiki/wiki/engineering/patterns.md
- G-SOL → ~/Documents/Wiki/wiki/engineering/solutions.md
- G-ERR → ~/Documents/Wiki/wiki/engineering/errors.md
- G-PREF → ~/Documents/Wiki/wiki/engineering/preferences.md
- G-FAIL → ~/Documents/Wiki/wiki/engineering/failures.md

Entry format (canonical: `KNOWLEDGE-WRITE.md` §3 — header is `## KNOWLEDGE-NNN:`, category in the **Type** field):

```markdown
## {ID}: {Name}
**Date**: {YYYY-MM-DD} | **Type**: {pattern|solution|error|preference|failure} | **Tags**: #{tag1} #{tag2} #{tag3}

{Full explanation with context.
For Solutions: include complete code snippets with fences and language tags.
For Mistakes: explain what went wrong AND the correct approach.
For Failed Approaches: explain WHY it failed, what was tried, what the alternative was.
For Patterns: describe the pattern, when it applies, example usage.
For Preferences: describe the preference, how it was confirmed, how to apply it.}

**Related**: {entry IDs, or "None"}

---
```

### c. Update engineering/_index.md (auto-maintained — usually no manual edit needed)

The `~/Documents/Wiki/wiki/engineering/_index.md` is a folder-summary index regenerated by `scripts/wiki-hot-refresh.js` (session-start §6a) / the `wiki-manage` skill. Add manual notes only if you're publishing a notable cross-file synthesis. The new H2 entries inside each `<type>.md` are surfaced automatically. (`regen-index.py` was retired to `_archived/` in v8.0.0.)

## Phase 5 — Session Summary (internal)

No session files are written — knowledge lives in the vault engineering files at `~/Documents/Wiki/wiki/engineering/<type>.md`. This phase prepares the report shown in Phase 7.

Gather:
- **Summary**: 2-3 sentence session summary
- **Main task**: what was the primary goal
- **Usage Profile**: commands invoked, skills loaded, MCP tools used, agents spawned, primary domain, complexity level
- **Learnings Captured**: list of IDs added/updated this session
- **Evolution Activity**: confirmations, refinements, promotions

## Phase 6 — Local Project Memory

If the current working directory is NOT `~/.claude` and is a real project:

1. **Check for local memory**: `Glob: <cwd>/.claude/memory/INDEX.md`
2. **If it doesn't exist** — create the full structure
3. **Write LOCAL learnings** (L- prefix) to the project's own memory
4. **Write GLOBAL learnings** (G- prefix) to the global memory
5. **Cross-reference**: In local INDEX.md, note any related global entries

## Phase 7 — Report to User

Show a concise summary:

```
Session Reflected

Knowledge captured:
- KNOWLEDGE-012: React useCallback dependency trap (#react #hooks)
- KNOWLEDGE-053: Never await inside useEffect directly (#react #async)

Evolution:
- Confirmed: KNOWLEDGE-003 (3x → proven)
- Save: Avoided KNOWLEDGE-051

Usage: 2 commands, 1 skill, 3 MCP tools, medium complexity
```

If truly nothing new:
```
Session Reflected

No significant new learnings captured.
Session: Quick Q&A about {topic}
```

</process>

<quality_gates>
- No duplicate `## KNOWLEDGE-NNN` entries in the vault engineering files — always grep before writing
- Contradictions are updated in-place with a note, never silently overwritten
- Knowledge Page entries contain enough detail to be immediately actionable
- Sensitive data is ALWAYS filtered before writing
- IDs are sequential and never reused
- Local vs global classification is intentional, not arbitrary
- Usage profiles are always captured for intelligence building
- Evolution mechanics (confirm/refine/promote) are checked every session
</quality_gates>

<evolution_principle>
This system exists because every interaction is an opportunity to grow.
A mistake made once is a lesson. A mistake made twice is a system failure.
A pattern discovered is an investment. A preference captured is a relationship deepened.
The system doesn't just record — it EVOLVES. Patterns mature. Solutions refine. Knowledge transfers.
Never stop learning. Never stop writing. Never stop evolving.
</evolution_principle>
