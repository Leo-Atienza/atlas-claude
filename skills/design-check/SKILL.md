---
name: design-check
description: "MANDATORY pre-flight before UI work against any design reference (Figma, Stitch, screenshot, mockup): diff the current build vs the design and get sign-off on the concrete gap list BEFORE coding. Triggers on /design-check or 'make it look like this'."
---

# /design-check — Front-loaded visual diff before any UI code

Execute the workflow. Do not start coding until step 5 is signed off.

---

## Why this exists

Past sessions had the user supply screenshots after Claude shipped a build that missed tab-bar overlaps, dark-mode breaks, and design-fidelity gaps (cartoon icons where blobs were specified, text overflow, etc.). The fix is structural: **list the gaps BEFORE writing code, not after the user notices**.

This is the exact reverse of tactile's review mode (`/tactile review`) and impeccable's polish pass (`/impeccable polish`) — those are reactive review passes. This one is the pre-flight gate.

---

## Step 1 — Inventory inputs

Identify the two artifacts to compare:

1. **Design reference**: URL (Stitch, Figma, dribbble), file path (PNG/JPG/PDF in the repo or `/c/tmp/`), or attached image in the conversation. If none provided, ask once: *"What's the design reference? Paste a URL, file path, or screenshot."*
2. **Current build output**: the running app or rendered page.
   - Web: dev server URL (start one if needed via `mcp__Claude_Browser__preview_start`)
   - Mobile (Flutter/RN): a running emulator/device snapshot or recent screenshot
   - Static: build artifact opened in browser

If either input is missing, **stop and ask**. Do not proceed with one-sided analysis.

---

## Step 2 — Choose the screenshot tool (with fallback)

Check `~/.claude/logs/tool-health.json` for browser-preview failure counts. The in-app browser preview (`mcp__Claude_Browser__*`) is the default eyes — but confirm it's healthy first:

```bash
node -e "const h=require(require('os').homedir() + '/.claude/logs/tool-health.json').tools; const r7=n=>{const t=h[n];return t&&t.failures?t.failures.filter(f=>new Date(f)>new Date(Date.now()-7*864e5)).length:0}; console.log('screenshot 7d failures:', r7('mcp__Claude_Browser__computer'), '| navigate 7d failures:', r7('mcp__Claude_Browser__navigate'));"
```

(The legacy `mcp__Claude_Preview__*` namespace was renamed to `mcp__Claude_Browser__*`; those tool names no longer exist and their history was pruned from tool-health.json on 2026-07-26.)

- **If failures in last 7d ≥ 3 for either** → skip the browser preview and fall back in the `skills/RULES-OPERATIONS.md` § Visual verification order:
  1. **`shot.mjs` (headless, default fallback)** — `node ~/.claude/skills/impeccable/scripts/shot.mjs <url-or-path> <out.png> --viewport 1280x900`. No pane, no dev server, no Docker; accepts a bare file path. Match the design's viewport with `--viewport` (mobile: `390x844` / `360x800`). Exit 1 = mechanically broken page.
  2. the `playwright-cli` skill (anthropic-skills symlink, runs locally)

  Note: browser-preview screenshot failures are usually the pane being closed in the desktop UI (`the Browser pane is not displayed, so the page is not compositing frames`), not a broken server — see `skills/RULES-OPERATIONS.md` § Visual verification. Don't retry-loop it; take fallback (1).
- **Otherwise** → use the browser preview (`mcp__Claude_Browser__preview_start` → `computer` with `action:"screenshot"`; `read_page` for structure/text).
- **If the whole chain fails** → ask the user to paste a screenshot of the running app.

---

## Step 3 — Capture both artifacts

1. Open the design reference. If it's a URL, fetch and view it as an image (screenshot it with the Step 2 tool — `shot.mjs <url> <out.png>` or the browser preview's `navigate` + `computer` screenshot — or `WebFetch` if it's a static image URL).
2. Capture the current build output via the chosen tool (Step 2). Match the design's viewport size — for mobile, resize to 390×844 (iPhone) or 360×800 (Android) before screenshotting.
3. Hold both side-by-side in your context. Reading code is not a substitute — you need pixels.
4. **Crop the real assets from an image reference** (v10.22; screenshot-to-code's asset rule, abi/screenshot-to-code, MIT, re-implemented). Logos, icons, illustrations and product photos that appear in a screenshot or mockup are taken from it, not redrawn or generated:
   - list one asset occurrence at a time: what it looks like, where it sits, and which screenshot it is in;
   - crop it with the local image-editing lane: `uv run ~/.claude/skills/image-editing/scripts/image_edit.py <ref.png> --crop T,R,B,L -o public/assets/<name>.png` (pixels trimmed from each edge);
   - upscale a low-resolution crop with the same script rather than stretching it in CSS, and strip phone frames and status bars from device shots before cropping;
   - never use the whole screenshot as a background or layout layer; generate only what can't be cropped, and list those in Step 4 as gaps.

---

## Step 4 — List concrete gaps as a numbered checklist

Output the gap list as markdown. **Numbered checklist, not prose. One gap per line.** Each gap follows this format:

```
N. <Category> — <observed> | <design says>
```

Categories: `Layout`, `Spacing`, `Color`, `Typography`, `Iconography`, `Missing element`, `Extra element`, `Dark mode`, `Interaction state`, `Responsive`, `Anti-pattern`.

For the `Anti-pattern` category, cross-check candidate gaps against `skills/impeccable/reference/audit-rules.md` — cite the AR-ID in the gap line (e.g. `Anti-pattern — gradient text on hero heading (AR-02 / BAN 2)`).

Example output:

```markdown
## Gaps found between current build and Figma reference

1. Layout — header logo is left-aligned | design centers the logo
2. Spacing — card padding is 24px | design specifies 16px
3. Color — primary CTA is #6366f1 | design uses #4f46e5
4. Typography — body is Inter 14px regular | design uses Inter 14px medium
5. Iconography — using Material icons for nav | design shows custom blob icons
6. Missing element — design has a search bar above the list; current build has none
7. Dark mode — background flashes white on first paint; design specifies persistent dark
8. Interaction state — buttons have no hover state; design shows a 4% darken on hover
```

If you find zero gaps, say so explicitly: *"No visual gaps detected between current build and design. Safe to proceed."*

---

## Step 5 — Wait for sign-off

Print:

> **Sign-off requested.** Review the gap list above. Reply with one of:
> - `proceed all` — fix every gap, in numbered order
> - `proceed N,M,K` — fix only the listed gaps (e.g., `proceed 1,3,5`)
> - `defer N,M,K` — fix everything except the listed gaps
> - `add: <description>` — add a gap I missed
> - `wrong, redo` — re-capture screenshots and re-diff (e.g., I had stale state)

**Do not write any code until the user replies.** This is a hard gate. Without it, the Stitch-friction pattern recurs.

---

## Step 6 — Implement, then re-screenshot

For each accepted gap:
1. Make the minimum code change that addresses it
2. After all changes, re-run Step 3 (capture current build). With a reference image, add `--compare <reference.png>` to the `shot.mjs` call: it writes `<out>-compare.png` (reference, build, 50 % overlay, heatmap) and names the three 3x3 cells that differ most in colour and in layout. Use those cells to find open gaps, not to replace the checklist.
3. Re-list any remaining gaps as a checklist with status: `[x]` closed, `[ ]` still open, `[!]` regressed
4. Loop back to Step 5 if any gap is open or regressed

---

## When NOT to use this skill

- The user has explicitly said "skip the diff, just implement what I'm telling you"
- The change is non-visual (e.g., refactoring backend logic, adding tests)
- The user provided exact specifications in text (numeric values for spacing/color/typography) — though even then, screenshot-verifying is wise

## Notes for future evolution

- If the `weekly-mcp-health` scheduled task flags the browser preview as healthy again, this skill's Step 2 fallback rationale should be re-audited.
- A Stitch MCP server is connected (`mcp__stitch__list_screens`, `mcp__stitch__get_screen`, `mcp__stitch__download_file`): for a Stitch reference, pull the screen and its image through it instead of scraping the URL.
