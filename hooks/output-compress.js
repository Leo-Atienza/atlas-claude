#!/usr/bin/env node
/**
 * output-compress.js — PostToolUse hook on Bash: shrinks large successful output before Claude
 * reads it, using `updatedToolOutput` (code.claude.com/docs/en/hooks, PostToolUse decision
 * control). Idea and core logic from Chisle (MIT); shared code in lib/output-compress.js.
 *
 * Over 1 KB: lossless scrub (ANSI codes, trailing spaces, blank runs, 4+ identical lines).
 * Over 8 K characters: keep the first 60 and last 40 lines plus up to 12 error-like lines from
 * the middle; the full text goes to cache/digests/out-<stamp>-<hash>.log and the marker names it.
 * Over 20 KB (v10.31, audit F29): the output is routed through the deterministic digest path
 * instead of being advised about — JSON collapse / log elision / runner test counts, then a
 * tighter 30+20-line window — with a one-line pointer to the archived full output. 149 outputs
 * over 20 KB had gone through Claude whole in 14 days while 60+ `crun-advised` stamps showed the
 * advice was never taken; the advice is gone, the digest is automatic.
 * A replacement goes out only when it saves 64+ characters.
 *
 * Never touched: failed calls (they go to PostToolUseFailure, which cannot rewrite), crun output
 * (already a digest), and any command that contains `# keep-output` (opt out when the whole
 * output is the point). Each rewrite logs raw vs kept size to logs/output-compress.jsonl — NOT
 * logs/delegations.jsonl any more (F29: no model runs here, so it was inflating the local-LLM
 * delegation count by a third). Fail-open: any error → no output, original kept.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { paths, readStdin, isHookEnabled, appendLine } = require('./lib');
const { scrub, compress, logCompress, jsonCompress, testCounts } = require('./lib/output-compress');

const SCRUB_MIN = 1024;
const MAX_CHARS = 8000;
const DIGEST_BYTES = 20 * 1024;
const DIGEST_CHARS = 4000;
const MIN_WIN = 64;
const DIGESTS_DIR = path.join(paths.cache, 'digests');

function spill(text) {
  try {
    fs.mkdirSync(DIGESTS_DIR, { recursive: true });
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const name = `out-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-`
      + `${crypto.createHash('sha1').update(text).digest('hex').slice(0, 6)}.log`;
    const file = path.join(DIGESTS_DIR, name);
    fs.writeFileSync(file, text);
    return file.replace(/\\/g, '/');
  } catch { return ''; }
}

/** F29: deterministic digest for a ≥20 KB output. Always shorter than the compress path. */
function digest(text, command, doSpill = true) {
  const lines = text.split('\n').length;
  const file = doSpill ? spill(text) : '';
  let t = scrub(text);
  t = jsonCompress(t) || logCompress(t, 2, 2) || t;
  const counts = testCounts(text);
  const head = [
    `## output digest — \`${command.length > 100 ? command.slice(0, 97) + '…' : command}\` (${(Buffer.byteLength(text) / 1024).toFixed(0)} KB, ${lines.toLocaleString('en-US')} lines; deterministic, no model)`,
    counts ? `tests: passed ${counts.passed < 0 ? '?' : counts.passed} · failed ${counts.failed < 0 ? '?' : counts.failed}` : null,
  ].filter(Boolean).join('\n');
  const recover = file ? `${file} (grep or Read it for the rest; add "# keep-output" to the command to get it whole)` : '';
  const body = t.length > DIGEST_CHARS ? (compress(t, { maxChars: DIGEST_CHARS, headLines: 30, tailLines: 20 }, recover) || t) : t;
  return `${head}\n${body}${file && !body.includes(file) ? `\nfull output: ${file}` : ''}`;
}

/** Plain text → shorter text, or null when the saving is too small. `doSpill` false = measure only. */
function transform(text, doSpill = true, command = '') {
  if (!text || text.length <= SCRUB_MIN) return null;
  let t;
  if (Buffer.byteLength(text) >= DIGEST_BYTES) {
    t = digest(text, command, doSpill);
  } else {
    t = scrub(text);
    if (t.length > MAX_CHARS) {
      const recover = doSpill ? `${spill(text)} (grep or Read it; add "# keep-output" to the command to get it whole)` : '';
      t = compress(t, { maxChars: MAX_CHARS, headLines: 60, tailLines: 40 }, recover) || t;
    }
  }
  return text.length - t.length >= MIN_WIN ? t : null;
}

function skip(command) {
  return /#\s*keep-output\b/.test(command) || /(^|[\s;&|(])crun(\.js)?\s/.test(command);
}

/** post-tool-router contract (v10.31): null | { updatedToolOutput } */
function run(data) {
  try {
    const resp = data && data.tool_response;
    // v10.36 (audit 2026-11-06 #13): the PowerShell tool returns the same {stdout, stderr, …} shape.
    if (!data || (data.tool_name !== 'Bash' && data.tool_name !== 'PowerShell') || !resp || typeof resp !== 'object' || typeof resp.stdout !== 'string') return null;
    const command = String((data.tool_input && data.tool_input.command) || '');
    if (resp.isImage || skip(command)) return null;
    const text = resp.stderr ? `${resp.stdout}\n${resp.stderr}` : resp.stdout;
    const updated = transform(text, true, command);
    if (updated == null) return null;
    appendLine(path.join(paths.logs, 'output-compress.jsonl'), JSON.stringify({
      ts: new Date().toISOString(), mode: Buffer.byteLength(text) >= DIGEST_BYTES ? 'digest' : 'compress',
      raw_bytes: Buffer.byteLength(text), kept_bytes: Buffer.byteLength(updated), session: String(data.session_id || '').slice(0, 16),
    }));
    return { updatedToolOutput: { ...resp, stdout: updated, stderr: '' } };
  } catch { return null; } // fail-open: the original output stands
}

module.exports = { transform, digest, skip, run, DIGEST_BYTES };

if (require.main === module) {
  if (!isHookEnabled('output-compress')) process.exit(0);
  readStdin((data) => {
    const r = run(data);
    if (r) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: r.updatedToolOutput } }));
  });
}
