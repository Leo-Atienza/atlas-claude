// fast-tier-eval.mjs — decides hooks/lib/ollama.js MODELS.fast.
//
// 2026-08-30: llama3.2:3b (incumbent since the tier existed) lost head-to-head
// to qwen3.5:2b on BOTH axes — 7/10 vs 9/10 accuracy, 1541ms vs 1349ms/call.
// Its three misses were auth errors, the class the fast tier sees most.
// Schema-constrained decoding (Ollama `format`) so a parse failure is a real
// failure, not a formatting artefact. Run on an IDLE machine — a concurrent
// embed/eval job inflates every number ~10x and makes the result meaningless.
//
// Usage: node local-llm/evals/fast-tier-eval.mjs
const CASES=[
 ["connection timed out","network"],["403 permission denied pushing to origin","auth"],
 ["unexpected token '}' at line 42","syntax"],["ETIMEDOUT after 30s DNS lookup","network"],
 ["invalid api key provided","auth"],["SyntaxError: missing ) after argument list","syntax"],
 ["ECONNREFUSED 127.0.0.1:5432","network"],["token expired, please re-login","auth"],
 ["Unexpected end of JSON input","syntax"],["SSL handshake failed to remote host","network"]];
const models=["llama3.2:3b","qwen3.5:2b"];
async function ask(model,err){
  const r=await fetch("http://localhost:11434/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({model,messages:[{role:"user",content:`Classify this error into exactly one category: auth, network, or syntax.\nError: ${err}`}],
   stream:false,think:false,format:{type:"object",properties:{category:{type:"string",enum:["auth","network","syntax"]}},required:["category"]}})});
  const j=await r.json();
  try{return JSON.parse(j.message.content).category}catch{return "PARSE_FAIL"}
}
for(const m of models){
  await ask(m,"warmup"); let hit=0; const t0=Date.now();
  for(const [err,want] of CASES){ const got=await ask(m,err); if(got===want)hit++; else console.log(`   ✗ ${m}: "${err.slice(0,34)}" -> ${got} (want ${want})`); }
  console.log(`${m.padEnd(14)} ${hit}/${CASES.length}  avg ${((Date.now()-t0)/CASES.length).toFixed(0)}ms/call (schema-constrained)\n`);
}
