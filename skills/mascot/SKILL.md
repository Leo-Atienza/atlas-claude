---
name: mascot
description: >-
  Mascots for sites and apps: an animated SVG mascot drawn in code (moods,
  motion states, pointer-follow; SVG/PNG export for logos, favicons and app
  icons), a cursor-tracking React mascot from 52 drawn characters, a simple
  logo or app-icon character image, or a Unicode-block mascot rendered to
  PNG/GIF/MP4. Use when the user wants a mascot, a character or creature for a
  site or app, an animated helper, or a logo or app-icon character.
license: MIT
metadata:
  vendored_from: "github:nilbuild/page-mascot@76a44ed9, github:s1dashu/ip-as-logo-skill@acb834c7, github:ahkamboh/mascot-maker@99f09c0f; svg-engine built on github:ExtraBinoss/Maskot@2825887a"
---

# Mascot

> **In the ATLAS system (SK-156):** a router over four lanes, each in its own folder with
> its own `guide.md`. Read only the lane you need. Three lanes are vendored skills (their
> `guide.md` is the upstream `SKILL.md`, unchanged). `svg-engine` is ATLAS's own, built on
> the engine from the Maskot studio. Provenance, pins and the safety vet: `NOTICE.md`.

## Pick the lane

| The ask | Lane | Read | Needs |
|---|---|---|---|
| A live mascot in a web app, site or Tauri window that reacts to state (loading, success, alerts) or follows the pointer; or a vector logo, favicon or app icon | **svg-engine** | `svg-engine/guide.md` | Node ≥ 22.18. Nothing else, offline |
| A chibi character (fox, otter, astronaut: 52 listed in `page-mascot/reference/characters.md`) on a React page, head turning toward the cursor, reacting when clicked | **page-mascot** | `page-mascot/guide.md` | React. A *new* character also needs an image tool or `OPENAI_API_KEY`, plus Python with Pillow, numpy and scipy |
| A logo or app-icon character image: very simple, rounded, two colors | **ip-as-logo** | `ip-as-logo/guide.md` | An image generator. None is built in, so use a connected one or hand the user the prompts |
| A pixel / terminal-style mascot from Unicode blocks (the Clawd look) as PNG, GIF or MP4 for a README, social card or splash | **mascot-maker** | `mascot-maker/guide.md` | Playwright and ffmpeg (both installed here) |
| The user wants to design one by hand and export it (SVG, PNG, WebM) | Maskot studio | <https://maskot.plinka.eu> | A browser. Its ids match svg-engine's, so a look made there can be rebuilt in code |

Default for product UI is **svg-engine**: it's vector, themeable with `currentColor`,
honors reduced motion, and needs no keys or network. Reach for page-mascot when the brief
wants an illustrated character rather than a shape with eyes.

## ATLAS rules for every lane

- **The design gates still apply.** A mascot is a design element. impeccable (web) and
  tactile (app) own its color, size, placement and the "does this product want a mascot"
  call. Use one mascot per product, keep it out of dense task UI, and respect
  `prefers-reduced-motion` and screen readers (`aria-label`, or `aria-hidden` when
  decorative).
- **`<skill-dir>` in a lane's guide means that lane's folder**, for example
  `~/.claude/skills/mascot/page-mascot`. The upstream skill names in their
  frontmatter (`page-mascot`, `ip-as-logo`, `mascot-maker`) are reached only through this router.
- **page-mascot.** Copy the vendored `page-mascot/mascot.tsx` instead of `bun add
  page-mascot`, because the npm package was not vetted here. Its guide downloads sprite
  sheets from koboyo.com, the author's host (images only). If that host is down, the same
  characters are pinned in the repo:
  `https://raw.githubusercontent.com/nilbuild/page-mascot/76a44ed9180063bf4852b9dd724b656f4a828ac7/characters/<name>/directions.png`
  and `reactions.png` into `characters/<name>/`, then `python <skill-dir>/scripts/mascot.py <name> --skip-generate`
  builds the WebP sheets. `OPENAI_API_KEY` is the user's to set. Never enter or print it.
- **mascot-maker.** `scripts/render.mjs` carries one ATLAS patch so it finds the global
  Playwright on Windows. Output goes to `./assets` unless `--out` is set.
- **Prove it before "done".** svg-engine: `node <skill-dir>/scripts/self-check.mjs`, then a
  screenshot of the page. Web lanes: impeccable's `shot.mjs`. App lanes: the `mobile` MCP on a device.

Not adopted, recorded in `INSTALLED.md` so they aren't re-vetted: tmchow/illo-skill (hold:
editorial illustration, remote unpinned character packs) and
kevinbadi/claude-codes-influencers (reject: repo-bound, no Windows lip-sync, video lane).
