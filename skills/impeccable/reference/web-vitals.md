# Web Vitals — from a red metric to the fix

> Added 2026-11-06 (skills.sh sweep, harvest item 4). Diagnosis tables, lab-vs-field split, RUM rules and Speculation Rules
> rewritten from addyosmani/web-quality-skills `core-web-vitals` (SKILL.md, LCP.md, INP.md, CLS.md) and `performance` (SKILL.md,
> MEASUREMENT.md, RUM.md) @ `afa8da94` (MIT). Thresholds, definitions and syntax checked the same day against web.dev, MDN,
> developer.chrome.com, nextjs.org and vercel.com. Ledger: ../NOTICE.md.

The gate lives elsewhere: `perf-budget.json` + `check-perf-budget.mjs` ([craft.md](craft.md) Step 4e), delivery-gate Block 5, and the emit-time detectors AR-73 / AR-74 / AR-75. Read this file when one of them goes red or a field p75 fails: name the metric, find its **dominant phase**, fix that phase's cause, then measure again under the same conditions.

## The three metrics

| Metric | What it measures | Good | Poor |
|---|---|---|---|
| LCP | when the largest image or text block in the viewport renders | ≤ 2.5 s | > 4.0 s |
| INP | the slowest click, tap or key interaction of the visit (one outlier ignored per 50 interactions) | ≤ 200 ms | > 500 ms |
| CLS | the largest burst of unexpected layout shifts (shifts < 1 s apart, burst ≤ 5 s) | ≤ 0.1 | > 0.25 |

Between good and poor is "needs improvement". A page passes when all three are good at the **75th percentile** of page loads, mobile and desktop judged separately. Shifts within 500 ms of a tap, click or keypress don't count toward CLS; scrolls and drags are not that kind of input.

## Diagnose: find the dominant phase first

Open the DevTools Performance panel (its live metrics show your local values beside the page's CrUX values) or Lighthouse's LCP breakdown; in production the `web-vitals/attribution` build names the element, phase and script. Fix the phase that dominates: time cut from one phase can reappear in the next, so a smaller LCP image on a render-blocked page only turns load time into render delay.

### LCP: four subparts that add up to the whole

| Subpart (share on a healthy page) | Common causes | Fix |
|---|---|---|
| TTFB (~40 %; good ≤ 0.8 s) | redirect hops; CDN misses from per-visitor query parameters; server work on every request | cache the HTML at the CDN (render routes that don't vary per request statically); drop redirects |
| Resource load delay (< 10 %) | LCP image only in CSS, injected by JS, or lazy-loaded | a real `<img>` / `next/image` in the server HTML, never lazy, `fetchPriority="high"` (AR-74) |
| Resource load duration (~40 %) | oversized bytes; image on another origin; many high-priority requests competing | right-sized, modern-format images through `next/image`; same-origin images; one high-priority request |
| Element render delay (< 10 %) | render-blocking CSS or sync `<head>` scripts; element waits for client JS; hidden by an A/B script or an entrance animation (AR-73); long tasks | server-render the LCP element; defer non-critical scripts; full opacity on first paint |

`next/image`: Next 16 deprecated `priority` in favour of `preload`, and its docs prefer `loading="eager"` or `fetchPriority="high"`; use `preload` only when one image is the LCP at every viewport. A web-font LCP: any `font-display` other than `block` or `auto` keeps text visible while the font loads (`next/font` defaults to `swap`).

### INP: three phases of the slowest interaction

| Phase | Common causes | Fix |
|---|---|---|
| Input delay | main thread busy when the user acts: hydration and script evaluation, third-party tags, timers, an earlier interaction still running | ship less JS; `next/script` `strategy="lazyOnload"` for non-critical third parties; split long startup tasks |
| Processing duration | heavy handlers; style writes followed by layout reads (layout thrashing) | do less; paint the UI update, then yield (`await scheduler.yield()` in Chrome 129+ and Firefox 142+, `setTimeout(0)` in Safari); `startTransition` for non-urgent React state (AR-75); read layout before writing |
| Presentation delay | large DOM; big chunks of HTML rendered on the client | a smaller DOM; `content-visibility: auto` for off-screen sections; render on the server |

A long task is any task over 50 ms. Lighthouse cannot measure INP (a lab run has no user); its TBT is a load-time proxy that misses tap delay and the moment users actually interact.

### CLS: what moves, and why

| Cause | Fix |
|---|---|
| media without dimensions | `width`/`height` or `aspect-ratio` ([imagery-and-assets.md](imagery-and-assets.md)); `next/image` requires both unless the image is statically imported or uses `fill` |
| ads, embeds, iframes, async components | reserve `min-height` or `aspect-ratio`; keep the space when the slot comes back empty |
| banners, cookie notices, new items pushed in above the reader without input | overlay them, or fill a slot reserved before the content arrives |
| web-font swap | metric-matched fallback ([typography.md](typography.md) § Web Font Loading; `next/font` `adjustFontFallback`, on by default) or `font-display: optional` |
| animating `top`, `left`, `width`, `height` | `transform` and `opacity`: composited translates don't count |
| an SPA view that settles more than 500 ms after the click | render the next view's loading state at its final size |
| page not restored from the back/forward cache | `pagehide` instead of `unload` listeners; `Cache-Control: no-store` only on pages with sensitive data |

Lab CLS covers the load; field CLS covers the whole visit, so post-load shifts show up only in field data.

## Lab vs field

| | Lab: Lighthouse, DevTools trace | Field: CrUX, RUM |
|---|---|---|
| Sample | one device, one network, one location | real users, devices and whole visits |
| Job | diagnose, reproduce, block regressions | decide whether users have a problem, and which first |
| INP | not measurable (TBT proxy) | measured |

**Field decides, lab diagnoses**: when both exist, field data sets the priority. CrUX aggregates real Chrome users (desktop and Android; not Chrome on iOS, other Chromium browsers or WebView) over a 28-day window, and only for publicly discoverable, sufficiently popular pages, so a new or small site usually has no record: report it as **unavailable, never as passing**. That window also means CrUX trails a deploy by up to 28 days; verify a fix in the lab now and in the field later. Compare lab runs as the median of three or more (craft Step 4e).

## Field data on Vercel (RUM)

- **Vercel Speed Insights** (`@vercel/speed-insights`) is free on every plan but reports only the Real Experience Score; per-metric p75 (LCP, INP, CLS) needs the paid Speed Insights Plus add-on (Vercel docs, 2026-11). So delivery-gate Block 5's INP line needs Plus, CrUX data, or the first-party collection below.
- **First-party, free:** `useReportWebVitals` from `next/web-vitals` in a `'use client'` component rendered once in the root layout, with a stable callback, posting through `navigator.sendBeacon` (fallback `fetch(url, { method: 'POST', body, keepalive: true })`) to a route handler. Outside Next, the `web-vitals` library (`onLCP`, `onINP`, `onCLS`) does the same.
- Telemetry is a product decision: propose the endpoint before adding it. Send name, value, rating, id, navigation type, route template and release; leave out query strings, form input and page text.
- Report p75 per route template, phone and desktop apart, with sample count and window; an average never decides pass or fail. `reportAllChanges` is for debugging only.
- LCP and INP are measurable in Chrome, Firefox and Safari (Baseline since Dec 2025); CLS only in Chromium.
- **App Router soft navigations.** Stable Core Web Vitals and CrUX measure full page loads: after a client-side route change the metrics keep the landing URL, so later routes' INP and CLS are charged to it. Chrome 151+ measures soft navigations (CrUX publishes them as experimental metrics, planned to graduate in May 2027); `web-vitals` v6 reports per-route values with `{ reportSoftNavs: true }`, keyed by the metric's `navigationURL`.

## Speculation Rules: load the next page before the click

```html
<script type="speculationrules">
{ "prerender": [{ "where": { "and": [{ "href_matches": "/*" }, { "not": { "href_matches": "/logout" } }] },
                  "eagerness": "moderate" }] }
</script>
```

- **prefetch** downloads the next document only, no subresources (cheap). **prerender** loads and runs it in a hidden tab, at roughly the cost of an iframe, and activation is near-instant. Prerender is same-origin by default.
- **eagerness** (Chrome): `conservative` on pointer or touch down; `moderate` after a 200 ms hover or on pointer down on desktop, viewport heuristics on mobile; `eager` after a 10 ms hover on desktop (Chrome 143+); `immediate` as soon as the rules load. Defaults: `immediate` for `urls` lists, `conservative` for `where` rules. Chrome caps them (two concurrent `moderate` prerenders, oldest dropped first). `moderate` is Chrome's suggested middle ground; measure hit rate and wasted bytes before widening.
- Exclude URLs whose request has side effects (sign-out, add to cart, language switch, sending an OTP), and hold analytics in a prerendered page until `document.prerendering` is false (the `prerenderingchange` event).
- A site with a CSP allows the inline rules through `script-src` (`'inline-speculation-rules'`, a hash or a nonce).
- Chromium-only and not Baseline: other browsers skip the rules, so treat them as a progressive enhancement.
- **Next.js:** `<Link>` already prefetches routes as they enter the viewport (production builds) and navigates client-side, which is not a document navigation, so a prerender of the same URL goes unused; MDN scopes the API to multi-page apps. Use `where` rules (`href_matches`, `selector_matches`) only for plain `<a>` links that do a full page load, such as links to another app on the same origin.
