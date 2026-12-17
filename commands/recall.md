---
description: "Ask the whole brain — one query across vault, atlas-kg, graphify, catalog, and the session working set, with deterministic rank fusion (+ semantic layer when indexed)"
argument-hint: "<topic or question>"
---

# /recall — unified retrieval across every ATLAS knowledge layer

!`node ~/.claude/scripts/recall.js "$ARGUMENTS"`

The block above is the fused result: each line shows `target  score  (sources) — note`.
Targets hit by MULTIPLE independent layers (e.g. `vault+graph+kg`) are the most
trustworthy — corroboration is the ranking signal.

Follow-ups:
- **Read the top vault page(s)** (paths are vault-relative under `~/Documents/Wiki/wiki/`) before answering from memory.
- A target starting `~/.claude/projects/` is a harness memory file of that project (v10.43): Read it at that path.
- An `engineering/…#KNOWLEDGE-NNN` target is one log entry: Grep the heading in that file and read the entry, not the whole log.
- `atlas-kg:` entries → `node ~/.claude/hooks/atlas-kg.js query "<entity>"` for the full temporal fact set.
- Multiple graph nodes matched → `wiki/graphify-out/GRAPH_REPORT.md` has the cluster view.
- Need synthesis rather than retrieval → wiki-manage QUERY mode (SK-101; LLM mode, follows wikilinks).
- Zero hits or thin hits → `/recall --deep <query>` (alias `/deep-recall`) before concluding the brain doesn't know.

Flags (pass inside the argument string): `--json` machine output · `--no-semantic` lexical only · `--semantic-only` debug the embedding layer · `--deep` the deep tier below.

## `--deep` — full-corpus semantic search (TurboQuant, offline)

`node ~/.claude/scripts/recall.js --deep "<query>"` runs `scripts/semantic/recall_semantic.py search -k 8`: pure meaning-based similarity that finds notes with zero keyword overlap, over the **whole vault** (1,240 notes on 2026-11-13, incl. `session-log/` handoffs and transcripts; the `graph/` node stubs are left out since v10.43), not just the knowledge pages the fused tier covers. Scores are estimated cosine (0–1); ~0.5+ is a strong hit. Best for "have I dealt with anything *like* this before?" and recovering past sessions.

- Read the top path(s) before answering from memory; cite as `[[wikilinks]]`.
- The index is refreshed weekly by `weekly-graph-sync` step 4a (it sat frozen at 2026-07-20 until 2026-11-06). Results feel stale (new notes since the last build) → `python ~/.claude/scripts/semantic/recall_semantic.py index` (incremental; only changed notes re-embed).
- Runs 100% locally (Ollama `embeddinggemma:300m`, 768-dim, the fast tier's model; one embed call per query; graph/ stubs are not indexed). If the index is missing it says so — run the `index` command once.
- Need LLM synthesis that follows wikilinks and files the answer back → wiki-manage QUERY mode (SK-101).
