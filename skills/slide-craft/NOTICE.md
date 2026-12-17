# Sources

Written from scratch in November 2026. No code or text was copied from any repository; the ideas below were read, then re-written in this skill's own words. Repositories were read only, never installed or run.

| Source | License | Ideas used |
|---|---|---|
| Own design research on web and app builds (divergence pass, house-reflex list, five axes, mirror/swap/soul tests, floor check) | Own work | `reference/direction.md` |
| Own HTML deck tool (type scale at a 1920 px stage, converted to points; one idea per slide; density modes; rhythm; claims must have sources; render-and-look review list) | Own work | `SKILL.md`, `reference/design-rules.md` |
| siril9/presentation-skill | MIT | Least-invasive editing order, never overwrite input, zero matches is an error, replace blind spots (charts, SmartArt, masters), delete the whole slot group, typed-bullet trap, critical-values check, re-check after every text edit |
| brycewang-stanford/many-ppt-skills (principles docs) | CC BY 4.0 | Checkable bans with named defaults, palette locked as named values, contact sheet before single slides, LibreOffice render as a quick check |
| Gabberflast/academic-pptx-skill | MIT | One exhibit per results slide with the finding written on it |
| tivojn/pptx-design-agent | No license (ideas only, nothing reproduced) | Text width estimated per font genre, the long-single-word check, grow-the-container-too, three-in-a-row and minimum-layout-count rules, snapshot-and-roll-back fix loop |
| Earlier review (October 2026) of frontend-slides, PPTAgent, slides_maker, Slidev and others | MIT (those harvested) | Speaker vs reading density, blind read-back, measured contrast on the render, fixed 16:9 stage |

| Research (Nov 2026): Garner & Alley (assertion-evidence); Mayer's multimedia principles and meta-analyses (Sundararajan & Adesope 2020; Schroeder & Cenkci 2018; Schneider et al. 2018; Adesope & Nesbit 2012); Tufte, *The Cognitive Style of PowerPoint*; Butterick, *Practical Typography* (presentations); Knaflic, *Storytelling with Data*; consulting ghost-deck and action-title practice; Microsoft and WCAG slide accessibility | Cited ideas | `reference/design-rules.md`, `SKILL.md` steps 3, 5, 7 |
| mblode/agent-skills presentation-creator | MIT | Venue sets light or dark, record measured contrast, a deck takes a position |
| kgraph57/mckinsey-style-visualization-skill | MIT | Colour never carries meaning alone (rubric idea only) |

Anthropic's own pptx skill was not used as a source.

## Slide and anti-slop distill (ATLAS 10.68.0, 2026-11-24)

Read in quarantine, never installed or run; ideas paraphrased, no text copied. Pinned commits and licences confirmed with `gh api`.

| Source (pinned) | License | Ideas used |
|---|---|---|
| petergyang/no-ai-slop @ `000650b1` | MIT | Portability test on titles (`SKILL.md` step 3) |
| owl-listener/designer-skills `presentation-deck` @ `9a6930cf` | MIT | Order by audience; backup slides after the ask (`SKILL.md` step 3) |
| getsentry/skills `presentation-creator` @ `a582c51e` | Apache-2.0 | Charts plot only source values, no chart for qualitative material; the colour-swap test for categorical versus good/bad colours; one colour for a single series (`reference/design-rules.md` § Charts) |
| yetone/kill-ai-slop @ `f6e2ae32` | Apache-2.0 | Fake live status dot; strikethrough as emphasis (`reference/design-rules.md` § Bans) |
| mengto/skills `no-ai-design-slop` @ `e7df6eb7` | MIT | Blinking cursor on text nobody edits (`reference/design-rules.md` § Bans) |
