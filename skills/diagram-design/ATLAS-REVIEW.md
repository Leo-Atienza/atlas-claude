# ATLAS review for diagrams — fidelity vetoes and a blind critic (v10.20)

ATLAS-owned, not part of the upstream skill (see NOTICE.md). Ideas, no text copied:
dwzhu-pku/PaperBanana (a critic that checks the figure against its source, with faithfulness
weighted above looks) and the blind-reviewer pattern from juliobsz/skills and alexgreensh/anidoodle.

Run it after the §9 taste gate and `scripts/self_check.py`, before you call a diagram done.
Skip it for a throwaway sketch, and say that you skipped it.

## 1. Fidelity vetoes — the diagram against its source

The source is what the diagram claims to show: the user's description, the code, the doc, or the
imported file. **First list the source's elements and relations from the source itself**, not from
the diagram. Then check the rendered diagram against that list. Each of these fails the diagram,
however good it looks:

- **Invented:** a node, arrow, label, number or group that the source does not contain.
- **Missing:** a source element or relation that the diagram leaves out without saying so. A cut made
  on purpose (§3 planned cuts, §7 complexity budget) is fine when the caption or the hand-off names it.
- **Wrong relation:** an arrow that points the wrong way or joins the wrong pair, or a sync/async,
  one/many or optional/required that differs from the source.
- **Wrong text:** a label, number, unit or name that differs from the source.
- **Wrong emphasis:** the focal colour (coral) on an element that the source does not treat as central.

Report it as one line: `fidelity: 14/14 elements, 17/17 relations, 0 invented, 2 cut on purpose (named)`.

## 2. The blind critic — a new reviewer each round, at most 3 rounds

Export the diagram to PNG (§12) and give it to a **fresh subagent that sees only that image**: not
the source, not the HTML, not this conversation. Prompt it as written:

> "You see a diagram you have never seen before: <png path>. First, in one or two sentences, say what
> it shows: its parts, how they connect, and its main point. Then list problems. Each problem names
> the region of the image it is in and has a severity: blocker, major or minor. No problem without a
> region."

1. **Compare its first read with the source.** A misread main point or a misread key relation is a
   blocker, even when the critic lists no problem: the diagram does not say what the source says.
2. **Fix blockers and majors, export again, and send the new PNG to a new subagent.** A critic that
   saw round 1 anchors on it.
3. **At most 3 rounds.** A blocker after round 3 means the visual type or the layout is wrong: go back
   to §3, pick again, and tell the user why.

Report it as one line: `blind critic: round 2/3 · first read matches the source · 0 blockers · 1 minor (fixed)`.
