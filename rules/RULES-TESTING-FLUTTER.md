---
paths:
  - "**/pubspec.yaml"
  - "**/*.dart"
---

# Flutter Testing Rules

> Path-scoped rule (`~/.claude/rules/`): loads only when a `.dart` file or a `pubspec.yaml` is read or edited. The
> language-neutral testing rules are in `RULES-TESTING.md` (split 2026-11-06, audit F16 — these bullets used to glob onto
> every JS/Python test file).

## Flutter Widget Tests

- **Avoid `pumpAndSettle` on screens with background processing or timers.** It hangs until ALL animations + microtasks settle, which never happens if there's a periodic Timer, a `Stream` subscription, or an animation controller without an explicit `.stop()`. Symptom: test hangs at default 10-minute timeout. Use `await tester.pump(Duration(milliseconds: N))` with explicit timing instead — pump exactly what the test needs.
- Wrap `MaterialApp` with the actual `Provider`/`Bloc`/`ChangeNotifierProvider` from the screen under test. Mocking the state class but not its parent provider yields false-passing tests.
- `Finder.byType(MyWidget)` over `byKey` for component identity — `byKey` is brittle on refactors. Use `byKey` only for testing the same widget under different states.
- Golden tests: pin the device pixel ratio (`tester.binding.window.devicePixelRatioTestValue = 1.0`) and font (`debugDisableShadows = true` is rarely needed; pinning DPR usually fixes drift).
- After a Flutter test refactor, run `flutter test --reporter expanded` to see hangs vs failures vs passes distinctly. The default reporter buffers and lies about progress.

## Scripting Flutter test output

- `flutter test --machine` emits structured JSON. Prefer that over grepping human-readable output when a preflight/CI script computes pass/fail counts (the skipped/pending regex trap in `RULES-TESTING.md` § Preflight Scripts applies here too).
