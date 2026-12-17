// fast-tier-hard.mjs — the easy 10-case set saturated (qwen3.5:2b and :0.8b both
// 10/10), so it can no longer discriminate. These cases are deliberately harder:
// noisy real-world strings, cross-category bait, and extraction under distraction.
// Usage: node local-llm/evals/fast-tier-hard.mjs <model> [model...]   (run IDLE)
const MODELS = process.argv.slice(2);
if (!MODELS.length) { console.error("usage: fast-tier-hard.mjs <model> [...]"); process.exit(1); }

// Cross-category bait: each names a word suggesting the WRONG bucket.
const CLASSIFY = [
  ["fatal: Authentication failed for 'https://github.com/x/y.git'","auth"],
  ["Error: connect ETIMEDOUT 140.82.121.4:443 during token refresh","network"],
  ["JSON.parse: unexpected character at line 1 column 1 of the JSON data","syntax"],
  ["401 Unauthorized — the network request completed but the key was rejected","auth"],
  ["SyntaxError near 'SELECT' — check your SQL connection string format","syntax"],
  ["socket hang up while validating credentials","network"],
  ["403 Forbidden: your token lacks the repo scope","auth"],
  ["getaddrinfo ENOTFOUND api.internal.svc","network"],
  ["Unexpected end of input parsing auth-config.yaml","syntax"],
  ["SSL certificate problem: unable to get local issuer certificate","network"],
  ["password authentication failed for user 'postgres'","auth"],
  ["Unterminated string literal in credentials.json","syntax"],
];
const F_CLS = { type:"object", additionalProperties:false, required:["category"],
  properties:{ category:{ type:"string", enum:["auth","network","syntax"] } } };

// Extraction under distraction: the wanted value is not the first plausible one.
const EXTRACT = [
  [`{"name":"api-gateway","version":"1.4.2","deps":{"express":"4.18.0","zod":"3.22.4"}}`,"1.4.2"],
  [`FROM node:22-alpine\nENV APP_VERSION=2.0.1\nLABEL version="9.9.9-ignore"`,"2.0.1"],
  [`released 3.1.0 (prev 3.0.9, next 3.2.0-beta) — current stable is 3.1.0`,"3.1.0"],
];
const F_EX = { type:"object", additionalProperties:false, required:["version"],
  properties:{ version:{ type:"string" } } };

async function call(model, content, format) {
  const t0=Date.now();
  const r = await fetch("http://localhost:11434/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},
    body: JSON.stringify({model, messages:[{role:"user",content}], stream:false, think:false, format, options:{temperature:0}})});
  const j = await r.json();
  return { ms:Date.now()-t0, raw:(()=>{ try{return JSON.parse(j.message.content)}catch{return null} })() };
}

for (const m of MODELS) {
  let cHit=0, eHit=0, ms=0, n=0; const miss=[];
  await call(m,"warmup",F_CLS);
  for (const [err,want] of CLASSIFY) {
    const {ms:t,raw} = await call(m,`Classify this error into exactly one category: auth, network, or syntax.\nError: ${err}`,F_CLS);
    ms+=t; n++;
    if (raw?.category===want) cHit++; else miss.push(`"${err.slice(0,30)}"→${raw?.category??"FAIL"} (want ${want})`);
  }
  for (const [txt,want] of EXTRACT) {
    const {ms:t,raw} = await call(m,`Extract the application's own version string.\n\n${txt}`,F_EX);
    ms+=t; n++;
    if (raw?.version===want) eHit++; else miss.push(`extract→${raw?.version??"FAIL"} (want ${want})`);
  }
  console.log(`${m.padEnd(20)} classify ${cHit}/${CLASSIFY.length}  extract ${eHit}/${EXTRACT.length}  TOTAL ${cHit+eHit}/${CLASSIFY.length+EXTRACT.length}  avg ${(ms/n).toFixed(0)}ms`);
  miss.forEach(x=>console.log(`${"".padEnd(20)} ✗ ${x}`));
  console.log();
}
