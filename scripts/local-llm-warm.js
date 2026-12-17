#!/usr/bin/env node
/**
 * local-llm-warm.js — pre-load the local fast tier so the first delegation of a
 * session is warm (ATLAS v10.16 item 2).
 *
 * Launched DETACHED from session-start.sh §10 (stdout/stderr to /dev/null), so
 * it never adds to session-start wall time; also runnable by hand. For every
 * model in config `warm` (default: the classifier and the worker) it issues
 * Ollama's documented load call — POST /api/generate with only `model`,
 * `keep_alive` and `options.num_ctx` — which loads the model at the SAME
 * num_ctx every ATLAS caller uses (config/local-llm.default.json), so the
 * first real call reuses the loaded runner instead of reloading it.
 *
 * Guards (each logged to logs/local-llm-warm.jsonl):
 *   - Ollama not answering /api/version within 800 ms → skip everything
 *   - stamp cache/local-llm-warm.stamp younger than 10 min → skip (five
 *     concurrent session starts warm once, not five times); --force overrides
 *   - a model's circuit breaker is open → skip that model
 *   - already resident at the configured context → nothing to do
 *   (A "foreign model holds VRAM" guard was tried and removed the same day:
 *   /api/ps only ever lists Ollama's own models, i.e. ATLAS's own — after any
 *   classify or eval it refused to warm the worker, the one case it exists for.
 *   Evicting a leftover model for the warm list IS the intended steady state.)
 *
 * --embed additionally warms the recall embedding model (item 5).
 * Cold load is 7–10 s per model on this machine; nothing waits on this process.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadLocalLlmConfig } = require('../hooks/lib/local-llm-config');
const { OLLAMA_BASE, isBreakerOpen, MODELS, DEFAULT_NUM_CTX, KEEP_ALIVE, listResident, warmModel } = require('../hooks/lib/ollama');

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const STAMP = path.join(CLAUDE_DIR, 'cache', 'local-llm-warm.stamp');
const LOG = path.join(CLAUDE_DIR, 'logs', 'local-llm-warm.jsonl');
const STAMP_TTL_MS = 10 * 60 * 1000;

const argv = process.argv.slice(2);

// --detach: relaunch this script detached (no console) and exit at once.
// session-start.sh uses it: a bash-backgrounded `node … &` got its own visible
// console window on Windows (one per session start).
if (argv.includes('--detach')) {
  const { spawn } = require('child_process');
  spawn(process.execPath, [__filename, ...argv.filter((a) => a !== '--detach')],
    { detached: true, stdio: 'ignore' }).unref();
  return;
}
// --only=<model>: warm exactly this model (recall.js fires it detached when the
// embed model is cold); implies --force.
const only = (argv.find((a) => a.startsWith('--only=')) || '').slice('--only='.length) || null;
const force = argv.includes('--force') || !!only;
const withEmbed = argv.includes('--embed');
const quiet = !argv.includes('--verbose');

function log(entry) {
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    fs.appendFileSync(LOG, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n');
  } catch { /* telemetry is best-effort */ }
  if (!quiet) console.log(JSON.stringify(entry));
}

async function ollamaUp() {
  try {
    const r = await fetch(`${OLLAMA_BASE}/api/version`, { signal: AbortSignal.timeout(800) });
    return r.ok;
  } catch { return false; }
}

(async () => {
  const cfg = loadLocalLlmConfig();
  const models = only ? [only] : [...(cfg.warm || [])];
  if (withEmbed && !only) models.push(MODELS.embed);
  if (!models.length) return;

  if (!force) {
    try {
      const age = Date.now() - fs.statSync(STAMP).mtimeMs;
      if (age < STAMP_TTL_MS) { log({ action: 'skipped-stamp', age_ms: Math.round(age) }); return; }
    } catch { /* no stamp yet */ }
  }
  if (!(await ollamaUp())) { log({ action: 'skipped-ollama-down' }); return; }

  const resident = (await listResident()) || [];

  try { fs.mkdirSync(path.dirname(STAMP), { recursive: true }); fs.writeFileSync(STAMP, String(Date.now())); } catch { /* fine */ }

  for (const model of models) {
    const isEmbed = model === MODELS.embed;
    if (isBreakerOpen(model)) { log({ model, action: 'skipped-breaker' }); continue; }
    const already = resident.find((m) => m.name === model);
    if (already && (isEmbed || already.context_length === DEFAULT_NUM_CTX)) {
      log({ model, action: 'resident', context_length: already.context_length, resident_gb: Number((already.size / 1e9).toFixed(2)) });
      continue;
    }
    const t0 = Date.now();
    const ok = await warmModel(model, { embed: isEmbed, timeoutMs: 120000 });
    const after = ((await listResident()) || []).find((m) => m.name === model);
    log({
      model, action: ok ? 'warmed' : 'failed', ms: Date.now() - t0, num_ctx: isEmbed ? null : DEFAULT_NUM_CTX, keep_alive: KEEP_ALIVE,
      context_length: after ? after.context_length : null,
      resident_gb: after ? Number((after.size / 1e9).toFixed(2)) : null,
      gpu_pct: after && after.size ? Math.round((after.size_vram / after.size) * 100) : null,
      reloaded_from_ctx: already ? already.context_length : null,
    });
  }
})().catch((e) => log({ action: 'error', error: String(e && e.message || e).slice(0, 200) }));
