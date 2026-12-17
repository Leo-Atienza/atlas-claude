#!/usr/bin/env node
// residency-probe.mjs — measure what a num_ctx actually costs on this machine.
//
// For each <model>[@num_ctx] argument: unload the model, load it with that
// context (a 1-token /api/chat call), read /api/ps for resident size, VRAM
// share and the effective context, then time three warm 1-token calls.
// This is the measurement behind ATLAS v10.16 item 1 (bounding the KV cache
// so the fast tier is GPU-resident): Ollama sizes the KV cache to the model's
// NATIVE context when num_ctx is unset, so a 2B model at 262144 ctx spilled to
// 5.6 GB / 73 % CPU and a 1-token call took 2.2 s warm.
//
// Usage: node residency-probe.mjs qwen3.5:2b qwen3.5:2b@8192 qwen3.5:4b@8192
//        (no @ctx = the server default; add --json for machine-readable rows)
// Run idle: a concurrent Ollama job inflates every number ~10x.

const BASE = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const asJson = process.argv.includes("--json");
if (!args.length) {
  console.log("usage: residency-probe.mjs <model>[@num_ctx] ... [--json]");
  process.exit(0);
}

async function chat(model, numCtx, keepAlive) {
  const body = { model, messages: [{ role: "user", content: "hi" }], stream: false, think: false, options: { num_predict: 1 } };
  if (numCtx) body.options.num_ctx = numCtx;
  if (keepAlive !== undefined) body.keep_alive = keepAlive;
  const t0 = Date.now();
  const r = await fetch(`${BASE}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Ollama ${r.status}: ${await r.text()}`);
  const d = await r.json();
  return { ms: Date.now() - t0, load_ms: Math.round((d.load_duration || 0) / 1e6) };
}

async function ps(model) {
  const d = await (await fetch(`${BASE}/api/ps`)).json();
  return (d.models || []).find((m) => m.name === model || m.model === model) || null;
}

const gb = (n) => (n / 1e9).toFixed(2);
const rows = [];
for (const arg of args) {
  const [model, ctxRaw] = arg.split("@");
  const numCtx = ctxRaw ? Number(ctxRaw) : undefined;
  // unload first so the cold number and the residency are for THIS ctx
  try { await chat(model, undefined, 0); } catch { /* not loaded — fine */ }
  await new Promise((r) => setTimeout(r, 500));
  let cold;
  try { cold = await chat(model, numCtx); } catch (e) { rows.push({ model, num_ctx: numCtx ?? "default", error: e.message }); continue; }
  const p = await ps(model);
  const warm = [];
  for (let i = 0; i < 3; i++) warm.push((await chat(model, numCtx)).ms);
  const row = {
    model,
    num_ctx: numCtx ?? "default",
    context_length: p ? p.context_length : null,
    resident_gb: p ? Number(gb(p.size)) : null,
    vram_gb: p ? Number(gb(p.size_vram)) : null,
    gpu_pct: p && p.size ? Math.round((p.size_vram / p.size) * 100) : null,
    cold_ms: cold.ms,
    load_ms: cold.load_ms,
    warm_ms: warm,
    warm_p50_ms: [...warm].sort((a, b) => a - b)[1],
  };
  rows.push(row);
  if (!asJson) console.log(`${model}@${row.num_ctx}: ctx ${row.context_length} · ${row.resident_gb} GB resident, ${row.vram_gb} GB VRAM (${row.gpu_pct}% GPU) · cold ${row.cold_ms} ms (load ${row.load_ms}) · warm ${warm.join("/")} ms`);
}
if (asJson) console.log(JSON.stringify(rows, null, 2));
