---
name: deck
description: Slide decks as one HTML file, checked by rendering every slide, then exported to an editable PPTX and a vector PDF. Use when the user wants a presentation, pitch or talk made; a deck turned into PowerPoint or PDF; an existing .pptx redesigned; a deck reviewed for overflow, contrast or unsourced numbers; or brand colours pulled from a .pptx/.potx template.
license: MIT
metadata:
  sk_id: SK-162
  origin: ATLAS-built 2026-10-28 after vetting 8 open-source deck tools; none installed (receipt NOTICE.md)
---

# Deck: one source, checked, three outputs

The deck is a single HTML file on a fixed 1920×1080 stage. A script renders it in headless Chromium, measures every slide, and exports from the same measurements: the browser deck itself (with a presenter window), a vector PDF, and an editable PPTX that PowerPoint then renders so it can be diffed against the HTML.

```bash
node ~/.claude/skills/deck/scripts/deck.mjs <command> ...
```

| Command | Does |
|---|---|
| `init <out.html> --title "T"` | Starter deck with the runtime inlined (one shareable file) |
| `check <deck.html> [--json]` | Renders and measures every slide; writes `<deck>.deck-report.json`; exit 1 on errors |
| `shots <deck.html> [--out dir]` | One PNG per slide plus `sheet.png`, a contact sheet to Read |
| `pdf <deck.html>` | Vector PDF, one slide per page, selectable text |
| `pptx <deck.html> [--no-verify] [--drift 8]` | Editable PPTX + loss report, then renders the PPTX (PowerPoint, else LibreOffice) and diffs every slide |
| `verify <deck.html> <deck.pptx>` | Only the render-and-diff step |
| `theme <brand.pptx\|.potx>` | Brand colours and fonts as CSS tokens |
| `import <old.pptx> [--out dir]` | `outline.json` (titles, text, notes) + media, for a redesign |

`pdf` and `pptx` refuse to run (exit 3) unless the last `check` passed on the exact bytes being exported. `--force` overrides; say so in the hand-off if you use it.

## Route

| Ask | Use |
|---|---|
| New deck, redesign, PDF or PPTX output, presenting from a laptop | This skill |
| Edit a few slides inside an existing .pptx and keep its masters byte for byte | `anthropic-skills:pptx` |
| A deck as a hosted claude.ai page others open by link | Publish the finished `deck` HTML with the Artifact tool (it is one self-contained file) |
| A video made from slides | `hyperframes` |
| A standalone diagram for a slide | `diagram-design`, then place the exported SVG/PNG as an `<img>` |

## Workflow

**0. Mode.** New deck · redesign (`import` the old .pptx, keep its words and facts, rebuild the design) · improve an existing HTML deck · review only (run `check` and `shots`, report, change nothing).

**1. Intake.** Ask only what you can't infer, all in one message: audience and purpose, talk length (about one slide per minute for a talk), density (`speaker`: the talk carries detail; `reading`: the deck is sent and read), outputs (browser, PDF, PPTX), and the source material. Images the user supplies: decide which are usable before planning.

**2. Sources and claims.** Read the material first. Every figure that reaches a slide (%, money, multipliers, decimals, grouped thousands) goes into the `#deck-claims` ledger with where it came from (file and page, URL, command and date). No source, no figure: rewrite the line without it or ask. `check` fails any figure missing from the ledger and any chart without `data-source`.

**3. Story.** One takeaway per slide, written into `data-takeaway`. Titles state the conclusion, not the topic. Portability test on every title and `data-takeaway`: one that could move unchanged into another person's or company's talk is filler, so cut it or put in a fact from this deck's sources. Arc: hook, context, core, turn, ask. Order for the audience from step 1: executives get the impact and the ask first; engineers get specs, limits and edge cases; a mixed room gets the big picture first and the detail after. Expected questions get backup slides after the ask; the ask stays the last slide you present, and backups come up only on request. Their notes count toward the `deck-minutes` estimate, so `OVER_TIME` may warn. For decks of 10+ slides or high stakes, show the outline (slide ids + takeaways) before designing.

**4. Style.** A brand template given: `deck theme` and paste the tokens. A style already chosen: use it. Otherwise build an option board of three title-slide directions per `~/.claude/skills/impeccable/reference/option-boards.md` (pitch them in one line each first). Deck rules: [reference/design.md](reference/design.md).

**5. Build.** `deck init`, then author per [reference/authoring.md](reference/authoring.md): what exports natively, charts, tables, notes, fonts.

**6. Check loop.** `deck check`. Fix every error using its `fix:` line (nudge, tighten, restructure; never shrink body text below the floor) and re-run. Stop after 3 rounds and report what is left. Then `deck shots` and Read `sheet.png` and any slide you changed, against the review list in design.md. Numbers can't see a bad crop or a weak hierarchy.

**7. Blind read-back** (10+ slides, or a pitch that matters). Give a subagent only the slide PNGs, no source and no notes. Per slide it answers: the one claim, the largest element, any text it cannot read, what it would ask the speaker. Compare with `data-takeaway`, and redesign any slide where the answer misses. The questions it would ask the speaker are the first candidates for backup slides (step 3). Idea: slides_maker's blind reader.

**8. Export.** `deck pdf` and/or `deck pptx`. From the PPTX result read:
- `verify.slides[].flag`: open the flagged `render` and `diff` PNGs and say what moved. Below `--drift` (8% of pixels) is normal font rasterisation.
- `loss`: what became a picture, what was dropped or approximated.
- `fonts`: any with `office: false` must be installed on the presenting machine, or swap them.

**9. Hand-off.** List the files, then `Verified:` (check result, export gates, drift numbers) and `Not verified:` (for example, fonts on the client's machine, or how it looks on the venue projector).

## Errors

Exit codes: `1` errors found or a step failed · `2` bad input · `3` export refused (no check, stale check, failing check) · `4` setup missing (Playwright, Poppler, the PPTX renderer). On `4`, tell the user what is missing and ask before installing anything.

## Ceilings (what this does not do)

Content goes into the PPTX as free-positioned text boxes, not master placeholders. Fonts are named, not embedded. Images are embedded at their display size, with the crop baked in. No PowerPoint animations or transitions. A background on an inline span (a highlight) is dropped. Bullets take the text colour. SVG, gradients, filters, transforms and blend modes become pictures, with their text kept editable on top where the effect is only a backdrop. A slide that is more than 60% picture ships as one image. Each of these is listed in the loss report. The upgrade path for master-placeholder output is template filling (PPTAgent's edit-based approach), which is not built.
