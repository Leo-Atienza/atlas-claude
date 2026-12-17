# Knowledge-Write Protocol (canonical)

Single source of truth for how `/reflect`, `/remember`, and `/done` allocate IDs and
append entries to the vault engineering files. Those commands reference this file so the
id-allocation and entry format never drift. (`/analyze-mistakes` is the read-only auditor — it
follows these conventions but never writes. `/learn` was folded into `/remember` in v10,
2026-07-20 — error capture routes through /remember's routing-rules.)

## 0. Write through the script, never by hand (v10.15.4)

`~/.claude/scripts/knowledge-append.js` IS §1–§3 below in code: it allocates the id from the
global max across all five files, refuses a duplicate title, emits the
`**Date** | **Type** | **Tags**` line every time, appends with the `---` separator, and re-runs
`validate-knowledge.js` before reporting success. The sections below are the format spec it
implements — hand-append (heredoc, Edit) only when node itself is unavailable.

    node ~/.claude/scripts/knowledge-append.js --type error --title "<title>" --tags "#a #b" \
      [--related "KNOWLEDGE-123"] [--confidence HIGH|MEDIUM|LOW] [--domain web] --body-file <path>

Body = the explanation only (no H2, no metadata line, no trailing `---`), on stdin or via
`--body-file` — use the file form for any body containing backslashes (a heredoc reaches bash
with every backslash halved). `--dry-run` prints the entry without writing. Exit 2 = refused
(duplicate title → update that entry in place, bad field, header inside the body); exit 1 =
written but the vault then failed validation.

Why: a session once appended KNOWLEDGE-270/271 by heredoc without the
metadata line, and the ~/.claude session's doctor went red (SYSTEM_CHANGELOG [10.15.3] → [10.15.4]).

Vault engineering files live at `~/Documents/Wiki/wiki/engineering/`:

| Category | Spoken label | `**Type**` field value | File |
|---|---|---|---|
| Pattern          | G-PAT  | `pattern`    | patterns.md |
| Solution         | G-SOL  | `solution`   | solutions.md |
| Error            | G-ERR  | `error`      | errors.md |
| Preference       | G-PREF | `preference` | preferences.md |
| Failed approach  | G-FAIL | `failure`    | failures.md |

The G-* labels are conversational shorthand (commands, routing rules). The literal `**Type**`
field in an entry MUST be the lowercase singular word — `validate-knowledge.js` enforces
`VALID_TYPES = {pattern, solution, error, preference, failure}` and fails the scoreboard on
anything else (verified 2026-06-09, the hard way).

## 1. Allocate the next ID (global, numeric, never reused)

IDs are **unified** across all 5 files as `KNOWLEDGE-NNN` (not per-category). Take the global
numeric max across every file and increment by 1:

```bash
grep -h "^## KNOWLEDGE-" ~/Documents/Wiki/wiki/engineering/*.md 2>/dev/null \
  | sed -E 's/^## (KNOWLEDGE-[0-9]+).*/\1/' | sort -V | tail -1
```

Do **not** `tail -1` a single file's lexical order, and do **not** grep only one file — both
under-allocate and risk a duplicate id. (`/system-doctor`'s `knowledge` validator fails loudly
on duplicate `KNOWLEDGE-NNN` ids.)

## 2. Duplicate check before writing

`grep "^## KNOWLEDGE-" <type>.md` for the same topic/tags. If an entry already covers the class,
UPDATE it in place (bump `**Date**`, add evidence) instead of allocating a new id. Contradictions
are corrected in place with an `**Updated {date}**:` note, never silently overwritten.

## 3. Entry format (append to the matching file from the table above)

```markdown
## KNOWLEDGE-NNN: <Title>
**Date**: YYYY-MM-DD | **Type**: error | **Tags**: #tag1 #tag2

<Body. Errors: what went wrong + root cause + correct approach. Solutions: fenced code with a
language tag. Failures: what was tried + WHY it failed. Patterns/Preferences: when it applies +
how to apply. Always generalize/redact client & project specifics.>

**Related**: <KNOWLEDGE-NNN ids, or "None">

---
```

The category is carried by the **Type** field (lowercase: `pattern` / `solution` / `error` /
`preference` / `failure` — see the table in §0), **not** by the H2 header — the header is always
`## KNOWLEDGE-NNN:`. Confidence tag for `/remember` engineering writes: `[HIGH]` (proven 3+) /
`[MEDIUM]` (once) / `[LOW]` (theoretical).

## 3b. Trigger line: make the lesson fire at the point of use (v10.52)

An entry is read back only when a session runs recall, which is rare (4 of 298 sessions in the
28 days measured on 2026-11-14). An error, failure, solution or pattern whose mistake has a
recognisable **error string** or **command** gets one more line in its body, and the hooks then
serve its advice by themselves (`hooks/lib/lessons.js`):

    **Trigger**: error=/ERR_UNSUPPORTED_ESM_URL_SCHEME/ :: Wrap the path: import(pathToFileURL(p).href).
    **Trigger**: tool=lighthouse error=/EPERM/ :: Run the CLI fallback instead: npx -y lighthouse@12 <url> --quiet
    **Trigger**: command=/expo run:android/ :: Local Android builds fail here (MAX_PATH); use EAS.

- `error=` is matched against a tool failure's text and the advice is injected with that failure.
  `command=` is matched against a Bash/PowerShell command **before** it runs. `tool=` (optional)
  is a regex on the tool name.
- The text after `::` is the one line injected: the fix, as an instruction, 400 characters at most.
- Take the regex from the real error or command, as narrow as it can be: a noisy trigger teaches
  sessions to ignore the note. Check it before writing:
  `node ~/.claude/scripts/lessons.js replay` shows which rows of `logs/tool-failures.jsonl` each
  trigger matches.
- Add one to an existing entry with
  `node ~/.claude/scripts/lessons.js add KNOWLEDGE-NNN '<trigger>'` (or `--file`, one
  `KNOWLEDGE-NNN<TAB>trigger` per line, when the regex has backslashes). `knowledge-append.js`
  refuses a body whose Trigger line does not parse.
- No recognisable string or command (a judgment mistake, a process lesson)? Write no trigger: the
  lesson stays a recall entry, or becomes a rule, a skill line or a harness memory instead.
- Every time a trigger fires, a row goes to `logs/lesson-hits.jsonl`.
  `node ~/.claude/scripts/lessons.js report` says which lessons recurred and which went quiet; a
  lesson that keeps recurring needs a stronger form (a `command=` trigger, a hook check, a rule).

## 4. Index — do not hand-edit

There is **no** `KNOWLEDGE-DIRECTORY.md`. The folder index `engineering/_index.md` is
auto-maintained by `scripts/wiki-hot-refresh.js` / the `wiki-manage` skill; new H2 entries are surfaced
automatically. (The Memory Graph MCP mirror `/reflect` used to write was removed in v10.44: nothing read it.)
