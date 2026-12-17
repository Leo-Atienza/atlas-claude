#!/bin/bash
# SessionStart hook — slim version (rebuild 2026-04-06; spawn diet v10.14 2026-09-02)
# Sections: age refs, handoff, version check, health summary, wiki context, KG,
# cleanup engine, action-graph carryover, vault orientation, sous-chef, active
# system, scheduled-cache refresh, drift proposer, weekly backup.
# v10.14: every per-session housekeeping `find` moved into cleanup-runner rules
# (session-hot-prune, cwd-handoffs-prune, chatty-logs-line-cap, scratchpad-prune,
# tmp-artifacts-prune); single-file age checks use builtin -ot/-nt against
# reference files; §4/§5 are one node process; §7i is one node process.
# Measured 4.1 s → see SYSTEM_CHANGELOG [10.14.0] for the after number.
# v10.15.3: the three read-only node consumers (§4/5, §7, §7i) are launched
# together through process substitution and collected at their print positions
# (same output, overlapped process creation); cat/grep/head/date spawns on the
# per-start path replaced by builtins; the 7d/30d reference touches gated daily;
# cleanup-runner's fs-walking rules daily via interval_hours. See [10.15.3].

HOME_DIR="$HOME"
CLAUDE_DIR="$HOME_DIR/.claude"
printf -v NOW '%(%s)T' -1   # epoch seconds via builtin (was a `date` spawn)

# ─── 0. Age tests without `find` (v10.14) ───────────────────────────
# `find -mtime` costs ~100-180 ms per spawn on MSYS; bash's builtin -ot/-nt
# compares mtimes for free once a reference file carries the cutoff. Three
# touches replace the six single-file finds this script used to run.
# older_than <file> <ref> <find-mtime-arg>: true when <file> is missing or
# older than the reference (find fallback if `touch -d` is unavailable).
REF_1D="$CLAUDE_DIR/cache/.ref-1d"; REF_7D="$CLAUDE_DIR/cache/.ref-7d"; REF_30D="$CLAUDE_DIR/cache/.ref-30d"
touch -d '1 day ago' "$REF_1D" 2>/dev/null
# v10.15.3: the 7d/30d references only serve 7-day and 30-day gates, so day
# precision is enough — refresh them once a day (marker older than the 1d
# reference) instead of two more ~30 ms touch spawns on every start.
REF_MARK="$CLAUDE_DIR/cache/.ref-refreshed"
if [ ! -f "$REF_MARK" ] || [ "$REF_MARK" -ot "$REF_1D" ]; then
  touch -d '7 days ago' "$REF_7D" 2>/dev/null; touch -d '30 days ago' "$REF_30D" 2>/dev/null; touch "$REF_MARK" 2>/dev/null
fi
older_than() {
  if [ -f "$2" ]; then [ "$1" -ot "$2" ]
  else [ ! -f "$1" ] || [ -n "$(find "$1" -mtime "$3" 2>/dev/null)" ]
  fi
}
# emit_file <path>: print a file verbatim with builtins — `cat` is a ~30 ms
# spawn on MSYS and this sits on the every-start path (v10.15.3).
emit_file() { local _c=''; IFS= read -r -d '' _c < "$1" || true; printf '%s' "$_c"; }
# emit_body <path> <max-lines>: the lines after the second `---` (frontmatter
# closed), every `---` line dropped, capped — exactly what
# `awk '/^---$/{c++; next} c>=2 {print}' | head -N` printed (v10.15.3, builtins).
emit_body() {
  local _c=0 _n=0 _l
  while IFS= read -r _l || [ -n "$_l" ]; do
    if [ "$_l" = "---" ]; then _c=$((_c + 1)); continue; fi
    [ "$_c" -ge 2 ] || continue
    printf '%s\n' "$_l"
    _n=$((_n + 1)); [ "$_n" -ge "$2" ] && break
  done < "$1"
}

# ─── 1. Session context (per-CWD handoff — no cross-project pollution) ─
# Slug the CWD the same way session-stop.sh does so this session only sees
# the handoff from the previous session *in this folder*. Pure builtins since
# v10.16 (was a ~30 ms sed spawn) — the SAME function text as session-stop.sh;
# the smoke test asserts both against hooks/lib/slug.js cwdSlug().
cwd_slug() {
  local _s=$1
  _s=${_s//[\/\\:]/_}
  while [[ $_s == *__* ]]; do _s=${_s//__/_}; done
  _s=${_s#_}; _s=${_s%_}
  printf '%s' "$_s"
}
HANDOFFS_DIR="$CLAUDE_DIR/handoffs"
CWD_SLUG=$(cwd_slug "$(pwd)")
HANDOFF_FILE="$HANDOFFS_DIR/${CWD_SLUG}.md"
SESSION_HOT_FILE="$CLAUDE_DIR/cache/session-hot/${CWD_SLUG}.md"

# Prefer L1 hot cache (denser, ≤500 tokens) when fresh; fall back to L2 handoff.
# Hot cache goes stale after 7 days — older sessions fall through to handoff
# (which has its own 14-day prune in §1 below).
if [ -f "$SESSION_HOT_FILE" ] && ! older_than "$SESSION_HOT_FILE" "$REF_7D" +7; then
  echo "SESSION HOT CACHE (per-CWD, L1):"
  emit_file "$SESSION_HOT_FILE"
  HOT_EMITTED=1   # its "Hot files" section is the action-graph working set: §7i skips the carryover
  echo ""
  echo "Use /continue to pick up where you left off."
elif [ -f "$HANDOFF_FILE" ]; then
  echo "SESSION HANDOFF from previous session in this folder:"
  emit_file "$HANDOFF_FILE"
  echo "Use /continue to pick up where you left off."
fi

# Stale hot-cache entries + per-CWD handoffs (14d) are pruned by the cleanup
# engine (§7a) rules `session-hot-prune` / `cwd-handoffs-prune` since v10.14 —
# two `find` spawns per session start folded into its single process.

# One-time migration: retire the old global file so nothing stale remains
STALE_GLOBAL="$CLAUDE_DIR/.last-session-handoff"
if [ -f "$STALE_GLOBAL" ]; then
  mkdir -p "$CLAUDE_DIR/TRASH" 2>/dev/null || true
  mv "$STALE_GLOBAL" "$CLAUDE_DIR/TRASH/.last-session-handoff.$(date +%s)" 2>/dev/null || true
fi

# ─── 2. Claude Code version check (daily-gated, v8.14) ──────────────
# `claude --version` cold-starts the whole CLI (~0.5-1s) — running it every
# SessionStart was the single largest §-cost. Gate to once/24h via file mtime;
# an upgrade is still announced on the first session of the day after it lands.
VERSION_FILE="$CLAUDE_DIR/.claude-code-version"
if older_than "$VERSION_FILE" "$REF_1D" +0; then
  CURRENT_VER=$(claude --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)
  if [ -n "$CURRENT_VER" ]; then
    STORED_VER=$(cat "$VERSION_FILE" 2>/dev/null)
    if [ -n "$STORED_VER" ] && [ "$CURRENT_VER" != "$STORED_VER" ]; then
      echo "CLAUDE CODE UPDATED: v$STORED_VER -> v$CURRENT_VER"
      # v8.15: a CLI update is exactly when the hook-output contract can move
      # (KNOWLEDGE-162) — re-verify emission envelopes now, not at the next
      # weekly smoke run. ~1s, only on the first session after an upgrade.
      FIXOUT=$(node "$CLAUDE_DIR/scripts/hook-fixtures.js" --summary 2>/dev/null)
      echo "HOOK-FIXTURES (post-update): ${FIXOUT:-FAILED TO RUN — node ~/.claude/scripts/hook-fixtures.js}"
    fi
    echo "$CURRENT_VER" > "$VERSION_FILE"
  fi
fi

# ─── 3. Log rotation → cleanup engine ───────────────────────────────
# The 500-line cap on the ten chatty logs is the `chatty-logs-line-cap` rule
# (in-process `line-cap` mode, every session) since v10.14 — this loop cost
# ten `wc` + `tail` spawns per session start.
LOGS_DIR="$CLAUDE_DIR/logs"

# ─── 4/5. Error-pattern TTL + health summary — one process (v10.14) ──
# hooks/session-health-summary.js replaces three inline `node -e` spawns:
# 7-day TTL on logs/error-patterns.json (cap 100), then recurring errors
# (count ≥ 5, top 3) + unhealthy / chronic tools from logs/tool-health.json
# with the BENIGN / DIAGNOSED / resurface-every-5th-session logic unchanged.
# Prints the HEALTH SUMMARY block itself, or nothing when clean. Fail-open.
#
# v10.15.3: this consumer, the §7 KG summary and the §7i action-graph carryover
# are read-only and independent of everything between them, so all three are
# launched here through process substitution and each is collected at its own
# print position (`collect`) — process creation overlaps (~300 ms in sequence
# → ~120 ms) while output order, content and fail-open behaviour are what the
# sequential version produced. cleanup-runner (§7a), the scheduled-cache refresh
# (§8·pre — write-beside-then-rename since v10.15.5, so a concurrent reader never
# sees a torn file) and drift-proposer (§8a — reads what §7a and §8·pre wrote)
# stay sequential on purpose: §8a must read this start's refresh, not the last one's.
# collect <fd-var> <out-var>: read the job to EOF, close its fd, strip trailing
# newlines exactly as $(...) would. A job that failed to start reads as empty.
collect() {
  local -n _fd="$1" _out="$2"
  _out=''
  IFS= read -r -d '' _out <&"$_fd" || true
  exec {_fd}<&-
  while [[ $_out == *$'\n' ]]; do _out=${_out%$'\n'}; done
}
exec {FD_HEALTH}< <(node "$CLAUDE_DIR/hooks/session-health-summary.js" 2>/dev/null)
exec {FD_KG}< <(node "$CLAUDE_DIR/hooks/atlas-kg.js" summary "--cwd=$(pwd)" 2>/dev/null)   # v10.31 F22: this project's edges only
AG_DIR="$CLAUDE_DIR/atlas-action-graph"
if [ -d "$AG_DIR" ]; then
  exec {FD_AG}< <(node "$CLAUDE_DIR/hooks/atlas-action-graph.js" carryover-for-cwd --cwd="$(pwd)" --hours=48 --n=5 2>/dev/null)
fi
collect FD_HEALTH HEALTH_SUMMARY
[ -n "$HEALTH_SUMMARY" ] && echo "$HEALTH_SUMMARY"

# ─── 6. Project wiki context ───────────────────────────────────────
CWD=$(pwd)
if [ -f "$CWD/wiki/index.md" ]; then
  WIKI_PAGES=$(grep -c '|.*\.md.*|' "$CWD/wiki/index.md" 2>/dev/null || echo 0)
  DECISION_COUNT=$(find "$CWD/wiki/decisions" -name "*.md" 2>/dev/null | wc -l)
  echo "PROJECT_WIKI:"
  echo "  pages: $WIKI_PAGES, decisions: $DECISION_COUNT"
  echo "  Read wiki/index.md for past decisions and context."
fi

# ─── 6a. Global wiki hot cache (Karpathy LLM Wiki pattern) ─────────
# Surfaces the last 5 entries of ~/Documents/Wiki/wiki/hot.md so the
# global personal wiki is visible at session start, the way LIVING
# MEMORY core is auto-injected (§7l). Gated by mtime — only prints if
# hot.md was touched in the last 30 days. Stays silent when the wiki
# is dormant rather than nagging. Tier 2C of plans/obsidian-revival-
# handoff-tier-2-3.md.
WIKI_HOT="$HOME_DIR/Documents/Wiki/wiki/hot.md"
# Regenerate hot.md from vault fs activity first (added 2026-06-09: only the
# wiki-manage ingest path wrote hot.md, so the surface went dark ~2026-06-05
# while engineering/personal pages were written daily). Self-throttled: skipped
# while hot.md is <24h old; also runs if hot.md is missing. Fail-open.
if older_than "$WIKI_HOT" "$REF_1D" +0; then
  node "$CLAUDE_DIR/scripts/wiki-hot-refresh.js" --quiet 2>/dev/null || true
fi
if [ -f "$WIKI_HOT" ] && ! older_than "$WIKI_HOT" "$REF_30D" +30; then
  # v10.15.3: the first five table rows that are neither the separator nor the
  # header, with builtins — was a grep | grep | head pipeline (three spawns,
  # ~90 ms) on every start.
  WIKI_ROWS=''; _n=0; _seen='|'
  while IFS= read -r _line || [ -n "$_line" ]; do
    [[ $_line == '|'* ]] || continue
    [[ $_line =~ ^\|[[:space:]]*-+ ]] && continue
    [[ $_line =~ ^\|[[:space:]]*Page[[:space:]]*\| ]] && continue
    # one row per page: hot.md is a touch log, and the same four append-only pages filled all five rows
    _page="${_line#|}"; _page="${_page%%|*}"
    [[ $_seen == *"|$_page|"* ]] && continue
    _seen+="$_page|"
    WIKI_ROWS+="${WIKI_ROWS:+$'\n'}$_line"
    _n=$((_n + 1)); [ "$_n" -ge 5 ] && break
  done < "$WIKI_HOT"
  if [ -n "$WIKI_ROWS" ]; then
    echo "WIKI HOT CACHE (~/Documents/Wiki/wiki/hot.md, last 5 pages touched):"
    echo "$WIKI_ROWS"
    echo "  Use /recall <topic> to search the vault."
    echo ""
  fi
fi

# ─── 6b. Pending wiki ingest backlog (raw/ drops not yet compiled) ──
# Surfaces clipped-but-uncompiled sources so the raw -> wiki/source sync
# doesn't silently rot. The detector self-gates (silent when backlog==0)
# and throttles (<=once/24h via cache/wiki-ingest-pending.json), matching
# 6a's "stay silent when dormant rather than nagging" philosophy. Compile
# stays human-in-the-loop (/wiki-ingest); this only reminds. Fail-open.
# Spawn-gate (added 2026-06-20): wiki-ingest-pending.js runs a FULL vault scan
# (readdir raw/ + read every source/synthesis/concept/entity page) on every
# invocation, BEFORE its own 24h surface-throttle is consulted. Gate the spawn
# itself on a 24h stamp so the scan runs at most once/day. Surfacing is already
# throttled to 24h inside the script, so this is behaviour-preserving — it only
# stops re-scanning the vault on every session within the window. Mirrors §6a.
INGEST_STAMP="$CLAUDE_DIR/cache/wiki-ingest-check.stamp"
if older_than "$INGEST_STAMP" "$REF_1D" +0; then
  PENDING_INGEST=$(node "$CLAUDE_DIR/scripts/wiki-ingest-pending.js" --surface 2>/dev/null)
  touch "$INGEST_STAMP" 2>/dev/null || true
  if [ -n "$PENDING_INGEST" ]; then
    echo "$PENDING_INGEST"
    echo ""
  fi
fi

# ─── 7. Atlas Knowledge Graph — inject recent facts ────────────────
collect FD_KG KG_SUMMARY   # launched in §4/5 (v10.15.3)
if [ -n "$KG_SUMMARY" ] && [ "$KG_SUMMARY" != "Knowledge graph empty." ]; then
  echo "$KG_SUMMARY"
fi

# ─── 7a. Unified cleanup engine (v7.0) ──────────────────────────────
# Declarative cleanup rules live in hooks/cleanup-config.json. Each rule is
# driven by hooks/cleanup-runner.js, which writes one JSONL record per rule
# to logs/cleanup.jsonl and prints any user-visible nag messages to stdout.
# Replaces the v6.x §7a–§7h + §7j–§7k bespoke blocks. §7i stays inline below
# because it emits carryover text that must flow back to the session.
node "$CLAUDE_DIR/hooks/cleanup-runner.js" 2>/dev/null || true

# ─── 7i. Action-graph carryover (Tier 3) ─────────────────────────────
# Carries forward the previous session's top-5 hot items if the state file
# is < 48h old AND its recorded cwd matches THIS cwd (anything else would be
# cross-project pollution). One process since v10.14 (`carryover-for-cwd` =
# the former latest-for-cwd + carryover pair). Pruning of session files (>7d)
# and snapshots (>7d → C:/tmp/trash) moved to the daily cleanup rule
# `tmp-artifacts-prune` (§7a).
if [ -n "${FD_AG:-}" ]; then   # launched in §4/5 when the dir exists (v10.15.3)
  collect FD_AG CARRYOVER
  [ -n "$CARRYOVER" ] && [ -z "${HOT_EMITTED:-}" ] && echo "$CARRYOVER"
fi

# ─── 7l. Vault orientation (replaces Living Memory drift+core injection) ──
# Brain consolidation Phase 1.5.3 (2026-05-14). Reads vault personal/_index.md
# and profile.md (head only) and emits a compact orientation block (≤2KB).
# Replaces the old Living Memory SQLite-backed core memory injection now that
# the brain lives in ~/Documents/Wiki/wiki/personal/. Fail-soft: missing files
# = silent skip (don't break SessionStart).
#
# Original §7l (LIVING MEMORY drift+core injection via memory-indexer.js +
# memory-retrieve.js) preserved in the brain-consolidation backup tar.gz.
VAULT_DIR="$HOME_DIR/Documents/Wiki/wiki"
PERSONAL_INDEX="$VAULT_DIR/personal/_index.md"
USER_PROFILE="$VAULT_DIR/personal/profile.md"

if [ -f "$PERSONAL_INDEX" ] || [ -f "$USER_PROFILE" ]; then
  ORIENTATION=$( {
    echo "VAULT ORIENTATION (~/Documents/Wiki/wiki/personal/):"
    if [ -f "$PERSONAL_INDEX" ]; then
      # v10.31 (audit F22): the table used to dump 15 rows, 6 of them LOW-confidence
      # `preferences/inferred/*` plus dream reports and scorecards — 3.9 KB a start.
      # Now: header + separator + the first 5 rows that are none of _dream/,
      # scorecard/ or preferences/inferred/; non-table lines pass through, builtins only.
      _rows=0
      while IFS= read -r _l || [ -n "$_l" ]; do
        if [[ $_l == '|'* ]]; then
          [[ $_l =~ ^\|[[:space:]]*-+ ]] || [[ $_l =~ ^\|[[:space:]]*File[[:space:]]*\| ]] && { printf '%s\n' "$_l"; continue; }
          [[ $_l == *'[[_dream/'* || $_l == *'[[scorecard/'* || $_l == *'[[preferences/inferred/'* ]] && continue
          [ "$_rows" -ge 5 ] && continue
          _rows=$((_rows + 1))
        fi
        printf '%s\n' "$_l"
      done < <(emit_body "$PERSONAL_INDEX" 60)
    fi
    if [ -f "$USER_PROFILE" ]; then
      echo ""
      echo "USER PROFILE (head):"
      emit_body "$USER_PROFILE" 20
    fi
    echo ""
    echo "  Read wiki/personal/system-overview.md for the full map."
  } 2>/dev/null )

  # Cap at 2000 chars (~500 tokens). Bash substring instead of the former
  # mktemp/wc/head/mv/cat/rm chain — six spawns per session start (v10.14).
  if [ "${#ORIENTATION}" -gt 2000 ]; then
    printf '%s\n' "${ORIENTATION:0:2000}"
    echo "  <!-- truncated -->"
  else
    printf '%s\n' "$ORIENTATION"
  fi
fi

# ─── 7l.2 Sous-chef injection (v9 A3 instincts + A7 inbox pointer) ───
# Learned instincts (top-6 with confidence >=0.70, informational routes not
# orders) + the ONE suggestions-inbox pointer. BOTH emit nothing until the
# sous-chef has earned content ⇒ zero session-start footprint by default
# (measured vs the F1a context baseline). Fail-soft; never blocks startup.
# Spawn-gated since v10.14: instincts.js renders only table rows with confidence
# >= 0.70 and suggestions.js points only at `- [YYYY-MM-DD] **…**` entries, so a
# ~30 ms grep decides whether the ~120 ms node spawn could say anything at all.
INSTINCTS_MD="${INSTINCTS_FILE:-$HOME_DIR/Documents/Wiki/wiki/engineering/instincts.md}"
if [ -f "$CLAUDE_DIR/scripts/instincts.js" ] && grep -qE '^\| *(0\.[7-9]|1\.0)' "$INSTINCTS_MD" 2>/dev/null; then
  SC_INSTINCTS=$(node "$CLAUDE_DIR/scripts/instincts.js" render 2>/dev/null)
  [ -n "$SC_INSTINCTS" ] && { echo ""; echo "$SC_INSTINCTS"; }
fi
SUGGESTIONS_MD="${SUGGESTIONS_FILE:-$HOME_DIR/Documents/Wiki/wiki/personal/suggestions.md}"
if [ -f "$CLAUDE_DIR/scripts/suggestions.js" ] && grep -qE '^- \[[0-9]{4}-[0-9]{2}-[0-9]{2}\] \*\*' "$SUGGESTIONS_MD" 2>/dev/null; then
  SC_POINTER=$(node "$CLAUDE_DIR/scripts/suggestions.js" pointer 2>/dev/null)
  [ -n "$SC_POINTER" ] && echo "$SC_POINTER"
fi

# ─── 7m. Active Capability System carryover (v8.6.0) ────────────────
# If /system:activate ran in this folder, re-inject its bounded digest
# (≤2500 chars, written by the activate command) and touch the marker —
# sliding TTL: cleanup-config active-system-prune expires it only after
# 14 days with NO sessions in this CWD. Fail-soft throughout.
ACTIVE_SYS_MARKER="$CLAUDE_DIR/cache/active-system-${CWD_SLUG}.json"
ACTIVE_SYS_DIGEST="$CLAUDE_DIR/cache/active-system-${CWD_SLUG}.md"
if [ -f "$ACTIVE_SYS_MARKER" ]; then
  touch "$ACTIVE_SYS_MARKER" 2>/dev/null || true
  if [ -f "$ACTIVE_SYS_DIGEST" ]; then
    touch "$ACTIVE_SYS_DIGEST" 2>/dev/null || true
    head -c 2500 "$ACTIVE_SYS_DIGEST" 2>/dev/null
    echo ""
  else
    SYS_NAME=$(sed -n 's/.*"name": *"\([^"]*\)".*/\1/p' "$ACTIVE_SYS_MARKER" 2>/dev/null | head -1)
    [ -n "$SYS_NAME" ] && echo "Active system: $SYS_NAME (digest missing — run /system:activate $SYS_NAME to regenerate)"
  fi
fi

# ─── 7j/§7k migrated to cleanup-runner.js (see §7a) ─────────────────
# The plugin skill-pack nag is now a declarative rule (plugin-skill-pack-nag) in
# hooks/cleanup-config.json. No rule touches session transcripts in this copy.

# ─── 8. Stale temp file cleanup → cleanup engine ─────────────────────
# Hook bridge files in the OS temp dir, allow-git session flags, and the
# scratchpad are pruned by the `tmp-artifacts-prune` (daily) and
# `scratchpad-prune` rules in cleanup-config.json since v10.14. This block
# used to cost eight `find` spawns plus a node and a python spawn — the last
# two only to learn the two temp-dir paths — on every session start.

# ─── 8·pre. Refresh scheduled-tasks cache from on-disk state (self-healing) ───
# Rewrites cache/scheduled-tasks-latest.json from the live scheduler state on disk
# so drift-proposer (§8a) never computes drift on a stale cache. Fail-open.
# MUST run before §8a — the cache must be fresh before drift-proposer reads it.
node "$CLAUDE_DIR/hooks/refresh-scheduled-cache.js" 2>/dev/null || true

# ─── 8a. Auto drift-proposer (v7.0) ─────────────────────────────────
# Reads telemetry (tool-health, scheduled-tasks cache, cleanup.jsonl, skill-usage.jsonl)
# and prints AT MOST one `DRIFT: ...` advisory to stdout when any threshold crosses.
# Thresholds in hooks/drift-thresholds.json. Silent when the system is clean.
node "$CLAUDE_DIR/hooks/drift-proposer.js" 2>/dev/null || true

# ─── 9. Critical file backup (weekly) ───────────────────────────────
BACKUP_DIR="$CLAUDE_DIR/backups"
BACKUP_STATE="$CLAUDE_DIR/cache/backup-last-run"
LAST_BACKUP=0; [ -f "$BACKUP_STATE" ] && LAST_BACKUP=$(<"$BACKUP_STATE")   # builtin read (v10.15.3)
LAST_BACKUP=${LAST_BACKUP:-0}
if [ $(( NOW - LAST_BACKUP )) -ge 604800 ]; then
  mkdir -p "$BACKUP_DIR" 2>/dev/null
  STAMP=$(date +%Y%m%d)
  cp -f "$CLAUDE_DIR/CLAUDE.md" "$BACKUP_DIR/CLAUDE-${STAMP}.md" 2>/dev/null || true
  cp -f "$CLAUDE_DIR/skills/ACTIVE-DIRECTORY.md" "$BACKUP_DIR/ACTIVE-DIRECTORY-${STAMP}.md" 2>/dev/null || true
  # v8.0.0: memory subsystem retired. Vault at ~/Documents/Wiki has its own
  # local-only git history (no remote), which serves as the durable backup.
  # No additional weekly tar needed here.
  find "$BACKUP_DIR" -name "CLAUDE-*.md" -mtime +30 -delete 2>/dev/null || true
  find "$BACKUP_DIR" -name "ACTIVE-DIRECTORY-*.md" -mtime +30 -delete 2>/dev/null || true
  find "$BACKUP_DIR" -name ".claude.json.corrupted.*" -mtime +14 -delete 2>/dev/null || true  # post-mortem corruption copies expire 14d (added 2026-06-24 / system audit)
  # Keep only the 2 most recent .claude.json backups
  ls -t "$BACKUP_DIR"/.claude.json.backup.* 2>/dev/null | tail -n +3 | while IFS= read -r f; do [ -f "$f" ] && rm -f "$f" 2>/dev/null; done || true
  echo "$NOW" > "$BACKUP_STATE"
fi

# ─── 10. Local-LLM warm-up (v10.16, detached) ─────────────────────────
# Pre-loads the `warm` list from config/local-llm.default.json (the worker —
# on a 4 GB card a second model evicts the first) plus the recall embedding
# model, at the pipeline's shared num_ctx with keep_alive, so the session's
# first delegation is warm instead of a 7–10 s cold load. Fully detached —
# every fd redirected, node relaunches itself via --detach — so it adds only
# the launcher's start-up to this script's wall time and never holds the
# hook's stdout open. The script guards
# itself: Ollama down, breaker open, already resident at the shared ctx, or a
# warm-up in the last 10 min → it exits without loading anything.
if [ -f "$CLAUDE_DIR/scripts/local-llm-warm.js" ]; then
  # --detach: node relaunches itself hidden (windowsHide) and exits; a bash `&`
  # here opened a visible console window per session start on Windows.
  node "$CLAUDE_DIR/scripts/local-llm-warm.js" --embed --detach >/dev/null 2>&1 </dev/null
fi
