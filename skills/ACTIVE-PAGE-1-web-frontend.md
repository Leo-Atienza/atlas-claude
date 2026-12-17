# Active Skills — Page 1: Web, Frontend & Design

> These skills are always available. Load on-demand when a task matches their domain.

> **Stack target:** Next.js 16 + React 19 + Tailwind v4 + Vercel — exact pins & security floor live in `~/Documents/Wiki/wiki/web-dev/stack.md` (the authority; re-verify before asserting versions)

## Web Frameworks

| ID | Name | Path | Description |
|----|------|------|-------------|
| SK-031 | Next.js Upgrade Guide | `skills/next-upgrade/SKILL.md` | Upgrade to current stable 16.x: live security-floor check first (16.4.5 on 2026-11-14), `@next/codemod upgrade`, real transform names, Cache Components review |
| SK-040 | Tailwind v4 Web Setup | `skills/tailwind-setup/SKILL.md` | Next.js 16 + Tailwind v4 (Turbopack loader in new scaffolds, PostCSS for existing; `@theme`, dark mode, scrollbars, `@container-size`) |
| SK-116 | TypeScript Expert | `skills/fullstack-dev/typescript-pro/SKILL.md` | Strict TypeScript, generics, conditional types, type safety patterns |
| SK-145 | Clone Website | `skills/clone-website/SKILL.md` | Reverse-engineer/clone a live site section-by-section: browser MCP extracts CSS/assets/behavior → parallel builder agents rebuild it as a Next.js 16 + shadcn + Tailwind v4 codebase. Complements impeccable (original design). Clone only sites you have the right to; never for impersonation. |

> For Expo / React Native Tailwind setup, use `expo-tailwind-setup` instead — that's a different skill ID and lives on Page 3 (native).

## Data / Auth / AI (full-stack additions, 2026-05-15)

| ID | Name | Path | Description |
|----|------|------|-------------|
| SK-129 | Vercel AI SDK 7 | `skills/vercel-ai-sdk/SKILL.md` | streamText / generateText with `Output.object`, tools (`inputSchema`, `stopWhen`), `ToolLoopAgent` (durable `WorkflowAgent`), tool approval, `useChat` from `@ai-sdk/react` — Anthropic-first, provider-neutral |
| SK-130 | Drizzle + Neon | `skills/drizzle-neon/SKILL.md` | SQL-first TypeScript ORM (0.45; v1 still RC) + Neon serverless Postgres for Next.js 16 — RSC-safe queries, `updateTag` invalidation, push vs migrate, ATLAS Neon MCP tools |
| SK-131 | Better Auth | `skills/better-auth/SKILL.md` | Better Auth 1.7 — email + OAuth + 2FA + passkeys + organizations + SSO, `proxy.ts` protection, `auth` CLI, Drizzle adapter |

## 3D / WebGL

| ID | Name | Path | Description |
|----|------|------|-------------|
| SK-007 | Three.js (R3F + imperative) | `skills/threejs/SKILL.md` | Raw/vanilla Three.js + GLSL outside React: `reference/imperative.md` indexes 11 topic files (v10.51: threejs-imperative merged in). React Three Fiber 9 + Drei in Next.js 16 — verified SSR-safe install (`dynamic + ssr:false + 'use client'`), scene/GLTF/scroll recipes, perf defaults, common-bug table |

## Animation & Motion

| ID | Name | Path | Description |
|----|------|------|-------------|
| SK-042 | Web motion (GSAP unified) | `skills/gsap/SKILL.md` | The web-motion ladder, lowest rung first (v10.51: css-keyframe-animations, motion-animation and lenis-smooth-scroll merged in): CSS `@keyframes` catalog (`reference/css-keyframes.md`) · Motion v12 `motion/react` springs, layout, AnimatePresence, gestures (`reference/motion.md`) · Lenis smooth scroll on the GSAP ticker (`reference/lenis.md`) · the whole GSAP lane (merged SK-042+SK-044+SK-149, 2026-08-19): core tweens/timelines/utils · ScrollTrigger + React `useGSAP` + SALA orchestration & canvas frame-scrub · full plugin catalog (Flip, Draggable, SplitText, DrawSVG, MorphSVG, ScrollSmoother, Observer, …) · performance. Router SKILL.md loads only the reference/ file the task needs; scroll-motion placement per impeccable reference/scroll-storytelling.md |
| SK-154 | Diagram Design | `skills/diagram-design/SKILL.md` | Diagrams as files: 45 layout types with per-type references and a node/arrow budget, Mermaid/draw.io/Excalidraw import, `scripts/self_check.py` + `verify-geometry.py` before done. Style gate defaults to the project's impeccable tokens; Google Fonts link dropped from output. Inline Artifact diagrams stay with artifact-diagramming (cathrynlavery, MIT, SHA-pinned `550fd66e`) |
| SK-162 | Deck | `skills/deck/SKILL.md` | A presentation, pitch or talk; a deck to PowerPoint or PDF; a .pptx to redesign: `deck init`, author one HTML file per `reference/authoring.md`, loop `deck check` until it passes, Read `deck shots` sheet.png, then `deck pdf` / `deck pptx` (the PPTX is rendered by PowerPoint and diffed per slide). Every figure needs a claims-ledger source. Style via an impeccable option board of three title slides |
| SK-156 | Mascot | `skills/mascot/SKILL.md` | A mascot for a site or web app: read the router, then one lane. **svg-engine** is the default for product UI: an animated vector character in code (`mountMascot()` with states for loading / success / alerts, pointer-follow, `currentColor` theming, reduced-motion stills) plus SVG / transparent-PNG export for logo and favicon. **page-mascot** for an illustrated cursor-tracking React chibi; **ip-as-logo** for a generated logo character; **mascot-maker** for Unicode-block PNG/GIF/MP4. Placement, color and the "should this product have a mascot" call stay with impeccable. |

## Testing & Quality

| ID | Name | Path | Description |
|----|------|------|-------------|
| SK-056 | Vitest Testing Framework | `skills/vitest-testing/SKILL.md` | Fast unit testing + Testing Library + test pyramid patterns |

> Code review: the built-in `/code-review` (SK-115 retired 2026-11-06 — its pack was parked 2026-07-20; see ARCHIVE-DIRECTORY.md).

## Design Intelligence & QA Pipeline

| ID | Name | Path | Description |
|----|------|------|-------------|
| SK-102 | Impeccable (Craft) | `skills/impeccable/SKILL.md` | Distinctive, production-grade web UI: craft / teach / brand / polish / motion-review verbs; since v10.30.0 also holds the design catalog, design-dna, motion principles, motion review and the Web Interface Guidelines in `reference/` |

> **Design QA workflow**: Build (real copy first) → audit-rules grep sheet (zero hits) → fix → `/polish` (final pass) → ship. The deterministic detector pass lives at `skills/impeccable/reference/audit-rules.md`. (Pre-v7.0.2 critique/audit stages were absorbed into `/polish` after `design-audit/` and `design-critique/` were archived.)

## Security (Always Active on PRs)

| ID | Name | Path | Description |
|----|------|------|-------------|
| SK-112 | Sharp Edges Scanner | `skills/trailofbits-security/plugins/sharp-edges/skills/sharp-edges/SKILL.md` | API footguns, dangerous defaults, fail-open patterns |
| SK-113 | Differential Risk Review | `skills/trailofbits-security/plugins/differential-review/skills/differential-review/SKILL.md` | Risk classification on diffs, attack scenario generation |
| SK-114 | Insecure Defaults Detector | `skills/trailofbits-security/plugins/insecure-defaults/skills/insecure-defaults/SKILL.md` | Hardcoded secrets, weak crypto defaults, fail-open detection |
