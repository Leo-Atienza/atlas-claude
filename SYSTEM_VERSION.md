# ATLAS System Version

> Counts are written by `scripts/sync-counts.js` (run by `/health`). They describe the install this copy was exported from until you run it once.

**version: 10.76.3**

**last_updated: 2026-12-17**

## Component Counts

| Component | Count | Last Updated |
|-----------|-------|-------------|
| Hooks (active .js) | 53 | auto: `sync-counts.js` writes this from `cache/system-ground-truth.json` (the hooks validator's count) |
| Commands (with subdirs, excl. `_deprecated`) | 27 | auto: `sync-counts.js` writes this from `cache/system-ground-truth.json` (`commands`) |
| Skills (in ACTIVE-DIRECTORY) | 54 | auto: `sync-counts.js` writes this from `cache/system-ground-truth.json` (the skill-counts validator; `skills/ACTIVE-DIRECTORY.md` is canonical) |
| Skills (filesystem total incl. packs + symlinks) | 482 | auto: `sync-counts.js` writes this from `cache/system-ground-truth.json` (the skill-counts validator's depth-unlimited walk; it does not follow links) |
| Knowledge entries (vault `engineering/`) | 0 | auto: `sync-counts.js` writes this from `cache/system-ground-truth.json` (`knowledge.counts`; per-type rows in Knowledge Breakdown below) |
| Scheduled tasks (filesystem dirs) | 9 | auto: `sync-counts.js` |

## Knowledge Breakdown

| Category | Count | Vault file |
|----------|-------|-----------|
| Patterns (type: pattern) | 0 | `wiki/engineering/patterns.md` |
| Solutions (type: solution) | 0 | `wiki/engineering/solutions.md` |
| Errors (type: error) | 0 | `wiki/engineering/errors.md` |
| Preferences (type: preference) | 0 | `wiki/engineering/preferences.md` |
| Failures (type: failure) | 0 | `wiki/engineering/failures.md` |

## Metadata

| Key | Value |
|-----|-------|
| last_health_check | 2026-12-17 (`/health` updates this) |
| brain | Obsidian vault at `~/Documents/Wiki/wiki/` (optional; local-only git, never push) |
