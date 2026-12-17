---
id: SYS-DSGN
name: design-ui
title: Design & UI Craft System
domain: design
when_to_use: Visual/UX-heavy website work — landing pages, marketing sites, portfolios, brand-led UI where design quality IS the deliverable. Activate manually.
status: active
skills:
  - SK-102   # Impeccable — primary craft tool (craft/teach/brand/polish/motion review); since v10.30.0 also carries the design catalog (ex SK-133), polish pass (ex SK-080), Web Interface Guidelines (ex SK-034), motion review (ex SK-153), design-dna (ex SK-150), motion principles (ex SK-148), frontend-design (ex SK-005) in reference/
  - SK-127   # Design Check (pre-flight diff)
  - SK-042   # Web motion (GSAP unified) — CSS keyframes, Motion v12 springs, Lenis smooth scroll, GSAP core + ScrollTrigger/Flip/SplitText + full plugin catalog + SALA orchestration
  - SK-156   # Mascot — brand character router: svg-engine (animated SVG, logo/favicon export) · page-mascot · ip-as-logo · mascot-maker
  - SK-007   # Three.js (R3F) — only when 3D earns its place
  - SK-040   # Tailwind v4 @theme tokens
preferred_mcp: [lighthouse, Claude_Browser, Context7, MCP_DOCKER, vercel]   # shadcn + unsplash disabled 2026-11-05 (10.29 F14, _disabledMcpServers)
commands: [impeccable, new-web]
agents: []
rules: [RULES-GIT]
companions: []
---
# Design & UI Craft System

While this system is active:

- **Mockups are LOCAL. Claude Design was REMOVED 2026-08-31 — the MCP is deregistered; do NOT reach for `claude.ai/design` or tell the user to run `/design-login` / `/design-consent`.** New site or visual update → direction decided locally (costume tree, reference-sites, consultation), then build the exploration **here**: an **option board** per impeccable `reference/option-boards.md` — 3+ atomic variations on a stable-id board the user can point at ("more like 2a but with the serif from 1c"), opened in the preview pane. This was already the recommended path; removal just deletes the escape hatch. Genuinely lost: a shareable design link for human comment, and *Start from code* import — if ever needed, re-add the server first. The `ATLAS House Rules` design system and `compile-design-system.mjs` remain valid LOCALLY; only the `DesignSync` push is moot.
- **The gates are non-negotiable; the route is Claude's.** Design reference exists → `/design-check` (SK-127) gate FIRST. Real design work normally builds through `/impeccable craft` — Claude's default call in this system, not a turnstile — and **never** raw generic styling. Before presenting → run the deterministic audit (`skills/impeccable/reference/audit-rules.md` grep sheet, zero hits) + `lighthouse` (a11y/SEO ≥ 90 for public sites). Pre-ship → `/impeccable polish` (the polish pass, ex SK-080).
- **Three-layer precedence**: impeccable's procedure (font ritual, absolute bans, bold direction) is supreme; impeccable's design catalog (`reference/catalog/`, ex SK-133) supplies candidate palettes/pairings/styles as starting points only — any row with a reflex-banned font is rejected; the audit rules are the gate.
- **Real content always**: write actual copy from the brief before markup (impeccable reference/copywriting.md). Placeholder text at audit time = build failure.
- **Imagery**: run the decision tree in impeccable reference/imagery-and-assets.md; real attributed photography or deliberate no-imagery — never stock clichés or uncanny AI photos.
- **Motion**: gate every animation with motion-design.md § "Should this animate at all?". Scroll-driven motion (SK-042 ScrollTrigger) belongs on storytelling/marketing surfaces only, never product UI. Motion that already exists gets judged, not assumed good: `/impeccable motion review` (ex SK-153, `reference/motion-review/`) before presenting motion-heavy builds.
- **Component/icon sourcing — session connectors** (intentionally not in `preferred_mcp`; prefer when registered): 21st-dev magic (free: catalog `search`, `get_theme`, `search_logo`; `get_component` code is capped at 2/day — spend those on the hero/complex component. `generate` is paid, keep it denied), aceternity (animated sections), heroui (component docs), iconify (ONE icon family per project). An `unsplash` MCP is documented in INSTALLED.md (needs free API key) — use it for real photography when registered.
- **Screenshots**: Claude_Browser (preview pane) → playwright-cli skill → MCP_DOCKER browser tools (the design-check fallback chain).
- **Static art / posters**: use `anthropic-skills:canvas-design` (ecosystem symlink; the local duplicate was archived v8.14.0).
- New design knowledge: stamp `**Domain**: design` via /remember; a knowledge view unlocks once ≥5 entries exist.
