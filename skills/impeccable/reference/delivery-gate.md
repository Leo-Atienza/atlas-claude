# Delivery Gate — the design receipt: PASS/FAIL, one line per item, evidence per line

> Added 2026-09-07 (web-dev upgrade, items D7 · D12). Shape adapted from `miqdadbadjuber/anti-slop`
> @ `568d2f3` § Delivery Gate (MIT); the evidence discipline is `/ship-verify`'s `Verified:` /
> `Not verified:` applied to design. Ledger: ../NOTICE.md.

The verification chain exists and is excellent — 4a detectors + canary, 4b three engines, 4c
completeness, 4d contrast + copy truth, 4e perf budget. What was missing is **a single artifact that
reports it**. `/ship-verify` is the *artifact* receipt (did it deploy, is it fresh, right variant);
this is the *design* receipt. They compose; neither replaces the other.

**Rules of the report:** four blocks · one line per item · every `PASS` backed by concrete evidence,
never the word "pass" · a `FAIL` anywhere means fix first, re-run, then ship · anything not run says
`NOT RUN` with the reason, never a silent omission. **Negative conclusions are claims too**: "no
dead links" needs the count that was checked.

Evidence format (from the source, kept verbatim as the bar):
`AR-83 PASS: every button has a real href or onClick — 12/12 clicked, each landed where its label says`
Not `AR-83 PASS`.

---

## The report (page / site builds)

```
DELIVERY GATE — <project> · <route(s)> · <date> · stamp: <archetype · genre · register>
Design Read: "<the one line declared before generating>"

Block 1 · Hard gates (absolute)
  contrast        PASS  check-contrast.mjs: 18/18 pairs ≥ 4.5:1 both schemes (min 4.62 textMuted/surfaceRaised)
  mobile          PASS  320/375/414/768 shot; no horizontal scroll (html/body overflow-x: clip); no two-line CTA
  honest copy     PASS  copy-verification: 0 unsourced figures; extract-copy substrate 1,240 words vs résumé + brand doc
  dead controls   PASS  22/22 interactive elements clicked; nav 6/6 land on existing sections/pages
  states          PASS  empty / loading / error present on 3/3 data surfaces (screenshots: states-*.png)
  flows           PASS  2 flows (order, sign-in) × 15 edge cases run; 0 open S1/S2 · 1 S4 logged (forms, auth or data only)
  mark            PASS  svg_audit.py: 0 FAIL on favicon.svg + wordmark.svg; preview sheet read at 16 px (only when the build ships its own mark)
  keyboard        PASS  Tab order = visual order; focus ring visible on 22/22; Esc closes 2/2 dialogs; axe 0 violations
  every theme     PASS  light + dark both rendered, contrast both schemes (above), fonts/layout intact (shots)
  stamp           PASS  AR-71: /* impeccable · archetype: … */ at app/globals.css:1; ledger recorded
  tokens          PASS  AR-72: 0 colour/font literals outside @theme (grep sheet, canary first)
  detectors       PASS  audit sheet 0 BLOCK / 1 ADVISORY (AR-43 signage labels — accepted, reason below)

Block 2 · Purpose gates (technique allowed, written reason required — DECISIONS.md)
  gradients       absent
  glass           absent
  glow            absent
  shadow          one elevation step on the sticky nav only — "the only surface that overlaps content"
  badges          absent
  feature cards   absent — features are a tabular spec sheet (F3): "the content is comparable, not parallel"
  animations      entrance stagger on the hero (once) + row press — "the hero is the only rare surface; rows are 100+/day"
  illustrations   one hand-built SVG (H9) — "the loaf is the product"

Block 3 · Liveliness (dials declared, levers hit)
  dials           E2 / R2 / M2 — held from hero to footer (section rhythm: 2 breaks of 7)
  focal point     one per screen: hero headline · spec sheet · the quote · the CTA line
  accent          one, ochre, on 3 surfaces (primary CTA, the mark, the rule under h2) — < 5 % of any viewport
  identity motif  the ruled-line grammar (every section opens on a 1 px rule that is drawn on reveal)
  whitespace      structural: 96/144 px section beats, 8–12 px inside groups

Block 4 · Craftsmanship
  critique        P4 H5 E4 S4 R5 V4 (V vs ledger: last 5 = bento · bento · long-form · stat-led · letter → split hero)
  radius / CTA    one radius scale (0 / 2 / 999 px); CTA labels name the action ("Order the Tuesday loaf")
  palette         2 core + 1 accent; no buzzwords (AR-39 0 hits); not a clone of a named product (AR-87)
  logo-swap test  swap the wordmark and the page still reads as this bakery — the grammar and the loaf carry it
  blind review    round 2/3 · first read "a neighbourhood bakery; order the Tuesday loaf online" = thesis · 0 blockers · 0 majors · 2 minors (fixed)
  decisions       7/7 one-line reasons written (DECISIONS.md)

Block 5 · Performance (public sites)
  budget          PASS  check-perf-budget.mjs: perf 94 (median of 3) · LCP 1.8 s lab · CLS 0.00 · JS 61 KB · CSS 9 KB · fonts 2 · 14 req
  INP             UNMEASURED (field-only) — useReportWebVitals collection live (free Speed Insights has no INP); first p75 due after deploy → re-run with --inp
  measure after deploy   NOT RUN — deploy pending; ship-verify carries the artifact receipt

Not verified: <nothing | the list>
Verdict: SHIP | REVISE
```

Block 1 items and where their evidence comes from: contrast → `check-contrast.mjs` output · mobile →
`shot.mjs` / `verify-browsers.mjs` at the four widths + AR-56 · honest copy → `copy-verification.md`
+ AR-42/83 · dead controls → the click-through list (element by element; a static mockup says so and
verifies by inspection instead) · states → craft Step 3.5 shots · keyboard → `verify-browsers.mjs
--a11y` (axe + the Tab walk: stops, `noVisibleFocus`, `invisibleFocus`, trap) · every theme → both-scheme contrast + shots per theme · stamp →
`rotation-ledger.mjs record` · tokens → the AR-72 grep · detectors → the sheet with its canary · mark →
`scripts/logo/svg_audit.py` + `preview_sheet.py` and the judgement tests in [imagery-and-assets.md](imagery-and-assets.md) § Testing a mark you drew (v10.22).

**flows** (v10.22; after replica-skill's `replica-test`, MIT; builds with forms, auth or stored data, static pages say "n/a"): number each flow's cases `F01-H1` (happy path), `F01-E1…` (edge), `F01-N1…` (negative), and run every flow through these edge cases: empty input · very long input · emoji and accents · two tabs at once · double-click on submit · back button mid-flow · refresh mid-flow · slow network · offline · expired session · another user's data stays invisible · time zones and DST · 390 px width · keyboard only · screen-reader labels. Severity: S1 data loss, a security hole, wrong payments, or the core flow blocked · S2 a feature broken with no workaround · S3 broken with a workaround · S4 cosmetic. Report only bugs you reproduced; an open S1 is a FAIL, and every fix starts with a failing test.

Block 2 reads the decision ledger ([build-ledger.md](build-ledger.md) § 6): each technique is either
**absent** or carries its one-line reason. A technique present with no line is a FAIL. Block 3 quotes
the Design Read and the dials (§ 4 there). Block 4 carries the six-axis scores (§ 5), the logo-swap
answer and the blind review (§ 5b): a first read that misses the thesis, or any open blocker, is a FAIL. Block 5 is `check-perf-budget.mjs` (craft Step 4e) and the post-deploy field reading:
`build-workflow.md` step 10 prescribes Speed Insights; **this line is what makes it happen** — a
public site's gate is not closed until the first field p75 is captured and re-run through the budget
(`--inp <ms>` or `--field crux.json --require-field`). Free Speed Insights reports only the Real Experience
Score, so the INP p75 comes from Speed Insights Plus ($10/project/month on Pro), the site's CrUX record if it
has one, or free first-party `useReportWebVitals` collection ([web-vitals.md](web-vitals.md) § Field data).

## The short form (component builds)

```
DELIVERY GATE — <Component> · component-scope
  states     PASS  8/8 rendered in Button.preview.html (states.png); loading/error/success carry copy, not colour alone
  contrast   PASS  ink/fill 7.1:1, focus ring 3.4:1 vs surface (check-contrast.mjs or computed inline)
  a11y       PASS  outline focus ring (never border, never transitioned); 44 px; disabled = opacity + cursor + attribute
  keyboard   PASS  reachable, Enter/Space activate, Esc where applicable
  tokens     PASS  AR-72: adopts project tokens, 0 literals
  critique   P4 H4 E5 S4 R4
Verdict: SHIP | REVISE
```

## Skip conditions (proportional — every gate names when it does not apply)

| Build | Gate |
|---|---|
| Public site / page | full report, all five blocks; Block 5 measured after deploy |
| Internal app surface / dashboard | Blocks 1–4; Block 5 lab-only (no field reading expected) |
| Single component | short form |
| Throwaway artifact, option board, scratch demo | none — say "throwaway, no gate" in the hand-off so its absence is a statement, not an omission |
| A small fix inside a shipped site | Block 1 lines the fix could have broken (contrast, states, keyboard) + the AR-72 grep; `--diff` regression shot per craft 4a |

The report is pasted into the hand-off **after** the stamp is recorded and **before** `/ship-verify`
runs; its `Verdict` feeds ship-verify's default (any load-bearing `NOT RUN` → REVISE).
