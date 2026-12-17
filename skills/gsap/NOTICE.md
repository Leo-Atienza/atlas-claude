# NOTICE — gsap (SK-042, merged skill)

This skill is the 2026-08-19 merge of three former skills — `gsap` (SK-042), `gsap-advanced` (SK-044),
and `gsap-plugins` (SK-149) — into one entry with a router `SKILL.md` and per-topic `reference/` files
(the same one-entry shape as `animation-review`, and for the same reason: every separate skill costs
description tokens in every session). Pre-merge originals: `~/.claude/backups/pre-gsap-merge-20260819/`.

## Provenance by file

| File | Origin | License |
|---|---|---|
| `SKILL.md` (router) | ATLAS-authored 2026-08-19 | — |
| `reference/core.md` | body of the former `gsap/SKILL.md` (ATLAS-authored, v2.1.0) | — |
| `reference/scrolltrigger-and-react.md` | body of the former `gsap-advanced/SKILL.md` (ATLAS-authored), minus its plugin section (deduplicated into `plugins.md`, which carries the deeper config tables). Includes the SALA orchestration extracted from the archived cinematic-web-engine (SK-096) | — |
| `reference/plugins.md` | body of the former `gsap-plugins/SKILL.md` — **vendored** from `github:greensock/gsap-skills@aed9cfd` (official GreenSock, MIT); ATLAS additions: the intro routing paragraph + the ScrollSmoother→Lenis recommendation note | MIT |
| `reference/scrolltrigger-advanced.md`, `reference/gsap-utils.md`, `reference/gsap-performance.md` | **vendored** verbatim from `github:greensock/gsap-skills@aed9cfd` (carried over from `gsap-plugins/reference/`) | MIT |
| `LICENSE` | copied verbatim from the greensock/gsap-skills repo (covers the vendored files) | MIT |

Upstream skills deliberately not vendored at the original adoption (2026-07-20, unchanged by the merge):
`gsap-core`, `gsap-timeline`, `gsap-react` — their content is covered by `core.md` and
`scrolltrigger-and-react.md`.

## Dedup note (information-preserving)

The former `gsap-advanced` and `gsap-plugins` both documented Flip, Draggable, Observer, SplitText,
ScrambleText, DrawSVG, MorphSVG, and ScrollSmoother. The merge keeps ONE copy each — the deeper
`plugins.md` version (full config tables) — and preserved the only `gsap-advanced`-exclusive guidance
from its plugin section (the "prefer Lenis over ScrollSmoother" recommendation) as the ATLAS note in
`plugins.md` § ScrollSmoother. Nothing else was dropped.
