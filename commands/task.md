---
name: task
description: "Any task-shaped request, new or existing: classify type and scope, route, build, run the quality gates, wrap up. New projects also get AGENTS.md/CLAUDE.md and the local-LLM config. Ex /new."
argument-hint: "<what to do>"
---

# /task — one entry for new and existing work

Task: **$ARGUMENTS**

Classify, route and execute autonomously. Apply every quality gate. Do not ask permission to use tools. If no description was given, ask one question: "What's the task?"

> `/new` was folded into this command (v10.30.0): both classified, built, gated and wrapped up the same way; only the first table differed. Scaffolding a whole app still goes through `/new-web`, `/new-mobile-app`, `/new-desktop-app`.

## Step 1 — Classify the type

| Type | Keywords | Route |
|---|---|---|
| **Bug / Fix** | fix, broken, error, crash, not working, failing, wrong | observe → hypothesize → verify → fix (CLAUDE.md Debugging rule) → offer commit |
| **Feature / New** | add, implement, feature, build, create, new project, start a new, make a | scope check (Step 2) → plan briefly, or plan file if large → build |
| **Review** | review, check, audit, look at this, what do you think | `/code-review` — findings only (Review-vs-Implement rule) |
| **Research** | how does, explain, what is, understand, why | `/recall` + Context7 + codebase tools; `/deep-research` for multi-source questions |
| **Refactor** | refactor, clean up, restructure, simplify | read existing → plan → targeted tests → execute (`/simplify` for the quality pass) |
| **Document** | `.docx` `.pdf` `.pptx` `.xlsx` | the matching built-in skill |
| **Frontend / UI** | website, landing page, UI, dashboard, component | `impeccable` skill (web) · `tactile` (mobile) |
| **Infrastructure** | Dockerfile, terraform, .tf, k8s, CI/CD, ansible | generator + validator pair |

## Step 2 — Classify the scope (features, new things, refactors)

| Scope | Indicators | Route |
|---|---|---|
| **Trivial** | single file, <20 lines, obvious | do it directly |
| **Small** | 1–3 files, clear requirements | brief plan, then build |
| **Medium** | 3–10 files, some ambiguity | present a plan, get approval, execute without stopping between plan and build |
| **Large** | 10+ files, multi-phase, architectural | EnterPlanMode → plan file in `plans/` → execute wave-by-wave, verifying between waves |
| **Massive** | multi-milestone product work | plan file + Workflow-tool fan-out per milestone (RULES-OPERATIONS § orchestration lanes) |

### When the project is new (no `./AGENTS.md` and no `./CLAUDE.md`)

1. Detect the stack from project files (package.json, pubspec.yaml, …).
2. Write `./AGENTS.md` from `~/.claude/templates/project-rules/AGENTS.template.md`: name, stack, the exact checks CI runs plus a one-test command, known expected failures, generated files, conventions. Append the Docker / CI / Makefile hooks when those indicators exist.
3. Write `./CLAUDE.md` from `~/.claude/templates/project-rules/CLAUDE.template.md`: an optional must-not-miss line, `@AGENTS.md`, then Claude-only notes.
4. Never overwrite an existing AGENTS.md or CLAUDE.md; a project with only a CLAUDE.md stays that way unless the user asks.
5. `README.md` missing or title-only → write one before the first push: what it is, a screenshot, how to run it, the stack. GitHub-only syntax (alerts, dark/light screenshots, collapsible sections) is fine.
6. No `./.claude/local-llm.json` → `mkdir -p .claude && cp ~/.claude/templates/local-llm/generic.json .claude/local-llm.json`, then replace `digest.commands` with this project's real test / build / lint commands (RULES-LOCAL-LLM).

(One shared AGENTS.md is the rustdesk / localsend / lossless-cut pattern; v10.22.)

## Step 3 — Execute

- **Bug fix:** capture the actual error first → failing test that reproduces it → fix → green → security scan on changed files → full suite.
- **Feature / new / refactor:** per the scope row; large and massive run wave-by-wave with verification between waves and never stop between phases.
- **Review:** run `/code-review`, present P1 (blocks) / P2 (should fix) / P3 (nice-to-have) — findings only.
- **Research:** `/recall` first; Context7 for library questions; Grep/Glob for their own code; `/deep-research` for multi-source.
- **Infrastructure:** read the matching generator SKILL.md → generate → validate immediately → fix → security scan.

## Step 4 — Quality gates (always, automatically)

- TDD: a failing test before production code.
- Tests run and pass before any "done".
- Security scan: `skills/trailofbits-security/plugins/sharp-edges/` on changed files.
- IaC: generator → validator, always paired.

## Step 5 — Wrap up

- Changes exist → ask "Commit now? [y/n]". Yes → full build + tests first, `git add`, `node ~/.claude/scripts/draft-commit.js` for the message (RULES-GIT), test count in the body.
- Non-trivial problem solved → offer "Document this solution? (`/remember`) [y/n]".
- Summarize what was built in 2–3 sentences.

---

**Plain English triggers**: "fix", "add", "implement", "build", "create", "new project", "start a new", "make a", "I want to build", "review", "refactor", "explain", "debug", "optimize" — anything task-shaped.
