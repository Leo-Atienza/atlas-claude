# Vendor, register, verify

Reached from `find-skills` step 5, for candidates with an **adopt** verdict only.

## Vendor (SHA-pinned)
- Clone at a specific commit into the quarantine dir; record the **full SHA**.
- Copy into `skills/<name>/`. **Strip** plugin/marketplace/telemetry machinery (`agents/openai.yaml`, `.claude-plugin/`, `.codex-plugin/`, `metadata.json`, install-README) — `mv` to trash, never `rm`.
- Keep `references/`/`rules/` **verbatim**. Adapt only `SKILL.md` frontmatter: add `license`, `metadata.vendored_from: github:<o>/<r>@<sha8>`, and one `> **In the ATLAS … system:**` routing note. Copy repo-root `LICENSE` in. Write a `NOTICE.md` (source, pinned SHA, license, vendored files table, excluded files, safety verification).
- Rewrite any upstream step that runs an installer (`npx skills add … -g -y` and the like) so it routes back through `find-skills`, and note the change in the NOTICE.

## Register (every surface — counts must agree)
The **five** count surfaces `validate-skill-counts.js` enforces (must all match; README carries the number in THREE places):
1. `skills/ACTIVE-DIRECTORY.md` — `Total active skills: **N**` + a row per skill
2. `ARCHITECTURE.md` — `(N active skill entries` + the `6 Core + M Available` breakdown
3. `REFERENCE.md` — `Active skill index (N skills: …`
4. `SYSTEM_VERSION.md` — `Skills (in ACTIVE-DIRECTORY) | N` (also bump top-level `SKILL.md` + filesystem-total rows, and the `version:` strings)
5. `README.md` — the skills badge, the architecture-box line, the entry-points prose, and the dir-tree comment (validator reports box/prose/tree; found the hard way in v8.20.0)

Plus: the relevant `skills/ACTIVE-PAGE-*.md` section, `skills/VERSION-MANIFEST.json` (`skill_packs`, `"pinned": true`, full SHA + NOTICE ref), `systems/<sys>/SYSTEM.md` skills list, `INSTALLED.md` (adopted table + held/rejected record), `SYSTEM_CHANGELOG.md` (new version entry), and trigger phrases in `config/capability-extras.json` followed by `node scripts/build-capability-index.js`. Assign the next free `SK-NNN`.

## Verify
`node scripts/validate-skill-counts.js` (all sources agree) **and** `node scripts/system-doctor.js` (all green) before declaring done. Then update the session hand-off / project-state in the vault.
