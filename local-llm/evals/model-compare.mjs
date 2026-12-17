// model-compare.mjs — A/B any candidate model against the incumbent on the
// fast-tier classification set + latency. Eval-gated adoption: a model is only
// promoted if it wins on accuracy without losing badly on speed.
//
// Usage: node local-llm/evals/model-compare.mjs <modelA> <modelB> [...]
// Run on an IDLE machine — a concurrent pull/embed job inflates every number.
const MODELS = process.argv.slice(2);
if (!MODELS.length) { console.error("usage: model-compare.mjs <model> [model...]"); process.exit(1); }

const CASES = [
  ["connection timed out","network"],["403 permission denied pushing to origin","auth"],
  ["unexpected token '}' at line 42","syntax"],["ETIMEDOUT after 30s DNS lookup","network"],
  ["invalid api key provided","auth"],["SyntaxError: missing ) after argument list","syntax"],
  ["ECONNREFUSED 127.0.0.1:5432","network"],["token expired, please re-login","auth"],
  ["Unexpected end of JSON input","syntax"],["SSL handshake failed to remote host","network"],
];
const FORMAT = { type:"object", additionalProperties:false, required:["category"],
  properties:{ category:{ type:"string", enum:["auth","network","syntax"] } } };

async function ask(model, err) {
  const t0 = Date.now();
  const r = await fetch("http://localhost:11434/api/chat", { method:"POST",
    headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ model,
      messages:[{ role:"user", content:`Classify this error into exactly one category: auth, network, or syntax.\nError: ${err}` }],
      stream:false, think:false, format:FORMAT, options:{ temperature:0 } }) });
  const j = await r.json();
  let got = "PARSE_FAIL";
  try { got = JSON.parse(j.message.content).category; } catch {}
  return { ms: Date.now()-t0, got };
}

for (const m of MODELS) {
  try {
    const cold = (await ask(m, "warmup")).ms;
    let hit = 0, total = 0; const misses = [];
    for (const [err, want] of CASES) {
      const { ms, got } = await ask(m, err);
      total += ms;
      if (got === want) hit++; else misses.push(`${err.slice(0,24)}→${got}`);
    }
    console.log(`${m.padEnd(20)} ${hit}/${CASES.length}  cold ${(cold/1000).toFixed(1)}s  avg ${(total/CASES.length).toFixed(0)}ms`);
    if (misses.length) console.log(`${"".padEnd(20)} misses: ${misses.join(", ")}`);
  } catch (e) { console.log(`${m.padEnd(20)} FAIL ${e.message.slice(0,60)}`); }
}
