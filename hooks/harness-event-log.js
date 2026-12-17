#!/usr/bin/env node
/**
 * harness-event-log.js — one row per harness event that ATLAS had no hook on (v10.22,
 * harvest finding 35), in logs/harness-events.jsonl:
 *
 *   StopFailure         the turn ended on an API error (rate_limit, overloaded, ...). Stop
 *                       hooks do not run on such a turn, so this row is its only trace.
 *   ConfigChange        a settings file or a skill changed mid-session (source, file_path).
 *                       Logged, never blocked: settings and skills are edited on purpose.
 *   InstructionsLoaded  registered with matcher path_glob_match only: a path-scoped rule
 *                       from rules/ loaded because a matching file was touched (finding 36).
 *
 * Every open session sees a ConfigChange, so one edit logs one row per open session:
 * count changes by file_path and second, not by row. Prints nothing and always exits 0
 * (exit 2 on ConfigChange would block the change).
 */
'use strict';

const path = require('path');
const { paths, appendLine, readStdin, rotateIfLarge, isHookEnabled } = require('./lib');

if (!isHookEnabled('harness-event-log')) process.exit(0);

const FIELDS = {
  StopFailure: ['error', 'error_details', 'last_assistant_message'],
  ConfigChange: ['source', 'file_path'],
  InstructionsLoaded: ['file_path', 'load_reason', 'globs', 'trigger_file_path'],
};

readStdin((data) => {
  const event = data.hook_event_name;
  if (!FIELDS[event]) return;
  const row = { ts: new Date().toISOString(), event, session: String(data.session_id || '').slice(0, 16) };
  for (const k of FIELDS[event]) {
    if (data[k] !== undefined) row[k] = typeof data[k] === 'string' ? data[k].slice(0, 300) : data[k];
  }
  const file = path.join(paths.logs, 'harness-events.jsonl');
  rotateIfLarge(file, 500_000);
  appendLine(file, JSON.stringify(row));
});
