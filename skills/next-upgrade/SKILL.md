---
name: next-upgrade
description: Upgrade Next.js to the current stable release with the official upgrade command and codemods. Starts with a security check of the installed version against the live advisory list, then migrates (async request APIs, middleware to proxy, Cache Components), builds and verifies.
argument-hint: "[target-version]"
version: 3.0.0
---

# Upgrade Next.js

Upgrade the current project to **the current stable Next.js**. Version numbers in this file are a snapshot (2026-11-14) and go stale within weeks: Step 0 reads the live values, and the live values win.

## Snapshot (2026-11-14 — re-check in Step 0)

| Package | Head | Patched floor | Notes |
|---|---|---|---|
| `next` 16.x | 16.4.6 | **16.4.5** | 16.3.0 stable 2026-08-03, 16.4.0 2026-10-06. Ignore the `preview` dist-tag (abandoned at a 16.3 prerelease). |
| `next` 15.x | 15.5.29 | **15.5.29** | Backport line only. |
| `react` / `react-dom` | 19.3.1 | 19.3.1 (or 19.2.9, 19.1.10, 19.0.9) | Critical React Server Components advisory of 2026-10-14. |
| Node.js | 26 (Active LTS) | Next's minimum is still 20.9 | Node 20 is end-of-life upstream; use 24 or 26. |

Why the floor moved: after the May 2026 release (13 advisories, fixed in 16.2.6 / 15.5.18) Next.js published 29 more, five of them critical remote code execution: image optimization with AVIF and Windows-hosted servers (fixed 16.3.3 / 15.5.24), `next/og` `ImageResponse` (16.3.6), image optimization with SVG (16.4.1 / 15.5.28), and `use cache` functions returning typed arrays (16.4.1). A project on 16.2.x is exposed to all of them.

## Step 0 — Security check (DO THIS FIRST)

```bash
npm ls next react react-dom
npm view next dist-tags.latest
```

Then read the published advisories and take the highest "patched version" for the project's major as the floor: <https://github.com/vercel/next.js/security/advisories> (React: <https://github.com/facebook/react/security/advisories>).

If the installed `next` is below the floor, say so in plain words before doing anything else: the upgrade is security-driven, patching is the only complete mitigation, and it is not optional for anything deployed. The floor is the minimum, not the target: install the head.

## Step 1 — Detect current state

Read `package.json` for `next`, `react`, `react-dom`, `@types/react*`, `eslint-config-next`, and the `lint` script. Note the gap to the target. Skipping a major (14 to 16)? Go one major at a time, 14 → 15 → 16, running that major's codemods and a build in between.

Work on a clean git tree so each codemod's diff can be reviewed alone.

## Step 2 — Read the version-matched guide

Fetch the guides for the path being travelled (the codemod list changes with every minor):

- Codemods: <https://nextjs.org/docs/app/guides/upgrading/codemods>
- v16: <https://nextjs.org/docs/app/guides/upgrading/version-16>
- v15: <https://nextjs.org/docs/app/guides/upgrading/version-15>
- Cache Components: <https://nextjs.org/docs/app/guides/migrating-to-cache-components>

From 16.3 the same docs ship inside the package at `node_modules/next/dist/docs/`; `npx @next/codemod@canary agents-md` writes an `AGENTS.md` that points a coding agent at them.

## Step 3 — Run the upgrade

The docs lead with one command that bumps `next`, `react`, `react-dom` and runs the codemods for the target:

```bash
npx @next/codemod@canary upgrade latest
```

`upgrade` also accepts `patch`, `minor`, `major` or a version (`npx @next/codemod upgrade 16`). The agent-driven form is `npx next@canary upgrade --agent=latest`, which prepares the guides and the codemod command for a coding agent.

Individual transforms, for when the one-shot command is not wanted or missed a file (`npx @next/codemod@latest <transform> <path>`):

| Transform | Purpose | For |
|---|---|---|
| `next-async-request-api` | `params` / `searchParams` / `cookies()` / `headers()` become async | v15 |
| `next-request-geo-ip` | `request.geo` / `request.ip` → `@vercel/functions` | v15 |
| `middleware-to-proxy` | `middleware.ts` → `proxy.ts`, function renamed to `proxy` | v16 |
| `remove-experimental-ppr` | drops the `experimental_ppr` route segment config | v16 |
| `remove-unstable-prefix` | `unstable_` prefix removed from stabilized APIs | v16 |
| `next-lint-to-eslint-cli` | `next lint` (removed in 16) → ESLint CLI | v16 |
| `cache-components-instant-false` (`@canary`) | adds `export const instant = false` where a route must stay blocking | 16.3+, when enabling Cache Components |
| `remove-partial-prefetch` (`@canary`) | drops `prefetch = 'partial'` after enabling Partial Prefetching | 16.3+ |

There is no codemod for `unstable_cache` → `'use cache'`: that migration is manual, and optional.

Review the diff per codemod. They miss edge cases such as ternary destructuring of `params`.

## Step 4 — Bump dependencies (only if Step 3 did not)

```bash
npm install next@latest react@latest react-dom@latest
npm install -D @types/react@latest @types/react-dom@latest eslint-config-next@latest
```

On yarn / pnpm / bun, swap the command. Confirm with `npm ls next react` that the installed versions are at or above the floor from Step 0.

## Step 5 — Manual review

`next.config.{js,ts}`:

- `experimental.ppr` → top-level `cacheComponents: true`. Cache Components is on by default in new `create-next-app` projects since 16.4 and still opt-in for an upgraded one. With it on, the edge runtime is not supported: remove every `export const runtime = 'edge'`.
- `experimental.turbo` → top-level `turbopack`.
- `images.domains` (deprecated since v14) → `images.remotePatterns`.
- Any other `experimental.*` flag the guide lists as moved or removed.

Code:

- `middleware.ts` still runs but is deprecated. `proxy` runs on Node.js only, so a project that needs the edge runtime keeps `middleware` for now.
- `revalidateTag(tag)` with one argument is deprecated: use `revalidateTag(tag, 'max')`, or `updateTag(tag)` inside a Server Action for read-your-writes.
- `next lint` is gone: the `lint` script calls `eslint` directly.

## Step 6 — Build + test

```bash
npm run build
```

```bash
npm run dev
```

Watch for:

- Hydration mismatch warnings (often async API misuse the codemod missed)
- "Cannot read properties of undefined" in `app/**/page.tsx` — usually `params` not awaited
- With Cache Components on: "Uncached data was accessed outside of `<Suspense>`" — wrap the dynamic part in `<Suspense>` or mark the data `'use cache'`

## Step 7 — Post-upgrade audit

```bash
npm audit
```

`npm audit fix --force` can downgrade majors: read the report before using it.

## Step 8 — Commit and verify the deploy

One atomic upgrade commit, no feature work. Fill the versions from `npm ls`, not from this file:

```
chore(deps): upgrade Next.js <from> → <to> (security floor <floor>)

- next <from> → <to>
- react <from> → <to>
- ran codemods: <names>
```

Deploy to a preview environment first and check the live preview URL before promoting: Cache Components and proxy changes can pass the build and still fail at runtime.

## Sources (read 2026-11-14)

- [Next.js codemods](https://nextjs.org/docs/app/guides/upgrading/codemods)
- [Next.js v16 upgrade guide](https://nextjs.org/docs/app/guides/upgrading/version-16)
- [Next.js security advisories](https://github.com/vercel/next.js/security/advisories) · [Vercel May 2026 security release](https://vercel.com/changelog/next-js-may-2026-security-release)
- [Next.js 16.4](https://nextjs.org/blog/next-16-4)
- `npm view next dist-tags` · `npm view next time` · `npm view react dist-tags`
