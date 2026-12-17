# Accessibility — the WCAG 2.2 criteria the other references leave unnamed

> Added 2026-11-06 (skills.sh sweep, harvest item 3). Rules rewritten from jakubkrehel/skills `better-accessibility` @ `60bf140e`
> and addyosmani/web-quality-skills `accessibility` @ `afa8da94` (both MIT). Every criterion number, name and level checked
> against https://www.w3.org/TR/WCAG22/ the same day. Ledger: ../NOTICE.md.

Target: **WCAG 2.2 Level AA**. This file carries only what impeccable's other references do not; the last table sends everything else to where it already lives. Each rule says what to do, how to check it, and the success criterion it meets. Grep detectors: [audit-rules.md](audit-rules.md) § N.

## Grade by criterion

A finding is a WCAG failure only when it names the Level A or AA criterion it breaks, or a task an assistive-technology user cannot finish; everything else is house style, graded as such. The house 44 px target floor ([component-scope.md](component-scope.md)) is the AAA number (2.5.5 Target Size (Enhanced)). The AA criterion is **2.5.8 Target Size (Minimum)**: 24×24 CSS px, unless a 24 px circle centred on each undersized target touches no other target or circle, an equivalent control meets the size, the target sits inline in a sentence, the browser sizes it, or that presentation is essential.

## Every drag has a tap path — 2.5.7 Dragging Movements (AA)

Anything done by dragging (sortable list, kanban card, slider thumb, drag-to-dismiss sheet, a carousel with its own drag-scroll) also completes with single clicks or taps: move-up / move-down buttons, a "Move to…" menu, tap-then-place, a click on the slider track, a number input beside the slider. Keyboard support alone does not meet it (2.1.1 Keyboard is judged separately), and a swipe is no alternative (2.5.1 Pointer Gestures). Browser scrolling is exempt.
**Check:** AR-99 lists the drag code; finish each task with clicks only, then with taps only.

## The visible label starts the accessible name — 2.5.3 Label in Name (A)

When a control shows text, its accessible name contains that text; best practice is to start with it. A button reading "Send" named `aria-label="Submit message"` fails: a voice user who says "click Send" gets nothing. Let the visible text be the name; when the name must say more, extend the visible words (`aria-label="Send message"`).
**Check:** AR-100, then compare each name in the DevTools accessibility tree with the text on screen.

## Focus rings survive forced colors — 1.4.11 Non-text Contrast (AA)

An author-styled ring needs 3:1 against the colours adjacent to it; check it on every surface it can land on (page, component fill, image, hover state). The browser's unmodified ring is exempt from the ratio but must stay visible. Forced-colors mode (High Contrast on Windows) forces `box-shadow` to `none` and repaints `outline-color` with a system colour, so a ring drawn only with box-shadow (Tailwind `ring-*`) disappears there, and that mode is how those users see focus at all.

Build every ring on a real outline: `outline: 2px solid transparent; outline-offset: 2px` at rest, which forced colors paints visible. Tailwind v4 calls that `outline-hidden`; v4's `outline-none` is `outline-style: none` (v3's `outline-none` was the transparent outline). Reserve `forced-color-adjust: none` for an element you have checked in that mode.
**Check:** AR-101; emulate `forced-colors: active` in DevTools and Tab through every control.

## Status messages announce without moving focus — 4.1.3 Status Messages (AA)

Take the first match:

1. Focus moves to the change anyway (an opened dialog, the first invalid field): nothing extra.
2. The message belongs to one field: `aria-describedby` on that field.
3. A non-urgent update with no field (toast, "Saved", result count, "Loading…"): `role="status"` (polite).
4. An urgent failure with no field (form-level error, session expiring): `role="alert"` (assertive), errors only.

Mount the region empty in the initial markup and change only its text (`<p role="status" className="sr-only">{statusMessage}</p>`); a region inserted together with its message is often not announced. Focus stays where the user is working: a toast never takes it.
**Check:** AR-102; trigger every message with a screen reader running.

## Client-side route changes (Next.js App Router)

Next's route announcer reads the new page's `document.title`, then its `<h1>`, then the pathname, so give every route a unique title through the Metadata API ([seo-and-meta.md](seo-and-meta.md)) — 2.4.2 Page Titled (A). The router leaves keyboard focus where it was (`layout-router.tsx`, v16.4.5): on the nav link, or lost to `<body>` when the clicked link lived in the replaced content. Move focus to the new page's heading once per pathname change:

```tsx
'use client'; // app/route-focus.tsx — render once in app/layout.tsx; each page: <h1 tabIndex={-1}>
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
export function RouteFocus() {
  const pathname = usePathname();
  const last = useRef(pathname);
  useEffect(() => {
    if (last.current === pathname) return; // first render and the StrictMode re-run
    last.current = pathname;
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }, [pathname]);
  return null;
}
```

`preventScroll` leaves scrolling to the router. A heading that streams in behind `loading.js` mounts after this effect; focus it from the heading's own mount effect instead.
**Check:** keyboard only, follow a nav link, press Tab once: focus lands inside the new page.

## Help keeps its place — 3.2.6 Consistent Help (A)

When contact details, a contact form or chat, a self-help page (FAQ, docs) or a chatbot repeats across pages, it keeps the same order relative to the rest of the content on each of them: render it from the shared layout. The criterion asks for consistency once help exists, not for help itself.
**Check:** compare the DOM position of the help entry on three pages at one width.

## Ask once per process — 3.3.7 Redundant Entry (A)

Inside one multi-step flow (checkout, onboarding, application), anything the user already entered or was given is filled in or offered to pick ("Same as shipping address", an editable summary), unless re-entry is essential, is a security check (confirm a new password), or the earlier value is no longer valid.
**Check:** walk the flow and list every field it asks for twice.

## Sign in without a memory test — 3.3.8 Accessible Authentication (Minimum) (AA)

Every step of signing in, second factors and account recovery included, offers a path that needs no recall, transcription or puzzle:

- Login fields accept password managers and paste: `autocomplete="username"` / `"current-password"` inside a real `<form>` (field rules: WIG § Forms).
- A one-time code is one input with `autocomplete="one-time-code"` that takes the whole pasted code; split digit boxes that keep only the first digit of a paste fail.
- Ask for the whole secret, never selected characters ("the 1st, 3rd and 5th"); preventing re-entry in the copied format (blocked paste, split boxes) is failure F109.
- Offer one route that tests nothing: an email sign-in link (W3C technique G218), a passkey (`autocomplete="username webauthn"`), or OAuth.
- An object-recognition CAPTCHA ("select the cars") passes at AA; maths and logic puzzles need a non-test alternative. 3.3.9 (AAA) removes the object exception.

**Check:** AR-106; sign in through a password manager, then paste a full 6-digit code.

## Smaller rules

- AR-103: `tabindex` is `0` (joins the Tab order) or `-1` (focusable by script); a positive value reorders the whole page, so fix the DOM order instead (2.4.3 Focus Order, A).
- AR-104: `aria-hidden="true"` goes only on content with nothing focusable inside; to hide interactive content, take it out of the Tab order too (`inert`).
- AR-105: an element given a widget role (`button`, `tab`, `menuitem`, `switch`…) carries that role's keyboard behaviour (Enter and Space for `button`, arrow keys inside tabs and menus), or becomes the native element (2.1.1 Keyboard, A; 4.1.2 Name, Role, Value, A).
- When a dialog, menu or popover closes, focus returns to the control that opened it, or to the nearest logical place when that control is gone. Check it by keyboard on every overlay.

## Alt text: the three cases the other references skip — 1.1.1 Non-text Content (A)

Decorative and informative images are in [imagery-and-assets.md](imagery-and-assets.md) and [ux-writing.md](ux-writing.md). An image that is the link or button names the action or destination (`alt="Search"`, not "magnifying glass"); an image of text carries that exact text; a chart gets a short `alt` plus its data as a table or text beside it.

## Already covered: go there

| Topic | Where it lives |
|---|---|
| Text contrast pairs, computed | color-and-contrast.md, `check-contrast.mjs`, AR-31 / AR-32 |
| Focus ring shape, outline-not-border, never transitioned | interaction-design.md § Focus Rings, component-scope.md § 3, AR-52 |
| Focused element under sticky chrome (2.4.11 Focus Not Obscured (Minimum), AA) | WIG § Focus States |
| Modal focus trap (`inert`, `showModal()`), roving tabindex, skip link | interaction-design.md |
| Labels, autocomplete, paste, inline errors, submit stays enabled | WIG § Forms, interaction-design.md § Form Design |
| Auto-moving content pause (2.2.2 Pause, Stop, Hide, A) | AR-62 |
| Reduced motion | motion-design.md |
| Heading order, undescribed SVG | AR-33, AR-61 |
| Zoom and `user-scalable` | typography.md, WIG § Anti-patterns |
| Runtime axe pass and Tab walk | craft Step 4b `verify-browsers.mjs --a11y`, delivery-gate keyboard line |

WIG = [web-interface-guidelines/RULES.md](web-interface-guidelines/RULES.md).
