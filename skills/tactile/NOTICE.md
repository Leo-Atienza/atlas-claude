# NOTICE — Attribution Ledger

This skill (`tactile`) is the mobile-first entry point of the ATLAS design system. It mirrors the
structure of the user's **`impeccable`** skill (itself based on Anthropic's Apache-2.0 **frontend-design**)
and absorbed the user's **`mobile-app-design`** skill (formerly SK-126, merged in v10.56: `reference/design-principles.md`, `review-checklist.md`, `design-references.md`). All external sources
below are referenced for their published guidance — no proprietary text is copied verbatim; numeric
facts, role names, and conventions are uncopyrightable and are cited for provenance.

| Source | License / status | Used in | What was taken / modified |
|---|---|---|---|
| The user's `mobile-app-design` (SK-126) — `SKILL.md`, `RN_PITFALLS.md`, `CHECKLIST.md`, `REFERENCES.md` | the user's own | most of `reference/*` + `reference/audit-rules.md` | The 8-rule model, glass/squircle playbook, the 15 RN translation traps, and the 22-item review checklist — reorganized from one review playbook into a per-topic build library + a deterministic detector sheet. Since v10.56 the four files live in `reference/` (`design-principles.md`, `review-checklist.md`, `design-references.md`); `review-checklist.md` is still the canonical manual review list. |
| Anthropic `frontend-design` / the user's `impeccable` | Apache 2.0 | `SKILL.md`, `reference/craft.md`, `reference/audit-rules.md` (structure) | The entry-point pattern: modes (craft/teach), Context Gathering Protocol, `<absolute_bans>` shape, `<font_selection_procedure>`, the AI-slop test, the 5-step craft flow, and the audit-sheet format + mandatory-canary concept. |
| Apple Human Interface Guidelines | Apple — referenced, not copied | `reference/platform-conventions.md`, `reference/navigation-and-ia.md`, `reference/motion-and-gesture.md`, `reference/safe-area-and-devices.md`, `reference/touch-and-interaction.md` | 44pt touch targets, 20pt safe-area side margins, navigation/modality conventions, native motion timing, Dynamic Type. |
| Material Design 3 (Google) | CC-BY 4.0 — referenced | `reference/mobile-color.md`, `reference/platform-conventions.md`, `reference/touch-and-interaction.md` | Semantic color roles (`primary`/`primaryContainer`/`onPrimary`/`onPrimaryContainer`), elevation tiers, tonal surfaces, 48dp targets, density. |
| Refactoring UI (Schoger & Wathan) | book — ideas referenced | `reference/mobile-typography.md`, `reference/mobile-color.md`, `reference/mobile-spacing.md` | Hierarchy-via-weight-and-color, "don't use grey text on coloured backgrounds," establishing a spacing/sizing system. |
| WCAG 2.2 (W3C) | W3C — referenced | `reference/touch-and-interaction.md`, `reference/mobile-color.md` | Contrast floors (4.5:1 body / 3:1 large), target sizing (SC 2.5.5), text resize (1.4.4). |
| Stitch `DESIGN.md` glassmorphism patterns | the user's reference exemplar | `reference/glass-and-depth.md` | 24px gutter / 40px section breath / 20px card padding, the glass-layer recipe, the squircle radius system. |
| Expo docs — `expo-blur`, `expo-linear-gradient`, `react-native-safe-area-context`, `react-native-svg`, `expo-image` | MIT / docs | `reference/rn-translation-traps.md`, `reference/glass-and-depth.md`, `reference/safe-area-and-devices.md`, `reference/imagery-and-icons.md`, `reference/platform-verification.md` | Blur intensity calibration, gradient coordinate system, safe-area API, SVG progress-ring pattern, image caching/ATS rules. |
| Chuloo/mural `scripts/check_android_release.py` @ `607c3bbc28f2` | MIT © 2026 Hackmamba | `scripts/aab-inspect.py` (v10.22) | `PAGE_SIZE`, `SECRET_PATTERNS`, `CREDENTIAL_FILE`, `require`, `elf_info`, `dex_lambda_name_spans` and `check_embedded_secrets` copied verbatim; APK support, the CLI and the report shape added; the Play-listing, branding, bundletool and git parts left out. The live-session and "Your data" rules in `reference/state-patterns.md` / `screen-archetypes.md` restate its AGENTS.md and docs (ideas). |
| InlitX/GymMane | GPL-3.0 — idea only, nothing copied | `reference/state-patterns.md` (§ Time-based state, § Live-session screens), `reference/screen-archetypes.md` (§ 7, Your data) | The store-the-deadline timer state machine, the live workout notification, the data export/import group (v10.22). |
| emilkowalski/skills `animate-expo` @ `2d22863` | MIT — idea | `reference/motion-and-gesture.md` § Setup that silently caps or breaks motion, `scripts/app-preflight.mjs` § ios-promotion / gesture-root | The four setup traps, each re-checked against Apple, react-native-gesture-handler and Expo docs (v10.22). |
| Jakeschincariol/replica-skill `replica-launch/listing.py` | MIT © 2026 Jake Schincariol — idea | `scripts/app-preflight.mjs` § store-metadata, `reference/store-listing.md` | The App Store keyword-field lint; limits re-checked against App Store Connect docs (v10.22). |
| dickwu/apple-design-skill | no license — idea only | `reference/audit-rules.md` AR-T32/33, `reference/glass-and-depth.md` | The Liquid Glass checks (Reduce Transparency fallback, glass on content), re-expressed from Apple guidance (v10.22). |

**Original synthesis (no single upstream):** `reference/cross-platform-parity.md`,
`reference/state-patterns.md`, and `reference/platform-verification.md`.

`reference/audit-rules.md` uses the `AR-T##` ID prefix to keep its rule namespace distinct from
impeccable's web `AR-##` rules.
