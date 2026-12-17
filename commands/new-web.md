# /new-web — Start a new web project

You are handling: **$ARGUMENTS**

> **This is an INTERNAL procedure, not a command the user types.** They say
> "create a website" in plain language — recognizing that ask is the trigger, and Claude runs
> this file automatically as the new-site door (the sibling door, "upgrade/improve this
> website", routes through the chef loop + retrofit instead). Never answer that ask by
> suggesting they run `/new-web`.

Execute autonomously from start to finish. This is the fast path for web projects — the user's primary workflow.

---

## Step 0 — Framework check (10 seconds, do not skip, do not over-think)

**Next.js is the default and stays the default.** Scaffold it without asking for anything app-shaped: dashboards, authed surfaces, client state, real-time, anything where the app *is* the product.

**Raise Astro with the user — one sentence, then wait — only if ALL of these hold:**
- the build is content-shaped (docs site, blog, marketing page, portfolio, content e-commerce), AND
- interactivity is a handful of discrete widgets, not a live app surface, AND
- nothing needs per-request auth.

Ask like this: *"This is content-shaped — Astro would ship zero baseline JS here vs Next's hydration. Want Astro or stay on Next?"* Default to Next if they don't care or don't answer.

**If they pick Astro:** `npm create astro@latest` — then **stop and say so plainly**: Steps 1a/1b below (token seeding, professional baseline, `check:contrast`) are written against `create-next-app`'s `app/globals.css` + Tailwind layout and have **not** been ported or tested for Astro. Adapt them by hand, verify each gate actually runs (canary first — KNOWLEDGE-099), and do not claim the baseline landed until `web-preflight.mjs` has genuinely been made to work against the Astro output. Read [[build-workflow]] § *Astro 7 breaking-changes checklist* and [[stack]] § *Astro security* before writing a line, then check the live advisory list (<https://github.com/withastro/astro/security/advisories>) and install the head: as of 2026-11-14 every published core advisory has a patched version (a critical image-optimization RCE is fixed in 7.2.8; head 7.4.12), so an old pin is the risk. There is also one silent rendering trap. Most advisories are SSR-surface, so **prefer static output** unless SSR is genuinely required; if it is, `/_image` (CVE-2025-59837, public PoC) is the first thing to lock down.

Routing rationale: [[capability-map]] § Astro. Framework facts: [[Astro]].

## Step 1 — Scaffold the project

If no project directory exists yet, scaffold with the user's preferred stack (Next unless Step 0 diverted):

```bash
npx create-next-app@latest <project-name> --typescript --tailwind --eslint --app --src-dir --import-alias "@/*"
```

After scaffolding, `cd` into the project directory.

### What the scaffold gives you (checked by running `create-next-app@16.4.6`, 2026-11-14)

| Package | Scaffold writes | Notes |
|---|---|---|
| `next` | `16.4.6` (exact) | Security floor is **16.4.5** (15.x: 15.5.29). Anything lower has unpatched critical RCEs: see the `next-upgrade` skill, which reads the live advisory list. |
| `react` / `react-dom` | `19.3.0` (exact) | **One patch behind**: 19.3.1 carries the fix for the critical React Server Components advisory of 2026-10-14. |
| `tailwindcss` + `@tailwindcss/turbopack` | `4.3.3` (exact) | The Turbopack loader, wired in `next.config.ts`. There is **no** `postcss.config.mjs`: do not add one (`tailwind-setup` skill). |
| `typescript` | `^5` | Next 16.3+ also type-checks with TypeScript 7. |

`next.config.ts` also arrives with **`cacheComponents: true`** and `partialPrefetching: true`, and the scaffold writes an `AGENTS.md`. Cache Components changes the rules of every page: route segment configs (`dynamic`, `revalidate`, `fetchCache`) are errors, the edge runtime is not supported, and uncached data read outside `<Suspense>` fails the build. To opt out, scaffold with `--no-cache-components`.

Always run this right after scaffolding (it lifts React to the patched release even when `next` is current), then confirm with `npm ls next react`:

```bash
npm install next@latest react@latest react-dom@latest
```

## Step 1a — Seed the impeccable design tokens (so the project is designed, not default)

Every new project starts from the impeccable starter tokens — one OKLCH `@theme` block (spacing, brand + brand-tinted neutral ramp, semantic roles via `light-dark()`, plus the typography / radius / shadow / z-index tiers the specs leave as prose). All default semantic pairings are WCAG-AA verified, so the build looks designed before a single component is styled. (Runtime-proven 2026-06-25: pastes clean into a fresh Next 16 + Tailwind v4 app, renders light/dark, retints from one hue, and passes a live axe AA pass across Chromium/Firefox/WebKit.)

Replace the scaffold's default `globals.css` (its throwaway `--background`/`--foreground` + `body` boilerplate conflicts with the token layer — overwrite, don't append) with the Tailwind import + the starter tokens + a token-wired body base:

```bash
# create-next-app --src-dir → src/app/globals.css; otherwise app/globals.css
GLOBALS=$(ls src/app/globals.css app/globals.css 2>/dev/null | head -1)
{ echo '@import "tailwindcss";'; echo; cat ~/.claude/skills/impeccable/starter-tokens.css; \
  printf '\nbody {\n  background-color: var(--color-surface);\n  color: var(--color-text);\n  font-family: var(--font-body);\n}\n'; } > "$GLOBALS"
```

Then seed the contrast gate with the canonical starter pairs, so `npm run check:contrast` is green from day one (both schemes; extend the pairs whenever the palette grows — both grounds for every new ink). The engine is VENDORED into the project (shadcn-style copy-in) so the gate runs on CI runners and other clones, not just this machine — `~/.claude` stays the source of truth, the project copy is what ships:

```bash
# self-contained fence: re-derive GLOBALS — shell vars do NOT survive across
# separately-run fences, and an unset $GLOBALS writes "css": [""] into the manifest
GLOBALS=$(ls src/app/globals.css app/globals.css 2>/dev/null | head -1)
mkdir -p scripts
cp ~/.claude/skills/impeccable/scripts/check-contrast.mjs scripts/check-contrast.mjs
cat > contrast-pairs.json <<EOF
{
  "_how": "Every ink-on-ground pair the site ships, [ink, ground, min]. Both grounds for every ink. Engine vendored at scripts/check-contrast.mjs (source: impeccable skill).",
  "css": ["$GLOBALS"],
  "palette": {
    "surface": "--color-surface", "surfaceRaised": "--color-surface-raised",
    "text": "--color-text", "textMuted": "--color-text-muted",
    "primary": "--color-primary", "primaryFg": "--color-primary-foreground",
    "success": "--color-success", "warning": "--color-warning",
    "error": "--color-error", "info": "--color-info"
  },
  "pairs": [
    ["text", "surface", 4.5], ["text", "surfaceRaised", 4.5],
    ["textMuted", "surface", 4.5], ["textMuted", "surfaceRaised", 4.5],
    ["primaryFg", "primary", 4.5],
    ["success", "surface", 4.5], ["warning", "surface", 4.5],
    ["error", "surface", 4.5], ["info", "surface", 4.5]
  ],
  "banned": []
}
EOF
npm pkg set scripts.check:contrast="node scripts/check-contrast.mjs"
npm run check:contrast   # must exit 0 on a fresh scaffold (verified 2026-07-22, both schemes)
```

Then change exactly the three things the token file calls out — nothing else is required:
- **`--brand-h`** — one hue (0–360) retints the whole palette (brand, neutrals, surfaces, borders, shadows). Warm yellow-green hues (~90–140) make brand more luminous and can drop white-on-brand below AA — there, lower brand `L` to ~0.45 or use a dark `--color-brand-foreground`.
- **The three faces** — wire real fonts via `next/font` and expose them as the variables the tokens read: `--font-display-face`, `--font-body-face`, `--font-mono-face` (set each as the loader's `variable`, put the classes on `<html>`). Avoid the AR-14 AI triad (Space Grotesk / Geist / Instrument Serif).
- A signature effect (animated gradient backdrop, etc.) is opt-in per `impeccable/reference/signature-effects.md` — if you add one over light/dark text, give its container an on-brand fallback background so the text stays legible before the canvas paints.

Verify before shipping: `node ~/.claude/skills/impeccable/scripts/verify-browsers.mjs <url> --a11y` runs the cross-browser + motion check plus a live axe WCAG 2.2 AA pass (Chromium); the a11y verdict reports independently of the render/motion verdict.

## Step 1b — Professional baseline (write-if-absent; the scaffold ships NONE of these)

`create-next-app` gives you a working page, not a professional site. Add the completeness layer up front, token-styled so even the failure states look designed (`APP` = `src/app` or `app`, matching the scaffold):

- `APP/not-found.tsx` — designed 404: headline + one line of help + link home (tokens: `--color-surface` bg, `--color-text`, spacing scale).
- `APP/error.tsx` — `'use client'` error boundary receiving `({ error, retry })` with a designed recovery state + a "Try again" button calling `retry()`, same tokens (`retry` is stable since 16.3 and the docs prefer it; `reset` still exists for older projects).
- `APP/robots.ts` — default-allow + sitemap reference. Public sites: apply the AI-crawler split — block training bots (GPTBot, ClaudeBot, CCBot, Bytespider), allow retrieval bots (Claude-SearchBot, Claude-User, OAI-SearchBot, PerplexityBot) — see `wiki/web-dev/principles.md` § machine-discoverability.
- `APP/sitemap.ts` — routes from a `NEXT_PUBLIC_SITE_URL` base (localhost fallback + TODO for the real domain).

Then prove the baseline landed: `node ~/.claude/skills/impeccable/scripts/web-preflight.mjs` — a fresh scaffold + Steps 1a/1b must show **zero FAILs** (WARNs for og-image / `.impeccable.md` are expected until teach/craft run).

## Step 1d — Seed the performance budget + the build ledger (write-if-absent; 2026-09)

Lighthouse used to be measured and then ignored — the performance category had no threshold. Every new project now carries a budget with an exit code, vendored like the contrast engine so CI and other clones can run it, plus the `.impeccable/` ledger directory the build stamp writes to:

```bash
cp ~/.claude/skills/impeccable/scripts/check-perf-budget.mjs scripts/check-perf-budget.mjs
[ -f perf-budget.json ] || node scripts/check-perf-budget.mjs --init
npm pkg set scripts.check:perf="node scripts/check-perf-budget.mjs --lh ./lh.json"
mkdir -p .impeccable && [ -f .impeccable/log.json ] || echo '[]' > .impeccable/log.json
```

Defaults (`--init`): LCP ≤ 2.5 s · INP ≤ 200 ms · CLS ≤ 0.1 · Lighthouse perf ≥ 90 · JS ≤ 200 KB transfer (matches `templates/web-pro/.size-limit.json`) · CSS ≤ 60 KB · ≤ 2 font files · ≤ 50 requests. Tighten per project; never loosen past the CWV line. INP is field-only — the gate reports it UNMEASURED until Speed Insights has a p75 (`--inp <ms>`), which is what closes a public site's delivery gate after deploy (impeccable `reference/delivery-gate.md`). Commit `.impeccable/log.json`: it is the project's design memory (`reference/build-ledger.md`) — the stamp at the top of `globals.css` is what the next build rotates against.

## Step 1c — Seed the local-LLM pipeline config (write-if-absent)

```bash
mkdir -p .claude && [ -f .claude/local-llm.json ] || cp ~/.claude/templates/local-llm/web.json .claude/local-llm.json
```

`digest.commands` lists the chatty commands (`npm test`, `next build`, `npx eslint`, `npm audit`, `git diff`…) that `context-guard` will advise wrapping in `crun <cmd>` so only a ~40-line digest reaches context; `digest.globs` marks the read paths worth pre-digesting in the background. Adjust to the scripts this project actually defines in package.json. Without the file the global defaults (`~/.claude/config/local-llm.default.json`) apply, so this step is never blocking.

## Step 2 — Load your stack skills

Read these SKILL.md files for the session (do NOT skip):
1. `~/.claude/skills/impeccable/SKILL.md` — design procedure, animation, CSS patterns, visual quality (frontend-design folded into it, v10.30.0)
2. `~/.claude/skills/vercel-react-best-practices/SKILL.md` — React/Next performance and data patterns from Vercel Eng (the RSC/async-API reference `next-best-practices` was archived v10.15.5 on zero use; restore with `mv ~/.claude/skills/_archived/next-best-practices ~/.claude/skills/next-best-practices` if a session needs it)
3. `~/.claude/skills/tailwind-setup/SKILL.md` — Next.js 16 + Tailwind v4 setup (which pipeline the scaffold wired), dark mode, v4.3 utilities
4. Cache Components — on in every fresh scaffold, so this is not optional unless you passed `--no-cache-components`: read the version-matched docs the scaffold's `AGENTS.md` points at (`node_modules/next/dist/docs/`, caching pages), then `~/.claude/skills/next-cache-components/SKILL.md` for the worked patterns. Where they disagree, the bundled docs win.

Load on-demand based on project requirements:
- DB needed → `~/.claude/skills/drizzle-neon/SKILL.md` (Drizzle + Neon, pairs with Neon MCP)
- Auth needed → `~/.claude/skills/better-auth/SKILL.md` (Better Auth 1.7; works with the Drizzle adapter above)
- Tests → `~/.claude/skills/vitest-testing/SKILL.md` (Vitest 5 + Testing Library)
- AI features needed → `~/.claude/skills/vercel-ai-sdk/SKILL.md` (AI SDK 7 with Anthropic provider)
- 3D / WebGL hero scene → `~/.claude/skills/threejs/SKILL.md` (R3F + Drei, SSR-safe pattern is non-obvious — load this)

Also activate from `skills/ACTIVE-DIRECTORY.md`: SK-102, SK-129, SK-130, SK-131.

## Step 3 — Apply known lessons (auto-load from knowledge base)

Read `~/Documents/Wiki/wiki/engineering/{errors,failures,patterns,solutions}.md` and grep for tags matching: `#nextjs`, `#tailwind`, `#css`, `#framer-motion`, `#daisy-ui`, `#animation`, `#performance`, `#scroll`.

For every matching entry in `errors.md` or `failures.md`, read the entry body and apply the lesson proactively. Key known issues:

- **KNOWLEDGE-051**: `last:` pseudo-class trap with animation wrappers — don't use `last:mb-0` on individually-wrapped items
- **KNOWLEDGE-053**: Stale `.next` cache — kill node + trash the `.next` dir (`mv .next /c/tmp/trash/.next-$(date +%s)` — rm is hook-blocked) before rebuilding if dev server was running
- **KNOWLEDGE-054**: `backdrop-blur` on sticky/fixed elements causes scroll jank — use solid bg instead
- **KNOWLEDGE-055**: Framer Motion `whileInView` + `animate` conflict — use separate conditional JSX paths
- **KNOWLEDGE-069**: `next/dynamic` with `ssr: false` cannot be used in Server Components — wrap in client component
- **KNOWLEDGE-070**: Mouse-tracking animations (MagicCard style) cause scroll lag with 3+ instances
- **KNOWLEDGE-073**: Preview MCP headless browser doesn't fire IntersectionObserver — use fallback timers
- **DaisyUI colors**: v5 (current) exposes full values as `--color-base-100/200/300`; only a v4 project uses the channel form `oklch(var(--b2))` (never `hsl(var(--b2))`). No canonical knowledge entry — record one if you hit this again
- **KNOWLEDGE-032**: Remove `scroll-behavior: smooth` from html when using Framer Motion `whileInView`
- **KNOWLEDGE-040**: Add scroll-to-top on refresh via `history.scrollRestoration='manual'` in head
- **Tailwind v4 utilities available** (no plugin needed): `scrollbar-thin/none/thumb-*/track-*` for scrollbar styling (v4.3), `@container-size` (v4.3, a utility on the container that enables `cqb`/`cqh` units in its children, not a variant), palettes `mauve`/`olive`/`mist`/`taupe` (v4.2) for warmer/cooler neutrals than the standard five.
- **Security floor**: any project on `next` < 16.4.5 (15.x: < 15.5.29) is exposed to published advisories, five of them critical remote code execution (image optimization, `next/og`, `use cache`). Upgrade BEFORE deploying to production. Use the `next-upgrade` skill, which re-reads the live floor.

## Step 4 — Generate project AGENTS.md + CLAUDE.md

`create-next-app` now writes an `AGENTS.md` itself: a managed `nextjs-agent-rules` block that points at the bundled docs (`next dev` re-adds it if removed). Keep that block untouched and work around it, following `commands/task.md` § When the project is new (templates in `~/.claude/templates/project-rules/`):
1. Below the managed block, add the project specifics to AGENTS.md: key scripts as the Checks line, RSC boundaries, the Cache Components rules from Step 1 (if AGENTS.md is somehow absent, create it from the template)
2. Put the G-ERR/G-FAIL lessons in AGENTS.md as inline warnings
3. If CLAUDE.md does not exist, create it thin: `@AGENTS.md` plus Claude-only notes (impeccable, `.impeccable.md`)

## Step 5 — Classify scope and execute

| Scope | Route |
|---|---|
| Landing page, portfolio, simple site | Just build it |
| Multi-page app with API routes | Brief plan → execute |
| Full SaaS with auth, DB, payments | Plan file in `plans/` → execute wave-by-wave |

## Step 6 — Quality gates (automatic, do not skip)

- Completeness: `node ~/.claude/skills/impeccable/scripts/web-preflight.mjs` exit 0 — include the receipt in the wrap-up (impeccable craft.md step 4c)
- Memory + budget (2026-09): the stamp at the top of `globals.css` recorded with `rotation-ledger.mjs record` (exit 0), `npm run check:perf` exit 0 on the Lighthouse JSON (craft 4e), and the **delivery gate** pasted into the wrap-up (`reference/delivery-gate.md` — one line per item, evidence per PASS, `Verdict: SHIP | REVISE`)
- TDD: write failing test before production code
- Security: run `sharp-edges` on changed files
- Visual QA: if the browser preview (`mcp__Claude_Browser__*`) is available, run screenshot → dark mode → mobile check
- Tests: run and confirm passing before claiming done

## Step 7 — Wrap up

- If changes exist, ask: "Commit now? [y/n]"
- Summarize what was built in 2-3 sentences

---

**Plain English triggers** (Claude recognizes these without the slash command):
"new website", "new web app", "new next app", "new nextjs", "build a site", "create a landing page", "new portfolio", "new frontend"
