---
name: tailwind-setup
description: Set up Tailwind CSS v4 in a Next.js 16 project (App Router) — the Turbopack loader new projects get, the PostCSS plugin for existing ones, CSS-first @theme tokens, dark mode, v4.3 utilities (scrollbars, @container-size), v3 to v4 migration.
version: 3.0.0
license: MIT
---

# Tailwind CSS v4 Setup for Next.js 16 (Web)

The default setup for the user's primary stack: **Next.js 16 App Router + Tailwind CSS v4** (4.3.5 on npm as of 2026-11-14). For React Native / Expo, use the `expo-tailwind-setup` skill instead.

**First, look at which pipeline the project already has. Never wire two.**

| Found in the project | Pipeline | Do |
|---|---|---|
| `@tailwindcss/turbopack` in `package.json`, a `turbopack.rules["*.css"]` entry in `next.config.ts` | Turbopack loader (what `create-next-app` writes since 16.4) | Leave it. Do not add `postcss.config.mjs`. |
| `postcss.config.mjs` with `@tailwindcss/postcss` | PostCSS plugin (older scaffolds, the documented manual install) | Leave it. |
| Neither | No Tailwind yet | "Manual install" below. |

## Quickest path (new project)

`create-next-app` wires Tailwind v4 with the `--tailwind` flag:

```bash
npx create-next-app@latest my-app --typescript --tailwind --eslint --app --src-dir --import-alias "@/*"
```

What `create-next-app@16.4.6` writes (checked by running it): `tailwindcss` and `@tailwindcss/turbopack` pinned to an exact version, this block in `next.config.ts`, a working `src/app/globals.css`, an `AGENTS.md`, and **no** `postcss.config.mjs`:

```ts
turbopack: {
  rules: {
    "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
  },
},
```

The same scaffold also sets `cacheComponents: true` (see the `next-cache-components` skill). Skip to "`app/globals.css`" below for tokens.

---

## Manual install (existing project)

Use this when adding Tailwind v4 to an existing Next.js 16 codebase or migrating from v3. The PostCSS plugin is the install the Tailwind and Next.js docs describe.

```bash
npm install tailwindcss @tailwindcss/postcss
# optional companions
npm install tailwind-merge clsx
```

Keep `tailwindcss` and every `@tailwindcss/*` package on the same version.

### `postcss.config.mjs`

```js
export default {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};
```

No `autoprefixer` line — `@tailwindcss/postcss` handles vendor prefixing internally via Lightning CSS.

### `app/globals.css`

```css
@import "tailwindcss";

@theme {
  --font-sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  --font-mono: ui-monospace, "SF Mono", Menlo, monospace;

  /* Brand tokens — register custom utilities like text-brand, bg-brand */
  --color-brand: oklch(0.65 0.2 250);
  --color-brand-foreground: oklch(0.98 0 0);

  /* Custom radius scale */
  --radius-pill: 9999px;
}
```

### `app/layout.tsx`

```tsx
import "./globals.css";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

That's it — no `tailwind.config.js`, no `@tailwind` directives. Tailwind v4 reads tokens from CSS via `@theme` and discovers utilities via the `@import "tailwindcss"` line.

Token-hierarchy architecture (brand → semantic → component tiers): see `skills/impeccable/reference/color-and-contrast.md` § @theme token hierarchy.

---

## Dark mode (v4 idiom)

Two patterns. Pick one — don't mix.

### Pattern A — `prefers-color-scheme` (zero JS)

```css
@import "tailwindcss";

@theme {
  --color-bg: light-dark(white, oklch(0.18 0 0));
  --color-fg: light-dark(oklch(0.18 0 0), white);
}

html { color-scheme: light dark; }
```

Use `bg-bg text-fg` and the system handles the toggle. No `dark:` variants needed.

### Pattern B — class-based toggle (next-themes / manual)

```css
@import "tailwindcss";

@custom-variant dark (&:where(.dark, .dark *));

@theme {
  --color-bg: white;
  --color-fg: oklch(0.18 0 0);
}
```

Then write `bg-bg dark:bg-zinc-950 text-fg dark:text-zinc-100`. Pair with `next-themes` to drive the `.dark` class on `<html>`.

---

## v4.3 utilities worth knowing

### Scrollbar utilities (v4.3)

```html
<div class="overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-400 scrollbar-track-zinc-100 dark:scrollbar-thumb-zinc-700 dark:scrollbar-track-zinc-900">
```

Variants: `scrollbar-thin`, `scrollbar-none`, `scrollbar-thumb-*`, `scrollbar-track-*`. Replaces the `tailwind-scrollbar` plugin for most use cases.

### `@container-size` (v4.3)

`@container-size` is a **utility**, not a variant: it makes the element a size container (inline and block), so children can use the block-size container units `cqb` / `cqh`. Plain `@container` only tracks inline size.

```html
<div class="@container-size h-80">
  <div class="h-[50cqb]"> … </div>
</div>
```

Named form: `@container-size/sidebar`.

### Neutral palettes (v4.2)

`mauve`, `olive`, `mist`, `taupe` — slightly warmer / cooler than `zinc/gray/slate/neutral/stone`. Available as `bg-mauve-50` … `bg-mauve-950`, etc. Useful when the existing five neutrals all look wrong against your brand color.

---

## Other bundlers

- **Next.js on Turbopack:** `@tailwindcss/turbopack` (first-party since Tailwind 4.3.4), wired as shown under "Quickest path".
- **A custom webpack build outside Next.js:** `@tailwindcss/webpack` (v4.2+) as the last loader in the CSS rule: `[MiniCssExtractPlugin.loader, "css-loader", "@tailwindcss/webpack"]`.
- **Vite:** `@tailwindcss/vite`.

Inside Next.js use the Turbopack loader or PostCSS; a hand-written webpack rule in `next.config` is not a documented setup.

---

## Migration from v3 → v4

| v3 | v4 |
|---|---|
| `tailwind.config.js` (theme.extend.colors etc.) | `@theme { --color-*: ... }` in CSS |
| `@tailwind base; @tailwind components; @tailwind utilities;` | `@import "tailwindcss";` |
| `darkMode: 'class'` config | `@custom-variant dark (&:where(.dark, .dark *));` |
| `content: [...]` glob config | Auto-detected from file imports — usually delete |
| `plugins: [require('@tailwindcss/forms')]` | `@plugin "@tailwindcss/forms";` in CSS |
| PostCSS `tailwindcss` plugin | PostCSS `@tailwindcss/postcss` plugin |
| `autoprefixer` plugin | Built into Lightning CSS — remove |

Migration codemod:

```bash
npx @tailwindcss/upgrade@latest
```

Run on a clean git tree, review the diff. The codemod handles ~90% of the transform; manual fixes usually involve custom plugins or `@apply` chains in component CSS.

---

## Common pitfalls

- **Empty utility output**: usually a missing `@import "tailwindcss";`, the wrong PostCSS plugin name (`tailwindcss` instead of `@tailwindcss/postcss`), or no pipeline at all (neither the Turbopack rule nor `postcss.config.mjs`).
- **Two pipelines**: a `postcss.config.mjs` added on top of the `@tailwindcss/turbopack` rule. Keep one.
- **`@theme` tokens not generating utilities**: tokens must be inside the `@theme` block at the top level — not nested inside `@layer`.
- **Custom colors don't work with `dark:` variant**: use `light-dark()` in the `@theme` value, or define separate `--color-foo` and `--color-foo-dark` and switch with `@custom-variant`.
- **`@apply` in CSS Modules fails**: a module is compiled alone and cannot see the theme. Add `@reference "../app/globals.css";` (path to the file with `@import "tailwindcss"`) as its first line.
- **Stale Tailwind output after upgrade**: kill `next dev`, `mv .next /c/tmp/trash/.next-$(date +%s)`, restart. Cache between v3 and v4 is incompatible.

---

## Sources (read 2026-11-14)

- [Tailwind v4.0 announcement](https://tailwindcss.com/blog/tailwindcss-v4)
- [Tailwind v4.3 release (scrollbars, container-size)](https://tailwindcss.com/blog/tailwindcss-v4-3)
- [Next.js + Tailwind setup](https://nextjs.org/docs/app/getting-started/css#tailwind-css)
- [Upgrade guide (`@tailwindcss/upgrade`, `@reference`)](https://tailwindcss.com/docs/upgrade-guide)
- `create-next-app@16.4.6` run with the flags above; `npm view tailwindcss dist-tags`
