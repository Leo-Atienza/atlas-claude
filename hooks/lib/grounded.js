// Grounded + degenerate checks for local-model output (v10.22, harvest finding 37).
//
// grounded: every multi-digit number, path, file:line, known-extension filename and
// backticked identifier in the output must appear in the input; a `source_quote` value
// must be a substring of it. This is the "adds nothing beyond the context" rule of opik's
// hallucination judge made deterministic (comet-ml/opik, Apache-2.0; re-implemented, no
// code copied). Single digits are skipped: they appear in almost any input by chance.
//
// degenerate: a refusal or fallback opener, or a reply where 40 %+ of the 3-grams repeat
// (opik's conversation degeneration heuristic, Apache-2.0; re-implemented).
//
// Consumers: mcp-servers/local-agent (self_check), local-llm/evals/run-evals.mjs (the
// `grounded` assertion), scripts/crun.js (unseen failure files and counts become "?").
'use strict';

const norm = (s) => String(s).toLowerCase().replace(/\\\\?/g, '/').replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/\s+/g, ' ');

const TOKEN_RES = [
  /`([^`\s]{1,80})`/g, // no spaces: prose between two backticked names is not a token

  /(?:[\w@.-]+\/)+[\w@.-]+(?::\d+)*/g,
  /\b[\w-]+(?:\.[\w-]+)*\.(?:[cm]?[jt]sx?|py|md|json|go|rs|java|kt|swift|dart|css|html|sh|ya?ml|toml)(?::\d+)*\b/gi,
  /(?<![\w.])\d{2,}(?:\.\d+)?(?![\w])/g,
];
const SKIP_KEYS = /^(confidence|score|probability|rate|agreement)$/i;
const ADVICE_KEYS = /^(next_step|next|suggestion|recommendation)$/i; // advice, not a claim about the input

// A trailing empty `()` is call notation for a name the input defines (`line()` for `line(r)`),
// so `name(` is what has to occur in the input; keeping the "(" stops `ret()` matching "return"
// (10.71.2, eval audit finding B).
const groundedIn = (token, input) => norm(input).includes(norm(token).replace(/^\.\/|[.,;:]+$/g, '').replace(/^([\w$.]+)\(\)$/, '$1('));

function textTokens(text) {
  const out = new Set();
  const s = String(text).replace(/\\\\?/g, '/');
  for (const re of TOKEN_RES) for (const m of s.matchAll(re)) out.add((m[1] || m[0]).trim());
  return [...out];
}

// Tokens of `output` that never occur in `input`. JSON output is walked value by value
// (keys are not claims; confidence-like numbers are the model's own).
function ungrounded(output, input) {
  let parsed = null;
  try { parsed = JSON.parse(String(output).trim()); } catch { /* free text */ }
  const tokens = [];
  const walk = (v, key) => {
    if (typeof v === 'string') {
      if (key === 'source_quote' && v.trim()) tokens.push(v.trim());
      else if (!ADVICE_KEYS.test(key || '')) tokens.push(...textTokens(v));
    } else if (typeof v === 'number') {
      if (!SKIP_KEYS.test(key || '') && Math.abs(v) >= 10) tokens.push(String(v));
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) walk(x, Array.isArray(v) ? key : k);
    }
  };
  if (parsed && typeof parsed === 'object') walk(parsed, '');
  else tokens.push(...textTokens(output));
  const miss = [...new Set(tokens)].filter((t) => !groundedIn(t, input));
  return miss.filter((t) => !miss.some((o) => o !== t && o.includes(t))); // "88" inside "config.ts:88"
}

const FALLBACK_OPENER = /^\s*(?:i'?m sorry|as an ai\b|i cannot\b|i can'?t help|i'?m unable|i don'?t have access|could you (?:please )?clarify|please provide)/i;

function degenerate(text) {
  const s = String(text || '');
  if (FALLBACK_OPENER.test(s)) return 'fallback opener';
  const words = s.toLowerCase().match(/[a-z0-9']+/g) || [];
  if (words.length < 20) return null;
  const counts = new Map();
  for (let i = 2; i < words.length; i++) {
    const g = `${words[i - 2]} ${words[i - 1]} ${words[i]}`;
    counts.set(g, (counts.get(g) || 0) + 1);
  }
  let repeated = 0;
  for (const c of counts.values()) if (c > 1) repeated += c;
  const ratio = repeated / (words.length - 2);
  return ratio >= 0.4 ? `${Math.round(ratio * 100)}% of 3-grams repeat` : null;
}

module.exports = { ungrounded, groundedIn, degenerate };
