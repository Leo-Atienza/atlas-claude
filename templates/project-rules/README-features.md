# GitHub README features (reference, not a template)

What GitHub renders beyond plain Markdown, for writing a project README. Prose voice stays with
`/ghost`. v10.22, from lifeparticle/Markdown-Cheatsheet (MIT); every item below was checked against
GitHub's docs or changelog on 2026-10-21.

A README worth having: one line on what it is, a screenshot, how to run it, the stack, and a link
to the live site. A repo whose README is just its own name reads as abandoned.

## Alerts

```markdown
> [!NOTE]
> Runs on Node 22 or newer.
```

Five types: `NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`. GitHub's guidance: one or two per
page, never back to back, and never nested inside other elements.

## Dark and light screenshots

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/home-dark.png">
  <img alt="Home screen showing today's plan" src="docs/home-light.png">
</picture>
```

The `<img>` is the light (and fallback) image; the `<source>` replaces it in dark mode.

## Collapsible sections

```html
<details>
<summary>Full environment variable list</summary>

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Neon connection string |

</details>
```

Leave a blank line after `</summary>` and before `</details>`, or the Markdown inside stays raw.
`<details open>` starts expanded.

## Rendered blocks

- ` ```mermaid ` fences render as diagrams; ` ```geojson `, ` ```topojson ` render maps, ` ```stl ` a 3D model.
- Math: `$…$` inline (or `` $`…`$ `` when the expression has Markdown characters), `$$…$$` or a ` ```math ` fence as a block.

## Keeping markdownlint quiet about the HTML

```json
{
  "MD013": false,
  "MD033": { "allowed_elements": ["picture", "source", "img", "details", "summary", "kbd", "br", "sub", "sup"] }
}
```

Save as `.markdownlint.json` in the repo root.
