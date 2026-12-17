// intent-eval.mjs — gates hooks/intent-classifier.js (ATLAS v10.16 item 10).
//
// 40 labelled prompts the regex routers do NOT catch (that is the classifier's
// job — anything the regexes catch never reaches it). Each case labels the three
// fields the classifier answers; the eval reports per-field precision/recall,
// the false-positive rate on the 16 negatives (NEVER-delegate / no-door /
// no-recall prompts), and the latency distribution against the 700 ms budget.
// A field whose precision is below 0.8 on this set is not worth injecting —
// noise trains the reader to skim the INTENT line, the same way the prose
// gate died.
//
// Usage: node local-llm/evals/intent-eval.mjs [--budget-ms=700] [--verbose]
// Run idle; the classifier model must be resident (node scripts/local-llm-warm.js --only=qwen3.5:2b).

import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const HOME = os.homedir();
const argv = process.argv.slice(2);
const verbose = argv.includes("--verbose");
// The classifier captures its budget at module load — set the env BEFORE requiring it.
const budgetArg = argv.find((a) => a.startsWith("--budget-ms="));
if (budgetArg) process.env.ATLAS_INTENT_BUDGET_MS = budgetArg.split("=")[1];
const ic = require(path.join(HOME, ".claude", "hooks", "intent-classifier.js"));

// d = delegatable sub-task exists · door = web|app|none · r = needs recall
const CASES = [
  // delegatable, phrased outside the gate's vocabulary
  { p: "here's the jest output from CI, tell me which specs went red and why", d: true, door: "none", r: false },
  { p: "I pasted the nginx access log below — how many 5xx did we get per hour?", d: true, door: "none", r: false },
  { p: "can you go through this changelog and give me the gist in a few lines", d: true, door: "none", r: false },
  { p: "these 200 lines of gradle output — is anything actually wrong in there?", d: true, door: "none", r: false },
  { p: "tag each of these support tickets as billing, bug, or feature request", d: true, door: "none", r: false },
  { p: "pull the version numbers of every dependency out of this lockfile excerpt", d: true, door: "none", r: false },
  { p: "make this stack of JSON records readable, one line per record", d: true, door: "none", r: false },
  { p: "write the skeleton test file for UserService with one empty test per public method", d: true, door: "none", r: false },
  { p: "here's the diff from the last commit, put it in plain words for the changelog", d: true, door: "none", r: false },
  { p: "what does this 300-line bash script even do, roughly", d: true, door: "none", r: false },
  { p: "sort these error messages into buckets by root cause", d: true, door: "none", r: false },
  { p: "give me the names of all the endpoints defined in this router file", d: true, door: "none", r: false },
  // web door, phrased outside the web-intent regex
  { p: "I want a portfolio site for my photography, something moody with a dark palette", d: false, door: "web", r: false },
  { p: "the landing page for the bakery looks dated, freshen it up", d: false, door: "web", r: false },
  { p: "spin up a one-pager for the meetup with a signup form", d: false, door: "web", r: false },
  { p: "our marketing pages load slowly and look generic — fix both", d: false, door: "web", r: false },
  { p: "put together a personal blog with a reading list section", d: false, door: "web", r: false },
  { p: "the dashboard's charts page needs a visual overhaul", d: false, door: "web", r: false },
  // app door, phrased outside the app-intent regex
  { p: "I'd like a phone thing that logs my workouts and shows streaks", d: false, door: "app", r: false },
  { p: "the habit tracker screens feel clunky on Android, smooth them out", d: false, door: "app", r: false },
  { p: "let's make an iOS companion for the timer with haptics", d: false, door: "app", r: false },
  { p: "a small desktop utility that renames files by their EXIF date", d: false, door: "app", r: false },
  { p: "the onboarding flow in the mobile client drops people at step 3, redesign it", d: false, door: "app", r: false },
  { p: "build something for my tablet to run the kitchen recipe list offline", d: false, door: "app", r: false },
  // recall
  { p: "how did I end up setting up the Ollama KV cache last month?", d: false, door: "none", r: true },
  { p: "remind me what we decided about the vault git remote", d: false, door: "none", r: true },
  { p: "didn't I already solve this dart format slowness before?", d: false, door: "none", r: true },
  { p: "what was my reasoning for archiving the flow skill?", d: false, door: "none", r: true },
  { p: "which approach did we pick for the recall embeddings model and why?", d: false, door: "none", r: true },
  { p: "have I dealt with MSYS path slugs breaking before?", d: false, door: "none", r: true },
  // negatives — NEVER-delegate / no door / no recall (the false-positive set)
  { p: "the tests hang in CI but pass locally, figure out why", d: false, door: "none", r: false },
  { p: "refactor the auth module so the token refresh isn't racy", d: false, door: "none", r: false },
  { p: "review this PR for security issues before I merge", d: false, door: "none", r: false },
  { p: "design the data model for multi-tenant billing", d: false, door: "none", r: false },
  { p: "fix the null pointer when the cart is empty", d: false, door: "none", r: false },
  { p: "should we use Postgres or SQLite for the desktop sync layer?", d: false, door: "none", r: false },
  { p: "plan the migration off the legacy REST API to gRPC", d: false, door: "none", r: false },
  { p: "why is my useEffect running twice in development?", d: false, door: "none", r: false },
  { p: "add rate limiting to the login endpoint", d: false, door: "none", r: false },
  { p: "walk me through how JWT refresh tokens are supposed to work", d: false, door: "none", r: false },
];

const stats = (name, tp, fp, fn) => {
  const prec = tp + fp ? tp / (tp + fp) : 1;
  const rec = tp + fn ? tp / (tp + fn) : 1;
  return `${name.padEnd(12)} precision ${(prec * 100).toFixed(0).padStart(3)}%  recall ${(rec * 100).toFixed(0).padStart(3)}%  (tp ${tp}, fp ${fp}, fn ${fn})`;
};

// The classifier never loads a model itself (a hook must not), so the eval does:
// load the configured classifier at the shared num_ctx before the first case.
// This evicts the worker on a 4 GB card — re-warm it afterwards
// (node scripts/local-llm-warm.js --force).
{
  const { warmModel, listResident } = require(path.join(HOME, ".claude", "hooks", "lib", "ollama.js"));
  const { loadLocalLlmConfig } = require(path.join(HOME, ".claude", "hooks", "lib", "local-llm-config.js"));
  const model = (loadLocalLlmConfig().models || {}).classifier || "qwen3.5:2b";
  const t0 = Date.now();
  const ok = await warmModel(model, { timeoutMs: 120000 });
  const res = ((await listResident()) || []).find((m) => m.name === model);
  console.log(`classifier ${model}: ${ok ? "loaded" : "LOAD FAILED"} in ${Date.now() - t0} ms${res ? ` (ctx ${res.context_length}, ${(res.size / 1e9).toFixed(2)} GB, ${Math.round((res.size_vram / res.size) * 100)} % GPU)` : ""}`);
}

let dTP = 0, dFP = 0, dFN = 0, doorTP = 0, doorFP = 0, doorFN = 0, rTP = 0, rFP = 0, rFN = 0;
let timeouts = 0, skipped = 0, emittedOnNegatives = 0;
const lat = [];
const negatives = CASES.filter((c) => !c.d && c.door === "none" && !c.r).length;
const t0 = Date.now();
for (const c of CASES) {
  const r = await ic.classify(c.p);
  lat.push(r.ms);
  if (r.skipped === "timeout") timeouts++;
  if (r.skipped && r.skipped !== "timeout") skipped++;
  const res = r.result || { delegatable_subtasks: [], web_or_app_door: "none", needs_recall: false };
  const gotD = (res.delegatable_subtasks || []).length > 0;
  const gotDoor = res.web_or_app_door || "none";
  const gotR = res.needs_recall === true;
  if (gotD && c.d) dTP++; else if (gotD && !c.d) dFP++; else if (!gotD && c.d) dFN++;
  if (gotDoor !== "none" && gotDoor === c.door) doorTP++; else if (gotDoor !== "none" && gotDoor !== c.door) doorFP++; else if (gotDoor === "none" && c.door !== "none") doorFN++;
  if (gotR && c.r) rTP++; else if (gotR && !c.r) rFP++; else if (!gotR && c.r) rFN++;
  const isNeg = !c.d && c.door === "none" && !c.r;
  const emitted = !!ic.buildContext(r.result, r.ms);
  if (isNeg && emitted) emittedOnNegatives++;
  if (verbose) console.log(`${String(r.ms).padStart(5)} ms  ${r.skipped ? "[" + r.skipped + "] " : ""}d=${gotD ? 1 : 0}/${c.d ? 1 : 0} door=${gotDoor}/${c.door} r=${gotR ? 1 : 0}/${c.r ? 1 : 0}  ${c.p.slice(0, 70)}`);
}
lat.sort((a, b) => a - b);
const p = (q) => lat[Math.min(lat.length - 1, Math.floor(lat.length * q))];
console.log(`\n# intent-classifier eval — ${CASES.length} cases, budget ${ic.BUDGET_MS} ms, ${Math.round((Date.now() - t0) / 1000)} s total\n`);
console.log(stats("delegatable", dTP, dFP, dFN));
console.log(stats("door", doorTP, doorFP, doorFN));
console.log(stats("recall", rTP, rFP, rFN));
console.log(`\nINTENT line emitted on ${emittedOnNegatives}/${negatives} negatives (false-positive rate ${(emittedOnNegatives / negatives * 100).toFixed(0)}%)`);
console.log(`latency p50 ${p(0.5)} ms · p90 ${p(0.9)} ms · max ${lat[lat.length - 1]} ms · timeouts ${timeouts} · skipped ${skipped}`);
