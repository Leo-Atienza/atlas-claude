// lib/ollama.js — the ONE way ATLAS talks to local Ollama.
//
// Before 2026-06-09 three call sites each carried their own fetch + model
// default + (in one case) circuit breaker: pre-read-local-llm.js (MODELS.fast,
// /v1/chat/completions), session-handoff.js (qwen2.5:7b, /api/generate),
// session-transcript-log.py (qwen2.5:7b, raw HTTP). This module unifies the
// JS sides; the Python writer reads the same breaker state file.
//
// Model tiers (env-overridable):
//   FAST  — quick per-tool-call summarization     ATLAS_OLLAMA_FAST_MODEL  (qwen3.5:2b)
//   DEEP  — narratives, distillation               ATLAS_OLLAMA_DEEP_MODEL  (qwen2.5:7b; honors legacy ATLAS_LOCAL_MODEL)
//   EMBED — vector embeddings                      ATLAS_OLLAMA_EMBED_MODEL (embeddinggemma:300m)
//
// Shared circuit breaker, PER MODEL: 3 failures in a 5-min window → open 5 min
// for THAT model only. State in cache/ollama-breaker.json (replaces the old
// per-hook local-llm-hook-state.json). Per-model because the failure modes are
// independent in practice: under load, the fast model's 6s pre-read timeouts
// were tripping a global breaker and blocking the (healthy, warm) embed model
// — observed live 2026-06-09, twice. A fully dead Ollama still trips every
// model within a few calls. session-transcript-log.py reads the same file for
// the deep model.
//
// Everything fail-open: callers receive null and degrade; never throw.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const OLLAMA_BASE = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';

// FAST was llama3.2:3b until 2026-08-30, when a head-to-head on 10 error
// -classification cases (schema-constrained, idle machine) refuted it:
//   llama3.2:3b  7/10 @ 1541ms      qwen3.5:2b  9/10 @ 1349ms
// More accurate AND faster. llama3.2:3b's misses were all auth errors
// ("invalid api key" → syntax, "403 permission denied" → network) — the exact
// class the fast tier sees most. Re-run: local-llm/evals/fast-tier-eval.mjs
const MODELS = {
  fast: process.env.ATLAS_OLLAMA_FAST_MODEL || process.env.LOCAL_LLM_HOOK_MODEL || 'qwen3.5:2b',
  deep: process.env.ATLAS_OLLAMA_DEEP_MODEL || process.env.ATLAS_LOCAL_MODEL || 'qwen2.5:7b',
  embed: process.env.ATLAS_OLLAMA_EMBED_MODEL || 'embeddinggemma:300m',
};

// ── Context bound + keep-alive (v10.16, 2026-09-05) ───────────────────
// Ollama sizes the KV cache to the model's NATIVE context when num_ctx is
// unset: qwen3.5:2b at its 262144 default was 5.6 GB resident, 73 % on CPU,
// 2170 ms per 1-token call WARM; at 16384 it is 3.0 GB and 74 ms. Ollama also
// RELOADS the model (8–9 s) on ANY num_ctx change, either direction — so the
// value below must be the one every caller uses (the MCP engine, the warm-up,
// the Python transcript hook, morning-brief, the evals, and
// OLLAMA_CONTEXT_LENGTH on the server). Source of truth:
// config/local-llm.default.json; env overrides for experiments only.
let _cfg = {};
try { _cfg = require('./local-llm-config').loadLocalLlmConfig(); } catch { /* fallback literals below */ }
const DEFAULT_NUM_CTX = Number(process.env.ATLAS_OLLAMA_NUM_CTX || _cfg.num_ctx || 16384);
const KEEP_ALIVE = process.env.ATLAS_OLLAMA_KEEP_ALIVE || _cfg.keep_alive || '60m';

// ── Circuit breaker (shared, file-backed) ─────────────────────────────
const CB_STATE_FILE = path.join(os.homedir(), '.claude', 'cache', 'ollama-breaker.json');
const CB_WINDOW_MS = 5 * 60 * 1000; // rolling failure window
const CB_FAIL_THRESHOLD = 3; // failures in window → trip
const CB_OPEN_DURATION = 5 * 60 * 1000; // breaker stays open

function readCircuitState() {
  try {
    const s = JSON.parse(fs.readFileSync(CB_STATE_FILE, 'utf8'));
    return s && typeof s.models === 'object' ? s : { models: {} }; // legacy flat shape → reset
  } catch {
    return { models: {} };
  }
}

function writeCircuitState(state) {
  try {
    fs.mkdirSync(path.dirname(CB_STATE_FILE), { recursive: true });
    fs.writeFileSync(CB_STATE_FILE, JSON.stringify(state));
  } catch {
    /* non-critical */
  }
}

// Breaker states, after resilience4j's CLOSED / OPEN / HALF_OPEN (v10.31, audit F30):
//   open      — opened_at within CB_OPEN_DURATION: every call is refused.
//   half-open — the wait elapsed: ONE probe call is let through. If it fails the breaker
//               re-opens at once (not after three more failures); if it succeeds the
//               entry is cleared. Before this, expiry deleted the entry, so a still-dead
//               model got three free failures per 5 minutes from every caller.
//   closed    — no entry / no trip.
function breakerState(model = MODELS.deep) {
  const state = readCircuitState();
  const m = state.models[model];
  if (!m) return 'closed';
  if (m.half_open) return 'half-open';
  if (!m.opened_at) return 'closed';
  const now = Date.now();
  if (now - m.opened_at < CB_OPEN_DURATION) return 'open';
  m.opened_at = 0;
  m.half_open = true;
  m.failures = [];
  writeCircuitState(state);
  return 'half-open';
}

function isBreakerOpen(model = MODELS.deep) {
  return breakerState(model) === 'open';
}

// A successful call closes a half-open breaker (the probe passed). Only called when the
// pre-call state was half-open, so the hot path pays no extra file read.
function recordSuccess(model = MODELS.deep) {
  const state = readCircuitState();
  if (!state.models[model]) return;
  delete state.models[model];
  writeCircuitState(state);
}

function recordFailure(model = MODELS.deep, kind = 'error') {
  const state = readCircuitState();
  const now = Date.now();
  const m = state.models[model] || { failures: [], opened_at: 0 };
  m.failures = (m.failures || []).filter((t) => now - t < CB_WINDOW_MS);
  m.failures.push(now);
  m.last_error = kind; // http-<status> | timeout | network — so a tripped breaker can be diagnosed
  if (m.half_open || m.failures.length >= CB_FAIL_THRESHOLD) m.opened_at = now; // half-open: the probe failed → re-open now
  delete m.half_open;
  state.models[model] = m;
  writeCircuitState(state);
}

// A deadline the CALLER chose is not a model failure when it is shorter than a cold load
// (7–15 s for a 7B model on a 4 GB card): recall's 2.5 s embed or a hook's 15 s generate
// running out must not trip the breaker for every other caller. Only a timeout on a budget
// of 20 s or more counts. Idea from OmniRoute isSelfInflictedUpstreamTimeout (MIT), 2026-10-19.
const SELF_TIMEOUT_FLOOR_MS = 20000;

// ── Core fetch helper ─────────────────────────────────────────────────
async function ollamaFetch(endpoint, body, timeoutMs) {
  if (typeof fetch !== 'function') return null;
  const stateBefore = breakerState(body.model);
  if (stateBefore === 'open') return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${OLLAMA_BASE}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      recordFailure(body.model, `http-${res.status}`);
      return null;
    }
    const json = await res.json();
    if (stateBefore === 'half-open') recordSuccess(body.model);
    return json;
  } catch {
    clearTimeout(timer);
    if (!ctrl.signal.aborted) recordFailure(body.model, 'network');
    else if (timeoutMs >= SELF_TIMEOUT_FLOOR_MS) recordFailure(body.model, 'timeout');
    return null;
  }
}

/**
 * Generate text. Returns trimmed string or null (breaker open / Ollama down /
 * timeout — caller degrades).
 *
 * @param {object} opts
 * @param {string} opts.prompt        required
 * @param {string} [opts.system]      system prompt
 * @param {string} [opts.model]       defaults to MODELS.deep
 * @param {number} [opts.timeoutMs]   defaults 15000 — hooks on tight harness
 *                                    budgets MUST pass their own (e.g. 6000)
 * @param {object} [opts.options]     Ollama options (temperature etc.)
 * @param {boolean} [opts.forceEnglish] appends an English-only instruction —
 *                                    qwen drifts off-language on noisy input
 */
async function ollamaGenerate({ prompt, system, model, timeoutMs = 15000, options, forceEnglish = false }) {
  if (!prompt) return null;
  const fullPrompt = forceEnglish ? prompt + '\n\nRespond in English only.' : prompt;
  const data = await ollamaFetch(
    '/api/generate',
    {
      model: model || MODELS.deep,
      prompt: fullPrompt,
      ...(system ? { system } : {}),
      stream: false,
      keep_alive: KEEP_ALIVE,
      // num_ctx first so a caller's explicit options.num_ctx still wins (v10.16).
      options: { num_ctx: DEFAULT_NUM_CTX, ...(options || { temperature: 0.2 }) },
    },
    timeoutMs
  );
  if (!data || typeof data.response !== 'string') return null;
  return data.response.trim() || null;
}

/**
 * Chat with optional JSON-schema constrained output (Ollama `format`) — the
 * call shape the delegation engine uses, available to hooks/scripts since
 * v10.16 (crun, digest-worker, intent-classifier, draft-commit). Returns
 * { text, parsed, tokens_in, tokens_out, load_ms } or null on breaker /
 * timeout / HTTP error (caller degrades). Thinking is always off; num_ctx and
 * keep_alive default to the pipeline's shared values.
 *
 * @param {object} opts
 * @param {Array<{role:string,content:string}>} opts.messages
 * @param {string} [opts.model]      defaults to MODELS.deep
 * @param {object} [opts.format]     JSON schema → constrained decoding
 * @param {object} [opts.options]    Ollama options (temperature, num_predict, num_ctx…)
 * @param {number} [opts.timeoutMs]  defaults 60000
 */
async function ollamaChat({ messages, model, format, options, timeoutMs = 60000 }) {
  if (!Array.isArray(messages) || !messages.length) return null;
  const body = {
    model: model || MODELS.deep,
    messages,
    stream: false,
    think: false,
    keep_alive: KEEP_ALIVE,
    options: { num_ctx: DEFAULT_NUM_CTX, temperature: 0, ...(options || {}) },
  };
  if (format) body.format = format;
  const data = await ollamaFetch('/api/chat', body, timeoutMs);
  if (!data || !data.message) return null;
  const text = typeof data.message.content === 'string' ? data.message.content : '';
  let parsed = null;
  if (format) {
    try { parsed = JSON.parse(text); } catch {
      const m = text.match(/[{[][\s\S]*[}\]]/);
      if (m) { try { parsed = JSON.parse(m[0]); } catch { /* schema miss */ } }
    }
  }
  return {
    text,
    parsed,
    tokens_in: data.prompt_eval_count ?? null,
    tokens_out: data.eval_count ?? null,
    load_ms: Math.round((data.load_duration || 0) / 1e6),
  };
}

/**
 * Embed texts. Returns array of vectors (number[][]) aligned with input order,
 * or null. Ollama /api/embed accepts a string or string[] as `input`.
 *
 * keep_alive: the embed model is 621MB — cheap to keep resident, and the
 * cold-load penalty is ~2.5s per /recall (measured 2026-06-10: cold 3.0s vs
 * warm 0.44s). Was a separate 30m knob; since v10.16 it follows the pipeline's
 * shared keep_alive (60m) unless ATLAS_OLLAMA_EMBED_KEEPALIVE overrides.
 */
async function ollamaEmbed({ input, model, timeoutMs = 30000 }) {
  if (!input || (Array.isArray(input) && input.length === 0)) return null;
  const data = await ollamaFetch(
    '/api/embed',
    { model: model || MODELS.embed, input, keep_alive: process.env.ATLAS_OLLAMA_EMBED_KEEPALIVE || KEEP_ALIVE },
    timeoutMs
  );
  if (!data || !Array.isArray(data.embeddings)) return null;
  return data.embeddings;
}

/**
 * Resident models per GET /api/ps: [{ name, size, size_vram, context_length,
 * expires_at }] — or null when Ollama does not answer within timeoutMs.
 * Read-only; does not touch the breaker (a slow /api/ps is not a model failure).
 */
async function listResident(timeoutMs = 1500) {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(`${OLLAMA_BASE}/api/ps`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data.models) ? data.models : [];
  } catch {
    return null;
  }
}

/**
 * Load a model without generating: Ollama's documented load call is a
 * /api/generate (or /api/embed) request carrying only model + keep_alive (+
 * options.num_ctx here, so the runner is sized exactly as every real call will
 * ask for it — a different num_ctx later would reload it). Returns true when
 * Ollama accepted the load. Goes through ollamaFetch, so the breaker applies.
 */
async function warmModel(model, { embed = false, numCtx = DEFAULT_NUM_CTX, timeoutMs = 120000 } = {}) {
  if (!model) return false;
  const data = embed
    ? await ollamaFetch('/api/embed', { model, input: 'warm', keep_alive: KEEP_ALIVE }, timeoutMs)
    : await ollamaFetch('/api/generate', { model, keep_alive: KEEP_ALIVE, options: { num_ctx: numCtx } }, timeoutMs);
  return !!data;
}

module.exports = {
  MODELS,
  OLLAMA_BASE,
  CB_STATE_FILE,
  CB_OPEN_DURATION,
  CB_FAIL_THRESHOLD,
  DEFAULT_NUM_CTX,
  KEEP_ALIVE,
  ollamaGenerate,
  ollamaChat,
  ollamaEmbed,
  isBreakerOpen,
  breakerState,
  recordFailure,
  recordSuccess,
  listResident,
  warmModel,
};
