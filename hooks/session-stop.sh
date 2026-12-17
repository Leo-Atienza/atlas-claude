#!/bin/bash
# Consolidated Stop hook — fires at the end of EVERY assistant turn, so every
# spawn here is paid per turn.
#   spawn diet v10.14 (2026-09-02): 8 node spawns → 2.
#   spawn diet v10.16 (2026-09-05): 2 node spawns → 1 (extractor folded into the
#   action-graph `stop` call), mkdir ×2 / date / sed / cat / wc / head / grep /
#   awk / git rev-parse → builtins. Handoff and session-hot files proved
#   byte-identical to the v10.15 script on the same state; wall 0.77–0.83 s →
#   see SYSTEM_CHANGELOG [10.16.0] for the after number.
# Sections: session handoff (file + stdout), todo capture, auto-continuation

# Per-CWD handoff file so two projects can't clobber each other's handoffs.
# Slug: replace /, \, : with _; collapse repeats; strip leading/trailing _.
#   /c/Users/<user>/.claude            -> c_Users_<user>_.claude
#   /c/Users/<user>/Documents/Foo      -> c_Users_<user>_Documents_Foo
# Canonical JS implementation: hooks/lib/slug.js cwdSlug() — this bash copy is
# DELIBERATE (no node spawn on the hot Stop path). Pure builtins since v10.16
# (was a sed spawn); the SAME function text lives in session-start.sh.
# scripts/smoke-test.sh sources this function and asserts bash/JS parity;
# change BOTH scripts or the smoke test fails.
cwd_slug() {
  local _s=$1
  _s=${_s//[\/\\:]/_}
  while [[ $_s == *__* ]]; do _s=${_s//__/_}; done
  _s=${_s#_}; _s=${_s%_}
  printf '%s' "$_s"
}
# emit_file <path>: print a file verbatim with builtins — `cat` is a ~30 ms
# spawn on MSYS (same helper as session-start.sh).
emit_file() { local _c=''; IFS= read -r -d '' _c < "$1" || true; printf '%s' "$_c"; }
# strip_nl <var>: drop trailing newlines exactly as $(...) would.
strip_nl() { local -n _v="$1"; while [[ $_v == *$'\n' ]]; do _v=${_v%$'\n'}; done; }

HANDOFFS_DIR="$HOME/.claude/handoffs"
[ -d "$HANDOFFS_DIR" ] || mkdir -p "$HANDOFFS_DIR" 2>/dev/null || true
CWD_SLUG=$(cwd_slug "$PWD")
HANDOFF_FILE="$HANDOFFS_DIR/${CWD_SLUG}.md"
# One timestamp for both stamps — printf builtin, no `date` spawn (v10.16).
printf -v TS '%(%Y-%m-%d %H:%M:%S)T' -1
TODAY="${TS%% *}"
NOW="${TS##* }"

# ─── Read session_id from stdin JSON ─────────────────────────────────
# Robust parsing: capture stdin once, extract session_id with fallback chain.
# Previous approach used echo|node subshell pipeline which silently produced
# empty SESSION_ID when node crashed or stdin was malformed — causing
# auto-continuation to silently skip at the worst possible time.
SESSION_ID=""
STDIN_DATA=""
if ! [ -t 0 ]; then
  # builtin read (until EOF; the payload carries no NUL) — no `cat` spawn (v10.14)
  IFS= read -r -d '' STDIN_DATA || true
  if [ -n "$STDIN_DATA" ]; then
    # Primary (v10.14): bash parameter expansion — session_id is a plain UUID,
    # so slicing the value between the quotes is exact and spawns nothing on
    # this per-turn path. Validated to a safe charset; anything odd falls back.
    case "$STDIN_DATA" in
      *'"session_id"'*)
        SESSION_ID="${STDIN_DATA#*\"session_id\"}"
        SESSION_ID="${SESSION_ID#*\"}"
        SESSION_ID="${SESSION_ID%%\"*}"
        case "$SESSION_ID" in *[!A-Za-z0-9_-]*|"") SESSION_ID="";; esac
        ;;
    esac
    # Fallback: node JSON parse (handles any valid JSON)
    [ -n "$SESSION_ID" ] || SESSION_ID=$(printf '%s' "$STDIN_DATA" | node -e "
      const chunks = []; process.stdin.on('data', c => chunks.push(c));
      process.stdin.on('end', () => {
        try { process.stdout.write(JSON.parse(Buffer.concat(chunks).toString()).session_id || ''); }
        catch(e) { /* silent — fallback below */ }
      });
    " 2>/dev/null) || true
  fi
fi

# In a git work tree? Walk up for a .git entry (dir, or the file a worktree
# carries) with builtins — `git rev-parse` cost ~57 ms per turn (v10.16).
IN_GIT=0
_d=$PWD
while :; do
  if [ -e "$_d/.git" ]; then IN_GIT=1; break; fi
  _p=${_d%/*}
  [ -n "$_p" ] && [ "$_p" != "$_d" ] || break
  _d=$_p
done

# ─── 1. Session handoff body (built in memory, written once) ─────────
# Same lines, same order, same blank lines as the v10.15 `{ echo … } > file`
# block — the body is also what the KG extractor reads (§1b), so it is built
# BEFORE the single node call below.
BODY="date: $TODAY"$'\n'"time: $NOW"$'\n'"cwd: $PWD"$'\n'$'\n'
WORKFLOW_STATE="none"
if [ -f "$PWD/.flow/state.yaml" ]; then
  WORKFLOW_STATE="active"
  BODY+="workflow_state: active"$'\n'
  _n=0
  while IFS= read -r _l || [ -n "$_l" ]; do   # head -5, builtins
    BODY+="$_l"$'\n'; _n=$((_n + 1)); [ "$_n" -ge 5 ] && break
  done < "$PWD/.flow/state.yaml"
else
  BODY+="workflow_state: none"$'\n'
fi
BODY+=$'\n'
RECENT=""; BRANCH=""; CHANGES=0
if [ "$IN_GIT" = 1 ]; then
  # v10.31 (audit F19): git log / branch / status are three spawns on EVERY turn.
  # Reuse the previous Stop's answers while .git/index and .git/HEAD are not newer
  # than that Stop's stamp (cache/git-stop-<cwd_slug>.stamp: branch, changes, then
  # the indented commit lines). A commit, checkout, add or reset touches one of
  # the two, so the next Stop re-runs git. Known ceiling: an edit to a tracked file
  # that never reaches the index keeps the cached uncommitted_changes count until
  # the index moves — accepted for a per-turn hot path.
  GIT_STAMP="$HOME/.claude/cache/git-stop-${CWD_SLUG}.stamp"
  _gitdir="$_d/.git"
  if [ -f "$_gitdir" ]; then _g=$(<"$_gitdir"); _gitdir="${_g#gitdir: }"; fi   # worktree: .git is a pointer file
  if [ -f "$GIT_STAMP" ] && [ -f "$_gitdir/index" ] && [ ! "$_gitdir/index" -nt "$GIT_STAMP" ] && [ ! "$_gitdir/HEAD" -nt "$GIT_STAMP" ]; then
    { IFS= read -r BRANCH; IFS= read -r CHANGES; while IFS= read -r _l || [ -n "$_l" ]; do RECENT+="$_l"$'\n'; done; } < "$GIT_STAMP"
    CHANGES=${CHANGES:-0}
  else
    RECENT_RAW=$(git log --oneline -3 2>/dev/null)
    if [ -n "$RECENT_RAW" ]; then   # `| sed 's/^/  /'` with builtins
      while IFS= read -r _l; do RECENT+="  $_l"$'\n'; done <<< "$RECENT_RAW"
    fi
    BRANCH=$(git branch --show-current 2>/dev/null)
    STATUS=$(git status --porcelain 2>/dev/null)
    if [ -n "$STATUS" ]; then _nl=${STATUS//[!$'\n']/}; CHANGES=$(( ${#_nl} + 1 )); fi   # `| wc -l`
    printf '%s\n%s\n%s' "$BRANCH" "$CHANGES" "$RECENT" > "$GIT_STAMP" 2>/dev/null || true
  fi
  BODY+="recent_commits:"$'\n'
  BODY+="$RECENT"$'\n'
  BODY+="branch: $BRANCH"$'\n'
  BODY+="uncommitted_changes: $CHANGES"$'\n'
fi

# ─── 0 + 1b. Action-graph bookkeeping + KG extraction — ONE process ──
# `stop` = stats rollup (logs/action-graph-stats.jsonl) + KG `retrieved_in`
# triples for the top-3 read targets (+ `user session_in <cwd>` when this is
# not a git repo) + the ≤400-token hot-file digest reused by §1c. With
# --extract-stdin (v10.16) the same process also runs atlas-extractor on the
# handoff body and replies `<ATLAS_EXTRACT lines>\x1e<digest>` — two spawns
# became one. Without a session id only the extractor is needed. Fail-open.
DIGEST=""; EXTRACTED=""
if [ -n "$SESSION_ID" ]; then
  SESSION_IN_FLAG=""; [ "$IN_GIT" = 1 ] || SESSION_IN_FLAG="--session-in"
  OUT=$(printf '%s' "$BODY" | node "$HOME/.claude/hooks/atlas-action-graph.js" stop "$SESSION_ID" --budget=400 --project="${PWD##*/}" --from="$TODAY" $SESSION_IN_FLAG --extract-stdin 2>>"$HOME/.claude/logs/hook-errors.log") || true
  case "$OUT" in
    *$'\x1e'*) EXTRACTED=${OUT%%$'\x1e'*}; DIGEST=${OUT#*$'\x1e'} ;;
    *) DIGEST=$OUT ;;
  esac
  strip_nl EXTRACTED; strip_nl DIGEST
elif [ -f "$HOME/.claude/hooks/atlas-extractor.js" ]; then
  EXTRACTED=$(printf '%s' "$BODY" | node "$HOME/.claude/hooks/atlas-extractor.js" extract-stdin --summary 2>>"$HOME/.claude/logs/hook-errors.log") || true
fi
[ -n "$EXTRACTED" ] && BODY+="$EXTRACTED"$'\n'
printf '%s' "$BODY" > "$HANDOFF_FILE" 2>/dev/null

# ─── 1c. Session hot cache (L1 — per-CWD continuity for next session) ──
# Tight ≤500-token summary read by session-start.sh. Composes deterministic
# pieces (handoff fields, notes, action-graph hot files). No LLM
# call — that's /reflect's job. Path: cache/session-hot/${cwd_slug}.md.
# Built in memory from the variables above (v10.16) — the v10.15 block re-read
# the handoff file through grep/sed/awk/head and capped it with wc/head/mv.
SESSION_HOT_DIR="$HOME/.claude/cache/session-hot"
[ -d "$SESSION_HOT_DIR" ] || mkdir -p "$SESSION_HOT_DIR" 2>/dev/null || true
SESSION_HOT_FILE="$SESSION_HOT_DIR/${CWD_SLUG}.md"

HOT="---"$'\n'"cwd: $PWD"$'\n'"ended_at: ${TODAY} ${NOW}"$'\n'
[ -n "$SESSION_ID" ] && HOT+="session_id: ${SESSION_ID}"$'\n'
HOT+="---"$'\n'$'\n'"## State at end"$'\n'
# The `grep -E '^(branch|uncommitted_changes|workflow_state):' | sed 's/^/- /'`
# lines in handoff-file order, then the recent_commits block indented twice.
HOT+="- workflow_state: ${WORKFLOW_STATE}"$'\n'
if [ "$IN_GIT" = 1 ]; then
  HOT+="- branch: ${BRANCH}"$'\n'"- uncommitted_changes: ${CHANGES}"$'\n'
fi
if [ -n "$RECENT" ]; then
  HOT+="- recent_commits:"$'\n'
  _r=$RECENT; strip_nl _r
  while IFS= read -r _l; do HOT+="  $_l"$'\n'; done <<< "$_r"
fi
HOT+=$'\n'

# /remember's `handoff` route appends to <slug>.notes.md. It is the one part of
# the hot cache this hook does not rebuild: notes written into the hot file
# itself were truncated at the end of the same turn (fixed 2026-11-13). The
# 14d session-hot prune expires it by mtime. Last 800 chars only.
NOTES_FILE="$SESSION_HOT_DIR/${CWD_SLUG}.notes.md"
if [ -s "$NOTES_FILE" ]; then
  _n=$(<"$NOTES_FILE")
  [ "${#_n}" -gt 800 ] && _n="${_n: -800}"
  HOT+="## Notes"$'\n'"$_n"$'\n'$'\n'
fi

# Action-graph hot files (top items by priority, ≤400 token budget) —
# computed once by the §0 `stop` call.
if [ -n "$DIGEST" ] && [ "$DIGEST" != "Action graph empty." ]; then
  # Files only: the grep / glob rows of the working set say nothing the next session can use
  # (they were most of the 2.5 KB injected at every start in this folder).
  _d=''
  while IFS= read -r _l; do
    [[ $_l == *'· grep "'* || $_l == *'· glob "'* ]] || _d+="$_l"$'\n'
  done <<< "$DIGEST"
  HOT+="## Hot files"$'\n'"$_d"
fi

# Hard cap at ~2500 chars (~500 tokens) — defense against grep/digest growth.
# Byte semantics (what `wc -c` + `head -c` measured): length and slice under
# LC_ALL=C count bytes, so a multibyte digest truncates exactly as before.
hot_cap() {
  local LC_ALL=C
  if [ "${#HOT}" -gt 2500 ]; then
    HOT="${HOT:0:2500}"$'\n'"<!-- truncated -->"$'\n'
  fi
}
hot_cap
printf '%s' "$HOT" > "$SESSION_HOT_FILE" 2>/dev/null

# ─── 1d. Living Memory MEMORY.md regen — REMOVED v8.0.0 ─────────────
# Living Memory was decommissioned; the vault (~/Documents/Wiki/wiki/personal/)
# is the source of truth, with _index.md auto-generated per folder. No regen needed.

# Echo handoff to terminal so user sees it
echo ""
echo "── SESSION HANDOFF ──────────────────────────────"
[ -f "$HANDOFF_FILE" ] && emit_file "$HANDOFF_FILE"
echo "─────────────────────────────────────────────────"

# ─── 3. Graphify auto-refresh (code-only, no LLM) ──────────────────
# Only if a graph already exists in CWD and code files changed since last build.
GRAPH_FILE="$PWD/graphify-out/graph.json"
if [ -f "$GRAPH_FILE" ]; then
  PYTHONUTF8=1 timeout 10 python -c "
import os, sys
from pathlib import Path

try:
    graph = Path('graphify-out/graph.json')
    graph_mtime = graph.stat().st_mtime

    CODE_EXTS = {
        '.py','.ts','.js','.tsx','.jsx','.go','.rs','.java','.cpp','.c',
        '.rb','.swift','.kt','.cs','.scala','.php','.h','.hpp','.cc','.cxx',
    }
    # os.walk with in-place dir pruning — the old rglob('*') still DESCENDED
    # into node_modules/.git and stat'ed every file before the filter ran,
    # so worst case (fresh graph) paid a full-tree walk at every session stop.
    SKIP = {'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', '.next', 'target', 'TRASH', 'graphify-out'}

    stale = False
    for root, dirs, files in os.walk('.'):
        dirs[:] = [d for d in dirs if d not in SKIP and not d.startswith('.')]
        for name in files:
            if os.path.splitext(name)[1].lower() in CODE_EXTS:
                try:
                    if os.path.getmtime(os.path.join(root, name)) > graph_mtime:
                        stale = True
                        break
                except OSError:
                    pass
        if stale:
            break

    if not stale:
        sys.exit(0)

    from graphify.watch import _rebuild_code
    from graphify.detect import detect, save_manifest
    _rebuild_code(Path('.'))
    save_manifest(detect(Path('.'))['files'])
except Exception:
    sys.exit(0)
" 2>/dev/null || true
fi

# ─── 4. Auto-continuation check ─────────────────────────────────────
# Use session_id from stdin (parsed above) instead of filesystem guessing.
# Hooks (post-tool-monitor.js) write to Node's os.tmpdir(); on Windows that
# differs from /tmp. Resolve it the same way session-start.sh does.
if [ -n "$SESSION_ID" ]; then
  # Node's os.tmpdir() is TEMP/TMP on Windows and TMPDIR-or-/tmp on POSIX —
  # read the env directly instead of spawning node to ask (v10.14).
  NODE_TMPDIR="${TEMP:-${TMP:-${TMPDIR:-/tmp}}}"
  TRIGGER="$NODE_TMPDIR/claude-handoff-${SESSION_ID}.trigger"
  if [ -f "$TRIGGER" ]; then
    bash "$HOME/.claude/scripts/auto-continue.sh" "$SESSION_ID" &
  fi
fi

# ─── 5. Plans retention (keep 5 most recent + <!-- keep --> markers) ───
# Archive older plan files to plans/archive/ on every session end. Fail-open.
# Plans whose first line contains `<!-- keep -->` are exempt from archival.
PLANS_DIR="$HOME/.claude/plans"
# Spawn-gated (v10.14): only run the ls/tail pipeline when more than 5 live
# plans exist — a bash glob count is free, and on most turns the answer is no.
PLAN_FILES=("$PLANS_DIR"/*.md)
if [ -d "$PLANS_DIR" ] && [ -e "${PLAN_FILES[0]}" ] && [ "${#PLAN_FILES[@]}" -gt 5 ]; then
  mkdir -p "$PLANS_DIR/archive" 2>/dev/null || true
  # Sort by mtime (newest first), skip top 5, archive the rest — unless kept.
  ls -t "$PLANS_DIR"/*.md 2>/dev/null | tail -n +6 | while read -r oldplan; do
    [ -f "$oldplan" ] || continue
    # Skip plans with <!-- keep --> marker on the first line.
    if head -1 "$oldplan" 2>/dev/null | grep -qF '<!-- keep -->'; then
      continue
    fi
    mv "$oldplan" "$PLANS_DIR/archive/" 2>/dev/null || true
  done
fi
