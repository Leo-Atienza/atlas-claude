#!/usr/bin/env node
/**
 * crun.js — run a chatty command, keep its full output on disk, hand Claude a
 * digest (ATLAS v10.16 item 7 — Local-Splitter T2, prompt compression).
 *
 *   crun npm test            crun ./gradlew testDebugUnitTest      crun git diff
 *   crun --raw <cmd>         print the raw output (no digest), still archive it
 *   crun --model <tag> <cmd> pick the digest model (default: routing.json →
 *                            local-llm.default.json models.worker)
 *
 * Behaviour:
 *   1. Runs <cmd> through bash -c (the Bash tool's shell) with stdout+stderr
 *      merged, passing the command's exit code through unchanged.
 *   2. Writes the full output to cache/digests/run-<stamp>-<hash>.log with a
 *      header (command, cwd, exit code, duration) — nothing is lost.
 *   3. Output shorter than digest.min_lines (40) and under 8 K characters
 *      (digest.max_raw_bytes) is printed as-is: a digest of a short output costs
 *      more than it saves. A short but huge output (a one-line JSON blob) gets a
 *      fixed cut instead, with no model call.
 *   4. Otherwise the local worker model digests it through the
 *      `digest-command` template (schema-constrained): status, counts,
 *      failures as file:line, next step. Input to the model is capped at
 *      DIGEST_INPUT_BYTES (head + tail — failures cluster at the end).
 *   5. Ollama down / breaker open / timeout / schema miss → falls back to the
 *      head 20 + tail 40 lines of the raw output, with the path to the rest.
 *   6. Every digest logs one row to logs/delegations.jsonl
 *      (task "digest-command", raw_bytes, digest_bytes) — /observe §7 turns
 *      raw_bytes − digest_bytes into "tokens kept off Claude".
 *
 * Exported runAndDigest() is also what the MCP engine's `command:` input uses,
 * so there is exactly one implementation of the digest path.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { loadLocalLlmConfig } = require('../hooks/lib/local-llm-config');
const { ollamaChat, isBreakerOpen, DEFAULT_NUM_CTX, OLLAMA_BASE } = require('../hooks/lib/ollama');
const { scrub, compress, logCompress, jsonCompress, testCounts, safePrefix, safeSuffix } = require('../hooks/lib/output-compress');
const { groundedIn } = require('../hooks/lib/grounded');
const { loadTemplate, routedModel, logDelegation } = require('./lib/local-llm-task'); // v10.31 F25: shared with digest-worker + draft-commit

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const DIGESTS_DIR = path.join(CLAUDE_DIR, 'cache', 'digests');

const CAPTURE_CAP_BYTES = 2 * 1024 * 1024; // keep at most 2 MB of raw output in memory
// What the model sees. Measured 2026-09-05 on the 4 GB card: prompt evaluation
// dominates the digest latency (~8k input tokens → 20–37 s even warm), so the
// window is 12 K characters — head 2 K + tail 10 K, where test/build failures cluster.
// v10.20: before that cut, ANSI codes and repeats are scrubbed, JSON is collapsed and a
// long log keeps only its errors, warnings and stack frames (hooks/lib/output-compress.js).
const DIGEST_INPUT_CHARS = 12 * 1024;
const HEAD_CHARS = 2 * 1024;
const MODEL_TIMEOUT_MS = 90000;
const FALLBACK_HEAD = 20;
const FALLBACK_TAIL = 40;
const MAX_RAW_CHARS = 8192; // a short output above this is cut, not printed whole (digest.max_raw_bytes overrides)

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// On Windows, spawn('bash') finds C:\Windows\System32\bash.exe (WSL) before PATH, so a
// command ran in Linux with other tools and /mnt/c paths. Use Git Bash, the Bash tool's shell.
function bashPath() {
  if (process.platform !== 'win32') return 'bash';
  const fs = require('fs');
  const candidates = [
    process.env.CLAUDE_CODE_GIT_BASH_PATH,
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
    process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Programs\\Git\\bin\\bash.exe`,
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || 'bash';
}

/** Run `command` in bash, capturing merged stdout+stderr (capped). */
function runCommand(command, { cwd, timeoutMs } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const chunks = [];
    let bytes = 0, truncated = false;
    const onData = (d) => {
      if (bytes >= CAPTURE_CAP_BYTES) { truncated = true; return; }
      chunks.push(d); bytes += d.length;
    };
    let child;
    try {
      // bash -c so the command has the same semantics it would have in the Bash
      // tool (pipes, &&, globs). Falls back to the platform shell if bash is missing.
      child = spawn(bashPath(), ['-c', command], { cwd: cwd || process.cwd(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      return resolve({ output: `crun: cannot start bash: ${e.message}\n`, code: 127, ms: 0, truncated: false });
    }
    child.on('error', (e) => {
      if (e.code === 'ENOENT') {
        const alt = spawn(command, { cwd: cwd || process.cwd(), shell: true, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        alt.stdout.on('data', onData); alt.stderr.on('data', onData);
        alt.on('close', (code) => resolve({ output: Buffer.concat(chunks).toString('utf8'), code: code == null ? 1 : code, ms: Date.now() - t0, truncated }));
        alt.on('error', (e2) => resolve({ output: `crun: ${e2.message}\n`, code: 127, ms: Date.now() - t0, truncated: false }));
      } else resolve({ output: `crun: ${e.message}\n`, code: 127, ms: Date.now() - t0, truncated: false });
    });
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    let timer = null;
    if (timeoutMs) timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, timeoutMs);
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ output: Buffer.concat(chunks).toString('utf8'), code: code == null ? 1 : code, ms: Date.now() - t0, truncated });
    });
  });
}

function archive(command, cwd, result) {
  fs.mkdirSync(DIGESTS_DIR, { recursive: true });
  const hash = crypto.createHash('sha1').update(command + '|' + cwd + '|' + Date.now()).digest('hex').slice(0, 6);
  const file = path.join(DIGESTS_DIR, `run-${stamp()}-${hash}.log`);
  const header = `# crun\n# command: ${command}\n# cwd: ${cwd}\n# exit: ${result.code}\n# duration_ms: ${result.ms}\n# captured_bytes: ${Buffer.byteLength(result.output)}${result.truncated ? ' (TRUNCATED at capture cap)' : ''}\n\n`;
  fs.writeFileSync(file, header + result.output);
  return file;
}

function modelInput(output) {
  let text = scrub(output);
  text = jsonCompress(text) || text;
  if (text.length > DIGEST_INPUT_CHARS) text = logCompress(text) || text;
  if (text.length <= DIGEST_INPUT_CHARS) return { text, elided: Math.max(0, output.length - text.length) };
  const elided = text.length - DIGEST_INPUT_CHARS;
  return { text: `${safePrefix(text, HEAD_CHARS)}\n\n[... ${elided} chars elided — full output archived ...]\n\n${safeSuffix(text, DIGEST_INPUT_CHARS - HEAD_CHARS)}`, elided };
}

function fallbackText(output) {
  const clean = scrub(output);
  return compress(clean, { maxChars: MAX_RAW_CHARS, headLines: FALLBACK_HEAD, tailLines: FALLBACK_TAIL }) || clean;
}

function renderDigest({ command, code, ms, lines, model, file, digest, exact, raw }) {
  // Counts from the runner's own summary line beat the model's reading of them.
  const c = exact ? { ...(digest.counts || {}), ...exact } : (digest.counts || {});
  // v10.22 (finding 37): a count of 10+ or a failure file that the raw output never
  // contains is the model's invention, so it prints as "?" (hooks/lib/grounded.js).
  const seen = (v) => !raw || groundedIn(String(v), raw);
  const n = (v) => (typeof v === 'number' && v >= 0 && (v < 10 || seen(v)) ? String(v) : '?');
  const out = [
    `## crun digest — \`${command}\` (exit ${code}, ${(ms / 1000).toFixed(1)} s, ${lines.toLocaleString('en-US')} lines → ${model})`,
    `status: ${digest.status} · passed ${n(c.passed)} · failed ${n(c.failed)} · errors ${n(c.errors)} · warnings ${n(c.warnings)}`,
    digest.summary || '',
  ];
  if (Array.isArray(digest.failures) && digest.failures.length) {
    out.push('failures:');
    for (const f of digest.failures.slice(0, 10)) out.push(`  - ${f.file && seen(f.file) ? f.file : '?'}${f.line && seen(f.line) ? ':' + f.line : ''} — ${f.message || ''}`);
  }
  if (digest.next_step) out.push(`next: ${digest.next_step}`);
  out.push(`full output: ${file.replace(/\\/g, '/')}`);
  return out.join('\n');
}

/**
 * Run + archive + digest. Returns { text, code, file, digested, model, raw_bytes, digest_bytes }.
 * `text` is what the caller prints/returns to Claude.
 */
async function runAndDigest(command, { cwd, model, raw = false, timeoutMs, caller = 'crun' } = {}) {
  const dir = cwd || process.cwd();
  const cfg = loadLocalLlmConfig(dir);
  const result = await runCommand(command, { cwd: dir, timeoutMs });
  const file = archive(command, dir, result);
  const rawBytes = Buffer.byteLength(result.output);
  const lines = result.output.split('\n').length;
  const minLines = (cfg.digest && cfg.digest.min_lines) || 40;
  const maxRaw = (cfg.digest && cfg.digest.max_raw_bytes) || MAX_RAW_CHARS;
  const base = { code: result.code, file, raw_bytes: rawBytes, lines };
  const exact = testCounts(result.output);

  if (raw || (lines <= minLines && result.output.length <= maxRaw)) {
    const text = result.output + (raw ? `\n[crun] full output: ${file.replace(/\\/g, '/')}\n` : '');
    return { ...base, text, digested: false, model: null, digest_bytes: Buffer.byteLength(text) };
  }
  if (lines <= minLines) {
    // Few lines but huge (a one-line JSON blob, a minified bundle): a fixed cut, no model call.
    let cut = scrub(result.output);
    cut = jsonCompress(cut) || cut;
    if (cut.length > maxRaw) cut = compress(cut, { maxChars: maxRaw }) || cut;
    const text = `${cut}\n[crun] full output: ${file.replace(/\\/g, '/')}\n`;
    return { ...base, text, digested: false, model: null, digest_bytes: Buffer.byteLength(text) };
  }

  const chosen = model || routedModel('digest-command') || (cfg.models && cfg.models.worker) || 'qwen2.5:7b';
  const t0 = Date.now();
  const { system, schema } = loadTemplate('digest-command');
  const input = modelInput(result.output);
  const prompt = `Command: ${command}  (exit ${result.code}, ${(result.ms / 1000).toFixed(1)} s, ${lines} lines${input.elided ? `, ${input.elided} bytes elided in the middle` : ''})\n\nOUTPUT:\n${input.text}`;
  const est = Math.ceil((system.length + prompt.length) / 3) + 512;
  const numCtx = est > DEFAULT_NUM_CTX ? Math.min(cfg.max_num_ctx || 32768, DEFAULT_NUM_CTX * 2) : DEFAULT_NUM_CTX;

  let reply = null, reason = null;
  if (isBreakerOpen(chosen)) reason = 'breaker open';
  else {
    reply = await ollamaChat({ model: chosen, messages: [{ role: 'system', content: system || 'Digest this command output as JSON.' }, { role: 'user', content: prompt }], format: schema, options: { num_ctx: numCtx, num_predict: 700 }, timeoutMs: MODEL_TIMEOUT_MS });
    if (!reply) reason = `no reply from ${OLLAMA_BASE} (down or timeout)`;
    else if (!reply.parsed) reason = 'reply did not match the digest schema';
  }

  if (!reply || !reply.parsed) {
    const counts = exact ? `tests: passed ${exact.passed} · failed ${exact.failed}\n` : '';
    const text = `## crun — \`${command}\` (exit ${result.code}, ${(result.ms / 1000).toFixed(1)} s, ${lines} lines; digest unavailable: ${reason})\n${counts}${fallbackText(result.output)}\nfull output: ${file.replace(/\\/g, '/')}`;
    logDelegation({ task: 'digest-command', caller, model: chosen, status: reply ? 'ok' : 'error', error: reason, duration_ms: Date.now() - t0, raw_bytes: rawBytes, raw_lines: lines, digest_bytes: Buffer.byteLength(text), exit_code: result.code, schema_ok: reply ? false : null, num_ctx: numCtx, escalated: true });
    return { ...base, text, digested: false, model: chosen, digest_bytes: Buffer.byteLength(text) };
  }

  const text = renderDigest({ command, code: result.code, ms: result.ms, lines, model: chosen, file, digest: reply.parsed, exact, raw: result.output });
  logDelegation({ task: 'digest-command', caller, model: chosen, status: 'ok', tokens_in: reply.tokens_in, tokens_out: reply.tokens_out, duration_ms: Date.now() - t0, raw_bytes: rawBytes, raw_lines: lines, digest_bytes: Buffer.byteLength(text), exit_code: result.code, schema_ok: true, num_ctx: numCtx, escalated: false });
  return { ...base, text, digested: true, model: chosen, digest_bytes: Buffer.byteLength(text) };
}

module.exports = { runAndDigest, runCommand, DIGESTS_DIR };

if (require.main === module) {
  (async () => {
    const argv = process.argv.slice(2);
    let raw = false, model = null;
    while (argv.length && argv[0].startsWith('--')) {
      const a = argv.shift();
      if (a === '--raw') raw = true;
      else if (a === '--model') model = argv.shift();
      else if (a.startsWith('--model=')) model = a.slice(8);
      else if (a === '--help' || a === '-h') { argv.length = 0; break; }
    }
    if (!argv.length) {
      console.log('usage: crun [--raw] [--model <ollama tag>] <command ...>\n  Runs the command, archives the full output under ~/.claude/cache/digests/, prints a local-LLM digest when the output is long.');
      process.exit(0);
    }
    const command = argv.join(' ');
    const r = await runAndDigest(command, { raw, model });
    process.stdout.write(r.text.endsWith('\n') ? r.text : r.text + '\n');
    process.exit(r.code);
  })().catch((e) => { console.error(`crun: ${e.message}`); process.exit(1); });
}
