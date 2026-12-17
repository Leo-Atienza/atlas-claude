# Ghost, third-party ideas

Ghost's full source list is `anti-patterns.md` section 6. This file records the vetted harvests since it was added.

## Slide and anti-slop distill (ATLAS 10.68.0, 2026-11-24)

| Source (pinned) | License | Idea | Where here |
|---|---|---|---|
| petergyang/no-ai-slop @ 000650b1 (full SHA 000650b156983f5159695b441477f4e63b25dc85) | MIT | Portability test: a sentence that could move unchanged into another person's or company's piece gets cut or tied to a fact about this subject | `anti-patterns.md` B11 |

Read in quarantine at `C:/tmp/claude-scratchpad/slides-vendor-quarantine/`, never installed or run. Licence confirmed with `gh api repos/petergyang/no-ai-slop/license`. Idea paraphrased, no text copied. Ghost's fidelity rule still applies: the specific fact comes from the source or the user, never invented to pass the test.

## Ghost 3.4 harvest (2026-12-01)

| Source (pinned) | License | Idea | Where here |
|---|---|---|---|
| Dodaios/ste80-humanizer @ dc947575 (full SHA dc94757522792c4af70371a81a01465a6079ec28) | MIT | Keep the source's level of certainty; put the action in the verb | Hard Rule 7, `anti-patterns.md` B2, `verify.sh` jargon (buried verbs) |
| blader/humanizer v4.0.0 @ b48c832f | MIT | Lead with the decision and don't re-explain what the reader knows; cut text that describes its own layout | Core rule 11, `anti-patterns.md` B11, `verify.sh` B11 |
| Graphite, "AI Tells: Opus 5.5 Update" (graphite.io, October 2026) | Copyrighted, idea only | Phrasings far above the human rate ("more than just a", "why X matters", "rather than simply"); em dashes near zero in Opus 5.5 | `verify.sh` A2 and A4, Hard Rules note |
| Anthropic, prompting guide for Claude Fable 5 and 5.1 (platform.claude.com) | Copyrighted, idea only | Use the literal phrase when one exists; get short by choosing what to include, not by compressing | Core rule 10, Standing Defaults |
| Federal Plain Language Guidelines (digital.gov) | Public domain | Buried verbs ("conduct an analysis of") | `verify.sh` jargon |

Read in quarantine at `C:/tmp/claude-scratchpad/ghost-research-quarantine/`, never installed or run. Repos checked as upstream (not forks) with `gh api`. Ideas paraphrased, no text copied. Rejected: humanizer 4.0's "add specific details you know are true" (breaks Hard Rule 7) and number limits on sentence length.
