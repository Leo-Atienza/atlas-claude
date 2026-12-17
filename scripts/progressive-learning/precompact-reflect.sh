#!/bin/bash
# Progressive Learning — PreCompact Hook
# Fires before context compaction: snapshots the KG and the action-graph state, then prints
# plain-text instructions for the compaction summary (the only thing PreCompact stdout can carry).

CLAUDE_DIR="$HOME/.claude"

# ─── Read session_id from stdin JSON ─────────────────────────────────
# Copied verbatim from session-stop.sh:14-32. Node primary + grep
# fallback keeps SESSION_ID populated even if node crashes or the
# payload is malformed.
SESSION_ID=""
STDIN_DATA=""
if ! [ -t 0 ]; then
  STDIN_DATA=$(cat)
  if [ -n "$STDIN_DATA" ]; then
    # Primary: node JSON parse (handles all valid JSON)
    SESSION_ID=$(printf '%s' "$STDIN_DATA" | node -e "
      const chunks = []; process.stdin.on('data', c => chunks.push(c));
      process.stdin.on('end', () => {
        try { process.stdout.write(JSON.parse(Buffer.concat(chunks).toString()).session_id || ''); }
        catch(e) { /* silent — fallback below */ }
      });
    " 2>/dev/null) || true
    # Fallback: grep extraction if node failed or returned empty
    if [ -z "$SESSION_ID" ]; then
      SESSION_ID=$(printf '%s' "$STDIN_DATA" | grep -oE '"session_id"\s*:\s*"[^"]*"' | head -1 | grep -oE '"[^"]*"$' | tr -d '"') || true
    fi
  fi
fi

# Atlas KG: snapshot state before compaction (recovery point)
KG_DIR="$CLAUDE_DIR/atlas-kg"
if [ -f "$KG_DIR/entities.json" ] && [ -f "$KG_DIR/triples.json" ]; then
  SNAP_DIR="$KG_DIR/snapshots"
  mkdir -p "$SNAP_DIR" 2>/dev/null
  STAMP=$(date +%Y%m%d-%H%M%S)
  cp "$KG_DIR/entities.json" "$SNAP_DIR/entities-$STAMP.json" 2>/dev/null || true
  cp "$KG_DIR/triples.json" "$SNAP_DIR/triples-$STAMP.json" 2>/dev/null || true
  # Keep only last 5 snapshots (system files, not user work)
  ls -t "$SNAP_DIR"/entities-*.json 2>/dev/null | tail -n +6 | xargs rm -f 2>/dev/null || true
  ls -t "$SNAP_DIR"/triples-*.json 2>/dev/null | tail -n +6 | xargs rm -f 2>/dev/null || true
fi

# Atlas action graph: compute hot-set digest so the session's working set
# survives compaction. CLI prints "Action graph empty." when no items exist;
# suppress that marker so the summary instructions stay clean.
ACTION_GRAPH_DIGEST=""
if [ -n "$SESSION_ID" ] && [ -f "$CLAUDE_DIR/hooks/atlas-action-graph.js" ]; then
  ACTION_GRAPH_DIGEST=$(node "$CLAUDE_DIR/hooks/atlas-action-graph.js" digest "$SESSION_ID" --budget=2000 2>/dev/null || true)
  if [ "$ACTION_GRAPH_DIGEST" = "Action graph empty." ]; then
    ACTION_GRAPH_DIGEST=""
  fi
fi

# Atlas action graph: snapshot state before compaction (recovery point).
# Mirrors the KG snapshot pattern above — retains last 5 per session.
AG_DIR="$CLAUDE_DIR/atlas-action-graph"
if [ -d "$AG_DIR" ] && [ -n "$SESSION_ID" ] && [ -f "$AG_DIR/${SESSION_ID}.state.json" ]; then
  AG_SNAP_DIR="$AG_DIR/snapshots"
  mkdir -p "$AG_SNAP_DIR" 2>/dev/null
  STAMP=$(date +%Y%m%d-%H%M%S)
  cp "$AG_DIR/${SESSION_ID}.state.json" "$AG_SNAP_DIR/${SESSION_ID}-${STAMP}.state.json" 2>/dev/null || true
  # Retention: keep only last 5 snapshots per session (matches KG policy).
  # rm -f is acceptable here — these are system-generated timestamp files,
  # not user work (same rationale as the KG snapshot cleanup above).
  ls -t "$AG_SNAP_DIR/${SESSION_ID}"-*.state.json 2>/dev/null | tail -n +6 | xargs rm -f 2>/dev/null || true
fi

# v10.36 (audit 2026-11-06 #20): PreCompact has no channel to Claude. When this hook exits 0,
# Claude Code uses its stdout as instructions for the compaction summary, up to 10,000 characters
# (code.claude.com/docs/en/hooks § PreCompact output). The bare {additionalContext} JSON printed
# here before was never context for Claude. Now: plain-text summary instructions. The "/reflect,
# atlas-kg add" nudge Claude must act on comes back after the summary through
# hooks/compact-checkpoint.js restore (SessionStart "compact"); the KG facts come back with
# session-start.sh, which runs again on every compact start.
# Compaction doctrine (2026-11-10, ideas from billion-context): pick the FIRST or LATER section of
# config/compact-doctrine.md by whether this transcript already holds a compact_boundary record.
DOCTRINE=""
DOCTRINE_FILE="$CLAUDE_DIR/config/compact-doctrine.md"
if [ -f "$DOCTRINE_FILE" ]; then
  TRANSCRIPT_PATH=$(printf '%s' "$STDIN_DATA" | node -e "
    const chunks = []; process.stdin.on('data', c => chunks.push(c));
    process.stdin.on('end', () => {
      try { process.stdout.write(JSON.parse(Buffer.concat(chunks).toString()).transcript_path || ''); }
      catch(e) { /* no transcript → FIRST */ }
    });
  " 2>/dev/null) || true
  SECTION="FIRST"
  if [ -n "$TRANSCRIPT_PATH" ] && [ -f "$TRANSCRIPT_PATH" ] && grep -q '"subtype":"compact_boundary"' "$TRANSCRIPT_PATH" 2>/dev/null; then
    SECTION="LATER"
  fi
  DOCTRINE=$(awk -v want="## $SECTION" '$0 ~ /^## / { on = ($0 == want); next } on' "$DOCTRINE_FILE")
fi

INSTRUCTIONS="When you write the summary:
${DOCTRINE}
- Under a heading \"Not yet saved\", list each novel pattern, solution or mistake from this session that was not saved with /reflect or to the vault, one line each (write \"none\" if there is none)."
if [ -n "$ACTION_GRAPH_DIGEST" ]; then
  INSTRUCTIONS="${INSTRUCTIONS}
- Keep this working set of the session in the summary, each path exactly as written, so those files need not be read again:
${ACTION_GRAPH_DIGEST}"
fi
printf '%s\n' "${INSTRUCTIONS:0:9500}"
