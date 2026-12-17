---
name: ship-verify
description: "Verify before declaring done: confirms the actual artifact exists, is the right version, and sits at the expected path — never trusts UP-TO-DATE, exit-zero, or \"build succeeded\". Essential for APK/IPA builds, Vercel/Netlify deploys, gh-pages, npm publish, git push. Triggers on /ship-verify, \"is it actually deployed?\", \"verify this shipped\", and autonomously before saying done on any side-effecting task."
---

# /ship-verify — Verify before declaring done

Execute the relevant section based on what was shipped. Never trust the success message alone.

---

## Why this exists

Past sessions showed repeated "shipping" friction:
- APK build reported `UP-TO-DATE` despite the output file being missing
- Wrong APK folder (debug vs release) handed to user
- An APK shipped that didn't match the design
- Stale debug builds presented as fresh

Root cause: trusting the build tool's exit code without checking the actual artifact. **A green exit code is necessary but not sufficient.** This skill is the structured "did the side effect actually happen?" pass.

---

## Step 1 — Identify what was shipped

Pick the matching section. If multiple apply, run each in order.

| Artifact type | Section |
|---------------|---------|
| Build artifact (APK, IPA, .exe, dist/, .whl) | A |
| Mobile app build or store submission (EAS, APK, IPA) | A — **start at A0, before building** |
| Web deploy (Vercel, Netlify, gh-pages, Cloudflare Pages) | B |
| Test suite "passing" claim | C |
| Git operation (commit, push, PR merge) | D |
| npm/pip/gem package publish | F |

---

## Section A — Build artifacts

### A0 — Mobile app pre-build / pre-submit gate (run BEFORE the build)

For an Expo/React-Native app, the expensive failures are the ones a finished binary cannot fix: a bundle identifier is **permanent** once the app reaches App Store Connect, and a rejected upload burns a whole review cycle. Two Expo apps failed this gate the first time it ran: one had no `ios.bundleIdentifier`, the other shipped a 2240×1920 non-square icon. Neither is visible in a device screenshot or a green build.

1. **Completeness gate, with `--store`** (submission blockers escalate from warning to failure):
   ```bash
   node ~/.claude/skills/tactile/scripts/app-preflight.mjs --dir <project> --store
   ```
   **Exit 1 = do not build.** `eas build` will happily produce an unsubmittable binary; fix the FAILs first.
2. **Guideline scan** — `app-store-review` (SK-135) for the rejection patterns a config-level gate cannot see (IAP, privacy/ATT, UGC moderation, private APIs).
3. **Store mandates still current?** `wiki/app-dev/stack.md` carries the Apple build-SDK mandate and the two Play gates. Every row there is time-sensitive — re-verify against the primary source before a release rather than citing the page.
4. **Listing assets ready and correct?** `skills/tactile/reference/store-listing.md` — the required screenshot size, the preview-video autoplay rules, and the alpha-channel asymmetry (Apple forbids it in screenshots, Play requires it in the icon). A binary that passes review still fails if nobody installs it.

Only after A0 passes, build — then verify the artifact with the checks below.

For any "I built X" claim:

1. **File exists at expected path?**
   ```bash
   test -f <expected/path> && echo "EXISTS" || echo "MISSING"
   ```
2. **Non-zero size?**
   ```bash
   stat -c %s <expected/path>  # Linux/Mac
   ls -la <expected/path>       # Windows-friendly
   ```
   Flag anything <1KB as suspicious.
3. **Recent mtime?** (built within last 5 minutes)
   ```bash
   find <expected/path> -mmin -5 -print  # empty output = file is older than 5 min
   ```
   If empty, the build was a NO-OP (UP-TO-DATE lie). Re-run with `--no-cache` or equivalent.
4. **Right variant?** Distinguish debug vs release explicitly.
   - Flutter: `build/app/outputs/flutter-apk/app-debug.apk` vs `app-release.apk`
   - iOS: `build/.../Debug-iphoneos/` vs `Release-iphoneos/`
   - Cargo: `target/debug/` vs `target/release/`
4b. **Android release bundle (.aab / release .apk): inspect what ships** (v10.22). Checks 16 KB page alignment of every 64-bit `.so` and scans every entry for leaked keys and credential files, without printing them; exit 1 = do not upload. Its JSON `notVerified` list goes into the verdict's `Not verified:` line.
   ```bash
   python ~/.claude/skills/tactile/scripts/aab-inspect.py <path/to/app-release.aab>
   ```
5. Report to user:
   ```
   ✅ Built <variant>: <path> (<size>, mtime <ago>)
   ```
   or
   ```
   ❌ Build claim was wrong: <reason>. Re-running.
   ```

---

## Section B — Web deploys

### B0 — Vercel / web deploy pre-flight (run BEFORE the deploy)

A past sweep caught three deploy blockers late (edge-function over size limit, OG-image overflow) that were all visible locally. Before any `vercel --prod` / `netlify deploy`:

1. **Full local build, and READ the output** — not just the exit code. Check per-function bundle sizes against the platform limits (Vercel edge functions 1–4MB depending on plan, serverless 250MB unzipped). A function over the limit builds fine locally and only fails at deploy.
   ```bash
   <build-cmd> 2>&1 | tee /tmp/build-out.txt
   grep -iE "first load|size|kB|MB" /tmp/build-out.txt | tail -20
   ```
2. **Run the test suite** (Section C discipline — re-run, don't cite).
3. **OG-image route check** — if an OG/social-image route exists (`/api/og`, `opengraph-image.*`), render it once locally with the longest realistic title in the dataset. Text overflow at deploy time was a real blocker.
4. **CSS class rename check** — for any new/renamed CSS class, grep existing selectors AND test files for the old name before renaming (`.index-head` collision class, same sweep):
   ```bash
   grep -rn "<old-class>" --include="*.css" --include="*.scss" --include="*.tsx" --include="*.test.*" .
   ```

Only after B0 passes, deploy — then verify with the post-flight below.

For any "deployed to X" claim:

1. **Resolve the live URL** (don't accept "should be at" — check).
2. **HTTP HEAD probe**:
   ```bash
   curl -sI <url> | head -5
   ```
   Must return `HTTP/2 200` (or 304 with caching). 404, 500, or timeout = NOT deployed.
3. **Content-hash match** (when possible — verifies the right artifact deployed, not just any artifact):
   ```bash
   curl -sL <url> | sha256sum
   sha256sum <local-equivalent-file>
   # both hashes must match
   ```
4. **Deploy ID / commit SHA** match the local commit (Vercel: `vercel ls`; Netlify: `netlify status`).
5. Report:
   ```
   ✅ Deployed: <url> | commit <sha> | hash matches local
   ```

---

## Section C — Test "passing" claims

For any "tests pass" claim:

1. **Re-run the test command** (do not trust prior output):
   ```bash
   <test-cmd> 2>&1 | tail -20
   ```
2. **Exit code is 0**:
   ```bash
   echo "exit=$?"
   ```
3. **Pass count ≥ baseline**: if there's a previous baseline (handoff doc, last commit message), the new count must equal or exceed it. Regression = NOT passing.
4. **No skipped tests masquerading as pass**: grep for `skip`, `pending`, `xit`, `it.skip` and report counts.
5. Report:
   ```
   ✅ Tests: <pass>/<total> passing | exit 0 | baseline <prev> (delta +<N>)
   ```

---

## Section D — Git operations

For any "I pushed/merged/committed" claim:

1. **Local SHA exists**:
   ```bash
   git log -1 --format=%H
   ```
2. **Remote tracks it** (for push claims):
   ```bash
   git rev-parse @{u} 2>&1
   git status -sb | head -3
   ```
   `Your branch is up to date with 'origin/...'` means push landed.
3. **PR is in correct state** (for PR merge claims):
   ```bash
   gh pr view <num> --json state,mergedAt,mergeCommit
   ```
4. **Branch tracking is correct** (for new branch claims):
   ```bash
   git branch -vv | grep "$(git branch --show-current)"
   ```
5. **Scope check before "done" on a fix** (v10.22; the fix-scope gates in rustdesk's AGENTS.md, AGPL-3.0, so the ideas only):
   - **Trim the diff.** Every changed hunk in an existing file must be needed by the fix. Revert drive-by cleanup, refactors and fixes to bugs that were already there; list those as follow-ups instead.
   - **Whitespace churn.** Compare the two stats. A file that drops out of the `-w` stat, or shows fewer lines there, carries formatting-only changes: revert those.
     ```bash
     git diff --stat; git diff -w --stat
     ```
   - **Regression surface.** The delivery names it on its own line: `Regression surface: <each existing file or code path whose behavior changed, and why it had to>`. New files don't count; `none` is a valid answer only for a purely additive change.
   - **Stop-loss.** If review follow-ups grow the non-test diff by more than 50% over the first fix, or add a new kind of state (a timer, cache, flag or cross-component reference), stop and ask the user before going further.

---

## Section F — Package publish

For any "published to npm/pip/etc." claim:

1. **Registry returns the new version**:
   ```bash
   npm view <package>@<version>     # npm
   pip index versions <package>     # pip
   gem list <package> --remote      # rubygems
   ```
2. **Version matches what was published** (not a stale cached one).
3. **Install in a clean env succeeds**:
   ```bash
   npx <package>@<version> --version
   ```

---

## Step 2 — Declare the verdict (mandatory, every run)

Verification is not binary, and treating it as binary is the failure this step exists to stop. A run that checked four things and skipped the fifth reads *exactly* like a run that checked all five — unless the skipped one is named out loud. Close every `/ship-verify` with these three lines, in this order:

```
Verified:     <what was actually checked, with evidence — path + mtime, HTTP status, sha, test counts>
Not verified: <every claim in scope that no check above proved — or "nothing">
Verdict:      SHIP | REVISE
```

Rules:

- **`Not verified:` is never omitted.** If it is genuinely empty, write `nothing`. An absent line is indistinguishable from an unexamined one, which is the entire problem.
- It covers **anything the delivery asserts**, not just artifacts: an untested code path, a platform you could not run (release build, another OS, a device you don't have), a config you edited but never exercised, or a claim taken from a tool's own success message instead of an independent check.
- **`REVISE` is the default whenever `Not verified:` contains something load-bearing** — load-bearing meaning that if it turned out wrong, the "shipped" claim is false. Naming a gap and shipping anyway is fine when the gap is cosmetic, but that has to be the user's call, made with the gap in front of them.
- The three lines go **to the user in chat**, not only into a commit body or handoff block — buried there, they surface after the decision they were meant to inform.
- **Negative conclusions are in scope.** "Unreachable", "not supported", "there's no way to do X" are claims that need the same treatment: a sweep that found nothing is a *finding pending*, not a fact, until you list what the sweep didn't cover.

**Why this exists (added 2026-08-14).** Sections A–F all prove that something *is* there. None of them catch the opposite error: concluding something is impossible after a partial sweep. In the session that added this step, four fetch routes were tried against one URL, all four failed, and "the link is unreachable" went to the user as a conclusion — while the tool that read it in a single call had never been tried. Four checks passed and the answer was still wrong, because what *wasn't* checked went unnamed. `Not verified:` is the line that catches that class. See vault `KNOWLEDGE-231`.

---

## Anti-patterns to flag (do not do these)

- ❌ "Build succeeded, file should be at X" — without checking
- ❌ "Tests pass" — citing only the previous run
- ❌ "Deploy triggered" — without curling the URL
- ❌ Trusting `Gradle UP-TO-DATE` after a code change (it's lying about the cache)
- ❌ Saying "done" with no artifact verification at all
- ❌ Dropping the `Not verified:` line because everything "felt" covered — write `nothing` explicitly or list the gaps
- ❌ Reporting a **negative** conclusion ("unreachable", "not possible", "no such option") after a partial sweep, without naming what went unchecked

## When NOT to use this skill

- The "done" claim is for a research/exploration task with no artifact (just a written answer)
- The user explicitly said "I'll verify it myself, just code"
- The change is mid-development with no shipping intent yet

## Reuse with /handoff

`/handoff` (SK-110) already does build + test + push verification before generating the handoff doc. This skill is the more general / lower-level version that can be invoked any time, not just at session end. Use `/ship-verify` mid-session whenever about to make a "shipped" claim; let `/handoff` handle end-of-session.
