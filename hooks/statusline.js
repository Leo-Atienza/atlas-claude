#!/usr/bin/env node
// Claude Code Statusline
// Shows: model | current task | directory | context usage | tool call count

const fs = require('fs');
const path = require('path');
const { paths, loadThresholds, readJsonSafe, writeJsonSafe, readStdin, isHookEnabled } = require('./lib');

// Hook profile gate — exit early if disabled by ATLAS_HOOK_PROFILE
if (!isHookEnabled('statusline')) process.exit(0);

const colors = loadThresholds().statusline_colors;

function shortModelName(modelData) {
  if (!modelData) return 'Claude';
  const id = modelData.api_model_id || '';
  // "claude-opus-4-6" → "Opus 4.6", "claude-haiku-4-5-20251001" → "Haiku 4.5"
  const match = id.match(/^claude-(\w+)-(\d+)-(\d+)/);
  if (match) {
    return match[1].charAt(0).toUpperCase() + match[1].slice(1) + ' ' + match[2] + '.' + match[3];
  }
  const display = modelData.display_name || '';
  return display.replace(/^Claude\s+/i, '') || display || 'Claude';
}

// Compute remaining context % from the transcript when Claude Code doesn't
// supply context_window in the statusline payload. Reads only the tail of the
// file (last ~200KB) to stay cheap on every statusline tick.
function computeRemainingFromTranscript(transcriptPath) {
  try {
    if (!transcriptPath || !fs.existsSync(transcriptPath)) return null;
    const stat = fs.statSync(transcriptPath);
    const READ_BYTES = Math.min(stat.size, 200_000);
    const fd = fs.openSync(transcriptPath, 'r');
    const buf = Buffer.alloc(READ_BYTES);
    fs.readSync(fd, buf, 0, READ_BYTES, Math.max(0, stat.size - READ_BYTES));
    fs.closeSync(fd);
    const lines = buf.toString('utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        const obj = JSON.parse(line);
        const u = obj.message?.usage;
        if (u) {
          const total = (u.input_tokens || 0)
                      + (u.cache_read_input_tokens || 0)
                      + (u.cache_creation_input_tokens || 0);
          // ponytail: hardcoded 200k window — only a FALLBACK when the statusline
          // payload lacks context_window (the primary, model-accurate path). On a
          // 1M-context model this fallback over-reports usage; upgrade path: read
          // the limit from data.model if the harness ever exposes it here.
          const CONTEXT_LIMIT = 200_000;
          const usedFrac = Math.min(1, total / CONTEXT_LIMIT);
          return Math.max(0, Math.round((1 - usedFrac) * 100));
        }
      } catch (_) { /* skip non-JSON or truncated line */ }
    }
  } catch (_) { /* fail-open */ }
  return null;
}

readStdin((data) => {
  const model = shortModelName(data.model);
  const dir = data.workspace?.current_dir || process.cwd();
  const session = data.session_id || '';
  let remaining = data.context_window?.remaining_percentage;
  if (remaining == null) {
    remaining = computeRemainingFromTranscript(data.transcript_path);
  }

  const ctx = buildContextBar(remaining, session);
  const calls = getCallCount(session);
  const dirname = path.basename(dir);
  const sys = getActiveSystem(dir);
  const sysSeg = sys ? ` \u2502 \x1b[2m\u25c6 ${sys}\x1b[0m` : '';
  const rate = buildRateSegment(data.rate_limits);

  process.stdout.write(`\x1b[2m${model}\x1b[0m \u2502 \x1b[2m${dirname}\x1b[0m${sysSeg}${ctx}${calls}${rate}`);
});

// Usage windows: `rate_limits` appears only for claude.ai Pro/Max and only after the first API
// response; each window can be absent. Also written to cache/rate-limits.json so
// open-ended-scope-guard can warn before a fan-out. Idea from claude-unlimited's quota alerts
// (MIT, 2026-10-19); its account rotation is refused.
function buildRateSegment(rl) {
  if (!rl || typeof rl !== 'object') return '';
  const snapshot = { ts: Date.now() };
  const parts = [];
  for (const [key, label] of [['five_hour', '5h'], ['seven_day', '7d']]) {
    const w = rl[key];
    if (!w || typeof w.used_percentage !== 'number') continue;
    const pct = Math.round(w.used_percentage);
    snapshot[key] = { pct, resets_at: w.resets_at || null };
    const at = w.resets_at ? new Date(w.resets_at * 1000) : null;
    const reset = !at ? '' : key === 'five_hour' ? ` \u21bb${at.toTimeString().slice(0, 5)}` : ` \u21bb${at.toDateString().slice(0, 3)}`;
    const color = pct >= 80 ? '\x1b[31m' : pct >= 60 ? '\x1b[33m' : '\x1b[2m';
    parts.push(`${color}${label} ${pct}%${reset}\x1b[0m`);
  }
  if (!parts.length) return '';
  writeJsonSafe(path.join(paths.cache, 'rate-limits.json'), snapshot);
  return ` \u2502 ${parts.join(' ')}`;
}

// Active Capability System for this CWD (cache/active-system-<slug>.json,
// written by /system:activate). Persistent visual cue \u2014 fail-open.
function getActiveSystem(dir) {
  try {
    const { cwdSlug } = require('./lib/slug');
    const marker = readJsonSafe(path.join(paths.cache, `active-system-${cwdSlug(dir)}.json`), null);
    return marker?.primary?.name || null;
  } catch (_) { return null; }
}

function buildContextBar(remaining, session) {
  if (remaining == null) return '';

  const rem = Math.round(remaining);
  const rawUsed = Math.max(0, Math.min(100, 100 - rem));
  // Scale: 80% real usage = 100% displayed (Claude Code enforces 80% limit)
  const used = Math.min(100, Math.round((rawUsed / 80) * 100));

  // Write bridge file for context-monitor PostToolUse hook
  if (session) {
    const bridgePath = path.join(paths.tmp, `claude-ctx-${session}.json`);
    writeJsonSafe(bridgePath, {
      session_id: session,
      remaining_percentage: remaining,
      used_pct: used,
      timestamp: Math.floor(Date.now() / 1000),
    });
  }

  const filled = Math.floor(used / 10);
  const bar = '\u2588'.repeat(filled) + '\u2591'.repeat(10 - filled);

  if (used < colors.green_below_used) {
    return ` \x1b[32m${bar} ${used}%\x1b[0m`;
  } else if (used < colors.yellow_below_used) {
    return ` \x1b[33m${bar} ${used}%\x1b[0m`;
  } else if (used < colors.orange_below_used) {
    return ` \x1b[38;5;208m${bar} ${used}%\x1b[0m`;
  }
  return ` \x1b[5;31m${bar} ${used}%\x1b[0m`;
}

function getCallCount(session) {
  if (!session) return '';
  const counterFile = path.join(paths.cache, `efficiency-${session}.json`);
  const counters = readJsonSafe(counterFile, null);
  if (counters?.total) return ` \x1b[2m${counters.total} calls\x1b[0m`;
  return '';
}
