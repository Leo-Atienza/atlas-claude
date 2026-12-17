// lib/delegation-savings.js — which delegations.jsonl rows saved Claude tokens.
// Shared by scripts/observability.js (§7) and scripts/scorecard.js. No side effects.
'use strict';

// A row saves tokens only when Claude receives the digest in place of the raw input.
// `pre-digest` rows are background digests nothing injects (injection removed in
// 10.31, audit F21); `output-compress` is deterministic and not a delegation.
const NOT_DELIVERED = new Set(['pre-digest', 'output-compress']);

const delivered = (rows) => rows.filter((r) => r.status === 'ok' && !NOT_DELIVERED.has(r.task));

// (raw input bytes − digest bytes) ÷ 4, over delivered rows only.
function tokensKeptOff(rows) {
  const bytes = delivered(rows).reduce((s, r) => s + Math.max(0, (r.raw_bytes || r.files_bytes || 0) - (r.digest_bytes || 0)), 0);
  return Math.round(bytes / 4);
}

module.exports = { delivered, tokensKeptOff };
