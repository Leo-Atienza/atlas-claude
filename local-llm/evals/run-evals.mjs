#!/usr/bin/env node
// run-evals.mjs — B4 (ATLAS v9 Wave 1). A lean, zero-dependency golden-set eval
// runner for the local delegation engine. Two jobs:
//   Phase A (model gate): run every golden with its template across candidate
//     models → pass-rate table. This is the eval-gated B2 default-model decision.
//   Phase B (template value): run the golden with NO template (plain prompt) for
//     the candidate default → confirm the template beats its no-template baseline
//     (B5 acceptance).
//
// Faithful to the engine: loads the SAME templates/<task>.md (+ .schema.json),
// uses think:false, temperature 0, and the template/case schema as Ollama `format`.
// Speaks /api/chat directly (no MCP/SDK dependency — the harness lives outside the
// server dir). promptfoo is the documented upgrade path if llm-rubric grading or a
// web viewer is ever wanted; a deterministic runner is enough for these decisions.
//
// Usage: node run-evals.mjs [model1 model2 ...]   (default: qwen2.5:7b qwen3.5:4b)
//        node run-evals.mjs --routing             (rewrite routing.json)
//        node run-evals.mjs --scores <task> [model]  (per-case JSON line; proposals.js eval)
//        node run-evals.mjs --self-test           (every case's canned `examples`, no model)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pickBest, selfCheck as routingSelfCheck } from "./routing-pick.mjs";

const { ungrounded } = createRequire(import.meta.url)("../../hooks/lib/grounded.js");
// v10.31 (audit F30): a candidate whose breaker is OPEN is skipped for THIS run only —
// the other candidates still score, so one dead model no longer freezes routing.json.
let isBreakerOpen = () => false;
try { ({ isBreakerOpen } = createRequire(import.meta.url)("../../hooks/lib/ollama.js")); } catch {}

const BASE = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
const ROOT = path.join(os.homedir(), ".claude", "local-llm");
const TPL = path.join(ROOT, "templates");
const GOLDEN = path.join(ROOT, "evals", "golden");
const ARGS = process.argv.slice(2);
// --routing (v10.16 item 14): per TASK, run its golden across that task's candidate
// models and write local-llm/routing.json — the eval-gated table the delegation
// engine, crun, the digest worker and draft-commit consult for a task with no
// explicit model. Without the flag the v9 Phase A/B behaviour is unchanged.
const ROUTING = ARGS.includes("--routing");
const POSITIONAL = ARGS.filter((a) => !a.startsWith("--"));
const MODELS = POSITIONAL.length ? POSITIONAL : ["qwen2.5:7b", "qwen3.5:4b"];
const BASELINE_MODEL = MODELS[MODELS.length - 1]; // the candidate we're considering as default
const ROUTING_FILE = path.join(ROOT, "routing.json");
// Candidates per task — the models already pulled on this machine that plausibly
// fit the task; the eval decides among them. An unlisted task gets the worker.
const ROUTING_CANDIDATES = {
  "classify": ["qwen3.5:2b", "qwen3.5:4b", "qwen2.5:7b"],
  "extract-fields": ["qwen2.5:7b", "gemma4:e4b-it-qat", "qwen3.5:4b"],
  "summarize-file": ["qwen2.5:7b", "gemma4:e4b-it-qat", "qwen3.5:4b"],
  "answer-doc": ["qwen2.5:7b", "gemma4:e4b-it-qat", "qwen3.5:4b"],
  "describe-snippet": ["qwen2.5-coder:7b", "qwen2.5:7b"],
  "digest-command": ["qwen2.5:7b", "qwen3.5:2b", "qwen2.5-coder:7b"],
  "draft-commit": ["qwen2.5:7b", "qwen2.5-coder:7b"],
};
const DEFAULT_CANDIDATES = ["qwen2.5:7b"];
// v10.16: evaluate at the SAME num_ctx production uses (config/local-llm.default.json),
// otherwise the eval measures a differently-loaded runner than the engine calls.
let DEFAULT_NUM_CTX = 16384;
try { DEFAULT_NUM_CTX = Number(JSON.parse(fs.readFileSync(path.join(os.homedir(), ".claude", "config", "local-llm.default.json"), "utf8")).num_ctx) || DEFAULT_NUM_CTX; } catch {}

function loadTemplate(task) {
  try {
    const raw = fs.readFileSync(path.join(TPL, `${task}.md`), "utf8");
    const fm = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    const meta = {}; let system = raw.trim();
    if (fm) { for (const l of fm[1].split("\n")) { const m = l.match(/^([a-z_]+):\s*(.+)$/i); if (m) meta[m[1]] = m[2].trim(); } system = fm[2].trim(); }
    let schema = null; try { schema = JSON.parse(fs.readFileSync(path.join(TPL, `${task}.schema.json`), "utf8")); } catch {}
    return { system, schema, num_ctx: meta.num_ctx ? Number(meta.num_ctx) : undefined };
  } catch { return { system: "", schema: null }; }
}

// Reply caps the production callers use, so a case is scored at the length the real caller allows
// (10.71.2: the flat 400 cut every digest-command reply mid-JSON). Sources: scripts/crun.js (700),
// scripts/digest-worker.js (400), scripts/draft-commit.js (300). Other tasks go through
// mcp-servers/local-agent, which sets no cap; they keep 400 so a rambling model cannot hang the run.
const NUM_PREDICT = { "digest-command": 700, "summarize-file": 400, "draft-commit": 300 };
const DEFAULT_NUM_PREDICT = 400;

async function callModel({ model, system, prompt, format, num_ctx, num_predict }) {
  const messages = [];
  if (system) messages.push({ role: "system", content: system });
  messages.push({ role: "user", content: prompt });
  // num_predict cap: delegation answers are short; without the template's "be terse"
  // instruction a model can otherwise ramble unboundedly (Phase B hang, fixed here).
  const body = { model, messages, stream: false, think: false, options: { temperature: 0, num_predict: num_predict || DEFAULT_NUM_PREDICT, num_ctx: num_ctx || DEFAULT_NUM_CTX } };
  if (format) body.format = format;
  const r = await fetch(`${BASE}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json();
  return d.message?.content ?? "";
}

function tryParse(t) { try { return JSON.parse(t.trim()); } catch {} const m = t.match(/[{[][\s\S]*[}\]]/); if (m) { try { return JSON.parse(m[0]); } catch {} } return null; }

// `fields` (v10.16): path-addressed assertions on the parsed reply — equals /
// contains / regex / maxLength / gte — so nested schemas (digest counts,
// failures[0].file, commit subjects) can be asserted without a bespoke branch.
function assertFields(parsed, fields) {
  return fields.every((f) => {
    const v = String(f.path).split(".").reduce((o, k) => (o == null ? undefined : o[k]), parsed);
    if ("equals" in f && v !== f.equals) return false;
    if (f.contains != null && !String(v ?? "").toLowerCase().includes(String(f.contains).toLowerCase())) return false;
    if (f.regex && !new RegExp(f.regex, "i").test(String(v ?? ""))) return false;
    if (f.maxLength != null && String(v ?? "").length > f.maxLength) return false;
    if (f.gte != null && !(Number(v) >= f.gte)) return false;
    return true;
  });
}

// v10.22 (harvest finding 37): `mustNot` (regexes the reply must never match; the
// must_not_include of caveman's fidelity eval, Apache-2.0) and `grounded` (every number, path and
// quote in the reply must occur in the prompt; hooks/lib/grounded.js) apply to every case.
function assertCase(task, expect, reply, structured, prompt = "") {
  if (expect.mustNot && expect.mustNot.some((re) => new RegExp(re, "i").test(reply))) return false;
  if (expect.grounded && ungrounded(reply, prompt).length) return false;
  if (structured) {
    const p = tryParse(reply);
    if (!p) return false;
    if (Array.isArray(expect.fields)) return assertFields(p, expect.fields);
    if (expect.category != null) return p.category === expect.category;
    if (expect.json) return Object.entries(expect.json).every(([k, v]) => p[k] === v);
    if (expect.found != null) {
      if (p.found !== expect.found) return false;
      if (expect.answerContains) return String(p.answer || "").toLowerCase().includes(String(expect.answerContains).toLowerCase());
      return true;
    }
    return false;
  }
  const low = reply.toLowerCase();
  const anyIn = (arr) => arr.some((k) => low.includes(String(k).toLowerCase()));
  if (expect.containsAny && !anyIn(expect.containsAny)) return false;
  if (expect.containsAny2 && !anyIn(expect.containsAny2)) return false;
  if (expect.regex && !new RegExp(expect.regex, "i").test(reply)) return false;
  return true;
}

// --self-test: a case may carry `examples: {pass: [...], fail: [...]}` (canned replies,
// strings or objects). Each must get that verdict from assertCase, so a check that can
// never fail is caught offline, with no model (idea from caveman's fidelity eval,
// JuliusBrussee/caveman, Apache-2.0; re-implemented).
function runSelfTest() {
  let n = 0, bad = 0;
  for (const g of loadGoldens()) {
    const structured = !!(g.format || loadTemplate(g.task).schema);
    g.cases.forEach((c, i) => {
      for (const [want, list] of [[true, c.examples?.pass], [false, c.examples?.fail]]) {
        for (const ex of list || []) {
          const reply = typeof ex === "string" ? ex : JSON.stringify(ex);
          n++;
          if (assertCase(g.task, c.expect, reply, structured, c.prompt) !== want) { bad++; console.log(`  MISMATCH ${g.task} case ${i}: wanted ${want ? "pass" : "fail"} for ${reply.slice(0, 100)}`); }
        }
      }
    });
  }
  console.log(`self-test: ${n - bad}/${n} example verdicts as expected`);
  // The routing pick rule (routing-pick.mjs): 2-case lead, then reuse a model already picked elsewhere.
  const rule = routingSelfCheck();
  const ruleBad = rule.filter(([, ok]) => !ok);
  for (const [name] of ruleBad) console.log(`  MISMATCH routing rule: ${name}`);
  console.log(`self-test: ${rule.length - ruleBad.length}/${rule.length} routing-rule checks as expected`);
  if (bad || !n || ruleBad.length) process.exit(1);
}

function loadGoldens() {
  const files = fs.readdirSync(GOLDEN).filter((f) => f.endsWith(".json"));
  return files.map((f) => JSON.parse(fs.readFileSync(path.join(GOLDEN, f), "utf8")));
}

async function runGolden(g, model, { useTemplate = true } = {}) {
  const tpl = loadTemplate(g.task);
  const schema = g.format || tpl.schema || null;
  const structured = !!schema;
  let tp = 0, ms = 0;
  const perCase = [];
  for (const c of g.cases) {
    const t0 = Date.now();
    const reply = await callModel({ model, system: useTemplate ? tpl.system : "", prompt: c.prompt, format: schema, num_ctx: tpl.num_ctx, num_predict: NUM_PREDICT[g.task] });
    ms += Date.now() - t0;
    const ok = assertCase(g.task, c.expect, reply, structured, c.prompt);
    perCase.push(ok ? 1 : 0);
    if (ok) tp++;
  }
  return { pass: tp, total: g.cases.length, latency_ms: Math.round(ms / Math.max(1, g.cases.length)), perCase };
}

async function runSuite(model, { useTemplate }) {
  const goldens = loadGoldens();
  const perTask = {};
  let pass = 0, total = 0;
  for (const g of goldens) {
    const r = await runGolden(g, model, { useTemplate });
    pass += r.pass; total += r.total;
    perTask[g.task] = `${r.pass}/${g.cases.length}`;
  }
  return { model, pass, total, rate: (pass / total), perTask };
}

// ── --routing: best model per task → local-llm/routing.json ─────────────────
// Score first, then mean latency per case (the first call on a candidate pays
// its cold load — it is included on purpose: on a 4 GB card the models evict
// each other, so "how often is it warm" is part of the cost). The pick itself is
// routing-pick.mjs: the previous pick stays unless a challenger passes 2+ more cases,
// so the table does not flap between near-equal models night to night.
async function runRouting() {
  const goldens = loadGoldens();
  let previous = { tasks: {} };
  try { previous = JSON.parse(fs.readFileSync(ROUTING_FILE, "utf8")); } catch {}
  const tasks = {};
  const changed = [];
  console.log(`# local-llm routing eval — ${goldens.length} tasks, num_ctx ${DEFAULT_NUM_CTX}\n`);
  for (const g of goldens) {
    const all = ROUTING_CANDIDATES[g.task] || DEFAULT_CANDIDATES;
    const candidates = all.filter((m) => !isBreakerOpen(m));
    for (const m of all) if (!candidates.includes(m)) console.log(`  ${g.task.padEnd(18)} ${m.padEnd(20)} ... skipped (breaker open)`);
    const rows = [];
    for (const model of candidates) {
      process.stdout.write(`  ${g.task.padEnd(18)} ${model.padEnd(20)} ... `);
      try {
        const r = await runGolden(g, model);
        rows.push({ model, ...r, rate: r.pass / r.total });
        console.log(`${r.pass}/${r.total}  ${r.latency_ms} ms/case`);
      } catch (e) {
        rows.push({ model, pass: 0, total: g.cases.length, rate: 0, latency_ms: null, error: e.message });
        console.log(`ERROR ${e.message}`);
      }
    }
    const prev = previous.tasks && previous.tasks[g.task] ? previous.tasks[g.task].model : null;
    if (!rows.length) { // every candidate skipped → keep last night's row rather than write an empty one
      if (previous.tasks && previous.tasks[g.task]) tasks[g.task] = previous.tasks[g.task];
      console.log(`  ${g.task.padEnd(18)} all candidates skipped — previous pick kept`);
      continue;
    }
    rows.sort((a, b) => (b.rate - a.rate) || ((a.latency_ms ?? 1e9) - (b.latency_ms ?? 1e9)));
    // Picks of the other tasks (this run's decisions first, else last run's) feed the reuse rule.
    const otherPicks = new Set([...Object.entries(previous.tasks || {}).filter(([t]) => t !== g.task && !(t in tasks)).map(([, v]) => v.model), ...Object.values(tasks).map((v) => v.model)]);
    const { row: best, reason } = pickBest(rows, { prev, otherPicks });
    console.log(`  ${g.task.padEnd(18)} ${reason}`);
    tasks[g.task] = { model: best.model, score: `${best.pass}/${best.total}`, rate: Number(best.rate.toFixed(3)), latency_ms: best.latency_ms, candidates: rows.map((r) => ({ model: r.model, score: `${r.pass}/${r.total}`, latency_ms: r.latency_ms })) };
    if (prev && prev !== best.model) changed.push(`changed: ${g.task} ${prev} → ${best.model}`);
  }
  const out = { generated_at: new Date().toISOString(), num_ctx: DEFAULT_NUM_CTX, note: "best model per task by golden-set score; the previous pick stays unless a challenger passes 2+ more cases; a new or dropped pick prefers, among models tied on score, one already used by another task, then the lowest mean latency per case (cold load included). Consumers: mcp-servers/local-agent (task with no explicit model), scripts/crun.js (digest-command), scripts/digest-worker.js (summarize-file), scripts/draft-commit.js (draft-commit).", tasks };
  fs.writeFileSync(ROUTING_FILE, JSON.stringify(out, null, 2));
  console.log("\n## Routing");
  for (const [t, v] of Object.entries(tasks)) console.log(`  ${t.padEnd(18)} → ${v.model.padEnd(20)} ${v.score}  ${v.latency_ms} ms/case`);
  for (const c of changed) console.log(`  ${c}`);
  console.log(`\nrouting → local-llm/routing.json (${Object.keys(tasks).length} tasks${changed.length ? `, ${changed.length} changed` : ", no change"})`);
}

// ── --scores <task> [model]: per-case pass vector for ONE task ─────────────
// The measurement contract for proposals.js `eval` (v10.4 proposal eval gate):
// the LAST stdout line is JSON {task, model, scores:[1,0,…]} in golden-case order,
// so a before/after pair can be compared case by case. Model defaults to the
// task's routed model in routing.json.
async function runScores() {
  const task = POSITIONAL[0];
  const g = loadGoldens().find((x) => x.task === task);
  if (!g) { console.error(`--scores: no golden for task '${task}'`); process.exit(2); }
  let model = POSITIONAL[1];
  if (!model) { try { model = JSON.parse(fs.readFileSync(ROUTING_FILE, "utf8")).tasks[task].model; } catch { model = DEFAULT_CANDIDATES[0]; } }
  const r = await runGolden(g, model);
  console.log(JSON.stringify({ task, model, scores: r.perCase, latency_ms: r.latency_ms }));
}

(async () => {
  if (ROUTING) return runRouting();
  if (ARGS.includes("--scores")) return runScores();
  if (ARGS.includes("--self-test")) return runSelfTest();
  console.log(`# local-llm eval — golden set (${MODELS.join(" vs ")})\n`);
  const results = [];
  // Phase A — model gate (with template)
  console.log("## Phase A — model comparison (with template)");
  for (const m of MODELS) {
    process.stdout.write(`  ${m} ... `);
    const t0 = Date.now();
    const res = await runSuite(m, { useTemplate: true });
    console.log(`${res.pass}/${res.total} (${(res.rate * 100).toFixed(0)}%)  ${Math.round((Date.now() - t0) / 1000)}s  ${JSON.stringify(res.perTask)}`);
    results.push({ phase: "with_template", ...res });
  }
  // Phase B — template value (no template, baseline model)
  console.log(`\n## Phase B — template value on ${BASELINE_MODEL} (no template = baseline)`);
  const withT = results.find((r) => r.model === BASELINE_MODEL && r.phase === "with_template");
  const noT = await runSuite(BASELINE_MODEL, { useTemplate: false });
  console.log(`  no-template: ${noT.pass}/${noT.total} (${(noT.rate * 100).toFixed(0)}%)  ${JSON.stringify(noT.perTask)}`);
  console.log(`  with-template: ${withT.pass}/${withT.total} (${(withT.rate * 100).toFixed(0)}%)`);
  const templateHelps = withT.rate >= noT.rate;
  console.log(`  => templates ${templateHelps ? "HELP (>= baseline)" : "DO NOT beat baseline — review"}`);
  results.push({ phase: "no_template", ...noT });

  // Verdict for the B2 default swap
  const best = [...results.filter((r) => r.phase === "with_template")].sort((a, b) => b.rate - a.rate)[0];
  console.log(`\n## Verdict\n  best model on golden set: ${best.model} (${(best.rate * 100).toFixed(0)}%)`);

  const out = path.join(ROOT, "evals", "results.json");
  fs.writeFileSync(out, JSON.stringify({ date: process.env.BASELINE_DATE || new Date().toISOString().slice(0, 10), models: MODELS, results, template_helps: templateHelps, best_model: best.model }, null, 2));
  console.log(`\n(results → local-llm/evals/results.json)`);
})().catch((e) => { console.error("EVAL ERROR:", e.message); process.exit(1); });
