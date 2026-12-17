#!/usr/bin/env node
/**
 * digest-worker.js — background pre-digests of large files Claude has read
 * (ATLAS v10.16 item 9; replaces the dead pre-read-local-llm.js hook).
 *
 * The old hook summarised SYNCHRONOUSLY inside PreToolUse:Read and died of it
 * (7 s on a CPU-bound model against an 8 s harness budget → it always failed
 * open and only added latency). This worker never sits on the hot path:
 *
 *   post-tool-monitor.js (PostToolUse Read) appends a candidate row
 *     {ts, session, path, mtime, bytes} to cache/digests/queue.jsonl for any
 *     read ≥ digest.min_bytes and spawns this script DETACHED when no worker
 *     holds the lock.
 *   this worker drains the queue with the warm worker model and writes
 *     cache/digests/<sha1(path)>.md (frontmatter: path, mtime, bytes, model,
 *     lines, ts; body: the digest).
 *   lib/digests.js lookupDigest() serves an existing, mtime-matching digest and
 *     re-queues the file when the mtime moved (v10.31 F34). The PreToolUse:Read
 *     injection that used to call it was removed in v10.31 (audit F21); as of
 *     2026-11-06 no other reader of cache/digests/<sha1>.md exists.
 *
 * Guards: lock (cache/locks/digest-worker.lock, stale after 10 min), model
 * NOT resident (/api/ps) → stop and leave the rows for the next trigger (the point is
 * to ride a warm model, not to load one behind the user's back; rows older than an
 * hour are dropped instead — v10.31 F34), breaker open → stop, a row earns a
 * digest only when the file is ≥ 32 KB or the same session Read it twice
 * (worthDigesting, v10.31 F34), ≤ MAX_FILES per run, ≤ MAX_WALL_MS per run, sensitive paths skipped
 * (same rules as the Read gate), content capped at INPUT_CAP bytes (head +
 * tail), files with a high-severity prompt-injection finding skipped
 * (hooks/lib/untrusted.js; a digest arrives as hook context, so a hijacked
 * one would carry more weight than the file). Every digest logs one delegations.jsonl row (task "pre-digest",
 * raw_bytes, digest_bytes) for /observe §7. Fail-open everywhere.
 *
 * Usage: node scripts/digest-worker.js [--verbose] [--force-load]
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { loadLocalLlmConfig } = require('../hooks/lib/local-llm-config');
const { ollamaChat, isBreakerOpen, listResident, DEFAULT_NUM_CTX } = require('../hooks/lib/ollama');
const { injectionHits } = require('../hooks/lib/untrusted');
const { loadTemplate, routedModel, logDelegation } = require('./lib/local-llm-task'); // v10.31 F25: shared with crun + draft-commit
const { readJsonl } = require('../hooks/lib/jsonl');

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const DIGESTS_DIR = path.join(CLAUDE_DIR, 'cache', 'digests');
const QUEUE = path.join(DIGESTS_DIR, 'queue.jsonl');
const LOCK = path.join(CLAUDE_DIR, 'cache', 'locks', 'digest-worker.lock');
const WORKER_LOG = path.join(CLAUDE_DIR, 'logs', 'digest-worker.jsonl');
const CANDIDATES_LOG = path.join(CLAUDE_DIR, 'logs', 'local-llm-candidates.jsonl');

const LOCK_STALE_MS = 10 * 60 * 1000;
const MAX_FILES = 8;
const MAX_WALL_MS = 5 * 60 * 1000;
// v10.31 (audit F34): 1,234 digests in 14 d for 630 lookups, 361 of them stale — the GPU went
// to files Read once and never again. A queued Read earns a digest only when the file is BIG
// (≥ BIG_FILE_BYTES: of the 1,991 queued Reads the median was 20.7 KB and p75 40.6 KB; 32 KB
// keeps the top third, ~8k tokens, where a ~500-byte digest saves real context) or when the
// SAME session has already Read it REREAD_MIN times (328 of 1,332 session|path pairs) — the one
// signal that it will be read again. Read counts come from the candidates ledger the
// PostToolUse hook already appends to, so the hot path gains no write. Rows older than
// ROW_MAX_AGE_MS are dropped (not requeued) when the model is not resident: the session that
// read them has moved on, and digesting hours later is what made the lookups stale.
const BIG_FILE_BYTES = 32 * 1024;
const REREAD_MIN = 2;
const ROW_MAX_AGE_MS = 60 * 60 * 1000;
const CANDIDATES_TAIL = 4000; // rows scanned for read counts (~2 weeks at the current rate)
const DEFAULT_SYSTEM = 'You are a precise technical summarizer. Summarize the file: one sentence of purpose, then 2–5 bullets of notable pieces. Never invent.';
// Measured 2026-09-05: a 40 KB window (~13k tokens) took 46–71 s per file on the
// CPU/GPU-split 7B and, with OLLAMA_NUM_PARALLEL=1, a foreground crun/delegation
// queues behind it. 16 KB (head 12 + tail 4) ≈ 5k tokens ≈ 15–25 s per file.
const INPUT_CAP = 16 * 1024;
const HEAD_BYTES = 12 * 1024;
const SENSITIVE_RE = [/(^|[\\/])\.env(\.|$)/i, /credentials?\.json$/i, /client_secrets?\.json$/i, /service[-_]account\.json$/i, /\.(pem|key|p12|pfx|jks|keystore)$/i];
const SKIP_RE = [/node_modules[\\/]/, /[\\/]\.git[\\/]/, /[\\/](dist|build|\.next|target)[\\/]/, /\.(png|jpg|jpeg|gif|webp|pdf|zip|gz|exe|dll|db|sqlite)$/i];

const verbose = process.argv.includes('--verbose');
const forceLoad = process.argv.includes('--force-load');

const log = (entry) => {
  try { fs.mkdirSync(path.dirname(WORKER_LOG), { recursive: true }); fs.appendFileSync(WORKER_LOG, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n'); } catch { /* best-effort */ }
  if (verbose) console.log(JSON.stringify(entry));
};
function digestPath(p) { return path.join(DIGESTS_DIR, crypto.createHash('sha1').update(normalize(p)).digest('hex') + '.md'); }
function normalize(p) { return path.resolve(String(p)).replace(/\\/g, '/').toLowerCase(); }

function acquireLock() {
  try { fs.mkdirSync(path.dirname(LOCK), { recursive: true }); } catch { /* fine */ }
  try {
    const st = fs.statSync(LOCK);
    if (Date.now() - st.mtimeMs < LOCK_STALE_MS) return false; // a live worker owns the queue
    try { fs.unlinkSync(LOCK); } catch { /* raced — fine */ }
  } catch { /* no lock */ }
  try { fs.writeFileSync(LOCK, JSON.stringify({ pid: process.pid, ts: new Date().toISOString() }), { flag: 'wx' }); return true; } catch { return false; }
}
function releaseLock() { try { fs.unlinkSync(LOCK); } catch { /* fine */ } }

// Take the queue atomically: rename it aside, process the copy; rows appended
// meanwhile land in a fresh queue and are picked up by the loop below.
function takeQueue() {
  const taken = `${QUEUE}.${process.pid}.processing`;
  try { fs.renameSync(QUEUE, taken); } catch { return []; }
  let rows = [];
  try { rows = fs.readFileSync(taken, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { /* unreadable */ }
  try { fs.unlinkSync(taken); } catch { /* fine */ }
  const byPath = new Map();
  for (const r of rows) if (r && r.path) byPath.set(normalize(r.path), r); // latest row per path wins
  return [...byPath.values()];
}
function requeue(rows) {
  if (!rows.length) return;
  try { fs.appendFileSync(QUEUE, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); } catch { /* fine */ }
}

/** `session|path` → number of PostToolUse Read rows in the candidates ledger tail. */
function readCounts() {
  const counts = new Map();
  for (const r of readJsonl(CANDIDATES_LOG, { limit: CANDIDATES_TAIL }) || []) {
    if (r.kind !== 'read' || !r.session || !r.path) continue;
    const k = `${r.session}|${normalize(r.path)}`;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return counts;
}
/** 'big' | 'reread' when the row earns a digest, else null. */
function worthDigesting(row, counts) {
  if ((row.bytes || 0) >= BIG_FILE_BYTES) return 'big';
  if (row.session && (counts.get(`${row.session}|${normalize(row.path)}`) || 0) >= REREAD_MIN) return 'reread';
  return null;
}
function freshRow(row) {
  const age = Date.now() - Date.parse(row.ts || '');
  return Number.isFinite(age) && age < ROW_MAX_AGE_MS;
}

function readCapped(p) {
  const buf = fs.readFileSync(p);
  if (buf.includes(0)) return null; // binary
  if (buf.length <= INPUT_CAP) return { text: buf.toString('utf8'), elided: 0 };
  const head = buf.subarray(0, HEAD_BYTES).toString('utf8');
  const tail = buf.subarray(buf.length - (INPUT_CAP - HEAD_BYTES)).toString('utf8');
  return { text: `${head}\n\n[... ${buf.length - INPUT_CAP} bytes elided ...]\n\n${tail}`, elided: buf.length - INPUT_CAP };
}

async function digestOne(row, model, system) {
  const abs = path.resolve(row.path);
  let st;
  try { st = fs.statSync(abs); } catch { return { skipped: 'missing' }; }
  if (!st.isFile()) return { skipped: 'not a file' };
  const out = digestPath(abs);
  try {
    const existing = fs.readFileSync(out, 'utf8');
    const m = existing.match(/^mtime:\s*(\d+)/m);
    if (m && Number(m[1]) === Math.round(st.mtimeMs)) return { skipped: 'up to date' };
  } catch { /* no digest yet */ }
  const content = readCapped(abs);
  if (!content) return { skipped: 'binary' };
  const risky = injectionHits(content.text).filter((f) => f.severity === 'high');
  if (risky.length) return { skipped: 'injection', rules: [...new Set(risky.map((f) => f.rule))] };
  const lines = content.text.split('\n').length;
  const t0 = Date.now();
  const reply = await ollamaChat({
    model,
    messages: [{ role: 'system', content: system }, { role: 'user', content: `File: ${abs.replace(/\\/g, '/')} (${st.size} bytes${content.elided ? `, ${content.elided} bytes elided in the middle` : ''})\n\n${content.text}` }],
    options: { num_ctx: DEFAULT_NUM_CTX, num_predict: 400, temperature: 0 },
    timeoutMs: 120000,
  });
  if (!reply || !reply.text.trim()) return { skipped: 'no reply' };
  const body = reply.text.trim();
  const md = `---\npath: ${abs.replace(/\\/g, '/')}\nmtime: ${Math.round(st.mtimeMs)}\nbytes: ${st.size}\nlines: ${lines}\nmodel: ${model}\nts: ${new Date().toISOString()}\ntokens_in: ${reply.tokens_in ?? ''}\n---\n${body}\n`;
  fs.writeFileSync(out, md);
  logDelegation({ task: 'pre-digest', caller: 'digest-worker', model, status: 'ok', tokens_in: reply.tokens_in, tokens_out: reply.tokens_out, duration_ms: Date.now() - t0, raw_bytes: st.size, digest_bytes: Buffer.byteLength(body), num_ctx: DEFAULT_NUM_CTX, schema_ok: null, escalated: false });
  return { digested: true, ms: Date.now() - t0, bytes: st.size, digest_bytes: Buffer.byteLength(body) };
}

(async () => {
  if (!acquireLock()) { log({ action: 'skipped-locked' }); return; }
  const started = Date.now();
  try {
    const cfg = loadLocalLlmConfig();
    const model = routedModel('summarize-file') || (cfg.models && cfg.models.worker) || 'qwen2.5:7b';
    const system = loadTemplate('summarize-file', { fallbackSystem: DEFAULT_SYSTEM }).system;
    let done = 0;
    for (let round = 0; round < 5 && done < MAX_FILES && Date.now() - started < MAX_WALL_MS; round++) {
      const rows = takeQueue();
      if (!rows.length) break;
      // Residency is read from /api/ps (`ollama ps`); a non-resident model is never loaded
      // here — loading the 7B evicts the 2B classifier on the 4 GB card.
      const resident = (await listResident()) || [];
      if (!forceLoad && !resident.some((m) => m.name === model)) {
        const keep = rows.filter(freshRow);
        requeue(keep);
        log({ action: 'stopped-model-not-resident', model, pending: keep.length, dropped_stale: rows.length - keep.length });
        return;
      }
      if (isBreakerOpen(model)) { requeue(rows); log({ action: 'stopped-breaker-open', model, pending: rows.length }); return; }
      const counts = readCounts();
      const rest = [];
      for (const row of rows) {
        if (done >= MAX_FILES || Date.now() - started > MAX_WALL_MS) { rest.push(row); continue; }
        const p = String(row.path || '');
        if (!p || SENSITIVE_RE.some((re) => re.test(p)) || SKIP_RE.some((re) => re.test(p))) { log({ action: 'skipped-path', path: p }); continue; }
        if ((row.bytes || 0) < ((cfg.digest && cfg.digest.min_bytes) || 6144)) { log({ action: 'skipped-small', path: p, bytes: row.bytes }); continue; }
        const why = worthDigesting(row, counts);
        if (!why) { log({ action: 'skipped-predicate', path: p, bytes: row.bytes, reads: counts.get(`${row.session}|${normalize(p)}`) || 1 }); continue; }
        try {
          const r = await digestOne(row, model, system);
          if (r.digested) done++;
          log({ action: r.digested ? 'digested' : 'skipped-' + r.skipped, path: p, why, ms: r.ms, bytes: r.bytes, digest_bytes: r.digest_bytes, model, rules: r.rules });
        } catch (e) { log({ action: 'error', path: p, error: String(e && e.message || e).slice(0, 200) }); }
      }
      requeue(rest);
    }
    log({ action: 'run-complete', digested: done, ms: Date.now() - started });
  } finally { releaseLock(); }
})().catch((e) => { log({ action: 'fatal', error: String(e && e.message || e).slice(0, 200) }); releaseLock(); });
