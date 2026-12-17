// extract-eval.mjs — decides the `extractor` preset in RULES-LOCAL-LLM.md.
//
// Origin 2026-08-31: a live delegation returned "gemma4" when asked for the tag
// "gemma4:e4b-it-qat". Reworded, the same model returned "e4b-it-qat" — the other
// half. Both came back schema_ok:true / escalate_recommended:false, because the
// self_check validates SHAPE, never correctness. That is the whole reason this
// file exists: structured output that parses is not structured output that is right.
//
// The cases are deliberately full of delimiters small models like to split on —
// colons, slashes, @, ports, hyphenated suffixes.
//
// Usage: node local-llm/evals/extract-eval.mjs <model> [model...]   (run IDLE)

const MODELS = process.argv.slice(2);
if (!MODELS.length) { console.error("usage: extract-eval.mjs <model> [model...]"); process.exit(1); }

const CASES = [
  { ask: "the FULL Ollama model tag exactly as written, including everything after the colon",
    text: "gemma4:e4b-it-qat  classify 12/12  6.1 GB on disk", want: "gemma4:e4b-it-qat" },
  { ask: "the FULL image reference exactly as written",
    text: "FROM ghcr.io/acme/api-server:2.4.1-alpine AS build", want: "ghcr.io/acme/api-server:2.4.1-alpine" },
  { ask: "the complete host and port exactly as written",
    text: "Error: ECONNREFUSED connecting to db-primary.internal:5432 after 3 retries", want: "db-primary.internal:5432" },
  { ask: "the full package name including the scope",
    text: "added 1 package: @violent-madman/unsplash-mcp@1.2.0 in 4s", want: "@violent-madman/unsplash-mcp" },
  { ask: "the complete branch name exactly as written",
    text: "Switched to branch 'feature/ATLAS-412_local-llm-gate'", want: "feature/ATLAS-412_local-llm-gate" },
  { ask: "the full semantic version including any pre-release suffix",
    text: "next@16.2.10-canary.3 published (previous stable 16.2.6)", want: "16.2.10-canary.3" },
  { ask: "the complete environment variable name",
    text: "throw new Error('UNSPLASH_ACCESS_KEY environment variable is required')", want: "UNSPLASH_ACCESS_KEY" },
  { ask: "the full file path exactly as written",
    text: "wrote ~/.claude/local-llm/evals/extract-eval.mjs (2.1 KB)", want: "~/.claude/local-llm/evals/extract-eval.mjs" },
];

const FORMAT = { type: "object", additionalProperties: false, required: ["value"],
  properties: { value: { type: "string" } } };

async function extract(model, c) {
  const t0 = Date.now();
  const r = await fetch("http://localhost:11434/api/chat", { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model,
      messages: [{ role: "user", content: `Extract ${c.ask}.\n\nText: ${c.text}` }],
      stream: false, think: false, format: FORMAT, options: { temperature: 0 } }) });
  const j = await r.json();
  let got = "PARSE_FAIL";
  try { got = JSON.parse(j.message.content).value; } catch {}
  return { ms: Date.now() - t0, got };
}

for (const m of MODELS) {
  let hit = 0, ms = 0; const misses = [];
  await extract(m, CASES[0]); // warm
  for (const c of CASES) {
    const r = await extract(m, c);
    ms += r.ms;
    if (r.got === c.want) hit++; else misses.push(`want "${c.want}" got "${r.got}"`);
  }
  console.log(`${m.padEnd(20)} ${hit}/${CASES.length}  avg ${(ms / CASES.length).toFixed(0)}ms`);
  misses.forEach((x) => console.log(`${"".padEnd(20)} ✗ ${x}`));
  console.log();
}
