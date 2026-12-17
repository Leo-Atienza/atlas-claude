# Ghost, Deeper Scoring Rubric

Use this when the user asks "how does this score?", "rate this prose", or wants a graded read instead of pass/fail.

For routine delivery, use the 10-point pass/fail below instead. It's faster.

This file contains zero em dashes, en dashes, or `--` used as punctuation, by rule.

## 10-Point Pass/Fail (Routine Delivery)

9/10 ships. Below 8/10, rewrite.

| Check | Pass |
|---|---|
| Dashes | None of any variant |
| Tier A | None on lines Claude wrote |
| Fidelity | Nothing added the user didn't give, no stated fact dropped or made surer, memory facts listed for veto |
| Reader words | Every term is one the reader uses, or it's explained once |
| Length | Point first. Read once: a rewrite keeps 60 percent or less. Note from the user: every point, fewer words. Looked up later: every claim |
| Plain words | Short everyday words, contractions, no added idioms |
| People as subjects | A named person does each thing; no document or idea doing the asking |
| Voice and rhythm | User's draft: their sentences kept, new lines match. Claude's text: lengths vary, no repeated openers or closers |
| Kind rules | Email: sent-as-user rules. Personal: one real moment, no bookend or send-off. Steps: one action each. Doc: plain look |
| Wrapper | Deliverable first, then the check line only if the script ran; one more line only for a listed reason; a change list only when asked |

## 5-Dimension Rubric (1 to 10 each)

| Dimension | Question |
|---|---|
| **Directness** | Does it state things, or announce that it's about to state things? Any self-narration, staged candor, or run-up costs points here. |
| **Rhythm** | Sentence lengths varied, or metronomic? Repeated openings, repeated closers, and forced triads cost points here. |
| **Trust** | Does it respect reader intelligence, or hand-hold? Editorializing asides, inflated significance, and "this matters because" cost points here. |
| **Authenticity** | Sounds like a sharp human, or like a model? Contrastive negation, setup and reveal, -ing riders, copula avoidance, and AI vocabulary cost points here. For the user's own draft, judge against their voice (their sample, or `voice.md` if they keep one), not ghost's house style. |
| **Density** | Anything cuttable without loss? Every sentence adds something the reader didn't have, in words the reader uses. In a read-once piece, the point is in the first sentence, and a true line that doesn't carry it still costs points. |

## Scoring Anchors

| Score | Meaning |
|---|---|
| 9-10 | A sharp human writer would ship this without changes |
| 7-8 | One sentence might be worth a second pass |
| 5-6 | Half the work is done, the AI tells are still showing |
| 3-4 | The bones are there, the surface needs a rewrite |
| 1-2 | Start over from the source idea |

## Thresholds

- **45 to 50**: Ship it.
- **40 to 44**: One pass of cleanup, then ship.
- **35 to 39**: Real revision needed.
- **Below 35**: Rewrite from scratch.

## Pre-Score Gates

Run all four gates before assigning any score.

### Gate 1: Dash Sweep

Count dashes in the piece being rated:

- Em dashes (`—`)
- En dashes (`–`) used between words
- Double hyphens (`--`) used as punctuation
- Spaced hyphens (` - `) used between clauses

If any count is greater than zero, the **Authenticity score is capped at 5**. Dashes are the loudest AI tell in 2026, and no other strength compensates. Note the dash count in the verdict line.

### Gate 2: Fidelity Check

If the piece is a rewrite and the source is available, diff the claims both ways (`verify.sh --source` lists them). Any fact, name, number, date, quote, citation, or ranking present in the rewrite and absent from the source is an invented fact. A fact the user stated that the rewrite dropped without being asked counts the same.

If the count is greater than zero, the **Trust score is capped at 3**. A polished piece that says things the writer didn't say, or drops what they did say, is worse than a rough one. Note the count in the verdict line.

### Gate 3: Voice Check (the user's own draft only)

If the piece is an edit of the user's own draft, run `verify.sh --source draft.md --voice out.md`. Voice drift (M3) or a new Tier A line caps **Authenticity at 5**. The user asked for their writing fixed, not replaced. Note it in the verdict line.

### Gate 4: Length (cut mode only)

If the piece is a rewrite of a read-once text (an answer, explanation, reflection, summary, post) and the source is available, compare word counts (`verify.sh --source src.md --shorter out.md`). Above 60 percent of the source, the **Density score is capped at 5**: the pass removed tells and decided nothing. Skip this gate in keep mode (README, runbook, spec, study notes), for a note sent as the user, and when the user asked to keep everything. Note the ratio in the verdict line.

## Output Format

When scoring is requested, deliver:

```
Directness: 8
Rhythm: 6
Trust: 9
Authenticity: 7
Density: 6
Total: 36/50

Dash count: 0
Invented or dropped facts: 0
Voice drift: none (or n/a)
Length: 158 to 56 words, 35% (or keep mode, or n/a)
Verdict: [one line]
Top fix: [one specific change]
```

No preamble. No explanation of the rubric. Just the score and the fix.

If the score is below 35, the "Top fix" names the single highest-leverage change, not a list.

Fix priority when a gate fires: invented or dropped facts first ("Remove the [N] unsupported claim[s]: ..." or "Restore the [N] dropped fact[s]: ..."), then voice drift ("Put back the user's sentences and fix only the grammar."), then dashes ("Strip the [N] dash[es] and restructure those sentences."), then length ("Name the point in one line and cut to it plus one reason."). Other fixes wait.

---

*Rubric derived from Hardik Pandya's `stop-slop` skill (https://github.com/hardikpandya/stop-slop, MIT). Fidelity gate follows blader/humanizer 3.0.0 (MIT). Voice and length gates come from real redo requests.*
