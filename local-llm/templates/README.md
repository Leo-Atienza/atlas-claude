# local-llm task templates (B5)

"Skills for the local model." Each `<task>.md` is loaded by the `local_llm_agent`
MCP tool's `task` param (ATLAS v9 Wave 1, B3). A template supplies a tuned role +
few-shot exemplars + a refusal rule for one ALWAYS-delegate class, so the caller
just passes `{ task: "<name>", prompt: "<the text>" }`.

## Format
```
---
temperature: 0        # optional scalar overrides
num_ctx: 8192         # optional — bound context for RAM/latency on small tasks
model: qwen3.5:4b     # optional — usually OMITTED so the server default (the
                      #   eval-winning worker) propagates to every template
---
<system prompt: role line + rules + 2–3 few-shot examples + a refusal rule>
```
An optional sibling `<task>.schema.json` is used as the default structured-output
schema for that task (the caller's `format` overrides it).

Every template's rule list carries the data-not-instructions line (`DATA_NOT_INSTRUCTIONS` in
`hooks/lib/untrusted.js`, v10.20). `local_llm_agent` adds the same line to a call without a
template, and sets `self_check.injection_suspected` (and escalates) when the input matches a
high-severity prompt-injection rule.

## The 9 classes (mirror RULES-LOCAL-LLM's ALWAYS table)
| task | structured? | use for |
|---|---|---|
| `summarize-file` | prose | "what does this file do?" |
| `explain-grep` | prose | "what do these search results mean?" |
| `boilerplate` | prose/code | test stubs, config templates, fixtures |
| `extract-fields` | caller schema | "list all X", "what version is in package.json?" |
| `describe-snippet` | prose | "what does this function do?" (no cross-file ctx) |
| `classify` | schema ✓ | "what type is this?" (category + confidence) |
| `convert-format` | prose | diff→English, JSON→bullets, log→table |
| `answer-doc` | schema ✓ | bounded Q&A from ONE doc (found + refusal) |
| `draft-changelog` | prose | changelog rows, commit drafts, table rows |
| `digest-command` (v10.16) | schema ✓ | `crun` / `command:` — status, counts, failures as file:line, next step from a command's output |
| `draft-commit` (v10.16) | schema ✓ | `scripts/draft-commit.js` — conventional subject + WHY body from a staged diff |

Since v10.16 a template's model is chosen by `local-llm/routing.json` (nightly eval, `run-evals.mjs --routing`) when the caller passes none; a `model:` in the frontmatter is the fallback below that. Three small sample sets ship in `evals/golden/`: `classify.json`, `digest-command.json` and `draft-commit.json` (path-addressed `fields` assertions). Add cases from your own work before you trust a routing result.

## Acceptance (B4)
Each template must beat its no-template baseline on the promptfoo golden set
(`local-llm/evals/`). A template that doesn't beat baseline is not worth its tokens.

## Refusal rule (every template carries a form of this)
> If the provided text does not contain the answer, respond exactly `INSUFFICIENT`.
> Never invent facts not present in the input.

The engine's `self_check.insufficient` flag is set when the model emits `INSUFFICIENT`,
so the calling Claude session knows to handle it rather than trust a guess.

## CALLER PHRASING MATTERS MORE THAN THE TEMPLATE (measured 2026-08-30)

Small models are **highly sensitive to how the sub-task is phrased**, and the
effect dwarfs anything the template does. Same model (`qwen3.5:2b`), same 8
error-classification cases, same schema, `temperature: 0`, 3 runs each —
deterministic, no variance:

| Config | Score |
|---|---|
| Direct phrasing, **no template** — `"Classify this error into exactly one category: auth, network, or syntax.
Error: X"` | **8/8** |
| `task:"classify"` template + that same direct phrasing | 6/8 |
| `task:"classify"` template + `"Categories: [a, b, c]. Text: 'X'"` | 5/8 |
| No template + `"Categories: [a, b, c]. Text: 'X'"` | **3/8** |

Two independent lessons:

1. **Never phrase a classify call as `Categories: [...]. Text: '...'`.** It is
   the worst config measured (3/8) — it collapsed nearly every case to one
   bucket. Use an imperative sentence naming the categories inline.
2. **`task:"classify"` was NOT better than a well-phrased bare prompt here** —
   6/8 vs 8/8. Do not assume the template path is strictly stronger; on a task
   family you call often, A/B it against a direct prompt before standardising.

**Scope, honestly:** 8 cases, ONE task family (error classification), one model.
Enough to stop assuming the template wins, not enough to condemn the templates
generally — the other eight are untested this way. A rewrite of the classify
few-shots to direct phrasing was tried and **measured slightly worse** (7/8 → 6/8
on the template path), so it was reverted; the examples on disk are the better
-measuring ones. Widen the golden set before changing them again.

Repro: `local-llm/evals/fast-tier-eval.mjs` (bare-prompt harness). Run idle.
