---
description: "Deploy a web project and prove production is healthy: pre-flight, commit and push, wait for the deployment, check every endpoint, close with the Verified / Not verified verdict."
---

# /verified-deploy — Deploy with automatic production verification

Do not stop at push — verify production. The checks themselves live in `skills/ship-verify/SKILL.md`; this command is the order to run them in.

## Step 1 — Pre-flight

1. `skills/ship-verify/SKILL.md` § B0 (full local build with the output read, test suite, OG-image and CSS-rename checks). Stop if the build or the tests fail.
2. Code scan: leftover `console.log` (not intentional server logs), hardcoded `localhost` URLs, uncommented debug code. Fix when trivial, ask when ambiguous.
3. Env vars the code reads but the project does not define: compare the names in the code with `env-safe list` (never read an env file directly — the safety gate denies it, and values must not be printed).

## Step 2 — Commit and push

As `skills/handoff/SKILL.md` § Step 2: stage by name, `draft-commit.js` message, plain `git push`, never `--force`.

## Step 3 — Wait for the deployment

- **Vercel MCP available (preferred):** find the latest deployment for the project, poll every 15 s until `READY` or `ERROR` (max 5 minutes). On `ERROR` read the build logs, report, stop.
- **No MCP:** poll the production URL with `curl -sI` every 15 s until the deploy id / commit SHA is the one just pushed (max 5 minutes). A fixed wait proves nothing.

## Step 4 — Verify production

1. `skills/ship-verify/SKILL.md` § B post-flight: HEAD probe, content hash where possible, deploy id / commit SHA matches the local commit.
2. Every API endpoint the project exposes: one light request (GET for reads, a minimal POST for writes), status 2xx, key fields present. Report as a table: `Endpoint | Status | Response OK | Notes`.
3. A failure: capture the exact response, compare with local behaviour, fix, restart from Step 1. The same endpoint failing 3 times → stop and report the raw output.

## Step 5 — Quality audit (frontend changes, when the Lighthouse MCP is available)

Lighthouse on the deployed URL: Performance, Accessibility, SEO, Best Practices; flag any score below 90 and any critical accessibility violation.

## Step 6 — Verdict and handoff

Close with the `Verified:` / `Not verified:` / verdict lines of `skills/ship-verify/SKILL.md` § Step 2 — never omit `Not verified:`. Then run `/handoff` with what was deployed, the endpoint table and the Lighthouse scores.

---

**Plain English triggers**: "deploy", "deploy to production", "push and verify",
"ship to prod", "verified deploy", "deploy and check"
