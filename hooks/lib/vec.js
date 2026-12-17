// lib/vec.js — embedding-vector helpers shared by the recall / dream / infer scripts
// (v10.31, audit F25). Six copies of `cosine` existed; five were the one-liner
// `d / (sqrt(na) * sqrt(nb) || 1)` and recall.js carried the defensive variant below.
// For two equal-length numeric vectors the results are identical (a zero vector gives
// dot = 0 in both, so both return 0 — the usual "undefined → 0" convention). The
// defensive form is kept because it also returns 0, not NaN, for a missing vector or a
// length mismatch (a corrupt cache row), which the one-liner propagated as NaN.

'use strict';

function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom ? dot / denom : 0;
}

module.exports = { cosine };
