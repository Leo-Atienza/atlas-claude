# NOTICE — image-editing (SK-152)

Vendored third-party skill. This file is the provenance + vet record required by
`skills/skill-vet/SKILL.md` §4.

## Source

| Field | Value |
|---|---|
| Upstream | https://github.com/jlouage/Image-Editing-Claude-Skill |
| Pinned commit | `f94a8c4bf40cf16621141c4fe0be5abdb077059b` |
| Short SHA | `f94a8c4b` |
| License | MIT (real `LICENSE` file at repo root — copied in verbatim) |
| Copyright | © 2026 J-louage |
| Vendored on | 2026-07-25 |
| Upstream activity | 1 star, last push 2026-03-02 (single maintainer) |

## Vendored files

| File | Origin path | State |
|---|---|---|
| `SKILL.md` | `.claude/skills/image-editing/SKILL.md` | **Adapted** — see below |
| `scripts/image_edit.py` | `.claude/skills/image-editing/scripts/image_edit.py` | **Adapted** (v10.22) — upstream file was 40036 bytes, sha256 `d064da3d197e20a63b6dd164684b9619dc89bc6e442c67d4d09000739697599c`; see "ATLAS additions" below |
| `scripts/test_remove_bg.py` | — | ATLAS-authored check for the addition |
| `LICENSE` | `LICENSE` | Verbatim |

### ATLAS additions to `image_edit.py` (v10.22, 2026-10-21)

`--remove-bg-solid [THRESH]`: the `remove_solid_background()` function, its pipeline step (first,
before rotate), the JPEG→PNG auto-naming and `ALPHA_LOST` guard, and one epilog example. The idea —
sample the corners, then flood-fill from the edges so enclosed shapes survive — comes from
collidingScopes/liquid-logo `background-removal.js` (MIT); re-implemented with PIL's
`ImageDraw.floodfill`, no code copied. Everything else in the file is upstream's.

### SKILL.md adaptations (the only edits)

1. Frontmatter: added `license: MIT` and `metadata.vendored_from`.
2. Added one `> **In the ATLAS system:**` routing note (Unsplash MCP / media-use / design-check lanes).
3. Prerequisites: replaced the macOS-only `brew install uv` with the verified-local uv 0.10.2 + a
   `winget` fallback, and added the Windows shebang caveat (`#!/usr/bin/env -S uv run` does not
   fire on Windows — always invoke as `uv run <path>`).
4. v10.22: the `--remove-bg-solid` flag line, its usage-block entry, and its place in the operation order.

Apart from item 4, the operation catalog, flag reference, and examples are upstream's.

## Excluded files

| File | Why |
|---|---|
| `README.md` | Install-README (marketplace machinery) — stripped per skill-vet §4 |
| `.gitignore` | Repo machinery, not skill content |

No plugin/telemetry/marketplace machinery existed upstream — nothing to trash.

## Safety verification (gate 2)

Danger-pattern scan run twice: once on floating `main`, once re-run on the pinned SHA.
**Result: CLEAN both times.**

Patterns scanned for and **not present**: `eval(`, `exec(`, `subprocess`, `os.system`,
`__import__`, `socket`, `urllib`, `requests.`, `fetch(`, `base64`, `curl `, `wget `,
`os.remove`, `os.unlink`, `shutil.rmtree`, `pickle`.

Complete import list of the 1081-line script:

```
argparse, glob, io, json, os, sys, pathlib      (stdlib)
numpy, pillow_heif, PIL                          (PEP-723 declared deps)
```

No network calls. No subprocess spawning. No file deletion. No API keys, accounts, or
credentials of any kind. Runs fully offline. **Free — no paid service, no subscription.**

## Executability verification (SkillNet dimension 3)

Verified by actually running it (Windows 11, 2026-07-25), not assumed:

```
uv run image_edit.py test-in.png --width 200 --grayscale \
  --watermark-text "USER" --watermark-position bottom-right --output out.webp
```

Result: `status: complete`, 400×300 → 200×150, PNG → WEBP, 974 bytes, operations
`["resize to 200x150", "grayscale", "text watermark 'USER'"]`. Output image inspected
visually — correct. uv resolved pillow + numpy + pillow-heif in 887ms from the PEP-723 header.

## Five-dimension score (SkillNet rubric)

| Dimension | Score | Note |
|---|---|---|
| Safety | HIGH | Pure-Python, offline, zero danger patterns (above) |
| Completeness | HIGH | ~40 flags covering transforms, adjustments, effects, watermarks, transparency, EXIF, diff, batch, size-targeting |
| Executability | HIGH | Verified running here; deps auto-managed; only Windows caveat is the shebang, documented in SKILL.md |
| Maintainability | **LOW** | 1 star, single author, dormant since 2026-03-02. **Justification for adopting anyway:** a single self-contained MIT script with no runtime dependency on the upstream repo. Vendored + SHA-pinned = frozen and self-sufficient; upstream going dark costs nothing. |
| Cost-Awareness | HIGH | ~10KB SKILL.md, no always-loaded refs, and triggers fire often (any resize/crop/convert/watermark ask) |

## Non-redundancy (gate 3)

Checked against `ACTIVE-DIRECTORY.md` and live MCPs at adoption time. Nothing in the system
performed local pixel-level image editing:

- **Unsplash MCP** — *finds* photos, cannot edit them. Complementary, not overlapping.
- **`media-use`** — resolves/generates assets; its operate layer is ffmpeg video recipes, and its
  catalog path requires the `heygen` CLI (not installed). No local still-image editing.
- **`design-check` (SK-127) / `design-dna` (SK-150)** — compare and extract *from* designs; no raster ops.
- **`impeccable/scripts/shot.mjs`** — captures screenshots; does not transform them.

## Rejected alternatives (recorded so the next sweep does not redo the work)

Hard-rejected on gate 1 — **no LICENSE file, redistribution-unsafe**:
`openai/skills@screenshot` (24k stars, still unlicensed) · `101-skills/skills@app-store-screenshots` ·
`membranedev/application-skills@stockly` + `@generated-photos` · `cloudvoyant/codevoyant@icons` ·
`vivy-yi/xiaohongshu-skills@{image-editing,meitu-xiuxiu,photo-editing-tools}` (also drives Chinese
consumer photo GUIs — off-stack).

`serpdownloaders/skills@freepik-downloader` and `@rawpixel-downloader` — **double reject**: no LICENSE,
*and* they are paid-stock scrapers. Copyright + TOS exposure on any asset shipped from them.

**Held** — `adobe/skills` (Apache-2.0, 150 stars, actively maintained). Six photo/video skills
(`adobe-batch-edit-photos`, `adobe-retouch-portraits`, `adobe-resize-photos-and-videos`,
`adobe-create-social-variations`, `adobe-design-from-template`, `adobe-edit-quick-cut`). All call
Adobe cloud APIs and require a Creative Cloud subscription + Firefly API access. Fails the
free-only constraint and the executability filter.

**Redundant** — `leonxlnx/taste-skill@image-to-code` (170K installs): screenshot → UI code, already
covered by SK-127 + SK-150.

## Refresh path

Upstream is dormant, so no scheduled refresh. To re-sync manually:

```
gh api repos/jlouage/Image-Editing-Claude-Skill/commits/main --jq '.sha'
```

If it differs from the pinned SHA above, re-run the skill-vet safety scan against the new commit
**before** copying anything in, then update the SHA here, in `SKILL.md` frontmatter, and in
`skills/VERSION-MANIFEST.json`.
