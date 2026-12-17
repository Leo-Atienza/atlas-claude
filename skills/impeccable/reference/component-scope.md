# Component Scope — the lane for a button, an input, a card, a modal

> Added 2026-09-07 (web-dev upgrade, item D2). Lane adapted from `nutlope/hallmark` @ `13ac0ec`
> § "When the brief is a component, not a page" (MIT); the 8-state list is the single most-repeated
> item across anti-slop (R-27), unslop-ui (§ Components) and ui-ux-pro-max. Ledger: ../NOTICE.md.

`craft.md` is page-shaped: it loads references, picks a layout archetype, runs `web-preflight.mjs`
(a *site* completeness gate) and presents a page. Most day-to-day work is one element. Running the
page apparatus on a button is wrong, and skipping it entirely means components get no gate at all.
`AR-55 input-state-incomplete` already encodes the exact discipline — for `<input>` only. The same
five failure modes apply to every interactive element.

---

## 1. Scope check — run before craft Step 1

Component signals:

- the brief names **one** UI element: *a button · an input · a card · a modal · a dropdown · a tooltip
  · a select · a checkbox · a switch · a tab strip · a chip · a badge · a banner · a toast · a popover
  · a slider · a date picker · an avatar · a table row*;
- the brief is **≤ 30 words** and refers to one element;
- the target is a **single component file** (`Button.tsx`, `components/Input.css`, `Card.vue`);
- the user says *"just the X"*, *"only the Y"*, *"this one element"*, *"a single ___"*.

**Two signals → component lane.** Only the page flow fires (multi-section brief, "build me a landing
page") → stay in craft. Genuinely ambiguous (*"design a pricing section"* — one card or the page?) →
ask **one** short question and default to **component** if the user doesn't engage: a single
artifact is cheaper to redirect than a multi-section page.

State the lane out loud: *"Component-scope: skipping archetype, preflight, SEO, imagery, rotation
entry. Adopting the project's tokens."*

## 2. What the lane keeps, what it skips

| Keeps | Skips (and says so) |
|---|---|
| **Project pre-flight** — read the existing tokens, fonts, spacing scale, motion stance. A button in a tokenised project **adopts** those tokens; it never invents. `design.md` / `tokens.css` present → the contract governs ([design-contract.md](design-contract.md)) | Layout archetype pick, `parts:` nav/footer/hero ids |
| The font + colour discipline (`SKILL.md` procedures), AR-72 token-improvisation | `web-preflight.mjs` (site completeness) |
| Contrast gate — `check-contrast.mjs` when the component introduces a token (it should not); otherwise the project's existing manifest already covers its pairs | SEO/meta, OG image, imagery references |
| The a11y gates: focus ring (`interaction-design.md`), 44 px targets, `aria-disabled`, keyboard reachability | Rotation ledger constraint — components don't rotate; `record` still logs them (`scope: component`) so the project log knows what shipped |
| Microinteraction gates: AR-49 transition-all, AR-50/51 hover stacking, AR-52 focus-ring transition, AR-35/36 easing + layout props | Six-axis critique axis **V** (Variety) — five axes only |
| The universal detector subset: sections A (as applicable), B font rules, D, E, and H's AR-49/50/51/52/55/57/58/59/60/61 | Page-level analyzers: AR-10/11/15/16/26/38/39/40/48/56/64/65/67/68/69 |

## 3. The 8-state contract — mandatory, not advisory

Every interactive component ships **code** for all eight:

`default · hover · :focus-visible · :active · disabled · loading · error · success`

Default + hover is two. `interaction-design.md` § The Eight Interactive States names them; this
makes them a gate. The five failure modes, generalised from AR-55 to every element:

1. **Border width never changes between states.** State goes to colour, `outline`, `box-shadow`, or
   background — a width shift moves layout by a pixel and reads as a twitch.
2. **The focus ring is `outline`, never `border`.** `outline: 2px solid var(--color-focus);
   outline-offset: 2px` on `:focus-visible`; reserve `outline: 2px solid transparent` at rest so
   nothing shifts when it appears. The ring **never transitions** (AR-52) — a keyboard user needs it
   instantly.
3. **Input height equals adjacent button height** on the same form, **44 px floor**. A 38 px input
   beside a 44 px button is the most common form-tuning slop.
4. **The helper/error slot reserves `min-height: 1lh`** even when empty, so an appearing message
   never shoves the page.
5. **Disabled needs three channels:** `opacity` **and** `cursor: not-allowed` **and** the real
   `disabled` attribute (or `aria-disabled="true"` for non-native controls). Opacity alone is a look,
   not a state.

Plus two from the cook-log (2026-08-31, the smoothness pass): wrap hover affordances in
`@media (hover: hover)` — on touch, a tapped row otherwise **latches** `:hover` until the next tap;
and prefer `:has(:focus-visible)` on a row over `:focus-within` when the row's focus arrives by a tap.

`loading` / `error` / `success` are **attribute-driven states** (`data-state="loading"`,
`aria-busy="true"`, `aria-invalid="true"`), each with its own copy — *"Saving…"*, *"Try again"*,
*"Saved"* — never a colour alone (colour-blind users read the word).

## 4. The preview wrapper — what makes the contract checkable

Emit a throwaway `<Name>.preview.html` (or `.preview.tsx`) rendering all eight states **stacked and
labelled**, each row forcing its pseudo-class through a parallel class the component's CSS targets
alongside the real selector:

```css
.btn:hover,         .btn.is-hover  { background: var(--color-primary-strong); }
.btn:focus-visible, .btn.is-focus  { outline: 2px solid var(--color-focus); outline-offset: 2px; }
.btn:active,        .btn.is-active { transform: translateY(1px); }
.btn:disabled, .btn[aria-disabled="true"] { opacity: .55; cursor: not-allowed; }
.btn[data-state="loading"] { … }  .btn[data-state="error"] { … }  .btn[data-state="success"] { … }
```

```html
<!-- Button.preview.html — open once, screenshot, delete. Never shipped. -->
<link rel="stylesheet" href="./tokens.css"><link rel="stylesheet" href="./Button.css">
<main style="display:grid;gap:var(--space-md);padding:var(--space-xl);max-width:32rem">
  <label>default        <button class="btn">Save changes</button></label>
  <label>hover          <button class="btn is-hover">Save changes</button></label>
  <label>focus-visible  <button class="btn is-focus">Save changes</button></label>
  <label>active         <button class="btn is-active">Save changes</button></label>
  <label>disabled       <button class="btn" disabled>Save changes</button></label>
  <label>loading        <button class="btn" data-state="loading" aria-busy="true">Saving…</button></label>
  <label>error          <button class="btn" data-state="error">Try again</button></label>
  <label>success        <button class="btn" data-state="success">Saved</button></label>
</main>
```

Prove it with one screenshot — `node ~/.claude/skills/impeccable/scripts/shot.mjs Button.preview.html
states.png` (exit 1 on a broken render) — look at it, then delete the wrapper (or `.gitignore`
`*.preview.html`). The `is-*` classes cost nothing in production and let a test force a state without
synthetic events.

## 5. The component stamp + record

```css
/* impeccable · component: button · genre: editorial
 * states: default · hover · focus-visible · active · disabled · loading · error · success
 * critique: P4 H4 E5 S4 R4 · gates: contrast pass · a11y pass
 */
```

`node ~/.claude/skills/impeccable/scripts/rotation-ledger.mjs record Button.css` logs the component
(no rotation constraint) and **exits 1 when the `states:` line lists fewer than eight** — the
mechanical half of the contract. The `component:` key tells the next run this artifact is
component-scoped and must not trigger page-level rotation.

## 6. Present

The preview screenshot, the stamp, and the short delivery gate ([delivery-gate.md](delivery-gate.md)
§ component form: states 8/8 with the screenshot, contrast pair(s) computed, focus ring + 44 px +
disabled channels, keyboard reachability). Then: *"What's working? What isn't?"*
