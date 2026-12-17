// lib/digests.js — shared pieces of the pre-digest pipeline (ATLAS v10.16 item 9):
// the queue writer + detached-worker trigger used by post-tool-monitor.js and the
// digest lookup used by path-validator.js. Kept tiny and synchronous: both hooks
// sit on the per-tool-call hot path (post-tool-monitor p50 15 ms).

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const DIGESTS_DIR = path.join(CLAUDE_DIR, 'cache', 'digests');
const QUEUE = path.join(DIGESTS_DIR, 'queue.jsonl');
const LOCK = path.join(CLAUDE_DIR, 'cache', 'locks', 'digest-worker.lock');
const CANDIDATES_LOG = path.join(CLAUDE_DIR, 'logs', 'local-llm-candidates.jsonl');
const HITS_LOG = path.join(CLAUDE_DIR, 'logs', 'digest-hits.jsonl');
const WORKER = path.join(CLAUDE_DIR, 'scripts', 'digest-worker.js');
const LOCK_STALE_MS = 10 * 60 * 1000;
const DIGEST_INJECT_CAP = 1800; // chars of digest body injected

const SENSITIVE_RE = [/(^|[\\/])\.env(\.|$)/i, /credentials?\.json$/i, /client_secrets?\.json$/i, /service[-_]account\.json$/i, /\.(pem|key|p12|pfx|jks|keystore)$/i];
const SKIP_RE = [/node_modules[\\/]/, /[\\/]\.git[\\/]/, /[\\/](dist|build|\.next|target)[\\/]/, /\.(png|jpg|jpeg|gif|webp|pdf|zip|gz|exe|dll|db|sqlite)$/i, /[\\/]\.claude[\\/]cache[\\/]digests[\\/]/];

function normalize(p) { return path.resolve(String(p)).replace(/\\/g, '/').toLowerCase(); }
function digestPath(p) { return path.join(DIGESTS_DIR, crypto.createHash('sha1').update(normalize(p)).digest('hex') + '.md'); }
function eligiblePath(p) { return !!p && !SENSITIVE_RE.some((re) => re.test(p)) && !SKIP_RE.some((re) => re.test(p)); }

function appendLine(file, obj) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch { /* best-effort */ }
  require('../lib').appendLine(file, JSON.stringify(obj));
}

/** Record a large tool output as a candidate the local pipeline could have taken (evidence for /observe §7 + drift delegation_idle). */
function recordCandidate(kind, { bytes, path: p, command, session, via }) {
  appendLine(CANDIDATES_LOG, { ts: new Date().toISOString(), kind, bytes, path: p || null, command: command ? String(command).slice(0, 160) : null, session: session || null, via: via || null });
}

/**
 * Queue a Read for background digesting; returns true when a worker was spawned.
 * `queue: false` (config digest.pre_digest === false) records the candidate row only:
 * nothing reads cache/digests/<sha1>.md since the v10.31 injection was removed, so the
 * worker is not started for output no one consumes.
 */
function enqueueRead(filePath, session, minBytes, { queue = true } = {}) {
  if (!eligiblePath(filePath)) return false;
  let st;
  try { st = fs.statSync(filePath); } catch { return false; }
  if (!st.isFile() || st.size < minBytes) return false;
  recordCandidate('read', { bytes: st.size, path: filePath, session });
  if (!queue) return false;
  appendLine(QUEUE, { ts: new Date().toISOString(), session: session || null, path: path.resolve(filePath).replace(/\\/g, '/'), mtime: Math.round(st.mtimeMs), bytes: st.size });
  return maybeSpawnWorker();
}

function maybeSpawnWorker() {
  try {
    const st = fs.statSync(LOCK);
    if (Date.now() - st.mtimeMs < LOCK_STALE_MS) return false; // a worker is on it
  } catch { /* no lock */ }
  try {
    const { spawn } = require('child_process');
    spawn(process.execPath, [WORKER], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return true;
  } catch { return false; }
}

/**
 * Existing digest for a file whose mtime still matches → { body, model, lines, ts }
 * or null. One existsSync + one stat on a hit path; nothing when absent.
 * v10.31 (audit F34): a digest whose mtime no longer matches is { stale: true } AND the
 * file is re-queued for the worker (session optional), so the next lookup is fresh —
 * 361 of 630 lookups were stale before. No live caller as of 2026-11-06 (the F21
 * injection was removed); kept for crun / the MCP engine to adopt. Its re-queue below
 * ignores digest.pre_digest: a reader that adopts this must turn that flag on with it.
 */
function lookupDigest(filePath, session) {
  if (!eligiblePath(filePath)) return null;
  const dp = digestPath(filePath);
  if (!fs.existsSync(dp)) return null;
  let st;
  try { st = fs.statSync(filePath); } catch { return null; }
  let raw;
  try { raw = fs.readFileSync(dp, 'utf8'); } catch { return null; }
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!fm) return null;
  const meta = {};
  for (const line of fm[1].split('\n')) { const m = line.match(/^([a-z_]+):\s*(.*)$/); if (m) meta[m[1]] = m[2]; }
  if (Number(meta.mtime) !== Math.round(st.mtimeMs)) { enqueueRead(filePath, session, 0); return { stale: true }; }
  const body = fm[2].trim();
  return { body: body.length > DIGEST_INJECT_CAP ? body.slice(0, DIGEST_INJECT_CAP) + '…' : body, model: meta.model, lines: meta.lines, ts: meta.ts, bytes: meta.bytes };
}

function recordHit(filePath, session, stale) {
  appendLine(HITS_LOG, { ts: new Date().toISOString(), path: filePath, session: session || null, stale: !!stale });
}

module.exports = { enqueueRead, recordCandidate, lookupDigest, recordHit, maybeSpawnWorker, digestPath, eligiblePath, DIGESTS_DIR, QUEUE, CANDIDATES_LOG, HITS_LOG };
