#!/usr/bin/env node
/**
 * sql-guard.js — PreToolUse on Bash and the SQL MCP tools (v10.22, harvest finding 40).
 * Asks the user before SQL that can wipe a table: DELETE or UPDATE with no WHERE, the
 * `DELETE ... WHERE col IS NULL` shape (a column a failed UPDATE left NULL on nearly every
 * row: 24,472 of 24,475 rows gone in claude-code#56738), TRUNCATE, DROP TABLE / SCHEMA /
 * DATABASE, and mongosh deleteMany({}) / drop(). Patterns after sql-bulk-delete-warn
 * (davepoon/buildwithclaude, from yurukusa/cc-safe-setup, both MIT); re-implemented in
 * Node, scoped to Bash runs of a SQL client and to MCP tools whose name has run_sql.
 * Upstream's "psql -c write without BEGIN" warning is left out: it fires on every
 * scoped write. Fail-open: a parse error or a non-SQL call stays silent.
 */
'use strict';

const { readStdin, isHookEnabled } = require('./lib');

const CLIENT = /(^|[\s;&|(/])(psql|mysql|mariadb|sqlite3?|sqlcmd|sqlplus|duckdb|cockroach\s+sql|mongosh|turso\s+db\s+shell)\b/i;
const RISKS = [
  // No `m` flag: a WHERE on the next line must still count, so `$` is the end of the text.
  [/\bDELETE\s+FROM\s+[\w."`[\]]+\s*(?:;|$|["'`)])/i, 'DELETE with no WHERE clause (every row)'],
  [/\bUPDATE\s+[\w."`[\]]+\s+SET\b(?:(?!\bWHERE\b)[^;])*(?:;|$)/i, 'UPDATE with no WHERE clause (every row)'],
  [/\bDELETE\s+FROM\s+[\w."`[\]]+\s+WHERE\s+[\w."`[\]]+\s+IS\s+NULL\b/i, 'DELETE ... WHERE col IS NULL: if that column was just filled by an UPDATE that failed, this matches nearly every row'],
  [/\bTRUNCATE\b/i, 'TRUNCATE (no undo in most engines)'],
  [/\bDROP\s+(?:TABLE|SCHEMA|DATABASE)\b/i, 'DROP TABLE / SCHEMA / DATABASE'],
  [/\.deleteMany\(\s*\{\s*\}\s*\)|\.drop\(\s*\)/, 'mongosh deleteMany({}) or drop() (every document)'],
];

// v10.36 (audit 2026-11-06 #13): the PowerShell tool runs SQL clients too.
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

function sqlText(tool, input) {
  if (SHELL_TOOLS.has(tool)) {
    const cmd = String(input.command || '');
    return CLIENT.test(cmd) ? cmd : '';
  }
  // MCP SQL tools: every string value (sql, query, statements[]) is scanned.
  const parts = [];
  const walk = (v) => { if (typeof v === 'string') parts.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(input);
  return parts.join('\n');
}

/** pre-tool-router contract (v10.31): null | { ask } */
function run(data) {
  const tool = data.tool_name || '';
  if (!SHELL_TOOLS.has(tool) && !/run_sql/i.test(tool)) return null;
  const text = sqlText(tool, data.tool_input || {});
  if (!text) return null;
  const hits = RISKS.filter(([re]) => re.test(text)).map(([, why]) => why);
  if (!hits.length) return null;
  return { ask: `SQL GUARD: ${hits.join('; ')}. Count what it touches first (SELECT COUNT(*) on the same table and filter, or run it inside BEGIN ... ROLLBACK), and have a backup before running it for real.` };
}

module.exports = { run };

if (require.main === module) {
  if (!isHookEnabled('sql-guard')) process.exit(0);
  readStdin((data) => {
    const r = run(data || {});
    if (!r) return;
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: r.ask },
    }));
  });
}
