#!/usr/bin/env node
/**
 * read-doc-guard.js — PreToolUse: deny a Google Docs `read_doc` call once this session's
 * transcript is over READ_DOC_GUARD_MB (default 25 MB).
 *
 * Why: Claude Code 2.1.325 saves the full `structuredContent`
 * of every read_doc result (up to ~10 MB) in the session .jsonl, even when the model only gets a
 * "saved to tool-results" pointer. Claude desktop froze on every start while it loaded such a
 * transcript (over 250 MB). The warning saved in memory did
 * not stop the second time: memory is per working folder, and other projects' sessions never load
 * ~/.claude's. A hook reaches every session. Over the limit, read_doc's next ~10 MB is refused;
 * the model is pointed at the Drive text read, or at a new chat when it needs read_doc's indexes.
 * An already-bloated transcript is fixed by removing the `structuredContent` fields from a copy of it.
 *
 * Module contract (pre-tool-router): exports.run(data) -> null | { deny: "<reason>" }.
 * Standalone (`node read-doc-guard.js < payload.json`) it emits the deny envelope via lib.blockTool.
 * Fail-open: no transcript_path, an unreadable transcript or any error → null.
 */
'use strict';

const fs = require('fs');
const { readStdin, blockTool, logDenial } = require('./lib');

const READ_DOC_TOOL_RE = /^mcp__.*__read_doc$/;
const DEFAULT_LIMIT_MB = 25;

// ponytail: the limit is the whole transcript's size, not the bytes read_doc added, so a long
// session with no read_doc results also reaches it (then only read_doc is refused). Upgrade path:
// sum the read_doc lines' mcpMeta bytes from the transcript instead of one stat.
function limitBytes() {
  const raw = (process.env.READ_DOC_GUARD_MB || '').trim();
  const mb = raw === '' ? NaN : Number(raw);
  return (Number.isFinite(mb) && mb >= 0 ? mb : DEFAULT_LIMIT_MB) * 1024 * 1024;
}

function run(data) {
  try {
    if (!READ_DOC_TOOL_RE.test(String((data && data.tool_name) || ''))) return null;
    if (!data.transcript_path) return null;
    const size = fs.statSync(data.transcript_path).size;
    const limit = limitBytes();
    if (size <= limit) return null;
    const mb = (n) => (n / 1048576).toFixed(1);
    const reason = `read_doc is blocked in this session: its transcript is ${mb(size)} MB, over the ${mb(limit)} MB limit (hooks/read-doc-guard.js). `
      + 'Claude Code saves the full structuredContent of every read_doc result (up to ~10 MB) in the transcript, and Claude desktop freezes when it loads a bloated one. '
      + 'To read the doc\'s text, use the Google Drive read_file_content tool with the same file ID. '
      + 'If an edit needs read_doc\'s indexes, ask the user to continue in a new chat.';
    logDenial('read-doc-guard', data.tool_name, reason, { session_id: data.session_id });
    return { deny: reason };
  } catch (_) {
    return null;
  }
}

module.exports = { run, READ_DOC_TOOL_RE };

if (require.main === module) {
  readStdin((data) => {
    const r = run(data || {});
    if (r) blockTool(r.deny);
  });
}
