import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

// ============================================================================
// local-agent MCP v2 (ATLAS v9 Wave 1, B3) — a DELEGATION ENGINE, not a pipe.
//
// New on local_llm_agent (all optional, backward-compatible with v1's
// prompt/model/system): task (load a template), format (JSON schema →
// structured output), temperature, num_ctx (per-call context — v9 Wave 0
// found Ollama defaults to 256K/native, so this is for BOUNDING, not raising;
// vision now auto-bounds to 8192, see effectiveNumCtx), timeout_ms, vote (self-consistency k), two_pass (free-form →
// constrained), images (base64 file paths → vision, B6). Response gains a
// self_check block so the caller can cascade to Claude on parse-fail / low
// agreement / refusal. Every call logs one line to logs/delegations.jsonl.
//
// Uses Ollama's native /api/chat (supports full-JSON-schema `format`, per-call
// `options.num_ctx`/`temperature`, and message `images`). v1 used the OpenAI
// /v1 path which can't set num_ctx and only has a thinner response_format.
// ============================================================================

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
// Default worker: qwen2.5:7b — KEPT after the eval-gated B4 test (v9 Wave 1)
// REFUTED the assumed qwen3.5:4b win: golden set 19/20 vs 18/20 (a single case =
// noise), and qwen3.5:4b measured ~1.8x SLOWER warm (3957ms vs 2230ms). No clear
// win → don't swap the proven default. qwen3.5:4b is available for GPU-residency /
// 256K ctx; qwen3.5:2b for fast high-volume classification.
const DEFAULT_MODEL = process.env.LOCAL_AGENT_DEFAULT_MODEL ?? "qwen2.5:7b";

// API keys: the process env first, then the Windows user variables (HKCU\Environment). The MCP
// client decides which variables a stdio server gets, so a key that the user saved with
// SetEnvironmentVariable(..., 'User') is read from the registry when it is not passed down.
// A variable set in the process env, also to "", wins, so a caller can switch a key off.
let winUserEnv = null;
function userEnv(name) {
  if (process.env[name] !== undefined) return process.env[name] || undefined;
  if (process.platform !== "win32") return undefined;
  if (!winUserEnv) {
    winUserEnv = {};
    try {
      const out = execFileSync("reg", ["query", "HKCU\\Environment"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000, windowsHide: true });
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(/^\s+(\S+)\s+REG_(?:EXPAND_)?SZ\s+(.*)$/);
        if (m) winUserEnv[m[1].toUpperCase()] = m[2].trim();
      }
    } catch { /* no registry access: process env only */ }
  }
  return winUserEnv[name.toUpperCase()] || undefined;
}

// ── remote rung (opt-in, v10.7.2) ────────────────────────────────────────────
// Added when local vision looked hardware-capped: qwen3-vl:4b was ~123s cold and
// RULES-LOCAL-LLM.md marked it "batch only; never interactive". That diagnosis was
// WRONG (2026-08-30): the cost was an unset num_ctx sizing the KV cache to the
// model's 262144 native max — 25.9 GB resident, 90% on CPU. Capping it to 8192
// gives 4.0 GB / 47s cold, and qwen3.5:4b does vision at 11s warm. Try LOCAL first.
// NVIDIA's NIM catalog still earns its place for fine-detail OCR/table extraction
// where a 12B VLM genuinely reads better than anything that fits a 4 GB card.
//
// This is an ADDITIONAL rung, never a replacement: nothing routes here unless the
// caller passes remote:true. No key set → remote calls fail closed and the local
// path is untouched, so the tool stays fully offline-capable.
// Cascade: local (free, private) → remote (free, fast) → Claude (judgment).
const NVIDIA_BASE_URL = process.env.NVIDIA_BASE_URL ?? "https://integrate.api.nvidia.com/v1";
const NVIDIA_API_KEY = userEnv("NVIDIA_API_KEY") ?? null;
const DEFAULT_REMOTE_MODEL = process.env.LOCAL_AGENT_REMOTE_MODEL ?? "nvidia/nemotron-nano-12b-v2-vl";
// NIM_MAX_IMAGES_PER_PROMPT defaults to 5 upstream; refuse past it rather than
// let the API reject the whole call after we have already paid the upload.
const REMOTE_MAX_IMAGES = 5;

// OpenRouter free models (2026-11-06), opt-in with remote:"openrouter". Only ids that end
// in ":free" are sent, so a call can never spend credits. The account has ONE free quota
// for all free models (50 requests a day, 1000 after 10 credits bought), so a switch to
// the next model helps only when one model's provider is busy, down, or retired.
const OPENROUTER_BASE_URL = process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1";
// Keys 2 and 3 are optional. Each is used only when the key before it hits a limit or is refused (401, 402).
const OPENROUTER_API_KEYS = ["OPENROUTER_API_KEY", "OPENROUTER_API_KEY_2", "OPENROUTER_API_KEY_3"].map(userEnv).filter(Boolean);
const OPENROUTER_BAD_KEY_PAUSE_MS = 60 * 60 * 1000;
// Try order, strongest first (snapshot 2026-11-06: size and structured-output support,
// not benchmarked). liquid/lfm-2.5-2.6b:free is left out on purpose: its model page says
// prompts and outputs may be kept to train Liquid models.
// shortcut: reviewed list only, so a new free model is not used until a line is added here.
const OPENROUTER_FREE_MODELS = [
  "nvidia/nemotron-3.5-super-vl:free",
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "xingchen-agi/xing4.0-29b-a4b:free",
  "dots-studio/dots-3-note-preview:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "nvidia/nemotron-3.5-lightning:free",
  "cohere/north-mini-code:free",
  "recursive/flint-v1.0:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
];
const OPENROUTER_CATALOG_TTL_MS = 6 * 60 * 60 * 1000;
const OPENROUTER_COOLDOWN_MS = 10 * 60 * 1000;

const REMOTES = {
  nvidia: { name: "NVIDIA", flag: "remote:true", baseUrl: NVIDIA_BASE_URL, key: NVIDIA_API_KEY, keyHelp: "NVIDIA_API_KEY (get a free nvapi- key at build.nvidia.com)" },
  openrouter: { name: "OpenRouter", flag: 'remote:"openrouter"', baseUrl: OPENROUTER_BASE_URL, keyHelp: "OPENROUTER_API_KEY (create a key at openrouter.ai)" },
};

const HOME = os.homedir();
const TEMPLATES_DIR = path.join(HOME, ".claude", "local-llm", "templates");
const ROUTING_FILE = path.join(HOME, ".claude", "local-llm", "routing.json");

// ── shared pipeline config (v10.16) ───────────────────────────────────────────
// config/local-llm.default.json (+ a project's .claude/local-llm.json) is the ONE
// source for num_ctx / keep_alive / model roles, loaded through the same CJS
// helper every hook uses. Measured 2026-09-05: Ollama sizes the KV cache to the
// model's NATIVE context when num_ctx is unset (qwen3.5:2b → 5.6 GB, 73 % CPU,
// 2170 ms per 1-token call WARM; at 16384 → 3.0 GB, 74 ms) and RELOADS the model
// (8–9 s) on ANY num_ctx change in either direction — so text calls are bounded
// to the shared default from here on, and the value is the same one the warm-up,
// the hooks and OLLAMA_CONTEXT_LENGTH use. Long inputs auto-raise (one reload,
// unavoidable) up to max_num_ctx; past that the reply carries input_truncated and
// escalates. Fail-open to the literals: the server must start on a bare install.
const require = createRequire(import.meta.url);
let CFG = { num_ctx: 16384, max_num_ctx: 32768, keep_alive: "60m", files_max_bytes: 204800, models: {} };
try { CFG = { ...CFG, ...require(path.join(HOME, ".claude", "hooks", "lib", "local-llm-config.js")).loadLocalLlmConfig() }; } catch { /* fallback */ }
const DEFAULT_NUM_CTX = Number(process.env.LOCAL_AGENT_NUM_CTX || CFG.num_ctx || 16384);
const MAX_NUM_CTX = Number(process.env.LOCAL_AGENT_MAX_NUM_CTX || CFG.max_num_ctx || 32768);
const KEEP_ALIVE = process.env.LOCAL_AGENT_KEEP_ALIVE || CFG.keep_alive || "60m";
const FILES_MAX_BYTES = Number(CFG.files_max_bytes || 204800);
const OUTPUT_RESERVE_TOKENS = 512; // room for the reply inside num_ctx
// Prompt-injection screen (v10.20): a small model follows instructions it finds in its input
// far more readily than Claude does, so a high-severity finding recommends escalation.
let untrusted = null;
try { untrusted = require(path.join(HOME, ".claude", "hooks", "lib", "untrusted.js")); } catch { /* scanner unavailable: no injection flag */ }
// Grounded + degenerate checks (v10.22, harvest finding 37): a reply that names a number,
// path or quote its input never had, or that loops or opens with a refusal, escalates.
// Generative tasks (boilerplate, free calls with no task) are not grounding-checked.
let grounded = null;
try { grounded = require(path.join(HOME, ".claude", "hooks", "lib", "grounded.js")); } catch { /* checks unavailable: no flags */ }
const { permuteOptions } = require(path.join(HOME, ".claude", "hooks", "lib", "permute-options.js"));
const GROUNDED_TASKS = new Set(["summarize-file", "answer-doc", "describe-snippet", "explain-grep", "extract-fields", "convert-format", "draft-commit", "draft-changelog"]);
const CHARS_PER_TOKEN = 3; // conservative for code/JSON/logs (prose is ~4)

// Eval-gated routing (v10.16 item 14): local-llm/evals/run-evals.mjs --routing
// writes { tasks: { <task>: { model, score, latency_ms } } }; a task call with no
// explicit model takes the table's pick. Missing file → null → template/default.
function routingEntry(task) {
  if (!task) return null;
  try {
    const r = JSON.parse(fs.readFileSync(ROUTING_FILE, "utf8"));
    const e = r && r.tasks && r.tasks[String(task).replace(/[^a-z0-9_-]/gi, "")];
    return e && typeof e.model === "string" ? e : null;
  } catch { return null; }
}

// Models loaded right now (GET /api/ps), or null when Ollama does not answer in time.
async function residentModels(timeoutMs) {
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/ps`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const data = await res.json();
    return new Set((data.models || []).map((m) => m.name || m.model));
  } catch { return null; }
}

// The table's pick plus the candidates that tie it on score. Among tied models, one that is
// already loaded wins: on a 4 GB card a swap costs a 7–15 s cold load (classify: qwen2.5:7b
// and qwen3.5:4b both score 6/6). The other tied models are fallbacks when Ollama rejects the
// pick with an HTTP error. Idea from OmniRoute's loaded-first fallback (MIT), 2026-10-19.
async function routedModel(task) {
  const e = routingEntry(task);
  if (!e) return null;
  const tied = (e.candidates || []).filter((c) => c && typeof c.model === "string" && c.score === e.score).map((c) => c.model);
  if (!tied.includes(e.model)) tied.unshift(e.model);
  const loaded = tied.length > 1 ? await residentModels(1000) : null;
  const model = (loaded && tied.find((m) => loaded.has(m))) || e.model;
  return { model, fallbacks: tied.filter((m) => m !== model) };
}

// ── command input (v10.16 item 7) ─────────────────────────────────────────────
// `command:` runs ONE shell command through scripts/crun.js's runAndDigest —
// the same archive-then-digest path as the crun wrapper — so chatty output
// (tests, builds, lint, diffs) reaches Claude as a digest without ever passing
// through Claude's own Bash output. Bounded: one command, no loop, a wall
// timeout, output capped by crun. The Bash tool's safety gate does not see MCP
// calls, so the command is run through the SAME gate first
// (hooks/bash-safety-gate.js decide()); a deny there is a refusal here, and if
// the gate module cannot be loaded the input is refused outright (fail-closed
// for a new capability).
const COMMAND_TIMEOUT_MS = Number(process.env.LOCAL_AGENT_COMMAND_TIMEOUT_MS || 300000);
function gateCommand(command, cwd) {
  let gate;
  try { gate = require(path.join(HOME, ".claude", "hooks", "bash-safety-gate.js")); } catch (e) { return { ok: false, reason: `safety gate unavailable (${e.message}) — refusing command input` }; }
  try {
    const { output } = gate.decide({ tool_name: "Bash", tool_input: { command }, session_id: "local-agent", cwd });
    const hso = output && output.hookSpecificOutput;
    if (hso && hso.permissionDecision === "deny") return { ok: false, reason: hso.permissionDecisionReason || "denied by bash-safety-gate" };
    if (hso && hso.permissionDecision === "ask") return { ok: false, reason: `bash-safety-gate wants confirmation for this command (${hso.permissionDecisionReason || "ask"}) — run it through the Bash tool instead` };
    if (output && output.decision === "block") return { ok: false, reason: output.reason || "blocked by bash-safety-gate" };
    return { ok: true };
  } catch (e) { return { ok: false, reason: `safety gate error (${e.message}) — refusing command input` }; }
}

// ── files input (v10.16 item 8) ───────────────────────────────────────────────
// `files: ["path" | {path, lines:"a-b"}]` are read HERE, so summarising a 40 KB
// document costs the caller ~50 tokens instead of shipping the text through
// Claude's output. Same sensitive-path rules as the Read gate (path-validator):
// env files, credentials, keys and certificates are never read. Total cap
// files_max_bytes (200 KB default); binary (NUL) content is skipped.
const SENSITIVE_PATH_RE = [/(^|[\\/])\.env(\.|$)/i, /credentials?\.json$/i, /client_secrets?\.json$/i, /service[-_]account\.json$/i, /\.(pem|key|p12|pfx|jks|keystore)$/i];
function readFilesInput(files) {
  const out = { blocks: [], bytes: 0, count: 0, skipped: [] };
  if (!Array.isArray(files) || !files.length) return out;
  for (const spec of files.slice(0, 20)) {
    const p = typeof spec === "string" ? spec : spec && spec.path;
    if (!p) continue;
    const abs = path.resolve(String(p));
    if (SENSITIVE_PATH_RE.some((re) => re.test(abs))) { out.skipped.push({ path: p, reason: "sensitive path — same rules as the Read gate" }); continue; }
    let text;
    try { text = fs.readFileSync(abs, "utf8"); } catch (e) { out.skipped.push({ path: p, reason: e.code || e.message }); continue; }
    if (text.includes("\u0000")) { out.skipped.push({ path: p, reason: "binary content" }); continue; }
    let label = abs;
    const range = spec && typeof spec === "object" && spec.lines ? String(spec.lines).match(/^\s*(\d+)\s*-\s*(\d+)\s*$/) : null;
    if (range) {
      const lines = text.split("\n");
      const a = Math.max(1, Number(range[1])), b = Math.min(lines.length, Number(range[2]));
      text = lines.slice(a - 1, b).join("\n");
      label += ` (lines ${a}-${b})`;
    }
    const remaining = FILES_MAX_BYTES - out.bytes;
    if (remaining <= 0) { out.skipped.push({ path: p, reason: `files cap ${FILES_MAX_BYTES} bytes reached` }); continue; }
    let truncated = false;
    if (Buffer.byteLength(text, "utf8") > remaining) { text = Buffer.from(text, "utf8").subarray(0, remaining).toString("utf8"); truncated = true; }
    const bytes = Buffer.byteLength(text, "utf8");
    out.bytes += bytes; out.count++;
    out.blocks.push(`=== FILE: ${label} (${bytes} bytes${truncated ? ", TRUNCATED at the files cap" : ""}) ===\n${text}`);
  }
  return out;
}

// ── template loading ─────────────────────────────────────────────────────────
// local-llm/templates/<task>.md  → frontmatter {model?,temperature?,num_ctx?} + body (system prompt + few-shot)
// local-llm/templates/<task>.schema.json → optional default JSON schema for that task
function loadTemplate(task) {
  if (!task) return null;
  const safe = String(task).replace(/[^a-z0-9_-]/gi, "");
  const mdPath = path.join(TEMPLATES_DIR, `${safe}.md`);
  let system = "";
  const meta = {};
  try {
    const raw = fs.readFileSync(mdPath, "utf8");
    const fm = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (fm) {
      for (const line of fm[1].split("\n")) {
        const m = line.match(/^([a-z_]+):\s*(.+)$/i);
        if (m) meta[m[1].trim()] = m[2].trim();
      }
      system = fm[2].trim();
    } else {
      system = raw.trim();
    }
  } catch {
    return null; // unknown task → caller falls back to plain prompt
  }
  let schema = null;
  try {
    schema = JSON.parse(fs.readFileSync(path.join(TEMPLATES_DIR, `${safe}.schema.json`), "utf8"));
  } catch { /* no schema sidecar */ }
  return {
    system,
    model: meta.model || null,
    temperature: meta.temperature != null ? Number(meta.temperature) : null,
    num_ctx: meta.num_ctx != null ? Number(meta.num_ctx) : null,
    schema,
  };
}

// ── image helpers (shared by both rungs) ──────────────────────────────────────
const MIME_BY_EXT = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
function mimeForPath(p) {
  return MIME_BY_EXT[path.extname(String(p)).toLowerCase()] ?? "image/png";
}

// Ollama takes bare base64 in messages[].images; the OpenAI-compatible remote
// takes content parts carrying data: URIs. Translate at the boundary rather than
// storing the payload twice.
function toOpenAIMessages(messages) {
  return messages.map((m) => {
    if (!m.images || !m.images.length) return { role: m.role, content: m.content };
    const parts = [{ type: "text", text: m.content }];
    m.images.forEach((b64, i) => {
      const mime = (m.imageMimes && m.imageMimes[i]) || "image/png";
      parts.push({ type: "image_url", image_url: { url: `data:${mime};base64,${b64}` } });
    });
    return { role: m.role, content: parts };
  });
}

// ── OpenRouter free-model chain ───────────────────────────────────────────────
// The public catalog (no key needed) drops retired models, filters for image input,
// and tells which models cannot turn reasoning off. One fetch per TTL, also when it
// fails: without a catalog the reviewed list is tried as is, and a retired model
// then fails with an HTTP error and cools down.
const orCatalog = { at: 0, byId: null };
const orCooldown = new Map(); // model id → epoch ms when the model may be tried again
const coolingDown = (id) => (orCooldown.get(id) || 0) > Date.now();
const coolDown = (id) => orCooldown.set(id, Date.now() + OPENROUTER_COOLDOWN_MS);
const orKeyPause = new Map(); // index in OPENROUTER_API_KEYS → epoch ms when the key may be used again

async function openRouterChain(needsImages) {
  if (Date.now() - orCatalog.at > OPENROUTER_CATALOG_TTL_MS) {
    orCatalog.at = Date.now();
    try {
      const res = await fetch(`${OPENROUTER_BASE_URL}/models`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) orCatalog.byId = new Map(((await res.json()).data || []).map((m) => [m.id, m]));
    } catch { /* keep the last catalog */ }
  }
  return OPENROUTER_FREE_MODELS.filter((id) => {
    if (coolingDown(id)) return false;
    if (!orCatalog.byId) return true;
    const m = orCatalog.byId.get(id);
    return !!m && (!needsImages || (m.architecture?.input_modalities || []).includes("image"));
  });
}

// ── one OpenAI-compatible remote call (NVIDIA NIM or OpenRouter) ──────────────
async function chatRemote({ provider, model, messages, format, temperature, maxTokens, timeoutMs, think }) {
  const p = REMOTES[provider];
  const keys = provider === "openrouter" ? OPENROUTER_API_KEYS : [p.key].filter(Boolean);
  if (!keys.length) {
    return { ok: false, error: `${p.flag} requires ${p.keyHelp}. Omit remote to stay local.` };
  }
  const imgCount = messages.reduce((n, m) => n + ((m.images && m.images.length) || 0), 0);
  if (imgCount > REMOTE_MAX_IMAGES) {
    return { ok: false, error: `${imgCount} images exceeds the remote per-prompt limit of ${REMOTE_MAX_IMAGES}` };
  }
  const oaMessages = toOpenAIMessages(messages);
  // Deliberately NOT sending response_format: NIM's support for it varies per
  // model, and an unsupported value 400s the entire call. The schema goes in as
  // an instruction instead — tryParseJson already tolerates fences/prose, and a
  // miss sets schema_ok:false so self_check escalates to Claude. Constrained
  // decoding is a LOCAL-only guarantee; say so rather than implying parity.
  if (format) {
    oaMessages.unshift({ role: "system", content: `Reply with ONLY JSON matching this schema. No prose, no code fences.\n${JSON.stringify(format)}` });
  }
  const body = { model, messages: oaMessages, temperature: temperature ?? 0, max_tokens: maxTokens ?? 1024, stream: false };
  // Reasoning tokens count against max_tokens and delegation wants direct answers. A model
  // with mandatory reasoning rejects effort "none", so it keeps its default.
  if (provider === "openrouter" && !think && !orCatalog.byId?.get(model)?.reasoning?.mandatory) body.reasoning = { effort: "none" };
  if (provider !== "openrouter") return postChat(p, provider, keys[0], body, timeoutMs);
  // A key-level stop (account limit, refused key) moves the same request to the next saved
  // key, and the stopped key is paused until its limit resets (1 h for a refused key).
  let r = null;
  for (let i = 0; i < keys.length; i++) {
    if ((orKeyPause.get(i) || 0) > Date.now()) continue;
    r = await postChat(p, provider, keys[i], body, timeoutMs);
    if (!r.pauseUntil) break;
    orKeyPause.set(i, r.pauseUntil);
  }
  return r ?? { ok: false, error: `OpenRouter: every saved key is paused after an account limit or a refused key (first one free again ${new Date(Math.min(...orKeyPause.values())).toISOString()}). Use the local rung until then.` };
}

// ── one POST to an OpenAI-compatible /chat/completions ────────────────────────
async function postChat(p, provider, key, body, timeoutMs) {
  const ctrl = new AbortController();
  const timer = timeoutMs ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${p.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (timer) clearTimeout(timer);
    if (!res.ok) {
      // OpenRouter's own limits (free requests per minute and per day) are account-wide and
      // come with X-RateLimit-* headers. A provider-side 429 does not, and only that case is
      // fixed by another model. 401/402/403 (key, credits, budget) fail for every model.
      const accountLimit = provider === "openrouter" && res.status === 429 && res.headers.has("x-ratelimit-remaining");
      const reset = Number(res.headers.get("x-ratelimit-reset"));
      const note = accountLimit ? ` (account free-model limit${Number.isFinite(reset) && reset > 0 ? `, resets ${new Date(reset).toISOString()}` : ""}: use the local rung until then)` : "";
      // 403 is not a key-level stop: OpenRouter also sends it for flagged input, which another key does not fix.
      const pauseUntil = provider !== "openrouter" ? null
        : accountLimit ? (Number.isFinite(reset) && reset > Date.now() ? Math.min(reset, Date.now() + 24 * 60 * 60 * 1000) : Date.now() + 60 * 1000)
        : [401, 402].includes(res.status) ? Date.now() + OPENROUTER_BAD_KEY_PAUSE_MS : null;
      // Truncate the body and never echo the Authorization header — the
      // transcript is a plaintext log.
      return { ok: false, error: `${p.name} ${res.status}${note}: ${(await res.text()).slice(0, 400)}`, retryable: !accountLimit && ![401, 402, 403].includes(res.status), pauseUntil };
    }
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content ?? "";
    if (!text.trim()) return { ok: false, error: `${p.name}: empty reply from ${body.model}`, retryable: true };
    return {
      ok: true,
      text,
      tokens_in: data.usage?.prompt_tokens ?? null,
      tokens_out: data.usage?.completion_tokens ?? null,
    };
  } catch (err) {
    if (timer) clearTimeout(timer);
    return { ok: false, error: err.name === "AbortError" ? `timeout after ${timeoutMs}ms` : err.message, aborted: err.name === "AbortError" };
  }
}

// ── one native /api/chat call (dispatches to the remote rung on remote:true) ──
async function chat({ model, messages, format, options, timeoutMs, think, remote, maxTokens }) {
  if (remote) {
    return chatRemote({ provider: remote, model, messages, format, temperature: options && options.temperature, maxTokens, timeoutMs, think });
  }
  const ctrl = new AbortController();
  const timer = timeoutMs ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  // imageMimes is ours, for the remote translation only — strip before Ollama.
  const ollamaMessages = messages.map(({ imageMimes, ...m }) => m);
  // keep_alive per call (v10.16): the runner stays loaded between delegations even
  // if the server env is not set; the warm-up loads at the same num_ctx.
  const body = { model, messages: ollamaMessages, stream: false, think: think === true, keep_alive: KEEP_ALIVE };
  if (format) body.format = format;
  if (options && Object.keys(options).length) body.options = options;
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (timer) clearTimeout(timer);
    if (!res.ok) return { ok: false, error: `Ollama ${res.status}: ${await res.text()}` };
    const data = await res.json();
    return {
      ok: true,
      text: data.message?.content ?? "",
      tokens_in: data.prompt_eval_count ?? null,
      tokens_out: data.eval_count ?? null,
    };
  } catch (err) {
    if (timer) clearTimeout(timer);
    return { ok: false, error: err.name === "AbortError" ? `timeout after ${timeoutMs}ms` : err.message, aborted: err.name === "AbortError" };
  }
}

// ── helpers ───────────────────────────────────────────────────────────────────
function tryParseJson(text) {
  if (typeof text !== "string") return null;
  // tolerate code fences / leading prose
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  try { return JSON.parse(candidate.trim()); } catch { /* fall through */ }
  const braces = candidate.match(/[{[][\s\S]*[}\]]/);
  if (braces) { try { return JSON.parse(braces[0]); } catch { /* nope */ } }
  return null;
}

function looksInsufficient(text) {
  return /\bINSUFFICIENT\b/.test(text || "") || /^\s*(i (don't|do not) know|not (found|present|in the))/i.test(text || "");
}

// majority vote over an array of {text, parsed}. Returns {winner, agreement}.
// byCategory (permute votes): the label alone, so differing confidences do not split it.
function majorityVote(results, hasSchema, byCategory = false) {
  const keyOf = (r) => (byCategory && r.parsed && r.parsed.category != null ? String(r.parsed.category).toLowerCase()
    : hasSchema && r.parsed ? JSON.stringify(r.parsed) : (r.text || "").trim());
  const counts = new Map();
  for (const r of results) {
    const k = keyOf(r);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  let bestKey = null, bestCount = 0;
  for (const [k, c] of counts) if (c > bestCount) { bestKey = k; bestCount = c; }
  const winner = results.find((r) => keyOf(r) === bestKey) || results[0];
  return { winner, agreement: bestCount / results.length };
}

// The shared writer, which also keeps probe sessions out of the ledger (WP0.5).
const { logDelegation } = require(path.join(HOME, ".claude", "scripts", "lib", "local-llm-task.js"));

// ── MCP server ─────────────────────────────────────────────────────────────────
const server = new Server(
  { name: "local-agent", version: "2.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "local_llm_agent",
      description:
        "Delegate a Haiku-tier sub-task to a local Ollama model at ZERO Claude-token cost (offline). Use for: file/diff/grep summarization, classification, entity/field extraction, boilerplate, format conversion, bounded single-doc Q&A, changelog/commit drafts. Pass `files` (paths) instead of pasting file contents — they are read server-side, so a 40 KB doc costs you ~50 tokens. For reliable machine-readable output pass `format` (a JSON schema) or `task` (a template). The response carries a `self_check` block — if schema_ok is false, input_truncated is true, injection_suspected lists rules, confidence is low, or vote agreement is weak, escalate that sub-task to Claude. Keep NEVER-delegate work (architecture, multi-step debugging, security review, planning, anything committed unreviewed) with Claude.",
      inputSchema: {
        type: "object",
        properties: {
          prompt: { type: "string", description: "The task/user prompt. Put the text to work on here, OR reference it via `files`." },
          files: { type: "array", items: { anyOf: [{ type: "string" }, { type: "object", properties: { path: { type: "string" }, lines: { type: "string", description: "optional 1-based inclusive range, e.g. \"120-260\"" } }, required: ["path"] }] }, description: `File paths (absolute or cwd-relative) whose contents are appended to the prompt SERVER-SIDE as fenced blocks — the cheap way to summarise/answer over a document. Optional per-file line range. Total cap ${FILES_MAX_BYTES} bytes; env/credential/key files are refused (same rules as the Read gate); skipped files are listed in self_check.files_skipped.` },
          command: { type: "string", description: `Run ONE shell command (bash -c) and return a digest of its output instead of the output itself — for chatty commands: test runs, builds, lint, git diff, audits, log tails. The full output is archived under ~/.claude/cache/digests/ (path in the reply); short output (≤40 lines) is returned raw. Same as the \`crun\` wrapper. Bounded: one command, no loop, ${COMMAND_TIMEOUT_MS} ms wall; every command passes the Bash safety gate first and is refused on a deny. \`prompt\` becomes an optional note; \`cwd\` sets the working directory. Exit code is reported in the reply.` },
          cwd: { type: "string", description: "Working directory for `command` (default: the server's cwd)." },
          task: { type: "string", description: "Optional template name from local-llm/templates/ (e.g. summarize-file, classify-error, extract-fields). Loads role + few-shot + schema tuned for that class." },
          model: { type: "string", description: `Ollama model. Default ${DEFAULT_MODEL}. GPU-resident on a 4 GB card: qwen3.5:4b, qwen3.5:2b (classifier). CPU/GPU split: qwen2.5:7b, qwen2.5-coder:7b (code). Long docs + extraction: gemma4:e4b-it-qat (131K, 7.1GB resident, 15/15 hard set, 8/8 on delimiter-heavy extraction where qwen2.5:7b gets 6/8), gemma4:12b-it-qat. Vision: qwen3.5:4b (11 s warm, preferred) or qwen3-vl:4b (100 s warm, better on exact numbers); gemma4 also reports vision+audio.` },
          system: { type: "string", description: "Optional system prompt (appended to any task template's system)." },
          format: { type: "object", description: "Optional JSON schema — Ollama constrains the reply to match it (structured output). Overrides a task's default schema." },
          temperature: { type: "number", description: "Sampling temperature (default 0 for determinism; vote uses >=0.3 for diversity)." },
          num_ctx: { type: "number", description: `Per-call context window. Default ${DEFAULT_NUM_CTX} for EVERY call (text and vision) — the value the warm-up loads the models with; Ollama reloads a model (8–9 s) on ANY num_ctx change, so leave this unset unless you must. Inputs that do not fit auto-raise to the next power of two up to ${MAX_NUM_CTX} (one reload); past that self_check.input_truncated is true and the call escalates. Pass a value only to pin it (e.g. a very long doc at ${MAX_NUM_CTX}).` },
          timeout_ms: { type: "number", description: "Abort the call after this many ms (default 120000)." },
          vote: { type: "number", description: "Self-consistency: run k samples and majority-vote (k=3 recommended for ambiguous classification). agreement is reported in self_check." },
          vote_mode: { type: "string", enum: ["sample", "permute"], description: "With vote: 'sample' (default) re-asks at temperature >=0.3; 'permute' re-asks at the given temperature with the `Categories: [...]` list (and a schema enum) reordered each time, and votes on the category, so agreement measures position bias. Use permute for classify." },
          two_pass: { type: "boolean", description: "Answer free-form first, then a second call formalizes it to the schema (helps small models on non-trivial structured tasks). Requires format or a task schema." },
          images: { type: "array", items: { type: "string" }, description: `Optional file paths to images (read + base64-encoded) for a vision model (e.g. qwen3-vl:4b locally). Adds a vision delegation. Remote is capped at ${REMOTE_MAX_IMAGES} images per prompt.` },
          remote: { anyOf: [{ type: "boolean" }, { type: "string", enum: ["nvidia", "openrouter"] }], description: `"openrouter": send the call to OpenRouter FREE models (requires OPENROUTER_API_KEY; optional OPENROUTER_API_KEY_2 and OPENROUTER_API_KEY_3 take over in order after an account limit or refused key). It tries ${OPENROUTER_FREE_MODELS.length} reviewed free models, strongest first (${OPENROUTER_FREE_MODELS[0]} first), and moves to the next one when a model is busy, gone, or replies empty; a failed model is skipped for ${OPENROUTER_COOLDOWN_MS / 60000} min. All free models share ONE quota per account (50 requests/day, 1000 after 10 credits bought): when OpenRouter itself rate-limits every saved key, the call stops, so stay local. Pin one with model (only ids ending in ":free"). Same privacy rule as below: the prompt leaves this machine. true or "nvidia": opt in to the FREE hosted rung (NVIDIA NIM) instead of local Ollama. Default false — nothing leaves this machine unless you pass this. Largely SUPERSEDED for vision as of 2026-08-30: capping num_ctx (now automatic, 8192) cut qwen3-vl:4b from 25.9 GB/157 s to 4.0 GB/47 s, and qwen3.5:4b does vision at 11 s warm. Try local FIRST. Remote still helps for fine-detail OCR/table extraction where a 12B VLM genuinely reads better. Requires NVIDIA_API_KEY. Default remote model: ${DEFAULT_REMOTE_MODEL}. PRIVACY: images and prompt are sent to NVIDIA — keep it off for anything with personal data on screen. Note num_ctx/think do not apply remotely, and 'format' is enforced by instruction rather than constrained decoding, so schema_ok is likelier to be false (self_check will tell you).` },
          max_tokens: { type: "number", description: "Remote only: response cap (default 1024). Ignored on the local rung, where Ollama runs unbounded." },
          think: { type: "boolean", description: "Enable model reasoning traces (default false). OFF by default — delegation wants direct answers; thinking makes hybrid models (qwen3.5*) ~20x slower. Leave off unless a task genuinely needs step-by-step reasoning (in which case prefer escalating to Claude)." },
        },
        required: [],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name !== "local_llm_agent") throw new Error(`Unknown tool: ${request.params.name}`);
  const a = request.params.arguments || {};
  const started = Date.now();

  // ── command path (v10.16 item 7): gate → run → archive → digest ──
  if (typeof a.command === "string" && a.command.trim()) {
    const command = a.command.trim();
    const cwd = a.cwd ? path.resolve(String(a.cwd)) : process.cwd();
    const gate = gateCommand(command, cwd);
    if (!gate.ok) {
      logDelegation({ task: "digest-command", caller: "local-agent", model: null, status: "refused", error: gate.reason.slice(0, 200), duration_ms: Date.now() - started, escalated: true });
      return { content: [{ type: "text", text: `Command refused: ${gate.reason}` }], isError: true };
    }
    try {
      const { runAndDigest } = require(path.join(HOME, ".claude", "scripts", "crun.js"));
      const r = await runAndDigest(command, { cwd, model: a.model || null, timeoutMs: Math.min(Number(a.timeout_ms) || COMMAND_TIMEOUT_MS, COMMAND_TIMEOUT_MS), caller: "local-agent" });
      const note = a.prompt ? `\n\n(note from caller: ${String(a.prompt).slice(0, 300)})` : "";
      const trailer = `\n\n---\n[self_check] ${JSON.stringify({ schema_ok: r.digested ? true : null, digested: r.digested, exit_code: r.code, raw_bytes: r.raw_bytes, raw_lines: r.lines, model: r.model, archive: r.file.replace(/\\/g, "/"), escalate_recommended: false, reason: null })}`;
      return { content: [{ type: "text", text: r.text + note + trailer }], isError: false };
    } catch (e) {
      logDelegation({ task: "digest-command", caller: "local-agent", model: null, status: "error", error: String(e && e.message || e).slice(0, 200), duration_ms: Date.now() - started, escalated: true });
      return { content: [{ type: "text", text: `Command path failed: ${e.message}\nRun it through the Bash tool (wrap with crun) instead.` }], isError: true };
    }
  }
  if (typeof a.prompt !== "string" || !a.prompt.trim()) {
    return { content: [{ type: "text", text: "local_llm_agent needs `prompt` (text to work on, optionally with `files`) or `command` (a shell command to run and digest)." }], isError: true };
  }

  const tpl = loadTemplate(a.task);
  // remote: true / "nvidia" → NVIDIA NIM, "openrouter" → OpenRouter free models.
  const remote = a.remote === true || a.remote === "nvidia" ? "nvidia" : a.remote === "openrouter" ? "openrouter" : null;
  if (!remote && a.remote != null && a.remote !== false) {
    return { content: [{ type: "text", text: `Unknown remote ${JSON.stringify(a.remote)}: use true, "nvidia" or "openrouter".` }], isError: true };
  }
  if (remote === "openrouter" && a.model && !String(a.model).endsWith(":free")) {
    return { content: [{ type: "text", text: `remote:"openrouter" sends only free models (ids that end in ":free"). ${a.model} can spend credits.` }], isError: true };
  }
  const orChain = remote === "openrouter" && !a.model ? await openRouterChain(Array.isArray(a.images) && a.images.length > 0) : null;
  if (orChain && !orChain.length) {
    return { content: [{ type: "text", text: "No free OpenRouter model can take this call now: each one failed in the last 10 minutes or left the catalog. Use the local rung or escalate to Claude." }], isError: true };
  }
  // A template's `model:` is an OLLAMA tag (e.g. "gemma4") and is meaningless to
  // the remote catalog — never let it leak into a remote call as a model id.
  // Local order (v10.16): caller → eval-gated routing table → template → default.
  const routed = remote ? null : await routedModel(a.task);
  let model = a.model || (orChain ? orChain[0] : remote ? DEFAULT_REMOTE_MODEL : ((routed && routed.model) || (tpl && tpl.model) || DEFAULT_MODEL));
  const fallbacks = orChain ? orChain.slice(1) : !a.model && routed ? routed.fallbacks : [];
  const modelSource = a.model ? "caller" : orChain ? "openrouter-free" : remote ? "remote-default" : routed ? "routing" : (tpl && tpl.model) ? "template" : "default";
  const maxTokens = a.max_tokens != null ? a.max_tokens : undefined;
  const format = a.format || (tpl && tpl.schema) || null;
  const temperature = a.temperature != null ? a.temperature : (tpl && tpl.temperature != null ? tpl.temperature : 0);
  const num_ctx = a.num_ctx != null ? a.num_ctx : (tpl && tpl.num_ctx != null ? tpl.num_ctx : undefined);
  const timeoutMs = a.timeout_ms ?? 120000;
  const think = a.think === true; // default OFF — delegation wants direct answers, not reasoning traces

  // assemble messages
  // Every template carries the data-not-instructions rule; a call without one gets it here.
  const systemParts = [tpl ? tpl.system : untrusted && untrusted.DATA_NOT_INSTRUCTIONS, a.system].filter(Boolean);
  const messages = [];
  if (systemParts.length) messages.push({ role: "system", content: systemParts.join("\n\n") });
  const filesIn = readFilesInput(a.files);
  const userMsg = { role: "user", content: filesIn.blocks.length ? `${a.prompt}\n\n${filesIn.blocks.join("\n\n")}` : a.prompt };
  if (Array.isArray(a.images) && a.images.length) {
    const b64 = [], mimes = [];
    for (const p of a.images) {
      // push both or neither — the arrays are index-aligned for the remote translation
      try { const enc = fs.readFileSync(p).toString("base64"); b64.push(enc); mimes.push(mimeForPath(p)); } catch { /* skip unreadable image */ }
    }
    if (b64.length) { userMsg.images = b64; userMsg.imageMimes = mimes; }
  }
  messages.push(userMsg);

  // num_ctx (v10.16): EVERY local call is bounded to the shared default unless the
  // caller pins it. History: vision was bounded to 8192 first (2026-08-30 —
  // qwen3-vl:4b at its 262144 native ctx took 25.9 GB / 157 s; at 8192, 4.0 GB /
  // 47 s), text was left unbounded "so long docs are never truncated". The
  // 2026-09-05 measurement showed the same trap on every text call (qwen3.5:2b:
  // 5.6 GB, 73 % CPU, 2170 ms warm) and that Ollama reloads on any ctx change —
  // so one default for text AND vision, an estimate-driven auto-raise for long
  // inputs, and an explicit input_truncated flag replace the old split.
  const hasImages = !!(userMsg.images && userMsg.images.length);
  const inputChars = messages.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : 0), 0);
  const inputTokensEst = Math.ceil(inputChars / CHARS_PER_TOKEN) + OUTPUT_RESERVE_TOKENS;
  const pinned = num_ctx != null;
  let effectiveNumCtx = pinned ? Number(num_ctx) : (hasImages ? Number(process.env.LOCAL_AGENT_VISION_NUM_CTX || DEFAULT_NUM_CTX) : DEFAULT_NUM_CTX);
  let numCtxRaised = false;
  if (!pinned && !remote && inputTokensEst > effectiveNumCtx) {
    let next = effectiveNumCtx;
    while (next < inputTokensEst && next < MAX_NUM_CTX) next *= 2;
    effectiveNumCtx = Math.min(next, MAX_NUM_CTX);
    numCtxRaised = true;
  }
  const inputTruncated = !remote && inputTokensEst > effectiveNumCtx;

  const baseOptions = {};
  if (effectiveNumCtx) baseOptions.num_ctx = effectiveNumCtx;

  const fail = (error, aborted) => {
    logDelegation({ task: a.task || null, model, model_source: modelSource, remote: remote || null, status: "error", error, duration_ms: Date.now() - started, escalated: true, num_ctx: remote ? null : effectiveNumCtx, files: filesIn.count || null, files_bytes: filesIn.bytes || null });
    return { content: [{ type: "text", text: `${remote ? "Remote" : "Local"} delegation failed (${aborted ? "timeout" : "error"}): ${error}\nEscalate this sub-task to Claude.` }], isError: true };
  };

  // When Ollama rejects the call with an HTTP error (a model that no longer fits in memory, a
  // deleted tag), fall down the tied candidates; later calls in this request keep the model
  // that worked. A timeout or a server that does not answer is not retried.
  // OpenRouter: a retryable failure (provider busy, model gone, empty reply) cools the model
  // down for this server process and moves to the next free model.
  const callChat = async (opts) => {
    let r = await chat({ ...opts, model });
    const tried = [model];
    for (const next of fallbacks) {
      if (r.ok || r.aborted || !(r.retryable || /^Ollama \d+/.test(r.error || ""))) break;
      if (remote === "openrouter") coolDown(model);
      if (coolingDown(next)) continue;
      model = next;
      tried.push(model);
      r = await chat({ ...opts, model });
    }
    if (remote === "openrouter" && !r.ok && r.retryable) coolDown(model);
    if (!r.ok && tried.length > 1) r.error += ` (tried ${tried.join(", ")})`;
    return r;
  };

  let finalText, tokensIn = null, tokensOut = null, agreement = null, twoPassUsed = false;

  // ── voting path ──
  if (a.vote && a.vote > 1) {
    const k = Math.min(7, Math.max(2, Math.floor(a.vote)));
    const permute = a.vote_mode === "permute";
    const results = [];
    for (let i = 0; i < k; i++) {
      const { msgs, fmt } = permute ? permuteOptions(messages, format, i) : { msgs: messages, fmt: format };
      const r = await callChat({ messages: msgs, format: fmt, options: { ...baseOptions, temperature: permute ? temperature : Math.max(0.3, temperature) }, timeoutMs, think, remote, maxTokens });
      if (!r.ok) { if (results.length === 0) return fail(r.error, r.aborted); break; }
      results.push({ text: r.text, parsed: format ? tryParseJson(r.text) : null });
      tokensIn = (tokensIn || 0) + (r.tokens_in || 0);
      tokensOut = (tokensOut || 0) + (r.tokens_out || 0);
    }
    const { winner, agreement: ag } = majorityVote(results, !!format, permute);
    finalText = winner.text; agreement = ag;
  } else if (a.two_pass && format) {
    // ── two-pass: free-form reasoning, then constrain ──
    twoPassUsed = true;
    const p1 = await callChat({ messages, options: { ...baseOptions, temperature }, timeoutMs, think, remote, maxTokens });
    if (!p1.ok) return fail(p1.error, p1.aborted);
    const p2msgs = [...messages, { role: "assistant", content: p1.text }, { role: "user", content: "Now return ONLY the answer as JSON matching the required schema." }];
    const p2 = await callChat({ messages: p2msgs, format, options: { ...baseOptions, temperature: 0 }, timeoutMs, think, remote, maxTokens });
    if (!p2.ok) return fail(p2.error, p2.aborted);
    finalText = p2.text;
    tokensIn = (p1.tokens_in || 0) + (p2.tokens_in || 0);
    tokensOut = (p1.tokens_out || 0) + (p2.tokens_out || 0);
  } else {
    // ── single call ──
    const r = await callChat({ messages, format, options: { ...baseOptions, temperature }, timeoutMs, think, remote, maxTokens });
    if (!r.ok) return fail(r.error, r.aborted);
    finalText = r.text; tokensIn = r.tokens_in; tokensOut = r.tokens_out;
  }

  // ── self_check + cascade signal ──
  const parsed = format ? tryParseJson(finalText) : null;
  const schemaOk = format ? parsed != null : null;
  const insufficient = looksInsufficient(finalText);
  const lowAgreement = agreement != null && agreement < 0.6;
  let injectionSuspected = false;
  try {
    const high = untrusted ? untrusted.injectionHits(userMsg.content).filter((f) => f.severity === "high") : [];
    if (high.length) injectionSuspected = [...new Set(high.map((f) => f.rule))];
  } catch { /* fail-open: no flag */ }
  // null = the check does not apply (generative task, image input, free-form JSON).
  let ungroundedTokens = null, degenerateWhy = null;
  try {
    if (grounded && GROUNDED_TASKS.has(a.task) && !hasImages) ungroundedTokens = grounded.ungrounded(finalText, userMsg.content);
    if (grounded && !format) degenerateWhy = grounded.degenerate(finalText);
  } catch { /* fail-open: no flag */ }
  const ungroundedHit = !!(ungroundedTokens && ungroundedTokens.length);
  const escalateRecommended = (format && !schemaOk) || insufficient || lowAgreement || inputTruncated || !!injectionSuspected || ungroundedHit || !!degenerateWhy;
  const self_check = {
    schema_ok: schemaOk,
    agreement,
    insufficient,
    input_truncated: inputTruncated,
    injection_suspected: injectionSuspected,
    grounded: ungroundedTokens == null ? null : !ungroundedHit,
    ...(ungroundedHit ? { ungrounded: ungroundedTokens.slice(0, 5) } : {}),
    degenerate: degenerateWhy,
    num_ctx: remote ? null : effectiveNumCtx,
    input_tokens_est: inputTokensEst,
    escalate_recommended: escalateRecommended,
    reason: escalateRecommended
      ? (inputTruncated ? `input (~${inputTokensEst} tokens) exceeds num_ctx ${effectiveNumCtx}${pinned ? " (pinned by caller)" : ` (max ${MAX_NUM_CTX})`} — the model saw a truncated input; split it or pass a larger num_ctx`
        : injectionSuspected ? `input contains prompt-injection patterns (${injectionSuspected.join(", ")}): the model may have followed them, so read the input yourself`
        : format && !schemaOk ? "output did not parse to the schema" : insufficient ? "model reported insufficient info"
        : ungroundedHit ? `the reply names ${ungroundedTokens.slice(0, 5).join(", ")}, which the input never contains: check those against the input`
        : degenerateWhy ? `degenerate output (${degenerateWhy})` : "low vote agreement")
      : null,
  };
  if (filesIn.skipped.length) self_check.files_skipped = filesIn.skipped;

  logDelegation({
    task: a.task || null,
    model,
    model_source: modelSource,
    remote: remote || null,
    status: "ok",
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    duration_ms: Date.now() - started,
    schema_ok: schemaOk,
    vote: a.vote || null,
    agreement,
    two_pass: twoPassUsed || null,
    vision: (userMsg.images && userMsg.images.length) || null,
    num_ctx: remote ? null : effectiveNumCtx,
    num_ctx_raised: numCtxRaised || null,
    input_tokens_est: inputTokensEst,
    input_truncated: inputTruncated || null,
    injection_suspected: injectionSuspected || null,
    ungrounded: ungroundedHit || null,
    degenerate: degenerateWhy,
    files: filesIn.count || null,
    files_bytes: filesIn.bytes || null,
    escalated: escalateRecommended,
  });

  // Return the model text plus a machine-readable self_check trailer the caller
  // can parse to decide whether to escalate.
  const trailer = `\n\n---\n[self_check] ${JSON.stringify(self_check)}`;
  return { content: [{ type: "text", text: finalText + trailer }] };
});

const transport = new StdioServerTransport();
await server.connect(transport);
