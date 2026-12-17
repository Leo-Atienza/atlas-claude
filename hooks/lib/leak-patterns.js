// Credential patterns — ONE list for every scanner and redactor (2026-11-13, audit #26: three
// lists disagreed and none knew OpenAI project keys, OpenRouter keys, Google keys or AWS secret
// keys). The patterns live in leak-patterns.json so hooks/session-transcript-log.py compiles the
// same rows; the syntax used there is valid in both JS and Python `re`.
// Users: post-tool-monitor (exposure scan), scripts/knowledge-append.js (refuses to write a
// credential into the vault), shell-policy + context-guard (deny), lib.js redactCommand,
// compact-checkpoint + session-transcript-log.py (redact before persisting).
// Patterns are written so their own source text can't match itself (an audit Reading these
// files must not trip the scanner).
'use strict';

const rows = require('./leak-patterns.json');
const compile = (r) => [r.cls, new RegExp(r.re, r.flags || '')];

// KEY: unmistakable provider keys — safe to DENY on. SECRET adds the soft classes (JWTs and
// quoted assignments also appear in fixtures and docs) — warn on these. WRITE adds what must
// never be persisted: a password inside a connection string, HTTP auth headers. Long hex runs
// are left out on purpose: git SHAs belong in vault entries.
const KEY_PATTERNS = rows.filter((r) => !r.write && !r.soft).map(compile);
const SECRET_PATTERNS = rows.filter((r) => !r.write).map(compile);
const WRITE_PATTERNS = rows.map(compile);

const secretHits = (text, patterns = WRITE_PATTERNS) => patterns.filter(([, re]) => re.test(String(text))).map(([cls]) => cls);

// Every credential-shaped run replaced by its class name; the rest of the text is kept.
const redact = (text, patterns = WRITE_PATTERNS) => patterns.reduce(
  (s, [cls, re]) => s.replace(new RegExp(re.source, re.flags + 'g'), `[REDACTED:${cls}]`), String(text));

module.exports = { KEY_PATTERNS, SECRET_PATTERNS, WRITE_PATTERNS, secretHits, redact };
