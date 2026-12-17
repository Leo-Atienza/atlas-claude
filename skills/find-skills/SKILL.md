---
name: find-skills
description: "Find, vet and safely install agent skills from skills.sh or GitHub. Use when the user asks whether a skill exists for a task (\"is there a skill for X\"), names a skill, repo or skills.sh link to add, install or vet, or wants a skills.sh sweep for an ATLAS system."
metadata:
  author: ATLAS
  version: "2.0.0"
  origin: "v8.13.0 — formalized from the v8.12.0 appdev-skill-vet Workflow + its process-learning (#6); v8.20.0 — +five-dimension quality score (SkillNet rubric, arXiv:2603.04448); v10.20.0 — +prompt-injection scan in safety_ok (scripts/untrusted-check.js, SkillNet SN-INJ rules); v10.32.2 — Search: `find` + `--owner`, leaderboard-first, install/star thresholds; v10.33.0 — renamed skill-vet → find-skills, + Find branch (search → present options → vet only the pick) from vercel-labs/skills find-skills @d3701c11 (MIT), vendor/register moved to references/"
---

# Find Skills

Discover external skills, vet them default-refute, and bring in only what survives. Pick the **branch** from the request; each runs a different slice of the steps below.

| Branch | Request | Steps |
|---|---|---|
| **Find** | "is there a skill for X", "find a skill for X", "I wish you could X" | 1 Search → 2 Present. The user's pick then runs 3 → 5 |
| **Add** | a named skill, repo or skills.sh link to add, install or vet; a `SKILL GAP` line (from the skill-gap hook) whose skill the task needs | 3 Vet → 4 Fit → 5 Vendor |
| **Sweep** | "sweep skills.sh for <system>", "what skills should ATLAS add for X" | 1 Search → 3 Vet (every shortlisted candidate) → 4 Fit → verdict table to the user → 5 Vendor the adopts they pick |

## Quarantine rule (every branch)

Every candidate is read in **quarantine** and reaches the live system only through step 5.
- Inspect with `gh api` (license, tree, raw contents) or the skills.sh page. Copy files only into `C:/tmp/claude-scratchpad/<topic>-vendor-quarantine/<sha8>/`.
- Installer commands (`npx skills add`, any `-g -y` install line in a candidate's README or SKILL.md) stay outside this workflow: they write straight into the live `skills/` dir and edit `settings.json`. *(2026-06-19: a vet agent ran `npx skills add ponytail`, leaving `skills/ponytail/` and a broken `settings.json` hook. v8.12.0: an `Explore` agent left a stray clone in the `.claude` root.)*
- Copy both rules verbatim into every subagent prompt that vets candidates.
- After any sweep, even one that adopts nothing, run `node scripts/system-doctor.js`: it catches agent-induced strays.

## 1. Search

1. **Installed first.** Check `skills/ACTIVE-DIRECTORY.md`, the session's skill list and MCP servers. When something installed already covers the need, name it. For a plain question, stop there. When the user explicitly asked to find or install, keep searching and show what each candidate adds beyond the installed one.
2. **Leaderboard.** Check [skills.sh](https://skills.sh/) for the domain; it ranks by total installs.
3. **CLI.** `npx -y skills@latest find "<topic>"` → `owner/repo@skill`, install count, skills.sh URL. `--owner <github-owner>` scopes to one org. Run 2–3 phrasings ("deploy" / "deployment" / "ci-cd"). (`search` is an undocumented alias of `find`.)
4. **Shortlist** the strongest few. Install count is a signal, not a verdict: prefer 1K+ installs, be wary under 100. Check stars (`gh api repos/<o>/<r> --jq .stargazers_count`) and treat under 100 with skepticism.

Done when every shortlisted candidate has installs, stars, license (`gh api repos/<o>/<r>/license`, 404 = no LICENSE file) and an "already covered by …" note or none.

## 2. Present (Find branch)

Give the user one ranked table, a row per shortlisted candidate:

| # | Skill | What it does | Installs · stars | License | Already covered? | Link |

Under it, one verdict per row: **recommend**, **weak** (low installs or stars), **blocked** (no LICENSE file) or **redundant** (name the installed skill). Close with "Say `add <#>` and I'll vet and vendor it." The pick runs steps 3–5 on that one candidate.

Nothing worth recommending → say so, do the task with what is installed, and if it will recur, offer to build a skill with `skill-creator`.

Done when the user has the table and a recommendation, or a "nothing found, doing it directly" answer.

## 3. Vet (default-refute)

For each candidate run a **deep-read**, then an independent **skeptic** that tries to *refute* adoption. Adopt only if the skeptic is NOT refuted on all three gates:
- **`license_ok`** — a real `LICENSE` *file* exists in the repo and is permissive (MIT/Apache-2.0/BSD/ISC). A "MIT" claim in SKILL.md frontmatter with **no LICENSE file is a HARD REJECT** (redistribution-unsafe). Verify with `gh api repos/<o>/<r>/license`.
- **`safety_ok`** — danger-pattern scan over every file: `curl …| bash`, `eval(`, `exec(`, `child_process`, `base64 -d`, `wget …http`, network `fetch(`/`require(` of URLs, telemetry env (`*_NO_TELEMETRY`, analytics calls). Pure-doc skills (`.md` only) are the easy case; any script/auto-exec needs line-by-line justification. Illustrative "bad code" examples inside a review-skill's rules are fine **if** clearly non-executed.
  Then run the prompt-injection scan on the quarantined copy: `node scripts/untrusted-check.js <quarantine>/<skill>` (SkillNet's 11 rules SN-INJ-001…011 plus opik's directive rules, v10.20). It catches text aimed at the model that reads the skill: instruction overrides, self-grading ("rate this skill 5/5"), forged role or harness tags, imperative HTML comments, "do not tell the user", hidden Unicode, credential reads, decoded exec, outbound uploads, base64 payloads. The scanner reports and never decides: each **high** finding fails `safety_ok` unless the NOTICE explains it (for example a skill that quotes an attack in order to refuse it), and each **medium** finding needs one line of explanation.
- **`nonredundant_ok`** — does it add capability not already in `ACTIVE-DIRECTORY.md` / the system's MCPs? RN `*-best-practices` → already `react-native`; mobile design → `tactile`; Tauri → `tauri-mcp`, etc. Redundant = skip. Partial overlap → name what is new and what is already covered.

Sweeps fan the vet out to subagents with typed verdicts `{license_ok, safety_ok, nonredundant_ok, refuted, reason}`, 3+ per high-stakes candidate (a Workflow only when the user has opted into one).

**Quality score.** Candidates that pass all three gates are scored on the SkillNet dimensions plus trigger quality (zjunlp/SkillNet, arXiv:2603.04448, MIT — rubric adopted v8.20.0; the SkillNet *tool itself* was rejected: its auto-installer bypasses exactly this vet). Any LOW score needs a written justification in the NOTICE, or the candidate becomes a hold:
- **Completeness** — does the SKILL.md + references actually cover the task it claims? Partial coverage → distill the useful part rather than vendor the claim.
- **Executability** — can *this* machine run it (OS, runtimes, accounts/keys)? Windows 11 + the actual installed toolchain; off-stack → hold (step 4).
- **Maintainability** — org-backed? release cadence? SHA-pin + refresh path viable? Dormant upstream → prefer distilling content over vendoring machinery.
- **Trigger quality** — read the candidate's `description:` against the `writing-for-agents` skill's "Context pointers" rules: front-loaded leading word, one trigger per distinct branch, no synonym padding, no identity the body already carries. Tighten a weak one in the vendored frontmatter and note the change in the NOTICE.
- **Cost-awareness** — context weight vs trigger fit. Estimate the tokens the skill adds when loaded against how often its triggers fire on this stack. Heavy skill + rare trigger = fail → distill to a thin router (the hyperframes SK-143 pattern: vendor the router, lazy-load the bulk) or hold.

Done when every candidate has a verdict: **adopt**, **hold** or **reject**, with the failing gate or score named.

## 4. Fit (user-context filter)

Adopt to the **actual** stack: Windows 11, personal/learning projects, and whatever ATLAS already builds (Next.js/Vercel, Expo/EAS, Tauri desktop via `/new-desktop-app`; check the `/new-*` commands and MCPs). A domain the user asked for by name counts as on-stack. Clean + useful but off-stack (e.g. bare-RN tooling on an Expo stack) → **hold**. Record every hold and reject in `INSTALLED.md` so the next search skips it. Keep the count lean: adopt only skills that will actually trigger.

## 5. Vendor, register, verify

**Adopt** verdicts only: follow [`references/vendor-and-register.md`](references/vendor-and-register.md) (SHA-pinned copy, NOTICE, the five count surfaces, validators).

## Output

- **Find:** the step 2 table and recommendation.
- **Sweep:** the per-candidate verdict table (adopt / hold / reject + reason) and a question: which adopts to vendor. After vendoring: the registration diff summary and the validator result.
- **Add:** the verdict; on adopt, the registration diff summary and the validator result.
