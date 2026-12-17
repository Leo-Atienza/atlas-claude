# NOTICE — diagram-design (SK-154)

| Field | Value |
|---|---|
| Source | https://github.com/cathrynlavery/diagram-design |
| Pinned SHA | `550fd66edff058bc73056c3416b76d69cfe865ba` (upstream v2.6) |
| License | MIT (`LICENSE` copied from repo root; verified via `gh api repos/cathrynlavery/diagram-design/license`) |
| Vendored | 2026-10-19, starred-repo sweep |

## Vendored files

| Path | Origin |
|---|---|
| `SKILL.md` | `skills/diagram-design/SKILL.md`, verbatim except frontmatter `metadata.vendored_from` and one ATLAS routing note (four local deviations; the fourth points at `ATLAS-REVIEW.md`) |
| `references/` (63 files) | `skills/diagram-design/references/`, verbatim |
| `assets/` (217 example and template HTML files) | `skills/diagram-design/assets/`, verbatim |
| `scripts/` (6 files) | `skills/diagram-design/scripts/`, verbatim |
| `scripts/verify-geometry.py` | repo-root `scripts/verify-geometry.py`, verbatim (stdlib only), added so the §6 rule 6 label-mask check runs without a repo checkout |
| `LICENSE` | repo root |
| `ATLAS-REVIEW.md` | ATLAS-owned, not upstream (v10.20): fidelity vetoes and a blind critic loop; ideas from dwzhu-pku/PaperBanana, juliobsz/skills and alexgreensh/anidoodle, no text copied |

## Excluded

Plugin and marketplace machinery (`.claude-plugin/`, `.codex-plugin/`, `.factory-plugin/`, `.agents/`), `commands/` and `prompts/` (host-specific slash wrappers; the same flows live in `references/`), `.github/`, `docs/`, the repo-root test and CI scripts, screenshots and media.

## Safety verification

- Danger-pattern scan over `scripts/*.py`: no network calls, no `subprocess`/`os.system`/`eval`/`exec`. `base64` appears only in `drawio_extract.py` to decode draw.io's own compressed payload. `urlparse` in `self_check.py` only classifies URLs it finds in the checked file.
- No telemetry or analytics (also stated in upstream `PRIVACY.md`).
- External request: the templates and examples link Google Fonts. Upstream content is kept verbatim; the ATLAS routing note in `SKILL.md` tells the agent to drop the font link from generated files.
- Smoke test on this machine (Python 3.13.14): `self_check.py` and `verify-geometry.py` both pass on `assets/example-flowchart.html`.

## Quality score (SkillNet five dimensions)

| Dimension | Score | Note |
|---|---|---|
| Safety | pass | see above |
| Completeness | high | 63 references incl. 45 per-type layouts, layout budget, import flows, self-check |
| Executability | high | stdlib Python only; runs on Windows |
| Maintainability | medium | single maintainer, frequent releases; refresh by re-pinning a newer SHA |
| Cost-Awareness | medium | SKILL.md is ~31 KB (~8k tokens) when loaded; references load per diagram type. Triggers only on explicit diagram requests, so the weight is paid rarely |
