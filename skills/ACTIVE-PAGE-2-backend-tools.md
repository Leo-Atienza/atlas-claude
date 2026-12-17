# Active Skills — Page 2: Backend, Tools & Workflow

> These skills are always available. Load on-demand when a task matches their domain.

## Backend & Database

| ID | Name | Path | Description |
|----|------|------|-------------|
| SK-117 | SQL Expert | `skills/fullstack-dev/sql-pro/SKILL.md` | SQL optimization, strategic indexes, query planning |
| SK-120 | API Designer | `skills/fullstack-dev/api-designer/SKILL.md` | REST API design, OpenAPI 3.1, RFC 7807 error responses |
| SK-123 | PostgreSQL Expert | `skills/fullstack-dev/postgres-pro/SKILL.md` | PostgreSQL optimization, administration, extensions |

## Deployment & Testing

| ID | Name | Path | Description |
|----|------|------|-------------|

## Workflow & System

| ID | Name | Path | Description |
|----|------|------|-------------|
| SK-101 | Wiki Manager | `skills/wiki-manage/SKILL.md` | Karpathy LLM Wiki for `Documents/Wiki/` — ingest, query, lint, evolve, scaffold modes |
| SK-109 | Graphify (Mixed-Corpus) | `skills/graphify/SKILL.md` | Turn any folder → queryable knowledge graph (docs + papers + images + code) via `/graphify` |
| SK-110 | Handoff | `skills/handoff/SKILL.md` | End-of-session: build, test, commit, push, handoff doc via `/handoff` (the skill itself since v10.30.0) |
| SK-140 | Find Skills | `skills/find-skills/SKILL.md` | Find (search skills.sh → present a ranked options table) / Add (one named candidate) / Sweep (a whole system) → adversarially vet (3-gate default-refute: license/safety/non-redundancy) → safely vendor. Encodes the quarantine rule; registration checklist in `references/vendor-and-register.md`. Renamed from skill-vet in v10.33.0. |
| SK-144 | Claude Real Video | `skills/claude-real-video/SKILL.md` | Let the model actually watch a video → scene-aware deduped keyframes + transcript. Local `crv` CLI (ffmpeg + faster-whisper), no API keys; use `python -m claude_real_video …` if `crv` isn't on PATH. Auto-triggers on a shared video URL/file. |
| SK-155 | Ponytail | `skills/ponytail/SKILL.md` | Lazy senior dev mode: the smallest change that fully solves the task; levels lite / full / ultra; verbs review a change (`references/review.md`), audit a repo (`references/audit.md`), list `ponytail:` / `shortcut:` debt (`references/debt.md`). CLAUDE.md holds the always-on core |
| SK-163 | ScrapePipe | `skills/scrapepipe/SKILL.md` | One skill for web reading (v10.51: web-crawl and reach merged in). "Read this page / these docs": `crwl "<url>" -o markdown -b ignore_https_errors=false -O <file>`, then grep the file; diagnose a failure before dropping to Firecrawl / WebFetch (`reference/crwl.md`, with the cloud-session install). A tweet, Reddit thread, HN item or YouTube link, or "what does HN / Reddit say about X": `node skills/scrapepipe/scripts/reach.mjs read <url>` or `search <hn\|reddit\|youtube> "<q>"`, no login or key. "Scrape / save / archive / crawl this", "watch this video", "collect the comments", "research X into files": `python skills/scrapepipe/scripts/scrape.py <command> --json` (files default to `~/Downloads/scrapepipe`): web + PDF, crawl (robots.txt, `index.md`), video (yt-dlp captions, YouTube comments, `--watch` via crv), Reddit, X (FxEmbed), HN (Algolia), search (`--read N`). JSON with `evidence` labels, an untrusted marker and stop-rule error codes |
| SK-159 | Session Digest | `skills/session-digest/SKILL.md` | "Read these sessions", "catch me up", "what did we learn": find the JSONL (project slug + `--claude-worktrees-*` siblings), run `scripts/digest.mjs --out <dir> [--last N]` (redacts secrets, `--self-test`), then catch up against live state or fan out subagents that return findings as text |

> SK-040 (Dream Consolidation) retired in v8.0.0 (2026-05-14, brain consolidation). Files preserved at `skills/_archived/dream/`.
