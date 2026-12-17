# Rules: Local LLM Delegation (MANDATORY)

> Loaded on-demand when delegating sub-tasks. Core summary lives in CLAUDE.md; full triggers and models live here.

`local_llm_agent` is a zero-cost MCP tool backed by local Ollama. **Apply the delegation gate on every sub-task before spending Claude tokens.**

## The delegation engine (v2 — ATLAS v9 Wave 1, B3)

`local_llm_agent` is no longer a bare prompt-pipe. New optional params turn it into a delegation engine (all backward-compatible with `prompt`/`model`/`system`):
- **`task`** — load a tuned template from `local-llm/templates/<task>.md` (role + few-shot + refusal rule + optional schema). The 9 classes mirror the ALWAYS table below: `summarize-file`, `explain-grep`, `boilerplate`, `extract-fields`, `describe-snippet`, `classify`, `convert-format`, `answer-doc`, `draft-changelog`.
- **`format`** — a JSON schema; Ollama constrains the reply to match it (structured output, verified 20/20-class reliable on the golden set). Overrides a task's default schema.
- **`vote`** — self-consistency k (run k samples, majority-vote; `agreement` reported in `self_check`). Use k=3 for ambiguous classification.
- **`two_pass`** — free-form answer, then a second call formalizes it to the schema (helps small models on non-trivial structured tasks).
- **`num_ctx`** — per-call context window (see the context reality below). **`temperature`**, **`timeout_ms`**, **`images`** (vision, with `qwen3-vl:4b`).
- **Response `self_check`** — every reply ends with `[self_check] {schema_ok, agreement, insufficient, escalate_recommended, reason}`. **If `escalate_recommended` is true (parse-fail / low agreement / the model said INSUFFICIENT), escalate that sub-task to Claude** — don't trust a shaky local answer (FrugalGPT cascade).
- Every call logs one line to `logs/delegations.jsonl` (`/observe` Delegation section + the weekly scorecard read it).
- **Thinking is OFF by default** (`think:false`). qwen3.5* are hybrid thinking models; leaving thinking on made a trivial classification take ~100 s vs ~5 s. Delegation wants direct answers — never enable `think` for delegation (if a task needs step-by-step reasoning, it belongs with Claude).

> The upgraded server only takes effect after a **client restart** (Claude Desktop + Claude Code both load `mcp-servers/local-agent/index.js`). Verified in-session via direct stdio (17/17). If a live session still shows the v1 tool signature, restart the client.

## Measured latency (2026-08-30, Ollama 0.33.2, idle machine)

**Delegation is ~10x cheaper than every older note in this file claimed.** The
"~2.2 s warm" figure below dated from Ollama 0.31.2 and is dead. Re-measured on
an idle machine with flash-attention + q8_0 KV:

| Model | Cold load | Warm (short) | Warm (schema-constrained) |
|---|---|---|---|
| `qwen3.5:2b` | 11.7 s | **0.2 s** | ~1.35 s |
| `qwen2.5:7b` | 9.8 s | **0.2 s** | — |
| `llama3.2:3b` | 11.9 s | 0.2 s | ~1.54 s |
| `qwen3.5:4b` | 36.6 s | 0.3 s | — |
| `gemma4:latest` | 47.3 s | 0.7 s | — |

**Cold load dominates, generation does not.** So the cost question is "is this
model already warm?", not "is this task big enough to be worth it." Batch
delegations onto ONE model rather than spreading them across three.

> **Measure on an IDLE machine.** A concurrent embed/eval job inflates every
> number here ~10x (15–21 s for a one-word classify). Two benchmark passes were
> thrown away to this before the numbers above were trusted.

## The context reality (v10.16, 2026-09-05 — supersedes the v9 B1 note below)

**Every ATLAS caller now passes `num_ctx: 16384` on every call, and that one value lives in `config/local-llm.default.json`.** Measured on this machine (Ollama 0.33.3, a 4 GB laptop GPU):

| Call | Resident | GPU share | 1-token call, warm |
|---|---|---|---|
| `qwen3.5:2b`, num_ctx unset (native 262144) | **5.6 GB** | 27 % | **2170 ms** |
| `qwen3.5:2b`, num_ctx 16384 | 3.1 GB | 61 % | **74 ms** |
| `qwen2.5:7b`, num_ctx unset (native 32768) | 6.0 GB | 39 % | — |
| `qwen2.5:7b`, num_ctx 16384 | 5.4 GB | 42 % | 113 ms |

Two facts decide the design: (1) Ollama sizes the KV cache to the model's **native** context when `num_ctx` is unset, so the fast tier was CPU-split and 30× slower than it needed to be; (2) Ollama **reloads the model (8–9 s) on ANY `num_ctx` change, in either direction** — so the value must be identical across the MCP engine, `hooks/lib/ollama.js`, the session-start warm-up, the Python transcript hook, `morning-brief.js` and the evals (all read the same config). 16384 was chosen over 8192 because it costs nothing on the 2B (76 vs 74 ms) and ~nothing on the 7B (113 vs 120 ms) while covering ~50 KB of input. Inputs that do not fit auto-raise to the next power of two up to `max_num_ctx` (32768 — one reload, unavoidable); past that the reply carries `self_check.input_truncated: true` and escalates. Pass `num_ctx` yourself only to pin it. `OLLAMA_CONTEXT_LENGTH=16384` is set on the server for stragglers but is **inert on 0.33.3** — the server log reads it, then applies a VRAM-based default (4096 on this card) that `/api/chat` loads ignore in favour of the model's native max; only the per-request value binds. `OLLAMA_FLASH_ATTENTION=1` + `OLLAMA_KV_CACHE_TYPE=q8_0` stay on.

**VRAM reality:** the desktop already holds ~2.7 GB of the 4 GB card, so even the 2B is only ~60 % GPU-resident and **loading the 7B evicts the 2B** (and gemma4 evicts the 7B). Two models do not stay warm together; the session-start warm-up (`scripts/local-llm-warm.js`, config `warm`) therefore matters mostly for the first model used, and a mixed 2B/7B workload pays a reload per switch. Prompt evaluation, not generation, is the latency: ~8k input tokens cost 20–37 s on either model, which is why `crun` shows the model only 12 KB of output.

<details><summary>Superseded v9 B1 note (kept for the record)</summary>

Ollama 0.33.2 defaulted `OLLAMA_CONTEXT_LENGTH` to 262144 capped to the model's native max (qwen2.5:7b 32768, gemma4 131072, gemma4:12b 262144); the docs' "default 4096" was stale; `num_ctx` was described as "for bounding down, not raising", `OLLAMA_CONTEXT_LENGTH` was deliberately left unset, and text delegation was left unbounded so long docs would never truncate. The measurement above is why that changed: unbounded text calls were paying the same trap the vision path had fixed on 2026-08-30.

</details>

## Phrasing beats templates (measured 2026-08-30)

**How you phrase the sub-task moves accuracy more than which template you pick.**
`qwen3.5:2b`, 8 error-classification cases, same schema, temp 0, 3 runs each —
fully deterministic:

| Config | Score |
|---|---|
| Direct imperative, **no template** | **8/8** |
| `task:"classify"` + direct imperative | 6/8 |
| `task:"classify"` + `Categories: [...]. Text: '...'` | 5/8 |
| No template + `Categories: [...]. Text: '...'` | **3/8** |

- **Phrase it as an instruction**, naming the options inline:
  `Classify this error into exactly one category: auth, network, or syntax.
Error: <text>`
- **Never** use the `Categories: [a, b, c]. Text: '<x>'` shape — worst measured, and it
  collapsed almost every case into one bucket.
- **`task:` is not automatically better than a good bare prompt.** A/B it on any task
  family you call often. `schema_ok:true` only means the JSON parsed — it does NOT mean
  the answer is right, and `escalate_recommended` stayed false on every wrong answer above.

*Scope: 8 cases, one task family, one model. Enough to stop assuming templates win; not
enough to condemn them. Widen `local-llm/evals/` before acting further. A rewrite of the
classify few-shots was tried, measured worse, and reverted — see `local-llm/templates/README.md`.*

## Delimiters break small extractors (measured 2026-08-31)

**`schema_ok: true` is not `answer_correct: true`, and this is the sharpest live proof yet.**
Asked for the model tag `gemma4:e4b-it-qat`, `qwen2.5:7b` returned `"gemma4"`. Reworded to
demand "everything after the colon", it returned `"e4b-it-qat"` — the other half. Both replies
came back `schema_ok:true`, `escalate_recommended:false`, because self_check validates SHAPE.

Eval (`local-llm/evals/extract-eval.mjs`, 8 delimiter-heavy cases — colons, slashes, `@scope`,
`host:port`, branch names, pre-release versions, Windows paths):

| Model | Score |
|---|---|
| `qwen2.5:7b` (was the extractor preset) | **6/8** |
| `qwen3.5:2b` | 7/8 |
| `qwen3.5:4b` | **8/8** |
| `gemma4:e4b-it-qat` | **8/8** |

- **Route extraction to `gemma4:e4b-it-qat`** (or `qwen3.5:4b` when RAM is tight). The
  `extractor` preset was moved accordingly.
- **The default worker was NOT changed.** On the hard classify set `qwen2.5:7b` ties
  `qwen3.5:4b` at 15/15 and is faster (1557 ms vs 2428 ms). Its weakness is specific to
  delimiter-heavy extraction, so the fix is routing that one task class — not a blunt swap.
- **Always eyeball an extracted identifier** that contains `:` `/` `@` before using it.
  Nothing in `self_check` will flag a half-captured token.

## Native tool-calling: DECIDED NOT TO WIRE (2026-08-31)

Every text model here reports `tools` via `ollama show` (`qwen2.5:7b`, `qwen3.5:2b/4b`,
`gemma4`), and the engine never sends a `tools` array. That looks like a gap. It isn't —
**it was evaluated and deliberately declined**, recorded here so each audit stops
re-raising it:

- **`format` already beats it at the only job it would do here.** The realistic use for
  tool-calling in a *delegation* engine is coaxing structured output. Ollama's `format`
  does that with genuine **constrained decoding** at the sampler; tool-calling is the
  model *choosing* to emit a call and is strictly weaker for the same goal.
- **Tool-calling implies a loop, and a loop is NEVER-delegate.** Call → execute → feed
  result back → repeat is multi-step agentic work. That is on the NEVER list by name, and
  it would hand a 2–7B model unbounded file/command access on the side of the fence where
  a wrong answer is hardest to catch.
- **YAGNI.** No sub-task in the ALWAYS table needs it. Building an agent loop inside a
  one-shot delegation tool is machinery in search of a use.

**Revisit only if** a concrete task appears that is bounded, single-shot, and genuinely
needs the model to pick among tools — not because the capability line exists.

*(`gemma4`'s `audio` capability is a different story: it's unexploited and genuinely
unevaluated. That one is a real open lead, not a declined one.)*

## The Delegation Gate

Before processing any sub-task, ask: *"Can a small model answer this from only the text I'm about to provide?"*

- **YES → call `local_llm_agent` immediately. Do not use Claude tokens.**
- **NO → proceed with Claude.**

When in doubt, try local first. If the result is poor, escalate to Claude.

## ALWAYS delegate (no exceptions)

| Trigger | Examples |
|---------|---------|
| Summarize or describe a file | "What does this skill file do?", "Describe this config" |
| Explain grep / search output | "What do these results mean?", "Summarize these matches" |
| Generate boilerplate | Test stubs, CRUD scaffolding, config templates, fixture data |
| Extract fields / entities from text | "List all skill names", "What version is in package.json?" |
| Describe an isolated code snippet | "What does this function do?" (no cross-file context needed) |
| Classify or categorize text | "Is this semantic or procedural?", "What type of error is this?" |
| Convert / reformat content | diff → plain English, JSON → readable summary, log → bullet list |
| Simple bounded Q&A from a single doc | "What's the expiry date in this file?", "How many items are listed?" |
| Draft repetitive structured content | Changelog entries, commit message drafts, table rows |

## NEVER delegate (keep with Claude)

- Architecture decisions, design tradeoffs, system design
- Complex multi-step debugging (requires cross-file or runtime context)
- Security review or vulnerability analysis
- Planning, task decomposition, roadmaps, acceptance criteria
- Any output that will be committed / deployed without human review
- Cross-file analysis requiring project-wide understanding
- Anything where a wrong answer is hard to catch

## Models — the routing table (v9 Wave 1, B2/B4 eval-gated)

> **v10.16:** the machine-readable version of this table is `local-llm/routing.json`, rewritten nightly by `local-llm/evals/run-evals.mjs --routing` (best model per task by golden-set score, then latency; ties keep the previous pick). A `task:` call with no `model:` takes the table's pick before the template's `model:` and before the default worker. Edit the candidate lists in `run-evals.mjs` (`ROUTING_CANDIDATES`), not this prose, to change what gets considered.

Golden-set eval (`local-llm/evals/`, 2026-07-12) **REFUTED** the assumed qwen3.5:4b swap: 19/20 vs qwen2.5:7b's 18/20 (a single case = noise), and qwen3.5:4b measured **~1.8× slower warm** (3957 ms vs 2230 ms). No clear win → the proven **qwen2.5:7b stays default** (eval-gated, not vibes-gated). qwen3.5* are hybrid **thinking** models; the engine sends `think:false` (thinking made a trivial classify ~20× slower). Never enable `think` for delegation. Re-run `node local-llm/evals/run-evals.mjs` with a larger golden set to revisit.

| Model | Role | Notes |
|-------|------|-------|
| **`qwen2.5:7b`** | **Default worker** | 4.7 GB, CPU/GPU split, 32K ctx. 18/20 golden set. **Measured 2026-08-30: 9.8 s cold, 0.2 s warm.** The proven default. |
| `qwen3.5:4b` | GPU-resident / long-ctx option; config `long_doc` + `vision` model (10.31 F30) | 3.4 GB — fits the 4 GB card fully (frees VRAM for co-residency); **256K** ctx; 19/20 golden set but ~1.8× slower. Reach for it when VRAM headroom or a very long context matters, or if a bigger eval shows a real accuracy edge. |
| `qwen3.5:0.8b` | **REFUTED as FAST tier (2026-08-31)** | 1.0 GB, 256K ctx, ~2x faster (1002 ms vs 2125 ms). Tied 10/10 on the easy set — but that set is **saturated**; on the harder cross-category set it scored **11/15 vs qwen3.5:2b's 13/15**, collapsing to `auth` whenever a credential word appeared anywhere (keyword matching, not comprehension). Speed did not buy the accuracy. |
| **`qwen3.5:2b`** | **FAST tier (promoted 2026-08-30, held 2026-08-31)** | 2.7 GB — co-resident. Now `MODELS.fast` in `hooks/lib/ollama.js`, replacing llama3.2:3b after beating it on BOTH axes (9/10 vs 7/10, 1349 ms vs 1541 ms/call). Hook summarization, behaviour-mining, bulk classification. Re-run: `node local-llm/evals/fast-tier-eval.mjs`. |
| `qwen2.5-coder:7b` | Code-heavy tasks | 4.7 GB, 32K ctx — now pulled. Code explanation/boilerplate where a coder model helps. |
| **`gemma4:e4b-it-qat`** | **Strong general (promoted 2026-08-31)**; the long-doc model until 10.31 F30 moved config `long_doc` to `qwen3.5:4b` | 6.1 GB on disk, **7.1 GB resident**, 131K ctx, 15/15 hard set. Strictly better than `gemma4:latest` (same score, 3.5 GB less RAM, faster cold) — `gemma4:latest` is now droppable. Reports vision+audio+tools. |
| `gemma4:e2b-it-qat` | Smallest multimodal | 4.3 GB disk, **4.7 GB resident**, 31% GPU — the most GPU-resident of the family. 13/15 (missed two cross-category baits), so accuracy-sensitive work belongs on e4b. |
| `gemma4:12b-it-qat` | Highest-quality / long | 12B QAT, up to **256K** ctx, ~10 GB resident. Better reasoning; CPU-bound ~44 s cold load — warm first (`ollama run gemma4:12b-it-qat ""`) or retry. q8_0 KV now halves its KV cache. |
| `llama3.2:3b` | ~~Fast tier~~ **demoted 2026-08-30** | 2.0 GB, 131K ctx. Lost the fast-tier seat to `qwen3.5:2b`: 7/10 vs 9/10 accuracy AND slower (1541 ms vs 1349 ms/call). Its misses were all **auth** errors. Droppable. |
| `qwen3-vl:4b` | **Vision** (with `images`) | 3.3 GB — screenshot description, alt-text, UI-state pre-checks (B6). Pass file paths via `images`. |
| `qwen3-embedding:0.6b` | **REFUTED as recall embedder (2026-08-30)** | 639 MB, 32K ctx. E1 finally ran for real: **14/16 vs embeddinggemma's 15/16**, regressing web-dev + concept. Same verdict at cap 2000 AND cap 8000, so its long context does not rescue it. `embeddinggemma:300m` stays. Dead weight — droppable. |

## Named agents (dispatch presets — added 2026-07-20)

**Registration:** the `local_llm_agent` MCP server (`mcp-servers/local-agent/index.js`) is now registered in **Claude Code at user scope** (`claude mcp add local-agent -s user -- node <path>`; verified Connected). It loads on the **next Claude Code launch** — a session already running won't see the tool. In an in-flight session you can still delegate by calling Ollama directly (`/api/chat` at `localhost:11434`).

Ergonomic shorthand over `local_llm_agent`: pick the agent by the job and the preset fills in the `task` template; `local-llm/routing.json` picks the model. A `model:` you pass overrides that eval-gated pick, so pass one only where the row does (no routing entry, or vision). All zero-cost; all obey the escalate-on-`self_check` rule; override any field per call. These are **conventions over the existing engine, not new code** — the server already routes by `task`+`model`.

| Agent | Call args | Best for |
|-------|-----------|----------|
| **summarizer** | `task:"summarize-file"` | File / long-doc summaries; model from `routing.json` (pinned to `gemma4:e4b-it-qat` 2026-08-31 → 2026-11-06). |
| **coder** | `task:"describe-snippet"`; for stubs `model:"qwen2.5-coder:7b"`, `task:"boilerplate"` | Explain an isolated snippet (routed); generate stubs / scaffolding / fixtures (`boilerplate` has no routing entry, so the coder model is pinned). |
| **classifier** | `task:"classify"`, `vote:3` | Fast high-volume categorization; `vote:3` on ambiguous cases. |
| **extractor** | `task:"extract-fields"` | Pull fields / entities → structured JSON (pass `format`). **Moved off `qwen2.5:7b` 2026-08-31**: the default worker scores only **6/8** on delimiter-heavy extraction (`local-llm/evals/extract-eval.mjs`) — it split `gemma4:e4b-it-qat` into `e4b-it-qat` and over-captured a scoped npm package. gemma4:e4b-it-qat and `qwen3.5:4b` both score **8/8**; `routing.json` now makes the pick nightly. Pass `model:"qwen3.5:4b"` (3.4 GB vs 7.1 GB resident) only when RAM is tight. |
| **reformatter** | `model:"qwen2.5:7b"`, `task:"convert-format"` | diff→prose, JSON→summary, log→bullets. |
| **doc-qa** | `task:"answer-doc"` | Bounded Q&A from a single long document; model from `routing.json`. |
| **vision** | `model:"qwen3.5:4b"`, `images:[...]` | Screenshot description / alt-text — 11 s warm, fine interactively (config `vision`; see Vision delegation below). `model:"qwen3-vl:4b"` when exact figures/OCR matter. Always pass `model:` here: without one a local call falls back to the text-only default worker. |
| **worker** (default) | `model:"qwen2.5:7b"` | General fallback when no preset fits. |

Escalate the sub-task to Claude whenever the reply's `self_check.escalate_recommended` is true (parse-fail / low vote agreement / model said INSUFFICIENT).

## Vision delegation (CORRECTED 2026-08-30 — it was a tuning bug, not a ceiling)

**The old "~123 s cold, batch only, never interactive" verdict was wrong, and it
cost this system a whole extra rung.** Root cause: Ollama sizes the KV cache to
the model's NATIVE context when `num_ctx` is unset. `qwen3-vl:4b` is a 3.3 GB
model with a **262144** native context — so one screenshot loaded **25.9 GB
resident at 90% CPU** on a 32 GB machine. Not the 4 GB card's fault.

Measured, same 306 KB screenshot, same prompt:

| Config | Resident | Cold | Warm |
|---|---|---|---|
| `qwen3-vl:4b`, default ctx | **25.9 GB** | 157 s | 101 s |
| `qwen3-vl:4b`, `num_ctx 8192` | **4.0 GB** | 47 s | — |
| `qwen3.5:4b`, default ctx | — | 73 s | **11 s** |

**The engine now defaults vision calls to `num_ctx: 8192` automatically**
(`LOCAL_AGENT_VISION_NUM_CTX` to override; pass `num_ctx` explicitly for a
long-context vision task). Verified end-to-end through the MCP server: 4.0 GB
@ ctx 8192, description still accurate. Text delegation is deliberately NOT
capped — prompts are small and capping would silently truncate long-doc work.

**Model choice for vision — all three of these are already pulled:**
- **`qwen3.5:4b`** — 11 s warm. The default choice for interactive screenshot work.
- **`qwen3-vl:4b`** — slower, but read exact figures off a chart more reliably
  (it recovered "35,483 ms / 53.1 FPS" where qwen3.5:4b gave a looser gloss).
  Prefer it when precise numbers/OCR matter more than latency.
- **`gemma4`** — reports `vision`, `audio`, `tools`, `thinking` via `ollama show`.
  Audio input is entirely unexploited by this system. Text-only claims about
  gemma4 elsewhere in this file are wrong.

Good fits: alt-text generation, bulk screenshot captioning, UI-state pre-checks.
Keep with Claude: design-quality judgment and AR-rule auditing — a faster VLM
does not make "is this UI good?" a wrong-answer-easy-to-catch question.

## The remote rung — free hosted VLM (v10.7.2, opt-in)

~~The local rung tops out on this card... That is a hardware ceiling, not a tuning problem.~~
**Refuted 2026-08-30 (see the vision section above): it was a tuning problem — an unset `num_ctx`.
Local vision is now 4.0 GB / 47 s cold, and `qwen3.5:4b` does it at 11 s warm. Try LOCAL FIRST.**
The remote rung still earns its place for fine-detail OCR / table extraction, where a hosted 12B VLM
genuinely reads better than anything that fits a 4 GB card.

`local_llm_agent` now takes **`remote: true`**, which routes the same call to NVIDIA's NIM catalog
(OpenAI-compatible, **free endpoint**, ~40 RPM) instead of Ollama. Default remote model:
`nvidia/nemotron-nano-12b-v2-vl` — a 12B VLM with multi-image, video, VQA and table-extraction, served
free. This makes interactive screenshot work possible at **zero cost and zero VRAM**.

**The cascade is now three rungs:**

| Rung | When | Cost |
|---|---|---|
| **local** (Ollama) | default for everything; all text delegation; batch/offline vision | free, private |
| **remote** (`remote:true`) | vision that must be *interactive* — OCR, table extraction, UI-state pre-checks | free, ~40 RPM |
| **Claude** | `escalate_recommended`, and all NEVER-delegate work | tokens |

**Nothing routes remote unless you pass `remote: true`.** No `NVIDIA_API_KEY` set → remote calls fail
closed with a clear message and the local path is untouched, so the tool stays fully offline-capable.

### Differences from the local rung — read before trusting output

- **PRIVACY: the prompt and images leave this machine.** Local delegation is private by construction;
  remote is not. Keep it **off** for screenshots containing personal data, credentials, or client work.
  This is why it is opt-in per call rather than an automatic escalation.
- **`format` is enforced by instruction, not constrained decoding.** Ollama's `format` genuinely
  constrains the sampler; NIM's `response_format` support varies per model, so sending it risks a 400 on
  the whole call. The schema is injected as a system instruction instead — so **`schema_ok` is likelier
  to be false on the remote rung**, and `self_check` escalates as designed. Structured extraction that
  must be reliable belongs local.
- **`num_ctx` and `think` do not apply remotely.** `max_tokens` (default 1024) does, and is remote-only.
- **Max 5 images per prompt** (`NIM_MAX_IMAGES_PER_PROMPT` upstream default); the engine refuses past
  that before spending the upload.
- **A task template's `model:` is an Ollama tag** and is never used as a remote model id — pass `model`
  explicitly to override the remote default.

### Agent preset

| Agent | Call args | Best for |
|-------|-----------|----------|
| **vision-remote** | `remote:true`, `images:[...]` | Interactive screenshot/OCR/table work — the case `vision` (local) cannot serve at 123 s. Free, needs `NVIDIA_API_KEY`. |

Setup: get a free `nvapi-` key at build.nvidia.com (no card), then set `NVIDIA_API_KEY`. Optional
overrides: `LOCAL_AGENT_REMOTE_MODEL`, `NVIDIA_BASE_URL`.

**Still keep with Claude regardless of rung:** design-quality judgment and AR-rule auditing. A faster
VLM does not make "is this UI good?" a wrong-answer-easy-to-catch question.

## The OpenRouter rung — free models with automatic switching (v10.34.0, opt-in)

`remote: "openrouter"` sends the call to OpenRouter free models. `remote: true` (or `"nvidia"`) is still NVIDIA NIM.
Nothing goes to OpenRouter unless you pass this value.

- **Models:** `OPENROUTER_FREE_MODELS` in `mcp-servers/local-agent/index.js`, 10 reviewed `:free` models, strongest first
  (`nvidia/nemotron-3.5-super-vl:free` first). The list is a snapshot of 2026-11-06. A new free model is not used until
  you add a line to the list. `liquid/lfm-2.5-2.6b:free` is left out on purpose: its model page says prompts and outputs
  may be kept to train Liquid models.
- **Switching:** a busy provider (429 without `X-RateLimit-*` headers), a missing model, a 5xx, or an empty reply moves
  the call to the next model. A model that fails is skipped for 10 min in that server process. The public catalog
  (`/api/v1/models`, fetched once per 6 h) removes retired models and, for `images`, models without image input.
- **Stops (no switch):** OpenRouter's own 429 (account-wide free limit per minute or per day, with `X-RateLimit-*`
  headers; the error gives the reset time), 401, 402, 403, and timeouts. All free models share ONE quota: 50
  requests/day, 1000/day after 10 credits bought. When the quota is gone, stay local.
- **Key rotation:** `OPENROUTER_API_KEY_2` and `OPENROUTER_API_KEY_3` are optional fallback keys.
  When key 1 gets OpenRouter's own 429 (account limit) or a 401/402, the SAME request goes to key 2, and
  key 3 takes over if key 2 hits the same conditions. Each stopped key is paused until its limit resets (from `X-RateLimit-Reset`, max 24 h; 1 h after a 401/402). When every
  key is paused, the call is refused before any request. 403 does not switch keys (OpenRouter also sends it for
  flagged input). A key with a $0 credit limit still runs free models.
- **Money guard:** a pinned `model` must end in `:free`, or the call is refused before any request.
- **Reasoning:** sent as `reasoning: {effort: "none"}` unless the catalog says reasoning is mandatory for that model
  (`recursive/flint-v1.0:free`). Reasoning tokens count against `max_tokens` (default 1024).
- **Same limits as the NVIDIA rung:** the prompt leaves this machine; `format` is an instruction, not constrained
  decoding; `num_ctx` and `think` do not apply.
- **Setup:** the user sets `OPENROUTER_API_KEY` (and optionally `OPENROUTER_API_KEY_2` and `OPENROUTER_API_KEY_3`) as Windows user variables,
  then restarts Claude Desktop and Claude Code.
  Optional override: `OPENROUTER_BASE_URL`.

| Agent | Call args | Best for |
|-------|-----------|----------|
| **openrouter-free** | `remote:"openrouter"` | A bounded task that a local model does badly or too slowly, with no private data in it. |


## Hardware ceiling (this machine, verified 2026-06-24)

These notes assume a laptop GPU with **4 GB VRAM** and 32 GB system RAM. Anything larger than ~4 GB runs CPU-bound (slow). Delegation sweet spot: **≤8B / ≤~10 GB** (`gemma4` 8B, `qwen2.5:7b`). Big models (27B–31B, ≥18 GB: `qwen3.6:27b-mtp`, `gemma4:31b-it-qat`) fit in 32 GB RAM but are too slow for quick offload — evaluated and deliberately skipped. `DiffusionGemma 26B-A4B` (MoE, 3.8B active) would be the *ideal* fit but Ollama can't run it yet (llama.cpp PR #24427 unmerged as of Jun 2026 — revisit when `ollama pull diffusiongemma` works). Re-check any new model's size against this 4 GB ceiling before pulling.

## Keep-alive & warm-up (v10.16 — reverses the 2026-06-24 "leave 5m" decision)

`OLLAMA_KEEP_ALIVE=60m` (User env, server restarted 2026-09-05) and every ATLAS call also sends `keep_alive` from the shared config, so a model stays loaded across a working session instead of unloading 5 min after the last delegation (10–47 s cold load each time). `hooks/session-start.sh` §10 launches `scripts/local-llm-warm.js --embed` **detached** (no wall-time cost — measured 0.87–1.05 s start, unchanged): it loads the config `warm` list (the worker — a second model evicts the first on this card) and the recall embedding model at the shared `num_ctx`, skipping when Ollama is down, a breaker is open, the model is already resident at that context, or a warm-up ran in the last 10 min (`logs/local-llm-warm.jsonl`). `recall.js` fires `--only=<embed model>` detached when it finds the embed model cold and answers lexically at once (3.07 s → 0.48 s). The 2026-06-24 RAM worry was about gemma4:12b at its 256K native KV cache; bounded `num_ctx` removed it.

## The pipeline around the engine (v10.16)

The gate above is still the primary door — but three surfaces now feed the local model without Claude pasting anything:

- **`files:`** on `local_llm_agent` — paths read server-side (200 KB cap, env/credential/key paths refused). Summarising a 40 KB doc costs Claude ~50 tokens (`local-llm/evals/delegation-acceptance.mjs` case `files-input`).
- **`crun <cmd>`** (`bin/crun`, `scripts/crun.js`; also `command:` on the tool, which passes the Bash safety gate first) — runs a chatty command, archives the full output under `cache/digests/run-*.log`, returns a schema-constrained digest (status · counts · failures as `file:line` · next step) when the output exceeds `digest.min_lines` (40). `context-guard` advises it once per command family per session for anything on `digest.commands` (global default + project `.claude/local-llm.json`). Exit code passes through. 1,212-line `git log --stat` → 399-byte digest; latency is prompt evaluation (12 KB window ≈ 4k tokens ≈ 10–20 s on this card).
- **Background pre-digests: OFF** (`digest.pre_digest: false`, 2026-11-14; last `pre-digest` row 2026-11-12). `post-tool-monitor` still logs a large Read (≥ `digest.min_bytes`) as a candidate but does not queue it for `scripts/digest-worker.js`. Nothing reads `cache/digests/<sha1(path)>.md` since the pre-Read injection was removed in 10.31 (audit F21). Set the flag true only together with a reader (`_pre_digest_note` in `config/local-llm.default.json`).
- **`node ~/.claude/scripts/draft-commit.js`** — conventional commit subject + WHY body from the staged diff (`draft-commit` template); `/handoff`, `/done`, `/task` and RULES-GIT route through it. Drafts are reviewed, never auto-committed (Local-Splitter T4 is net-negative on code edits, positive on output-heavy text).
- **Intent classifier** (`hooks/intent-classifier.js`, inside `prompt-router.js`): when none of the regex routers fired, one schema-constrained call to the classifier asks {delegatable sub-tasks, web/app door, needs recall} and injects an INTENT line. Skips itself unless the classifier is resident; budget and default state per SYSTEM_CHANGELOG [10.16.0] (eval: `local-llm/evals/intent-eval.mjs`, 40 cases).
- **Telemetry:** every path logs to `logs/delegations.jsonl` with `raw_bytes` / `digest_bytes`; `/observe` §7 shows "tokens kept off Claude" (delivered digests only, never pre-digests: `hooks/lib/delegation-savings.js`) and the candidates ledger (`logs/local-llm-candidates.jsonl` — large outputs that still went through Claude); `drift-proposer` proposes `delegation_idle` when ≥ 20 candidates met < 5 delegations in 7 days.
- **Routing:** `local-llm/evals/run-evals.mjs --routing` (nightly task `nightly-local-llm-evals`, 03:30) scores every task's golden set across its candidate models and writes `local-llm/routing.json`; the engine, crun, the digest worker and draft-commit take the table's model for a task with no explicit one. The presets below remain the human-readable view; the table is the machine one.
