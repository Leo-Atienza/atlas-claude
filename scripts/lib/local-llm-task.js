// scripts/lib/local-llm-task.js — the pieces every local-LLM task runner needs (v10.31, audit F25).
//
// crun.js, digest-worker.js and draft-commit.js each carried their own copy of these
// three helpers (template loader, routing lookup, delegation ledger). One definition
// here; behaviour is the union of the copies:
//
//   loadTemplate(name, { fallbackSystem })  → { system, schema }. `system` is the body of
//       local-llm/templates/<name>.md with its front matter stripped (shared CRLF-safe
//       parser), or `fallbackSystem` (default '') when the file is missing — digest-worker
//       passes its bare instruction there. `schema` is <name>.schema.json parsed, or null.
//   routedModel(task)      → the model local-llm/routing.json names for `task`, or null.
//   logDelegation(entry)   → appends {ts, ...entry} to logs/delegations.jsonl (mkdir first;
//       best-effort — telemetry never throws).

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseFrontmatter } = require('../../hooks/lib/frontmatter');
const { appendLine } = require('../../hooks/lib');

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const TEMPLATES_DIR = path.join(CLAUDE_DIR, 'local-llm', 'templates');
const ROUTING_FILE = path.join(CLAUDE_DIR, 'local-llm', 'routing.json');
const LOG_FILE = path.join(CLAUDE_DIR, 'logs', 'delegations.jsonl');

function loadTemplate(name, { fallbackSystem = '' } = {}) {
  let system = fallbackSystem;
  let schema = null;
  try {
    const raw = fs.readFileSync(path.join(TEMPLATES_DIR, `${name}.md`), 'utf8');
    system = parseFrontmatter(raw).body.trim();
  } catch { /* no template → fallback */ }
  try { schema = JSON.parse(fs.readFileSync(path.join(TEMPLATES_DIR, `${name}.schema.json`), 'utf8')); } catch { /* no schema */ }
  return { system, schema };
}

function routedModel(task) {
  try {
    const r = JSON.parse(fs.readFileSync(ROUTING_FILE, 'utf8'));
    const e = r && r.tasks && r.tasks[task];
    return e && typeof e.model === 'string' ? e.model : null;
  } catch { return null; }
}

function logDelegation(entry) {
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    appendLine(LOG_FILE, JSON.stringify({ ts: new Date().toISOString(), ...entry }));
  } catch { /* telemetry is best-effort */ }
}

module.exports = { loadTemplate, routedModel, logDelegation, TEMPLATES_DIR, ROUTING_FILE, LOG_FILE };
