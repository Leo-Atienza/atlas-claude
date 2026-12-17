# Reference

> Unified quick-lookup for commands, skills, MCP patterns, and system info. Loaded on-demand.

---

## I want to...

| Goal | Use |
|---|---|
| Start a new project/feature | `/task` (ex new); whole apps: `/new-web`, `/new-mobile-app`, `/new-desktop-app` |
| Resume previous work | `/continue` (Claude Code's built-in resume is the session picker) |
| Do a task, new or existing (ex new) | `/task [desc]` or just describe it |
| Fix a bug | Describe it — observe → hypothesize → verify → fix (CLAUDE.md Debugging rule) |
| Ship code (commit + push + PR) | `/ship` |
| End my session | `/done` |
| Plan before building | Plan mode for interactive approval, or a plan file in `plans/` for multi-phase work |
| Run a complex multi-agent task | Workflow tool (say "use a workflow") or the CLAUDE.md council — the two orchestration lanes |
| Review code / PR | `/code-review` — the Claude Code built-in (current diff, a PR number, branch or path; effort level first). The code-review plugin is disabled (10.29) and SK-115's pack is parked |
| Check system health | `/health` |
| Run a chatty command (tests, build, lint, `git diff`, audit) without flooding context | `crun <cmd>` — full output archived under `~/.claude/cache/digests/`, you read a ~40-line local-LLM digest; or `local_llm_agent` with `command:` |
| Summarise / answer over a file without pasting it | `local_llm_agent` with `files: ["<path>"]` (read server-side; ~50 tokens for you) |
| Draft a commit message | `node ~/.claude/scripts/draft-commit.js` after `git add` — review, then commit |
| Warm the local models by hand | `node ~/.claude/scripts/local-llm-warm.js --force --embed --verbose` |
| Time MCP server cold starts | `node ~/.claude/scripts/mcp-startup-probe.js` |
| Re-pick local models per task | `node ~/.claude/local-llm/evals/run-evals.mjs --routing` (nightly task does it; writes `local-llm/routing.json`) |
| Learn from a mistake | `/remember` (routes error entries to the vault per `config/routing-rules.yml`) |
| Research a library/framework | Ask directly (Context7 + WebSearch auto-activate) |
| Create a new skill | `/skill-creator` |
| Schedule a recurring task | `/schedule` |
| Add an article/paper/URL to my wiki | `/wiki-ingest <url-or-path>` |
| **Ask my whole brain something** | `/recall <query>` — the single lookup front door: fused retrieval across vault + atlas-kg + graphify + catalog + session working set (v8.5). Comes up thin? `/deep-recall <query>` — full-vault semantic tier incl. session-log/transcripts. Interactive wiki synthesis: wiki-manage QUERY mode |
| Wiki health check | `/wiki-lint` |
| Convert a PowerPoint to PDF | `pptx-to-pdf` skill (SK-132): "convert this deck to PDF" |
| Start a new mobile app | `/new-mobile-app [name]` |
| Start a new desktop app | `/new-desktop-app [name]` |
| Design an API | `/api-design [desc]` |
| Design a database schema | `/db-schema [desc]` |
| Build/dev/test a Tauri app | Tauri MCP (archived SK-088 bundle restores on demand) |
| Manage feature flags | No flag MCP is installed: Statsig was disabled 2026-07-14 (re-add steps: `.mcp.json` `_comment_f4_prune_2026_07_14`); for a Vercel project use the `vercel` MCP flag tools |
| Run mobile E2E tests | `mobile` MCP (device automation). Maestro MCP was cut 2026-04-27 (one-command re-add in INSTALLED.md) |
| Use shadcn/heroui/aceternity/magicui/iconify UI MCP | Auto-provisioned per-project into `.mcp.json` by `scripts/ensure-frontend-mcp.js` (SessionStart, frontend-detected) — demoted from global 2026-05-28 to cut picker bloat; bundle in `templates/frontend-mcp.json`. Re-globalize one: `claude mcp add -s user <name> -- npx …` |
| Publish to app stores | Expo skills (EAS Submit) |
| Set up CI/CD with Claude | `claude /install-github-app` (claude-code-action) |

---

## Skill Quick Lookup

> Routes only to **active** skills (canonical list: `skills/ACTIVE-DIRECTORY.md`). Archived skills (Vanguard, UX Design Stack, the native-mobile and animation bundles, …) still auto-activate via `skills/archived-skills-manifest.json` detection patterns, or restore with `mv skills/_archived/<name>/ skills/<name>/` — browse `skills/ARCHIVE-DIRECTORY.md`. (Stale routes to ~30 archived skills purged 2026-06-09.)

| Task | Skill |
|---|---|
| **Web Frameworks** | |
| Build a premium website / any web UI | Impeccable (SK-102) — craft/teach flow; the former Frontend Design (SK-005) principles live in its `reference/` since v10.30.0 |
| Upgrade Next.js | Next.js Upgrade Guide (SK-031) |
| Strict TypeScript / generics | TypeScript Expert (SK-116) |
| Tailwind v4 setup | Tailwind v4 Web Setup (SK-040) |
| Web design review | Impeccable (SK-102) — the Web Interface Guidelines (ex SK-034) live in its `reference/` since v10.30.0 |
| AI-powered UI / LLM apps | Vercel AI SDK 7 (SK-129) — generateText/Object, Agent + tools (durable WorkflowAgent), useChat |
| **Animation & 3D** | |
| Animate (timelines, scroll) | GSAP (SK-042) — timelines, ScrollTrigger, SVG |
| 3D with code (React) | Three.js / R3F (SK-007) — SSR-safe install, Drei helpers |
| **Backend & Database** | |
| Database + ORM (Postgres) | Drizzle + Neon (SK-130) + Neon MCP |
| Auth | Better Auth (SK-131) — email/OAuth/2FA/passkeys, edge-native |
| SQL optimization | SQL Expert (SK-117) — strategic indexes, query planning |
| PostgreSQL admin | PostgreSQL Expert (SK-123) — optimization, extensions |
| API design | API Designer (SK-120) — REST, OpenAPI 3.1, RFC 7807 errors |
| Supabase / Stripe integration | Context7 docs (no dedicated active skill; archived experts restorable from ARCHIVE-DIRECTORY) |
| **Testing & Quality** | |
| Unit/component test | Vitest (SK-056) + Testing Library |
| E2E browser test | playwright-cli (anthropic-skills symlink) |
| AI-powered E2E test | `mobile` MCP for device flows (e2e-testing skill archived — ARCHIVE-DIRECTORY §v10) |
| Test-first development | `rules/RULES-TESTING.md`, path-scoped (tdd skill archived — restore on demand) |
| Debug systematically | CLAUDE.md Debugging rule: observe → hypothesize → verify → fix |
| Design QA pipeline | `impeccable polish` mode (SK-080 folded into SK-102) for final-pass craft work; wave-based audits follow CLAUDE.md Wave-Based Fixes (audit skill archived) |
| Pre-flight UI diff vs design reference | Design Check (SK-127) — MANDATORY before UI work against Stitch/Figma/screenshot |
| Verify before claiming "done" | Ship Verify (SK-128) — MANDATORY for build/deploy/ship claims |
| **Native & Cross-Platform** | |
| Mobile screen design / review | Tactile (SK-134): `tactile craft` to build, `tactile review` to critique — HIG, Material 3, RN translation traps |
| Build/dev/test a Tauri app | Tauri MCP (archived Tauri Desktop bundle SK-088 restores on demand) |
| Expo / React Native | expo-* + react-native symlinked skills (see `skills/SYMLINKS.md`) |
| **Workflow & Tools** | |
| Map a codebase (graph) | Graphify (SK-109) for mixed corpora; CRG MCP for code (`.code-review-graph/graph.db`) |
| Multi-agent orchestration | Two lanes (CLAUDE.md): Workflow tool for deterministic fan-out; council (subagents/agent-teams) for high-stakes calls |
| Deep research pipeline | deep-research skill — built-in fan-out + adversarial-verify harness |
| Deploy to Vercel | `/verified-deploy`, or the deploy-to-vercel skill (`skills/SYMLINKS.md`) |
| Build MCP server | `anthropic-skills:mcp-builder` (ecosystem symlink; local link archived) |
| Apply themes | theme-factory (anthropic-skills symlink) — 10 presets + custom |
| Manage wiki | wiki-manage (SK-101) — ingest/query/lint Obsidian vault |
| PowerPoint → PDF | PPTX → PDF (SK-132) — the `pptx-to-pdf` skill, COM/LibreOffice render (its command twin retired v10.30.0) |

---

## Slash Commands

### Git & Shipping
- `/ship` — Commit, push, and open a PR (the commit-commands plugin is disabled since 10.29)

### Session
- `/done` — Wrap up, reflect, end session · `/done compact` — checkpoint before a context compaction (ex compact)
- `/continue` — Restore interrupted work from the handoff or STATE.md (ex resume)
- `/loop-prompt` — Build an unattended overnight/continuous loop prompt: one question (full bypass or safe), sets overnight mode, bakes in the autonomous decision policy (v10.69)
- `handoff` skill (SK-110) — build, test, commit, push, handoff doc; `/done` runs it
- `/audit [target]` — Read-only audit: numbered findings + proof command each; waits for `implement <numbers>` before any fix (2026-08-19, from the insights report's excessive-changes friction)
- `/health` — System + project integrity check
- `/observe` — 7-section ATLAS dashboard (tool health, safety, skill usage, schedules, action graph, cleanup, delegation)
- `/system-doctor` — Unified validator scoreboard (runs every validator in the `scripts/lib/validators.js` manifest)
- `/system [list|show <name>|detect|deactivate|<name>]` — Capability Systems: list/inspect/detect/deactivate domain bundles (see `systems/REGISTRY.md`)
- `/system:activate <name>` — Activate a Capability System for this folder (marker + digest + knowledge view; persists across sessions here, sliding 14d TTL)
- `/system:new <name>` — Scaffold a new Capability System overlay manifest (the extensibility recipe)
- `/review-proposals` — Review the sous-chef's proposal queue (`proposals/`) and the latest drift proposal, the ONLY self-modification path — approve/reject/defer each, then apply (A4, v9; the drift-fix command was merged in here in v10.51)
- `/verified-deploy` — Deploy with auto production verification

### Memory & Knowledge (one read door, one write door — v10 U3)
- `/recall [query]` — **the** lookup front door: unified retrieval across ALL knowledge layers (vault, atlas-kg, graphify, hot/index catalog, session working set) with deterministic rank fusion + Ollama semantic layer; `--json`, `--no-semantic` flags (v8.5)
- `/recall --deep [query]` (alias `/deep-recall`) — deep tier: semantic search over the ENTIRE vault incl. session-log/handoffs/transcripts; use when /recall comes up thin
- `/remember [fact]` — **the** capture door: routes a fact/error/preference to the right vault location per `config/routing-rules.yml` (engineering entries are appended through `scripts/knowledge-append.js` — global id, metadata line, re-validation — per the protocol in `scripts/progressive-learning/KNOWLEDGE-WRITE.md`)
- `/reflect` — Capture session knowledge into `wiki/engineering/*` + `wiki/personal/*`
- `/analyze-mistakes` — Audit recent failures and error patterns from `wiki/engineering/errors.md`

> Retired in v8.0.0 (2026-05-14, brain consolidation): "dream", "memory-rebuild", "memory-promote-to-wiki" (files at `~/.claude/_retired_commands/`). Retired in v10 (2026-07-20, → `skills/_archived/retired-commands/`): init-memory (targeted the retired memory dir), learn (→ /remember), memory-search + wiki-query (→ /recall), memory-review (→ /reflect + /review-proposals), memory-health (→ /wiki-lint), parallel-audit (audit skill archived). Retired in v10.30.0 (2026-11-05, → `skills/_archived/lifecycle-commands/`): resume (→ /continue), new (→ /task), compact (→ /done compact), handoff (→ the handoff skill), skill-review (targets removed in v4/v8), pptx-to-pdf (→ the pptx-to-pdf skill).

### App-dev shortcuts
- `/new-web` — New web project
- `/new-mobile-app` — Scaffold Expo + Supabase mobile project
- `/new-desktop-app` — Scaffold Tauri desktop project

### Archived workflow families (v10, 2026-07-20)
The `flow:*` (19 commands) and `hackathon:*` (10 commands) families are retired and not part of this copy — zero / 1 use across all sessions. The manifest hook auto-offers a restore when a repo contains `.flow/state.yaml` or `.hackathon/`; manual restore recipes in `ARCHIVE-DIRECTORY.md` §v10.

### Locally-authored namespaced commands

These are local command files at `commands/<namespace>/...` using `:`-separated namespaces (NOT shipped by any enabled plugin — none of `cctools`/`infra-showcase` appear in `settings.json#enabledPlugins` or the plugin registry). They are real and dispatchable; the namespace is organizational only.

- `/cctools/aichat:recover-context` — Strategically explore the most recent parent session from the session lineage to reconstruct the last task's context (uses `session-searcher` sub-agent or `aichat:session-search` skill).

Archived 2026-11-13 (v10.44, audit #12) to `_archived/commands-2026-11-13/`: `app-dev-upgrade.md` (its ledger says the loop is complete), `cctools/voice/speak.md` (voice was never configured), and `infra-showcase/` with `dev-docs.md`, `dev-docs-update.md`, `route-research-for-testing.md` (they read files nothing writes). Move a file back under `commands/` to restore it.

---

## Security Skill Triggers

| Trigger | Skill | Action |
|---|---|---|
| Reviewing any PR/diff | `differential-review` | Risk classification, attack scenarios, blast radius |
| Before marking feature complete | `sharp-edges` | API footguns, dangerous defaults, fail-open patterns |
| Auditing secrets/config | `insecure-defaults` | Hardcoded secrets, weak defaults, fail-open detection |
| Found a vulnerability | `variant-analysis` | Search for similar bugs (ripgrep → Semgrep → CodeQL) |
| Writing auth/crypto code | `insecure-defaults` + `sharp-edges` | Both skills, layered |

---

## DevOps

No generator / validator skill pairs are installed (the 16 names listed here until v10.45 existed nowhere on disk). Live capability: the `github-actions` skill (hardened CI baseline), and the `terraform-engineer`, `devops-engineer` and `kubernetes-specialist` references under `skills/fullstack-dev/`.

---|---|---|
| terraform-generator | terraform-validator | Multi-file TF project + Checkov scan |
| dockerfile-generator | dockerfile-validator | Multi-stage Dockerfile + Hadolint |
| github-actions-generator | github-actions-validator | Workflow with pinned SHAs + minimal permissions |
| k8s-yaml-generator | k8s-yaml-validator | Manifests with labels, limits, probes |
| helm-generator | helm-validator | Chart with values, templates |
| bash-script-generator | bash-script-validator | Script with strict mode, logging, traps |
| ansible-generator | ansible-validator | Playbooks with roles |
| makefile-generator | makefile-validator | Makefile with standard targets |

---

## Language/Framework Skill Routing

| Language/Framework | Skill ID | Key Enforcements |
|---|---|---|
| TypeScript | SK-116 | Strict TS, proper generics, type safety |
| React/Next.js | vercel-react-best-practices (`skills/SYMLINKS.md`) + Context7 | Server components, hooks patterns |
| SQL/PostgreSQL | SK-117 + SK-123 | EXPLAIN before optimizing, strategic indexes |
| API Design | SK-120 | REST principles, OpenAPI 3.1, RFC 7807 errors |
| Supabase | Context7 (`resolve-library-id` → `get-library-docs`) | Auth, RLS, Edge Functions, TypeScript types (archived Supabase Expert restorable) |
| Stripe | Context7 | Checkout, Subscriptions, Webhooks (archived Stripe Expert restorable) |

---

## Reflexion Auto-Refine Triggers

- Cyclomatic complexity > 10
- Nested depth > 3 levels
- Function length > 50 lines
- Duplicate code blocks
- No error handling / no input validation

---

## Council Protocol and Delegation Brief (v10.22)

**Delegation brief.** Every Agent, Council-member and Workflow prompt states five things (after agentic-stack's upstream `protocols/delegation.md`, Apache-2.0 — not vendored here; re-implemented):
1. **Goal:** what success looks like, in one sentence.
2. **Context:** only what the subagent can't find itself (paths, decisions already made, what was ruled out).
3. **Constraints:** what it must not do (files it may not edit, no installs, read-only, no network).
4. **Return format:** the exact shape the parent will parse (numbered findings, headings, JSON).
5. **Budget:** a rough cap on tool calls or time, and to stop and report partial results at the cap.

Delegate only for 3+ independent subtasks, 20k+ tokens of context the parent doesn't need, or a different permission scope. Never delegate a single decision, or work whose context mostly overlaps the parent's. Nesting stops at depth 3.

**Brief-writing rules (v10.71; for subagent briefs, skill and prompt rewrites, long workflows):**
- **Name the likely failures** and give each its exit: "not enough info" → report what is missing and wait; "bad or contradictory data" → stop and report, never guess past it.
- **Show one example of good output** instead of a persona ("you are a senior X").
- **A rewrite of a prompt or skill keeps a replay set** (inputs plus the outputs they must give) and ships only when the new version matches the whole set.
- **The model judges, a script makes it exact:** counts, sorting, dedupe, formatting and diffs go to code, not to the model.
- **Long workflows write each stage's result to a file**, so a cut or crash resumes from the last stage instead of restarting.
- **Subagent briefs carry persistence, plan and reflect cues:** keep going until the goal is met or the budget runs out, plan before the first tool call, check the result against the goal before returning. Local-LLM templates get these only after an A/B, since phrasing moved small-model accuracy more than templates did (`skills/RULES-LOCAL-LLM.md` § Phrasing beats templates).

**Council (CLAUDE.md Lane 2), how drafts are ranked and combined** (after karpathy/llm-council's three stages; no license upstream, so the idea only):
1. **Drafts.** 2–4 subagents, one lens each (simplicity / risk / maintainability / attacker), the same brief, independent: no member sees another's draft.
2. **Anonymize.** Strip the lens names and label the drafts `Response A`, `Response B`, … in shuffled order.
3. **Rank.** Every member gets ALL drafts, its own included. It writes "does well / does poorly" notes per draft first, then ends with a strict block ranked on "best answer to this decision", not generic accuracy:
   ```
   FINAL RANKING:
   1. Response C
   2. Response A
   ```
   Parse the last `FINAL RANKING:` block. If it's malformed, fall back to the order of the `Response X` labels in the text, and say so.
4. **Aggregate.** Mean rank position per draft (lower is better) plus the count of first places. Show the table.
5. **Chairman (the main session).** Read the drafts, the raw critiques and the table; weigh where members agree and where they split. Synthesize one answer that names what came from which draft and which dissent was overruled, and why.

---

## MCP Server Patterns

### GitHub MCP
- `issue_read` / `list_issues` — issues with comments, labels
- `pull_request_read` — PR details, diffs, review comments
- `search_code` — find patterns across all GitHub repos
- **Prefer over** `gh` CLI for reads; use `gh` for complex local git workflows

### Context7 MCP
- `resolve-library-id` → `get-library-docs` — ALWAYS check before framework advice
- Use `topic` parameter to focus; set `tokens` 20000+ for comprehensive coverage

### Neon MCP (PostgreSQL)
- `prepare_database_migration` → `complete_database_migration` — safe migration with temp branch
- `describe_table_schema` — schema exploration

### Claude Browser MCP (`mcp__Claude_Browser__*`)
_Renamed 2026-07 from `Claude_Preview`; `preview_start`/`preview_logs`/`preview_stop` survive, the read/interact verbs were renamed._
- `preview_start` → `computer` (`action:"screenshot"`) — visual verification
- `javascript_tool` — evaluate JS / read computed CSS (more accurate than screenshots; was `preview_eval`/`preview_inspect`)
- `read_page` — accessibility tree for text/structure (was `preview_snapshot`)
- `computer` (`left_click`) / `form_input` — interact with running app (was `preview_click`/`preview_fill`)
- `read_console_messages` / `read_network_requests` — console + network reads (was `preview_console_logs`/`preview_network`)

### Vercel MCP
- List deployments, read build logs, manage env vars, inspect domains
- **Prefer over** `vercel` CLI for reads; use CLI for `vercel deploy`
- Works on all Vercel plans including free Hobby

### Lighthouse MCP
- Run full Google Lighthouse audit on any URL (runs locally, no API key)
- Returns: Performance, Accessibility, SEO, Best Practices scores + specific recommendations
- Includes axe-core accessibility violations
- Use after deployment for quality metrics, or in the design QA pipeline (`impeccable` polish mode) for runtime data

### Firecrawl MCP
- Extract clean LLM-ready markdown from any webpage (strips nav, ads, scripts)
- **Second choice since v8.20.0**: crawl4ai `crwl` covers scrape/crawl free with no credit ceiling — `crwl "<url>" -o markdown -b ignore_https_errors=false` (crwl is on PATH; the flag keeps TLS certificate checks on); reach for Firecrawl when crawl4ai is unavailable or for `firecrawl_search` (no local equivalent)
- **Prefer over** Chrome MCP `get_page_text` for research/content extraction
- **Prefer** Chrome MCP for interactive page testing
- Free tier: 500 credits; self-hostable for unlimited free usage

### UI Component MCPs
- **21st.dev (`@21st-dev/magic` shim → 21st MCP)**: catalog search over 21st.dev components/themes/templates, `get_theme` token CSS, `search_logo` brand SVGs, `get_component` source. Free tier meters ONLY `get_component` at **2/day** (verified 2026-08-18); AI generation is paid
- **HeroUI**: Official component docs, props, theme tokens, source code (free, formerly NextUI)
- **Aceternity UI**: Animated landing page components — search, browse, install info (free)
- **Iconify**: 200K+ icons from 200+ icon sets — one-stop icon search (free)
- **shadcn**: Copy-paste primitive components (existing)
- **MagicUI**: Animated component search/browse (existing)
- **Relume Library MCP** (`relume-library-mcp.relume.io/mcp`): **paid-plan only — do not add.** The free path is manual: 30 free React sections copied from `relume.ai/react/free-components` into a `RELUME.md` catalog at the PROJECT's repo root (per project; none exists in `~/.claude/`) (pattern + caveats: wiki/web-dev/resources.md § Relume free tier)

### Tauri MCP
- `tauri dev` / `tauri build` / scaffold / plugin management
- Architecture guidance: SK-088 tauri-desktop is archived — restore on request (`mv skills/_archived/tauri-desktop skills/tauri-desktop`)

### Maestro MCP (cut 2026-04-27 — not installed)
- Write, run, and auto-heal mobile E2E test flows (YAML)
- Windows: Android via WSL2 only (iOS requires macOS)
- Complements `mobile` MCP (device interaction) with structured test authoring

### Statsig MCP (disabled 2026-07-14 — not installed)
- Feature flags, A/B experiments, metrics (remote HTTP, no local binary)
- Free tier: 50M events/month

### Canonical Integrations (when duplicates exist)

| Capability | Canonical | Alternative |
|---|---|---|
| Figma | Figma Dev MCP | Canva MCP (only for Canva-native) |
| Firebase | Firebase Plugin | Firebase via MCP_DOCKER |
| Context7 | Standalone MCP | Via MCP_DOCKER |
| Browser | Chrome MCP (interactive) | Claude Browser pane (preview of local dev servers) |
| Code search | Grep/Glob (local) | GitHub `search_code` (cross-repo) |
| Web research | crawl4ai `crwl` CLI (free local extraction, no credit ceiling — v8.20.0) | Firecrawl MCP (500 credits; unique: `firecrawl_search`), Chrome MCP (interactive), WebFetch (raw HTTP) |
| Component sourcing | 21st.dev catalog (`search` → `get_component`, 2 free retrievals/day) | shadcn + manual composition. AI text-to-component (`generate`) is paid — not a free route |
| Component docs | shadcn + HeroUI + Aceternity MCPs | Context7 (Mantine, Chakra, Ark, Base UI, etc.) |
| Performance audit | Lighthouse MCP (runtime) | `impeccable` review mode (static) |
| Deployment mgmt | Vercel MCP (reads) | `vercel` CLI (deploys), Netlify MCP (Netlify sites) |
| Feature flags | none installed (Statsig MCP was disabled 2026-07-14) | Statsig (free 50M events), ConfigCat (10 flags free), LaunchDarkly (paid) |
| Visual regression | Claude Browser screenshots (manual) | Lighthouse visual-diff snapshots |
| Desktop build | Tauri MCP (execution) + SK-088 (knowledge) | Electron MCP (if Electron project) |
| Mobile E2E | `mobile` MCP (device automation) | Maestro MCP (cut 2026-04-27; re-add steps in INSTALLED.md) |

### P2 — Evaluate When Needed

| Resource | Install command | When |
|----------|----------------|------|
| Apollo MCP (GraphQL) | `claude mcp add apollo-graphql -- npx -y @apollo/mcp-server` | GraphQL project |
| k6 MCP (load testing) | `winget install k6` + configure per k6 docs | Pre-production launch |
| Google Play Store MCP | See `github.com/devexpert-io/play-store-mcp` | Android app ready for store |
| App Store Connect MCP | See `github.com/yuraist/appstoreconnect-mcp` | iOS app ready ($99/yr Apple Dev) |
| Electron MCP | See `github.com/kanishka-namdeo/electron-mcp` | Electron project (not Tauri) |
| Dart & Flutter MCP | `dart pub global activate dart_mcp_server` | Flutter project |
| Auth0 MCP | See official Auth0 MCP docs | Enterprise SSO (Supabase Auth insufficient) |
| Grafana MCP | `claude mcp add grafana -- npx -y @leval/mcp-grafana` | Infra metrics to monitor |
| Amplitude MCP | `claude mcp add -t http Amplitude "https://mcp.amplitude.com/mcp"` | PostHog insufficient |

---

## Built-In Skills (File Triggers)

| Trigger | Skill | What It Does |
|---|---|---|
| `.docx` files | `docx` | Create, read, edit Word docs |
| `.pdf` files | `pdf` | Read, merge, split, OCR, fill forms |
| `.pptx` files | `pptx` | Create, edit slide decks |
| `.xlsx`/`.csv` files | `xlsx` | Open, edit, create spreadsheets |
| "build a website" | `impeccable` | Production-grade frontend |
| "test the web app" | `playwright-cli` skill (account-synced) or the Playwright MCP | Browser automation, UI verification |
| "build an MCP server" | `mcp-builder` | MCP servers in Python or Node |
| "create a skill" | `skill-creator` | Claude Code skill creation |

---

## Self-improvement loop (v10.52–10.58)

How the system learns from its own mistakes and from what the user tells it. Three parts, each with one command to look at it and one to take a wrong thing back.

**1. Mistakes → lessons that answer at the moment of the repeat.** A vault entry (`wiki/engineering/errors.md` and its three siblings) may carry a line `**Trigger**: [tool=<regex> ]error|command=/<regex>/ :: <advice>`. When a tool fails with matching text, the advice is shown to the session then and there (`KNOWN ERROR (KNOWLEDGE-NNN…)`); a `command=` trigger shows it before a Bash or PowerShell command runs. Every match is counted in `logs/lesson-hits.jsonl`, so a lesson is measurably `recurring` (3+ repeats in 30 days: the advice is not working, harden it), `quiet` (the mistake stopped) or `never` fired.

| Do | Command |
|---|---|
| Did each lesson recur or stop; which failures repeat with no lesson | `node ~/.claude/scripts/lessons.js report` |
| Add a trigger to an entry / take it out again (the entry stays) | `node ~/.claude/scripts/lessons.js add KNOWLEDGE-NNN "<trigger>"` · `lessons.js drop KNOWLEDGE-NNN` |
| Which lesson would fire on a text | `node ~/.claude/scripts/lessons.js test "<error text>"` |

**2. What the user wants → instincts.** `wiki/engineering/instincts.md` holds short rules injected at session start (top 6 at confidence 0.70 or more). Two sources: corrections mined from transcripts, and rules the user wrote down in two or more places (feedback memories of different projects, `personal/feedback/`, `engineering/preferences.md`). Three places inject, two stay a candidate, one statement is never promoted. Each row names its evidence and decays 7% a week without new evidence.

| Do | Command |
|---|---|
| All rows with their sources | `node ~/.claude/scripts/instincts.js list` |
| The evidence behind one rule | `node ~/.claude/scripts/instincts.js why "<words from the rule>"` |
| Remove a wrong rule for good | `node ~/.claude/scripts/instincts.js retire "<words from the rule>" --reason "..."` |

**3. The weekly self-upgrade task** (`scheduled-tasks/weekly-self-upgrade`, Wednesdays about 10:00, unattended). It reads the repeating failures that have no lesson, writes up to 2 lessons with a trigger, sets the rest aside for the user, and writes a short report to `wiki/personal/self-upgrade/YYYY-MM-DD.md` (a pointer lands in `wiki/personal/suggestions.md`, which session start shows).

- **Applied without asking, and only this:** a new lesson with an `error=` trigger, or a trigger attached to an existing lesson. Conditions, checked by `scripts/self-upgrade.js`, not by the session: doctor green before; the trigger replayed on `logs/tool-failures.jsonl` matches 3 or more of the candidate's failures and at least 80% of everything it matches; the vault validates after the write; at most 2 a run. The file is copied to `backups/self-upgrade/<run>/` first and restored if a check fails; if the doctor is red at the end, the run's triggers are taken out again. Every change is a row in `logs/self-upgrade.jsonl` with the file's sha256 before and after.
- **Never applied by the task:** `CLAUDE.md`, `settings.json`, hooks, scripts, skills (edit, archive, merge), scheduled tasks, and `command=` triggers. Those become a proposal (`/review-proposals`) or a line under "Waiting on you" in the report.
- **Not duplicated here:** weekly-maintenance still runs the preference mining, instinct sync and scorecard; weekly-validator-sweep still owns the doctor trend; monthly-evolution-report still owns the `CLAUDE.md` diff proposals.

| Do | Command |
|---|---|
| Read the last report | open the newest file in `wiki/personal/self-upgrade/` |
| What was changed automatically | `node ~/.claude/scripts/self-upgrade.js log` |
| Take one change back | `node ~/.claude/scripts/self-upgrade.js undo "<id>"` (the id is in the report and the log) |
| Run it now | the task's "Run now" button, or by hand: `self-upgrade.js scan`, `show <n>`, `add-lesson …` or `skip <n> "<why>"`, `finish` |

**4. Reliability trend and canary.** The same task first runs `scripts/reliability-trend.js record --tests --recall`: one row a week in `logs/reliability-trend.jsonl` with the doctor result, test counts, recall eval score, router time (p50/p95), session-start context size (median tokens of the first request of each new session), lesson and proposal counts. `check` compares the row with the one before and flags a drop (doctor failure, failing or fewer tests, recall down, a router's p95 up by half and 100 ms, session start up 10%); a flag becomes one proposal and a line under "Waiting on you". The weekly scorecard (`wiki/personal/scorecard/`) shows the same numbers in its Reliability section.

| Do | Command |
|---|---|
| The trend, newest last | `node ~/.claude/scripts/reliability-trend.js show` |
| Did anything drop since last time | `node ~/.claude/scripts/reliability-trend.js check` |

The proposal queue holds 5 open proposals. When it is full, a detector's new proposal replaces the open one of the type the user approves least; a decision that only the user can make (a manual spec) is never pushed out by a detector.

**5. Change history (v10.58).** `scripts/atlas-history.js` keeps a local git history of the system's own code and config in `~/.claude-history.git`. The git directory is outside `~/.claude`, so Claude Code does not treat the folder as a repository. Only allow-listed folders are tracked (hooks, scripts, commands, skills, scheduled-tasks, rules, agents, systems, config and the top-level docs and `settings.json`); transcripts, memory, logs, caches, backups, plugins and credential files never are. Every checkpoint scans what it commits and leaves out any file with a credential-shaped string (`LEFT OUT` in its output). A placeholder that only looks like a credential (a sample database URL in a skill doc) is pinned by the SHA-256 of its exact text in `config/history-exceptions.json` (v10.60), so its file is tracked; any other credential-shaped string in that file keeps it out again, and an unreadable list allows nothing. There is no remote and a push is refused. `weekly-maintenance` makes a checkpoint each week (step 10b); make one by hand before a risky change.

| Do | Command |
|---|---|
| Save the current state | `node ~/.claude/scripts/atlas-history.js checkpoint -m "<why>"` |
| What changed since the last checkpoint | `node ~/.claude/scripts/atlas-history.js status` (files) or `diff` (line counts) |
| Past checkpoints | `node ~/.claude/scripts/atlas-history.js log` |
| An old version of a file | `node ~/.claude/scripts/atlas-history.js show <rev> <path>` (prints it; nothing is overwritten) |
| Check it is still local and clean | `node ~/.claude/scripts/atlas-history.js verify` |
| A file is `LEFT OUT` for a placeholder | `node ~/.claude/scripts/atlas-history.js allow <path>` shows each match masked; read them, then add `--apply` to pin. Never pin a working credential, and never run this in a scheduled task |

**Firecrawl switches to crwl by itself (v10.58).** `hooks/firecrawl-402-gate.js` denies a Firecrawl call, with the `crwl` and WebSearch alternative in the message, in three cases: Firecrawl answered "no credits" in this session; it did so in any session in the last 24 hours (`cache/firecrawl-down.json`; after 24 hours one call is tried again, so a top-up is picked up); or it failed in this session with a rate limit, server error, timeout or network error. A bad-input error or a site Firecrawl does not support switches nothing.

**Hook commands in exec form (v10.58).** The nine hooks that run per tool call, per prompt or per turn are started as `"command": "node", "args": ["C:/Users/<you>/.claude/hooks/<file>.js"]`: no Git Bash in between, about 60 ms less per run (pre-tool for Read 133 → 72 ms, post-tool 150 → 99, prompt 221 → 155). A Bash call gains nothing (166 ms either way): with no shell `HOME` is unset, and the safety gate then asks Git Bash for the alias list as its design requires. Exec form needs an absolute path (no `~`). Session-level hooks stay in shell form.

---

## Key Files

| File | What it does |
|---|---|
| `CLAUDE.md` | Master instructions (self-contained) |
| `SYSTEM_CHANGELOG.md` · `SYSTEM_CHANGELOG-ARCHIVE.md` | Change entries: the live file keeps the newest 12 entries (`scripts/changelog-rotate.js`, run by weekly-maintenance); the archive holds every older one |
| `docs/_archived/MEMORY-SYSTEM-GUIDE.md` | Pre-v8 memory-system guide (28 KB, zero runtime readers) — archived 2026-11-06; the live memory model is ARCHITECTURE.md § Persistence Layer Boundaries + Cache Tiers |
| `settings.json` | Hooks, permissions, env vars |
| `skills/ACTIVE-DIRECTORY.md` | Active skill index (54 skills: tier split lives in the directory header) |
| `skills/ARCHIVE-DIRECTORY.md` | Archived skill index (empty in this copy) |
| `hooks/post-tool-monitor.js` | Central PostToolUse telemetry hub |
| `hooks/context-guard.js` | PreToolUse context + security enforcer |
| `hooks/context-thresholds.json` | Shared threshold config (single source of truth) |
| `hooks/lib/{slug,session,git,ollama}.js` | v8.5 shared libs — canonical slugs/matching keys, session-state readers, git snapshot, ONE Ollama wrapper + system-wide circuit breaker (`cache/ollama-breaker.json`); v10.16 adds `ollamaChat`/`listResident`/`warmModel` and the shared `DEFAULT_NUM_CTX`/`KEEP_ALIVE` |
| `hooks/lib/{local-llm-config,digests}.js` + `config/local-llm.default.json` | v10.16 local-LLM pipeline config (global default + per-project `.claude/local-llm.json`) and the pre-digest queue/lookup glue |
| `scripts/{crun,digest-worker,draft-commit,local-llm-warm,mcp-startup-probe}.js` · `bin/crun` | v10.16 pipeline tools — chatty-command digests, background pre-digests, commit drafts, warm-up, MCP cold-start probe |
| `local-llm/routing.json` | Eval-gated model per task (nightly `run-evals.mjs --routing`); consulted when a task call names no model |
| `scripts/recall.js` + `scripts/recall-embed-index.js` | `/recall` engine + its semantic index builder (refreshed weekly by weekly-graph-sync) |
| `scripts/recall-eval.js` | End-to-end recall eval: 34 real questions in `local-llm/evals/recall-e2e.json` → hit@1/3/8 + MRR; run before and after any change to recall ranking |
| `scripts/agent-hub.js` | Shared agent hub (`~/.agents/`, see its README): `status` compares the skill folders of Cursor, Codex, Antigravity, Gemini and Copilot with the originals; `link` shows a Claude skill in `~/.agents/skills`; `retire` swaps a copy for a junction (copy → `C:/tmp/trash`, dry run unless `--apply`); `prune <name...>` clears what a just-archived skill left in the hub and the agents' folders (dead junctions removed, copies → trash, dry run unless `--apply`) |
| `scripts/usage-stalled.js` | Lists sessions that stopped on a usage limit and have not moved since (from `logs/harness-events.jsonl`); `--mark <session>` records a resume, capped at 6 per 24 h. Run hourly by the `usage-resume` scheduled task, which sends each one "Continue". |
| `systems/` + `systems/registry.json` | Capability Systems overlay manifests + derived machine index (v8.6) |
| `scripts/{validate-systems,systems-registry,knowledge-view}.js` + `scripts/lib/system-manifest.js` | Systems validator · registry regen · per-domain knowledge views · shared manifest parser (v8.6) |
| `hooks/system-detect.js` | SessionStart Capability-System proposer (`SYSTEM:` advisory, bounded scoring, 24h throttle) (v8.6) |
| `hooks/capability-router.js` + `config/capability-index.json` + `config/capability-extras.json` | v10.32 situational capability awareness: deterministic prompt → `CAPABILITIES:` line (≤ 3 rows, ≤ 300 chars, per-session suppression) and the session-start `DOMAIN PACK (<system>)` line; the index (generated — DO NOT HAND-EDIT) holds one row per skill / command / system / MCP server / agent / script / archived skill; the extras file is the hand-tuned half (MCP servers, power scripts, trigger overrides) |
| `scripts/build-capability-index.js` | Builds the index (`--check` staleness, `--explain "<prompt>"` every row's score, `--report [--days 30]` suggestion → usage conversion joined with `logs/skill-usage.jsonl`); regenerated inline at session start when a source is newer |
| `scripts/prune-dead-scheduled-tasks.js` | Manual maintenance CLI — a way to delete dead scheduler entries in bulk (older than the `scheduled-tasks` MCP's `delete_scheduled_task`, which is now the first choice). Dry-run by default; `--apply` rewrites scheduler state after backing it up to `cache/`. Run `--apply` with the Claude desktop app CLOSED (the app overwrites scheduler state on its next write). Fail-closed. |

## External Token Optimization Tools

Complementary tools that reduce token burn at the transport layer (ATLAS reduces it at the architecture layer):

| Tool | What it does | Reduction | Install |
|------|-------------|-----------|---------|
| **Headroom** | Localhost proxy compressing context between client and API | ~34% | `github.com/chopratejas/headroom` |
| **RTK** | Rust CLI proxy compressing shell output (git, npm, build logs) | 60-90% | `github.com/rtk-ai/rtk` |

These stack with ATLAS: Headroom compresses API traffic, RTK compresses CLI output, ATLAS prevents unnecessary reads. All three together maximize weekly token budget.

## Hook Profiles

Control hook overhead via `ATLAS_HOOK_PROFILE` env var in settings.json:

| Profile | Hooks Active | Use When |
|---------|-------------|----------|
| `minimal` | context-guard, plus the safety modules no profile switches off (bash-safety-gate, shell-policy, the sensitive-file Read/Grep block) | Trivial tasks, quick edits |
| `medium` | All except tsc-check | Non-TypeScript work, faster feedback loop |
| `standard` | All current hooks (default) | Normal development |

Disable individual hooks: `ATLAS_DISABLED_HOOKS="post-tool-monitor,claudio"`

---

## Context Budget Cascade

Source of truth: `hooks/context-thresholds.json`

| Stage | Used % | Remaining % | What happens |
|-------|--------|-------------|-------------|
| Warning | 60% | 40% | Wrap up current task |
| Auto-continuation | 70% | 30% | Handoff file written for new session |
| Guard block | 78% | 22% | Agent, Bash, Write, Edit blocked |
| Critical | 85% | 15% | Stop immediately, save state |

## Claude Code cache and context facts (checked against the docs 2026-11-27)

Facts only; ATLAS sets none of these.

- **Prompt-cache TTL.** On a Claude subscription within plan usage, the main conversation gets a 1 h cache and everything else (subagents, workflows, forks, compaction) gets 5 min. With usage credits, an API key or a cloud provider, both get 5 min. Set the non-main bucket with the `subagentPromptCacheTtl` setting, the `CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL` env var, or `experimental: { cacheTtl: 1h }` in one agent's frontmatter; the values are `5m` or `1h` only (setting and env var v2.1.242+, frontmatter key v2.1.248+). A 1 h cache write costs more, so measure before raising it. Sources: code.claude.com/docs/en/prompt-caching#cache-lifetime, code.claude.com/docs/en/env-vars, code.claude.com/docs/en/sub-agents#supported-frontmatter-fields.
- **1M context off.** `CLAUDE_CODE_DISABLE_1M_CONTEXT=1` removes the `[1m]` model variants and holds 1M-default models to 200K. Source: code.claude.com/docs/en/env-vars.
- **`/export [filename]`** writes the conversation as plain text to that file (v2.1.327+ refuses an existing file); without a filename it opens a copy-or-save dialog. Whether it calls the model is not documented. Source: code.claude.com/docs/en/commands.
- **Statusline `refreshInterval`** (inside the `statusLine` object) re-runs the command every N seconds (minimum 1) on top of the event-driven updates. Without it the line can go quiet while the main session is idle. Source: code.claude.com/docs/en/statusline.
