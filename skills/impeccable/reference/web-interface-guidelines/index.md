# Web Interface Guidelines — the external-standard review pass

> Folded from the `web-design-guidelines` skill (SK-034) on 2026-11-05. Vendored MIT content from vercel-labs/web-interface-guidelines (`NOTICE.md`, `LICENSE` beside this file). Run it as `/impeccable review <files>` or as the last item of the polish pass.


> **In the ATLAS web-dev system:** the *external-standard* review pass. It checks a build against Vercel's
> published interface guidelines — a different axis from impeccable's `reference/audit-rules.md`, which hunts
> AI-tells and house-style violations. Run both on anything shipping: this one catches "your form inputs lack
> `autocomplete`", audit-rules catches "this looks like every other LLM page". Neither subsumes the other.

# Web Interface Guidelines

Review files against the rules in [RULES.md](RULES.md) — vendored locally, MIT, 103 rules in 17 sections.

## How to run it

1. **Read [RULES.md](RULES.md).** It is on disk; do not fetch anything.
2. Read the target files (if the user gave no path, ask which files to review).
3. Check each file against every applicable section.
4. Report findings as `file:line — rule violated → fix`. Terse. Sacrifice grammar for signal.
   Say so explicitly when a section has zero findings; a silent section reads identically to an unchecked one.

## What it covers

Accessibility · Focus States · Forms · Animation · Typography · Content Handling · Images · Performance ·
Navigation & State · Touch & Interaction · Safe Areas & Layout · Dark Mode & Theming · Locale & i18n ·
Hydration Safety · Hover & Interactive States · Content & Copy · Anti-patterns

## Refreshing the rules

The rules are pinned, not live. Upstream moves slowly, and a review that silently changes its standard
mid-project is worse than one that is a few weeks stale. To update deliberately:

```
crwl "https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md" -o markdown
```

Diff it against `RULES.md`, port real rule changes, then update the pinned SHA in `NOTICE.md`.

**Why local rather than fetch-on-every-run** (this skill used to fetch): the network path made every review
depend on WebFetch — the weakest rung of the fetch cascade — so a review could fail, or silently degrade to
guessing, over a transient network problem. It also meant the skill shipped no licence of its own, because the
repo it was installed from carries none. Both are fixed by pinning. See `NOTICE.md`.
