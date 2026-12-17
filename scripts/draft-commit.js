#!/usr/bin/env node
/**
 * draft-commit.js — draft a conventional commit message locally from the staged
 * diff (ATLAS v10.16 item 11 — Local-Splitter T4, applied only where it is
 * net-positive: output-heavy text a human reviews, never a code edit).
 *
 *   node scripts/draft-commit.js            staged changes (git diff --cached)
 *   node scripts/draft-commit.js --all      staged + unstaged
 *   node scripts/draft-commit.js --json     machine-readable {subject, body, ...}
 *   node scripts/draft-commit.js --model <tag>
 *
 * Prints the subject, a blank line, the body, and a trailer naming the model,
 * latency and diff size. This is a DRAFT: /handoff, /done and /task read it,
 * fix what is wrong, and only then commit — the script never runs git commit.
 * Model: local-llm/routing.json `draft-commit` → config models.worker. The diff
 * sent to the model is capped (stat + first DIFF_CAP bytes) so a huge diff
 * still drafts in one warm call; the --stat block lists every file so nothing
 * is invisible. Logs one delegations.jsonl row (task "draft-commit").
 */

'use strict';

const { execFileSync } = require('child_process');
const { loadLocalLlmConfig } = require('../hooks/lib/local-llm-config');
const { ollamaChat, isBreakerOpen, DEFAULT_NUM_CTX } = require('../hooks/lib/ollama');
const { loadTemplate, routedModel, logDelegation } = require('./lib/local-llm-task'); // v10.31 F25: shared with crun + digest-worker

const DIFF_CAP = 24 * 1024;

const argv = process.argv.slice(2);
const all = argv.includes('--all');
const asJson = argv.includes('--json');
const modelArg = (argv.find((a) => a.startsWith('--model=')) || '').slice(8) || (argv.includes('--model') ? argv[argv.indexOf('--model') + 1] : null);

function git(args) { try { return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } }

(async () => {
  if (!git(['rev-parse', '--is-inside-work-tree']).trim()) { console.error('draft-commit: not inside a git work tree'); process.exit(2); }
  const range = all ? ['HEAD'] : ['--cached'];
  const stat = git(['diff', ...range, '--stat']).trim();
  const diff = git(['diff', ...range]);
  if (!diff.trim()) { console.error(all ? 'draft-commit: no changes' : 'draft-commit: nothing staged (git add first, or pass --all)'); process.exit(1); }
  const files = (stat.match(/\n\s*(\d+) files? changed/) || [, (stat.split('\n').length - 1)])[1];
  const rawBytes = Buffer.byteLength(diff);
  const diffText = rawBytes > DIFF_CAP ? Buffer.from(diff).subarray(0, DIFF_CAP).toString('utf8') + `\n\n[... ${rawBytes - DIFF_CAP} bytes of diff elided; every file is listed in the --stat block above ...]` : diff;

  const cfg = loadLocalLlmConfig();
  const model = modelArg || routedModel('draft-commit') || (cfg.models && cfg.models.worker) || 'qwen2.5:7b';
  if (isBreakerOpen(model)) { console.error(`draft-commit: breaker open for ${model} — write the message by hand this time`); process.exit(3); }
  const { system, schema } = loadTemplate('draft-commit');
  const prompt = `Draft the commit message for this staged diff.\n\n--- git diff --stat ---\n${stat}\n\n--- git diff ---\n${diffText}`;
  const est = Math.ceil((system.length + prompt.length) / 3) + 512;
  const numCtx = est > DEFAULT_NUM_CTX ? Math.min(cfg.max_num_ctx || 32768, DEFAULT_NUM_CTX * 2) : DEFAULT_NUM_CTX;
  const t0 = Date.now();
  const reply = await ollamaChat({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }], format: schema, options: { num_ctx: numCtx, num_predict: 300, temperature: 0.2 }, timeoutMs: 90000 });
  const ms = Date.now() - t0;
  if (!reply || !reply.parsed || !reply.parsed.subject || /INSUFFICIENT/.test(reply.parsed.subject)) {
    logDelegation({ task: 'draft-commit', caller: 'draft-commit', model, status: reply ? 'ok' : 'error', duration_ms: ms, raw_bytes: rawBytes, schema_ok: reply ? !!reply.parsed : null, num_ctx: numCtx, escalated: true, error: reply ? 'no usable subject' : 'no reply' });
    console.error(`draft-commit: ${reply ? 'the model produced no usable subject' : 'Ollama did not answer'} (${ms} ms) — write the message by hand`);
    process.exit(4);
  }
  const subject = String(reply.parsed.subject).trim().replace(/\.$/, '').slice(0, 72);
  const body = String(reply.parsed.body || '').trim();
  const trailer = `[draft by ${model} in ${(ms / 1000).toFixed(1)} s · ${files} files, ${rawBytes.toLocaleString('en-US')} bytes of diff · review before committing]`;
  logDelegation({ task: 'draft-commit', caller: 'draft-commit', model, status: 'ok', tokens_in: reply.tokens_in, tokens_out: reply.tokens_out, duration_ms: ms, raw_bytes: rawBytes, digest_bytes: Buffer.byteLength(subject + body), schema_ok: true, num_ctx: numCtx, escalated: false });
  if (asJson) console.log(JSON.stringify({ subject, body, model, ms, files: Number(files), diff_bytes: rawBytes }));
  else console.log(`${subject}\n\n${body}${body ? '\n\n' : ''}${trailer}`);
})().catch((e) => { console.error(`draft-commit: ${e.message}`); process.exit(1); });
