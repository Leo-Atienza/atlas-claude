#!/bin/bash
# Smoke Test — Validates pipeline-driven system infrastructure
# Run: bash ~/.claude/scripts/smoke-test.sh
# Returns: 0 if all pass, 1 if any critical test fails

set -u
PASS=0; FAIL=0; WARN=0
CLAUDE_DIR="$HOME/.claude"
# v10.31 (audit F32): every hook this suite drives is a rehearsal — the denial logger
# skips rows under this flag so /observe and drift-proposer stop reading fixtures as the user.
export ATLAS_HOOK_FIXTURE=1

pass() { echo "  PASS: $1"; PASS=$((PASS + 1)); }
fail() { echo "  FAIL: $1"; FAIL=$((FAIL + 1)); }
warn() { echo "  WARN: $1"; WARN=$((WARN + 1)); }

echo "=== Claude System Smoke Test ==="
echo ""

# ─── 1. Core Files ──────────────────────────────────────────────────
echo "[1] Core Files"
for f in CLAUDE.md settings.json; do
  [ -f "$CLAUDE_DIR/$f" ] && pass "$f exists" || fail "$f MISSING"
done

CLAUDE_SIZE=$(wc -c < "$CLAUDE_DIR/CLAUDE.md" 2>/dev/null || echo "0")
if [ "$CLAUDE_SIZE" -lt 1024 ]; then
  fail "CLAUDE.md suspiciously small (${CLAUDE_SIZE} bytes)"
else
  pass "CLAUDE.md size OK (${CLAUDE_SIZE} bytes)"
fi

# Verify key sections of pipeline CLAUDE.md
for section in "## Analyze" "## Deliver" "## Safety and reliability" "## Code Quality" "## On-Demand Rules" "## Platform"; do
  grep -q "$section" "$CLAUDE_DIR/CLAUDE.md" 2>/dev/null && pass "CLAUDE.md has '$section'" || fail "CLAUDE.md missing '$section'"
done

SETTINGS_WIN=$(cygpath -w "$CLAUDE_DIR/settings.json" 2>/dev/null || echo "$CLAUDE_DIR/settings.json")
node -e "JSON.parse(require('fs').readFileSync(String.raw\`$SETTINGS_WIN\`,'utf8'))" 2>/dev/null \
  && pass "settings.json valid JSON" || fail "settings.json INVALID JSON"

# ─── 2. Skills Directory/Page System ────────────────────────────────
echo "[2] Skills Directory/Page"
[ -f "$CLAUDE_DIR/skills/ACTIVE-DIRECTORY.md" ]          && pass "ACTIVE-DIRECTORY.md" || fail "ACTIVE-DIRECTORY.md MISSING"
[ -f "$CLAUDE_DIR/skills/ACTIVE-PAGE-1-web-frontend.md" ] && pass "ACTIVE-PAGE-1" || fail "ACTIVE-PAGE-1 MISSING"
[ -f "$CLAUDE_DIR/skills/ACTIVE-PAGE-2-backend-tools.md" ] && pass "ACTIVE-PAGE-2" || fail "ACTIVE-PAGE-2 MISSING"
[ -f "$CLAUDE_DIR/skills/ACTIVE-PAGE-3-native-crossplatform.md" ] && pass "ACTIVE-PAGE-3" || fail "ACTIVE-PAGE-3 MISSING"
[ -f "$CLAUDE_DIR/skills/ARCHIVE-DIRECTORY.md" ]          && pass "ARCHIVE-DIRECTORY.md" || fail "ARCHIVE-DIRECTORY.md MISSING"

# ─── 3. Engineering Knowledge (vault, post-consolidation 2026-05-14) ─────
echo "[3] Engineering Knowledge"
VAULT_ENG="$HOME/Documents/Wiki/wiki/engineering"
[ -f "$VAULT_ENG/_index.md" ]    && pass "engineering/_index.md" || warn "engineering/_index.md MISSING (no notes vault: run install.mjs --vault)"
[ -f "$VAULT_ENG/patterns.md" ]  && pass "engineering/patterns.md" || warn "engineering/patterns.md MISSING"
[ -f "$VAULT_ENG/solutions.md" ] && pass "engineering/solutions.md" || warn "engineering/solutions.md MISSING"
[ -f "$VAULT_ENG/errors.md" ]    && pass "engineering/errors.md" || warn "engineering/errors.md MISSING"

# ─── 4. Project Templates ───────────────────────────────────────────
echo "[4] Templates"
for t in nextjs-saas landing-page expo-app api-service; do
  [ -f "$CLAUDE_DIR/skills/templates/$t.md" ] && pass "template/$t" || fail "template/$t MISSING"
done

# ─── 5. Hook Scripts Exist ──────────────────────────────────────────
echo "[5] Hooks"
for h in context-guard.js \
         post-tool-monitor.js tool-failure-handler.js session-start.sh session-stop.sh \
         pre-tool-router.js post-tool-router.js stop-router.js session-start-router.js \
         statusline.js; do
  [ -f "$CLAUDE_DIR/hooks/$h" ] && pass "$h" || fail "$h MISSING"
done
[ -f "$CLAUDE_DIR/scripts/progressive-learning/precompact-reflect.sh" ] \
  && pass "precompact-reflect.sh" || fail "precompact-reflect.sh MISSING"

# ─── 6. Stale References ────────────────────────────────────────────
echo "[6] Stale References"
! grep -q 'REGISTRY\.md' "$CLAUDE_DIR/CLAUDE.md" 2>/dev/null \
  && pass "No REGISTRY.md refs in CLAUDE.md" || warn "CLAUDE.md still references REGISTRY.md"
! grep -qi 'PLAYBOOK' "$CLAUDE_DIR/CLAUDE.md" 2>/dev/null \
  && pass "No PLAYBOOK refs in CLAUDE.md" || warn "CLAUDE.md still references PLAYBOOKs"
! test -f "$CLAUDE_DIR/skills/REGISTRY.md" \
  && pass "Old REGISTRY.md removed" || warn "Old REGISTRY.md still on disk"
# rules/ is the LIVE path-scoped rule dir since v10.22 (CLAUDE.md names it on purpose), so the two v8-era
# "rules/ should be gone" warnings were asserting a migration that was later reversed (audit 2026-11-06, F16).
# The real hazard is a rule file WITHOUT `paths:` frontmatter — it would load unconditionally into every session.
RULES_UNSCOPED=""
for rf in "$CLAUDE_DIR"/rules/*.md; do
  [ -f "$rf" ] || continue
  head -n 12 "$rf" | grep -q '^paths:' || RULES_UNSCOPED="$RULES_UNSCOPED $(basename "$rf")"
done
[ -z "$RULES_UNSCOPED" ] \
  && pass "Every rules/*.md carries a paths: frontmatter (path-scoped, never unconditional)" \
  || fail "rules/ file(s) without paths: frontmatter load into EVERY session:$RULES_UNSCOPED"

# ─── 7. Security ────────────────────────────────────────────────────
echo "[7] Security"
CURRENT_MODE=$(node -e "const s=JSON.parse(require('fs').readFileSync(String.raw\`$SETTINGS_WIN\`,'utf8'));console.log((s.permissions||{}).defaultMode||'')" 2>/dev/null)
# v8.15 double-check: "allowedTools" was an INVALID enum fixed to "default" in v8.2.0
# (see SYSTEM_CHANGELOG) — this check used to celebrate the bug it should prevent.
# WP0.4 (2026-12-14): the key is permissions.defaultMode (it read the top level, always undefined). Still expects
# default (manual is its alias). Unset is named, not passed: new terminal sessions then start in Claude Code's
# built-in default, which is auto on current versions (code.claude.com/docs/en/permission-modes). The user decides.
case "$CURRENT_MODE" in
  default|manual) pass "permissions.defaultMode=$CURRENT_MODE" ;;
  "") warn "permissions.defaultMode unset: new terminal sessions start in the built-in default (auto on current versions), expected: default" ;;
  *) warn "permissions.defaultMode=$CURRENT_MODE (expected: default)" ;;
esac
! grep -q "BYPASS_SAFETY_HOOKS" "$CLAUDE_DIR/settings.json" 2>/dev/null \
  && pass "No BYPASS_SAFETY_HOOKS" || fail "BYPASS_SAFETY_HOOKS found"

# ─── 8. Symlink Health ──────────────────────────────────────────────
echo "[8] Symlink Health"
symlink_ok=0; symlink_broken=0
for link in "$CLAUDE_DIR/skills"/*/; do
  [ -L "${link%/}" ] || continue
  if [ -e "${link%/}" ]; then
    symlink_ok=$((symlink_ok + 1))
  else
    target=$(readlink "${link%/}" 2>/dev/null || echo "unknown")
    warn "Broken symlink: $(basename "${link%/}") -> $target"
    symlink_broken=$((symlink_broken + 1))
  fi
done
[ "$symlink_broken" -eq 0 ] && pass "All $symlink_ok symlinks resolve" || true

# ─── 9. Context Thresholds Config ──────────────────────────────────
echo "[9] Context Thresholds"
THRESHOLDS_FILE="$CLAUDE_DIR/hooks/context-thresholds.json"
if [ -f "$THRESHOLDS_FILE" ]; then
  node -e "
    const t = JSON.parse(require('fs').readFileSync(String.raw\`$(cygpath -w "$THRESHOLDS_FILE" 2>/dev/null || echo "$THRESHOLDS_FILE")\`,'utf8'));
    const th = t.thresholds;
    let ok = true;
    for (const [name, cfg] of Object.entries(th)) {
      if (typeof cfg.remaining_pct !== 'number' || cfg.remaining_pct < 0 || cfg.remaining_pct > 100) {
        console.log('INVALID: ' + name + '.remaining_pct = ' + cfg.remaining_pct);
        ok = false;
      }
    }
    // Verify ordering: warning > auto_continuation > guard_block > critical
    if (th.warning.remaining_pct <= th.auto_continuation.remaining_pct) {
      console.log('INVALID: warning must be > auto_continuation');
      ok = false;
    }
    if (th.auto_continuation.remaining_pct <= th.guard_block.remaining_pct) {
      console.log('INVALID: auto_continuation must be > guard_block');
      ok = false;
    }
    if (th.guard_block.remaining_pct <= th.critical.remaining_pct) {
      console.log('INVALID: guard_block must be > critical');
      ok = false;
    }
    process.exit(ok ? 0 : 1);
  " 2>/dev/null && pass "Thresholds valid and ordered" || fail "Thresholds invalid or misordered"
else
  fail "context-thresholds.json MISSING"
fi

# ─── 10. Hook Executability ────────────────────────────────────────
echo "[10] Hook Executability"
for h in "$CLAUDE_DIR/hooks"/*.js; do
  [ -f "$h" ] || continue
  [ -r "$h" ] && pass "$(basename "$h") readable" || fail "$(basename "$h") NOT readable"
done
for h in "$CLAUDE_DIR/hooks"/*.sh; do
  [ -f "$h" ] || continue
  [ -x "$h" ] && pass "$(basename "$h") executable" || warn "$(basename "$h") not executable"
done

# ─── 11. Hook Functional Tests ─────────────────────────────────────
echo "[11] Hook Functional Tests"

# Test context-guard.js: should allow Read tool (always-allowed)
GUARD_RESULT=$(echo '{"session_id":"test-smoke","tool_name":"Read","tool_input":{}}' \
  | node "$CLAUDE_DIR/hooks/context-guard.js" 2>/dev/null; echo "EXIT:$?")
echo "$GUARD_RESULT" | grep -q "EXIT:0" \
  && pass "context-guard allows Read tool" || fail "context-guard blocks Read tool"

# Test context-guard.js: should block writes to .env files
GUARD_BLOCK=$(echo '{"session_id":"test-smoke","tool_name":"Write","tool_input":{"file_path":"/tmp/test/.env","content":"test"}}' \
  | node "$CLAUDE_DIR/hooks/context-guard.js" 2>/dev/null)
echo "$GUARD_BLOCK" | grep -qi "block\|sensitive" \
  && pass "context-guard blocks .env writes" || fail "context-guard does NOT block .env writes"

# Test context-guard.js: should block content with AWS keys
GUARD_SECRET=$(echo '{"session_id":"test-smoke","tool_name":"Edit","tool_input":{"file_path":"/tmp/test.js","new_string":"const key = AKIA1234567890123456"}}' \
  | node "$CLAUDE_DIR/hooks/context-guard.js" 2>/dev/null)
echo "$GUARD_SECRET" | grep -qi "block\|secret" \
  && pass "context-guard blocks AWS key content" || fail "context-guard does NOT block AWS keys"

# Test context-guard.js 0d: status-cache advisory fires on `claude auth status` (KNOWLEDGE-244)
GUARD_0D=$(echo '{"session_id":"test-smoke","tool_name":"Bash","tool_input":{"command":"claude auth status"}}' \
  | node "$CLAUDE_DIR/hooks/context-guard.js" 2>/dev/null)
echo "$GUARD_0D" | grep -q "STATUS-CACHE GUARD" \
  && pass "context-guard 0d fires on claude auth status" || fail "context-guard 0d does NOT fire on claude auth status"

# Test context-guard.js 0d: SILENT on `claude mcp get` (the live probe must stay unwarned)
GUARD_0D_NEG=$(echo '{"session_id":"test-smoke","tool_name":"Bash","tool_input":{"command":"claude mcp get claude-design"}}' \
  | node "$CLAUDE_DIR/hooks/context-guard.js" 2>/dev/null)
echo "$GUARD_0D_NEG" | grep -q "STATUS-CACHE GUARD" \
  && fail "context-guard 0d misfires on claude mcp get" || pass "context-guard 0d silent on claude mcp get"

# Test post-tool-monitor.js: should exit cleanly on valid input
echo '{"session_id":"test-smoke","tool_name":"Read","tool_input":{},"tool_response":"ok"}' \
  | node "$CLAUDE_DIR/hooks/post-tool-monitor.js" >/dev/null 2>&1
[ $? -eq 0 ] && pass "post-tool-monitor runs cleanly" || fail "post-tool-monitor crashes"

# Test tool-failure-handler.js: should exit cleanly
echo '{"session_id":"test-smoke","tool_name":"Bash","tool_input":{"command":"ls"},"tool_response":{"error":"test"}}' \
  | node "$CLAUDE_DIR/hooks/tool-failure-handler.js" >/dev/null 2>&1
[ $? -eq 0 ] && pass "tool-failure-handler runs cleanly" || fail "tool-failure-handler crashes"

# Test tool-failure-handler.js: auth branch fires on 401 revoked-token (KNOWLEDGE-243/244)
TFH_AUTH=$(echo '{"session_id":"test-smoke-tfh","tool_name":"Bash","tool_input":{"command":"claude mcp login x"},"error":"API Error: 401 OAuth access token has been revoked"}' \
  | node "$CLAUDE_DIR/hooks/tool-failure-handler.js" 2>/dev/null)
echo "$TFH_AUTH" | grep -q "AUTH FAILURE" \
  && pass "tool-failure-handler auth branch fires on 401" || fail "tool-failure-handler auth branch does NOT fire on 401"

# Test tool-failure-handler.js: fetch-tool 403 still routes to the CASCADE, not the auth branch
TFH_FETCH=$(echo '{"session_id":"test-smoke-tfh2","tool_name":"WebFetch","tool_input":{},"error":"403 Forbidden - challenge page"}' \
  | node "$CLAUDE_DIR/hooks/tool-failure-handler.js" 2>/dev/null)
echo "$TFH_FETCH" | grep -q "FETCH FAILED" \
  && pass "tool-failure-handler fetch 403 routes to cascade" || fail "tool-failure-handler fetch 403 misrouted to auth branch"
rm -f /tmp/claude-fail-streak-test-smoke-tfh.json /tmp/claude-fail-streak-test-smoke-tfh2.json 2>/dev/null

# Test lib.js: should be require-able without errors
HOOKS_WIN=$(cygpath -w "$CLAUDE_DIR/hooks" 2>/dev/null || echo "$CLAUDE_DIR/hooks")
node -e "require(String.raw\`$HOOKS_WIN\` + '/lib')" 2>/dev/null \
  && pass "lib.js loads without errors" || fail "lib.js fails to load"

# Test atlas-kg.js: should be require-able and support stats
node -e "const kg = require(String.raw\`$HOOKS_WIN\` + '/atlas-kg'); const s = kg.stats(); console.log(s.entities >= 0 ? 'OK' : 'FAIL')" 2>/dev/null | grep -q "OK" \
  && pass "atlas-kg.js loads and queries" || fail "atlas-kg.js broken"

# Test statusline.js: should exit cleanly
echo '{}' | timeout 3 node "$CLAUDE_DIR/hooks/statusline.js" >/dev/null 2>&1; EXIT=$?
[ "$EXIT" -eq 0 ] || [ "$EXIT" -eq 143 ] \
  && pass "statusline.js runs without crash" || warn "statusline.js exit code $EXIT"

# ─── 11b. Hook Emission Contracts (v8.15 — KNOWLEDGE-162 guard) ─────
# The §11 greps above match loose words that pass on broken AND fixed shapes —
# exactly why the pre-v8.14 silent-drop bug survived every weekly run. This
# asserts the exact hookSpecificOutput envelopes + statically lints hooks/*.js
# and inline settings.json commands for the dropped shapes.
echo "[11b] Hook Emission Contracts"
if [ -f "$CLAUDE_DIR/scripts/hook-fixtures.js" ]; then
  FIXTURE_OUT=$(node "$CLAUDE_DIR/scripts/hook-fixtures.js" --summary 2>/dev/null)
  if [ $? -eq 0 ]; then
    pass "hook-fixtures: $FIXTURE_OUT"
  else
    fail "hook-fixtures: ${FIXTURE_OUT:-failed to run} (run: node scripts/hook-fixtures.js)"
  fi
else
  fail "scripts/hook-fixtures.js MISSING"
fi

# ─── 11c. Knowledge Writer (v10.15.4) ────────────────────────────────
# knowledge-append.js is the one writer for vault KNOWLEDGE-NNN entries: it must
# allocate the global next id, emit the metadata line every time, and refuse a
# duplicate title. Hermetic — a scratch vault via KNOWLEDGE_VAULT_DIR, never the real one.
echo "[11c] Knowledge Writer"
if [ -f "$CLAUDE_DIR/scripts/knowledge-append.js" ]; then
  KA_TMP=$(mktemp -d)
  KA_VAULT=$(cygpath -w "$KA_TMP" 2>/dev/null || echo "$KA_TMP")
  printf '## KNOWLEDGE-41: seed\n**Date**: 2026-01-01 | **Type**: pattern | **Tags**: #seed\n\nseed\n\n**Related**: None\n\n---\n' > "$KA_TMP/patterns.md"
  : > "$KA_TMP/_index.md"
  KA_OUT=$(printf 'smoke body\n' | KNOWLEDGE_VAULT_DIR="$KA_VAULT" node "$CLAUDE_DIR/scripts/knowledge-append.js" --type error --title "smoke probe" --tags "#smoke" 2>&1)
  if echo "$KA_OUT" | grep -q '^KNOWLEDGE-42 -> errors.md' && grep -q '^\*\*Date\*\*: [0-9-]* | \*\*Type\*\*: error | \*\*Tags\*\*: #smoke$' "$KA_TMP/errors.md"; then
    pass "knowledge-append: allocates the global next id and emits the metadata line ($KA_OUT)"
  else
    fail "knowledge-append: ${KA_OUT:-did not run} (run: node scripts/knowledge-append.js --dry-run …)"
  fi
  printf 'again\n' | KNOWLEDGE_VAULT_DIR="$KA_VAULT" node "$CLAUDE_DIR/scripts/knowledge-append.js" --type error --title "SMOKE  probe" --tags "#smoke" >/dev/null 2>&1
  [ $? -eq 2 ] && pass "knowledge-append: refuses a duplicate title (exit 2)" || fail "knowledge-append: did not refuse a duplicate title"
  printf '%s' "$$" > "$KA_TMP/.knowledge-append.lock"
  printf 'locked\n' | KNOWLEDGE_VAULT_DIR="$KA_VAULT" node "$CLAUDE_DIR/scripts/knowledge-append.js" --type error --title "lock probe" --tags "#smoke" >/dev/null 2>&1
  [ $? -eq 1 ] && pass "knowledge-append: a live lock held by another writer → exit 1 after the 3 s wait (v10.15.5)" || fail "knowledge-append: did not honour a live lock"
  touch -d '2 minutes ago' "$KA_TMP/.knowledge-append.lock"
  printf 'stale\n' | KNOWLEDGE_VAULT_DIR="$KA_VAULT" node "$CLAUDE_DIR/scripts/knowledge-append.js" --type error --title "lock probe" --tags "#smoke" >/dev/null 2>&1
  [ $? -eq 0 ] && [ ! -f "$KA_TMP/.knowledge-append.lock" ] && pass "knowledge-append: a stale (>30 s) lock is taken over and released" || fail "knowledge-append: stale lock not taken over"
  rm -rf "$KA_TMP"
else
  fail "scripts/knowledge-append.js MISSING"
fi

# ─── 12. Atlas KG Integrity ──────────────────────────────────────────
echo "[12] Atlas KG Integrity"
KG_DIR="$CLAUDE_DIR/atlas-kg"
for f in entities.json triples.json; do
  KG_PATH="$KG_DIR/$f"
  if [ -f "$KG_PATH" ]; then
    KG_WIN=$(cygpath -w "$KG_PATH" 2>/dev/null || echo "$KG_PATH")
    node -e "JSON.parse(require('fs').readFileSync(String.raw\`$KG_WIN\`,'utf8'))" 2>/dev/null \
      && pass "$f valid JSON" || fail "$f INVALID JSON"
  else
    warn "$f not found (KG may be empty)"
  fi
done

# Check for orphaned triple references
if [ -f "$KG_DIR/entities.json" ] && [ -f "$KG_DIR/triples.json" ]; then
  ENT_WIN=$(cygpath -w "$KG_DIR/entities.json" 2>/dev/null || echo "$KG_DIR/entities.json")
  TRP_WIN=$(cygpath -w "$KG_DIR/triples.json" 2>/dev/null || echo "$KG_DIR/triples.json")
  node -e "
    const fs = require('fs');
    const e = JSON.parse(fs.readFileSync(String.raw\`$ENT_WIN\`,'utf8'));
    const t = JSON.parse(fs.readFileSync(String.raw\`$TRP_WIN\`,'utf8'));
    let orphans = 0;
    for (const tr of Object.values(t)) {
      if (!e[tr.subject]) orphans++;
      if (!e[tr.object]) orphans++;
    }
    if (orphans > 0) { console.log(orphans + ' orphaned refs'); process.exit(1); }
  " 2>/dev/null && pass "No orphaned triple references" || warn "Orphaned triple refs found"

  # Check for unknown-type entities
  node -e "
    const e = JSON.parse(require('fs').readFileSync(String.raw\`$ENT_WIN\`,'utf8'));
    const unknowns = Object.values(e).filter(x => x.type === 'unknown');
    if (unknowns.length > 0) { console.log(unknowns.length + ' unknown-type entities'); process.exit(1); }
  " 2>/dev/null && pass "All entities have types" || warn "Unknown-type entities found"
fi

# ─── 13. Vault (consolidated brain, v8.0.0) ─────────────────────────
echo "[13] Vault"
VAULT_DIR="$HOME/Documents/Wiki/wiki"
if [ -f "$VAULT_DIR/personal/system-overview.md" ] && [ -f "$VAULT_DIR/personal/profile.md" ]; then
  pass "Vault anchor docs present (system-overview.md + profile.md)"
  # Sanity: 5 engineering files exist
  ENG_COUNT=$(ls "$VAULT_DIR/engineering/"{patterns,solutions,errors,preferences,failures}.md 2>/dev/null | wc -l)
  [ "$ENG_COUNT" = "5" ] && pass "All 5 engineering files present" || warn "engineering/ incomplete ($ENG_COUNT/5)"
  # Vault git must be local-only
  if [ -d "$HOME/Documents/Wiki/.git" ]; then
    REMOTE=$(cd "$HOME/Documents/Wiki" && git remote -v 2>/dev/null)
    [ -z "$REMOTE" ] && pass "Vault git is local-only (no remote)" || warn "Vault has a remote — must be local-only"
  fi
else
  warn "Vault anchor docs missing"
fi

# ─── 14. G-ERR-014 Regression Guard ─────────────────────────────────
# Detects the `node -e` path-literal antipattern that causes `C:\c\Users\...`
# ENOENT failures on Windows Git Bash. See wiki/engineering/errors.md.
# Scans for same-line `node -e` + quoted `/c/` or `C:/` literal,
# excluding known-safe idioms (cygpath, String.raw, process.argv).
# Excludes this file itself (contains the detection regex in source) and
# *.test.js, whose command strings are fixtures fed to a pure function, never run.
echo "[14] G-ERR-014 Regression Guard"
NODE_E_BAD=$(grep -rEn --exclude="smoke-test.sh" --exclude="*.test.js" \
  "node -e.*['\"](/c/|C:/)" \
  "$CLAUDE_DIR/hooks" "$CLAUDE_DIR/scripts" 2>/dev/null \
  | grep -vE "cygpath|String\.raw|process\.argv" \
  || true)
if [ -n "$NODE_E_BAD" ]; then
  fail "G-ERR-014 regression: literal /c/ or C:/ inside node -e string"
  printf '%s\n' "$NODE_E_BAD" | sed 's|^|    |'
  echo "    Fix: argv-pass, cygpath+String.raw, or os.homedir(). See wiki/engineering/errors.md#g-err-014"
else
  pass "No G-ERR-014 bad patterns (hooks/ + scripts/)"
fi

# ─── 15. v7.0 Cleanup Engine ────────────────────────────────────────
echo "[15] v7.0 Cleanup Engine"
if [ -f "$CLAUDE_DIR/hooks/cleanup-runner.js" ] && [ -f "$CLAUDE_DIR/hooks/cleanup-config.json" ]; then
  pass "cleanup-runner.js + cleanup-config.json present"
  CFG_WIN=$(cygpath -w "$CLAUDE_DIR/hooks/cleanup-config.json" 2>/dev/null || echo "$CLAUDE_DIR/hooks/cleanup-config.json")
  RULE_COUNT=$(node -e "console.log(JSON.parse(require('fs').readFileSync(String.raw\`$CFG_WIN\`,'utf8')).rules.length)" 2>/dev/null || echo "0")
  if [ "$RULE_COUNT" -ge 13 ]; then
    pass "cleanup-config.json has $RULE_COUNT rules (expected >= 13)"
  else
    fail "cleanup-config.json has $RULE_COUNT rules (expected >= 13)"
  fi
  # Dry-run exits 0
  if node "$CLAUDE_DIR/hooks/cleanup-runner.js" --dry-run >/dev/null 2>&1; then
    pass "cleanup-runner.js --dry-run exits 0"
  else
    fail "cleanup-runner.js --dry-run failed"
  fi
else
  fail "cleanup-runner.js or cleanup-config.json MISSING"
fi

# ─── 16. v7.0 Skill Usage Log ───────────────────────────────────────
echo "[16] v7.0 Skill Usage Log"
if [ -f "$CLAUDE_DIR/hooks/skill-usage-log.js" ]; then
  pass "skill-usage-log.js present"
else
  fail "skill-usage-log.js MISSING"
fi
# Hook must be wired in settings.json as a PreToolUse Skill matcher
if grep -qE "skill-usage-log.js|pre-tool-router.js" "$CLAUDE_DIR/settings.json" 2>/dev/null; then   # v10.31: absorbed by pre-tool-router
  pass "settings.json wires skill-usage-log.js (directly or via pre-tool-router)"
else
  fail "settings.json does NOT reference skill-usage-log.js"
fi
# Log file either exists or will be created — just verify directory writable
if [ -d "$CLAUDE_DIR/logs" ]; then
  pass "logs/ directory exists for skill-usage.jsonl"
else
  fail "logs/ directory MISSING"
fi

# ─── 17. v7.0 Observability Dashboard ───────────────────────────────
echo "[17] v7.0 Observability Dashboard"
if [ -f "$CLAUDE_DIR/scripts/observability.js" ]; then
  pass "observability.js present"
  # Run it and count rendered sections (## headers)
  SECTION_COUNT=$(node "$CLAUDE_DIR/scripts/observability.js" 2>/dev/null | grep -c '^## ' || echo "0")
  if [ "$SECTION_COUNT" -ge 6 ]; then
    pass "observability.js renders $SECTION_COUNT sections (expected >= 6)"
  else
    fail "observability.js renders $SECTION_COUNT sections (expected >= 6)"
  fi
else
  fail "observability.js MISSING"
fi
if [ -f "$CLAUDE_DIR/commands/observe.md" ]; then
  pass "/observe command present"
else
  fail "/observe command MISSING"
fi

# ─── 18. v7.0 Drift Proposer ────────────────────────────────────────
echo "[18] v7.0 Drift Proposer"
if [ -f "$CLAUDE_DIR/hooks/drift-proposer.js" ] && [ -f "$CLAUDE_DIR/hooks/drift-thresholds.json" ]; then
  pass "drift-proposer.js + drift-thresholds.json present"
  # Thresholds JSON parse
  THR_WIN=$(cygpath -w "$CLAUDE_DIR/hooks/drift-thresholds.json" 2>/dev/null || echo "$CLAUDE_DIR/hooks/drift-thresholds.json")
  node -e "JSON.parse(require('fs').readFileSync(String.raw\`$THR_WIN\`,'utf8'))" 2>/dev/null \
    && pass "drift-thresholds.json valid JSON" || fail "drift-thresholds.json INVALID JSON"
  # Proposer exits 0 in clean system
  if node "$CLAUDE_DIR/hooks/drift-proposer.js" >/dev/null 2>&1; then
    pass "drift-proposer.js exits 0"
  else
    fail "drift-proposer.js returns non-zero"
  fi
else
  fail "drift-proposer.js or drift-thresholds.json MISSING"
fi
if grep -q "last-drift-proposal.json" "$CLAUDE_DIR/commands/review-proposals.md" 2>/dev/null; then
  pass "/review-proposals command present and handles the drift proposal"
else
  fail "/review-proposals MISSING or no longer handles the drift proposal"
fi

# ─── Shared-lib parity (v8.5) ───────────────────────────────────────
# session-stop.sh keeps a deliberate BASH copy of cwdSlug (hot Stop path, no
# node spawn). The JS canonical lives in hooks/lib/slug.js — assert they agree
# on a representative path so neither drifts silently.
if [ -f "$CLAUDE_DIR/hooks/lib/slug.js" ]; then
  SLUG_WIN=$(cygpath -w "$CLAUDE_DIR/hooks/lib/slug.js" 2>/dev/null || echo "$CLAUDE_DIR/hooks/lib/slug.js")
  SLUG_SAMPLE='/c/Users/test user/.claude:weird\\path'
  # v10.16: the bash copy is a pure-builtin function now (was an inline sed).
  # Source the REAL function from session-stop.sh so the test covers what runs,
  # and assert session-start.sh carries the identical text.
  eval "$(sed -n '/^cwd_slug()/,/^}/p' "$CLAUDE_DIR/hooks/session-stop.sh")"
  BASH_SLUG=$(cwd_slug "$SLUG_SAMPLE")
  JS_SLUG=$(node -e "console.log(require(String.raw\`$SLUG_WIN\`).cwdSlug(process.argv[1]))" "$SLUG_SAMPLE" 2>/dev/null)
  if [ -n "$JS_SLUG" ] && [ "$BASH_SLUG" = "$JS_SLUG" ]; then
    pass "cwdSlug bash/JS parity ($JS_SLUG)"
  else
    fail "cwdSlug bash/JS MISMATCH (bash='$BASH_SLUG' js='$JS_SLUG')"
  fi
  if cmp -s <(sed -n '/^cwd_slug()/,/^}/p' "$CLAUDE_DIR/hooks/session-stop.sh") <(sed -n '/^cwd_slug()/,/^}/p' "$CLAUDE_DIR/hooks/session-start.sh"); then
    pass "cwd_slug function text identical in session-stop.sh and session-start.sh"
  else
    fail "cwd_slug DRIFT between session-stop.sh and session-start.sh"
  fi
else
  fail "hooks/lib/slug.js MISSING"
fi

# ─── local-llm-gate (added 2026-08-30, v10.12.0) ─────────────────────
# The delegation gate was prose-only until this hook existed: delegations.jsonl
# held 9 entries EVER, 8 of them one smoke test. These canaries are permanent —
# a gate that stops firing is invisible, exactly how the prose version died.
GATE="$CLAUDE_DIR/hooks/local-llm-gate.js"
if [ -f "$GATE" ]; then
  gate_fires() { echo "{\"hook_event_name\":\"UserPromptSubmit\",\"prompt\":\"$1\"}" | node "$GATE" 2>/dev/null | grep -q "LOCAL LLM GATE"; }

  if gate_fires "summarize this file"; then pass "local-llm-gate fires on summarize"; else fail "local-llm-gate SILENT on summarize"; fi
  if gate_fires "convert this diff to bullets"; then pass "local-llm-gate fires on convert (plural)"; else fail "local-llm-gate SILENT on 'bullets' (plural regex regression)"; fi
  if gate_fires "extract all the skill names"; then pass "local-llm-gate fires on extract"; else fail "local-llm-gate SILENT on extract"; fi

  # PROJECT-shaped prompts. The first cut of this regex was overfitted to
  # ATLAS-audit vocabulary and scored 5/14 on real project work — these three
  # are the canaries against that happening again. Local LLMs are for whatever
  # project the user is in, not just for sessions inside ~/.claude.
  if gate_fires "explain this stack trace"; then pass "local-llm-gate fires on stack trace (project)"; else fail "local-llm-gate SILENT on stack trace (project overfit regression)"; fi
  if gate_fires "what's in this package.json"; then pass "local-llm-gate fires on package.json (project)"; else fail "local-llm-gate SILENT on package.json (project overfit regression)"; fi
  if gate_fires "turn this API response into a table"; then pass "local-llm-gate fires on convert (project)"; else fail "local-llm-gate SILENT on API-response convert (project overfit regression)"; fi

  # Debugging/architecture must stay silent even when they name an artifact.
  if gate_fires "debug why the tests hang in CI"; then fail "local-llm-gate MISFIRED on debugging"; else pass "local-llm-gate silent on debugging"; fi

  # META guard: prompts about THIS session are not delegatable (a local model has
  # none of the context). Both of these actually misfired on the user before the guard
  # existed — they are the regression canaries for it.
  if gate_fires "give me a short summary of what you did"; then fail "local-llm-gate MISFIRED on session recap"; else pass "local-llm-gate silent on session recap"; fi
  if gate_fires "what's new?"; then fail "local-llm-gate MISFIRED on what's new"; else pass "local-llm-gate silent on what's new"; fi
  # ...but the META guard must not swallow real work that merely says "summarize".
  if gate_fires "summarize this file"; then pass "local-llm-gate still fires on real summarize"; else fail "META guard OVER-CAUGHT real summarize work"; fi

  # Must stay silent: NEVER-delegate work. A gate that fires on everything gets skimmed.
  if gate_fires "refactor the auth module"; then fail "local-llm-gate MISFIRED on refactor"; else pass "local-llm-gate silent on refactor"; fi
  if gate_fires "review this PR for security issues"; then fail "local-llm-gate MISFIRED on security review"; else pass "local-llm-gate silent on security review"; fi

  # Registration: an id absent from ALL_HOOKS in lib.js is silently disabled.
  # cygpath: node cannot require an MSYS /c/... path on Windows (same fix the
  # cwdSlug parity test above uses).
  LIB_WIN=$(cygpath -w "$CLAUDE_DIR/hooks/lib.js" 2>/dev/null || echo "$CLAUDE_DIR/hooks/lib.js")
  if node -e "process.exit(require(String.raw\`$LIB_WIN\`).isHookEnabled('local-llm-gate')?0:1)" 2>/dev/null; then
    pass "local-llm-gate registered in ALL_HOOKS"
  else
    fail "local-llm-gate NOT in ALL_HOOKS (hook is silently disabled)"
  fi
  # v10.14: prompt-level modules run inside prompt-router.js — reachability is
  # router-in-settings AND module-listed-in-router (an id missing from either is
  # silently disabled, the exact trap the ALL_HOOKS check above guards).
  if grep -q "prompt-router.js" "$CLAUDE_DIR/settings.json" 2>/dev/null && grep -q "'./local-llm-gate'" "$CLAUDE_DIR/hooks/prompt-router.js" 2>/dev/null; then
    pass "local-llm-gate wired via prompt-router.js (settings.json)"
  else
    fail "local-llm-gate NOT reachable: prompt-router.js must be in settings.json and list ./local-llm-gate"
  fi
else
  fail "hooks/local-llm-gate.js MISSING"
fi

# ─── local-LLM pipeline (v10.16) ─────────────────────────────────────
# One num_ctx everywhere, a warm-up, crun digests, background pre-digests, the
# routing table. These canaries assert the plumbing exists and agrees with
# itself — the Ollama-dependent behaviour is covered by
# local-llm/evals/delegation-acceptance.mjs (run it idle, by hand).
LLM_CFG="$CLAUDE_DIR/config/local-llm.default.json"
if node -e "const c=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.exit(Number.isInteger(c.num_ctx)&&c.num_ctx>=4096&&Array.isArray(c.warm)&&c.digest&&Array.isArray(c.digest.commands)?0:1)" "$LLM_CFG" 2>/dev/null; then
  pass "config/local-llm.default.json parses (num_ctx, warm, digest.commands)"
else
  fail "config/local-llm.default.json missing or malformed"
fi
LIBCFG_WIN=$(cygpath -w "$CLAUDE_DIR/hooks/lib/local-llm-config.js" 2>/dev/null || echo "$CLAUDE_DIR/hooks/lib/local-llm-config.js")
if node -e "const m=require(String.raw\`$LIBCFG_WIN\`);const c=m.loadLocalLlmConfig();process.exit(c.num_ctx>0&&m.matchDigestCommand('cd x && npm test 2>&1',c)==='npm test'&&m.matchDigestCommand('ls -la',c)===null?0:1)" 2>/dev/null; then
  pass "lib/local-llm-config loads + matchDigestCommand (npm test hit, ls miss)"
else
  fail "lib/local-llm-config broken (load or matchDigestCommand)"
fi
OLLIB_WIN=$(cygpath -w "$CLAUDE_DIR/hooks/lib/ollama.js" 2>/dev/null || echo "$CLAUDE_DIR/hooks/lib/ollama.js")
if node -e "const o=require(String.raw\`$OLLIB_WIN\`);const c=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.exit(o.DEFAULT_NUM_CTX===c.num_ctx&&typeof o.ollamaChat==='function'&&typeof o.warmModel==='function'?0:1)" "$LLM_CFG" 2>/dev/null; then
  pass "lib/ollama DEFAULT_NUM_CTX agrees with the config (one value everywhere)"
else
  fail "lib/ollama num_ctx DRIFTS from config/local-llm.default.json"
fi
if grep -q '"num_ctx": OLLAMA_NUM_CTX' "$CLAUDE_DIR/hooks/session-transcript-log.py" && grep -q 'keep_alive: KEEP_ALIVE' "$CLAUDE_DIR/mcp-servers/local-agent/index.js" && grep -q 'num_ctx: LLM_CFG.num_ctx' "$CLAUDE_DIR/scripts/morning-brief.js"; then
  pass "every Ollama caller passes num_ctx + keep_alive (engine, python hook, morning-brief)"
else
  fail "an Ollama caller stopped passing num_ctx/keep_alive (a differing num_ctx reloads the model)"
fi
for f in scripts/crun.js scripts/digest-worker.js scripts/draft-commit.js scripts/local-llm-warm.js hooks/intent-classifier.js hooks/lib/digests.js; do
  if [ -f "$CLAUDE_DIR/$f" ] && node --check "$CLAUDE_DIR/$f" 2>/dev/null; then pass "$f present + parses"; else fail "$f missing or syntax error"; fi
done
if [ -f "$CLAUDE_DIR/bin/crun" ] && [ -f "$CLAUDE_DIR/bin/crun.cmd" ] && node "$CLAUDE_DIR/scripts/crun.js" --help 2>/dev/null | grep -q "usage: crun"; then
  pass "crun shims present, crun --help answers"
else
  fail "crun shim/help broken"
fi
for t in digest-command draft-commit; do
  if [ -f "$CLAUDE_DIR/local-llm/templates/$t.md" ] && node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'))" "$CLAUDE_DIR/local-llm/templates/$t.schema.json" 2>/dev/null && [ -f "$CLAUDE_DIR/local-llm/evals/golden/$t.json" ]; then
    pass "template $t + schema + golden present"
  else
    fail "template/schema/golden missing for $t"
  fi
done
if [ -f "$CLAUDE_DIR/local-llm/routing.json" ]; then
  node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.exit(r.tasks&&Object.keys(r.tasks).length>0?0:1)" "$CLAUDE_DIR/local-llm/routing.json" 2>/dev/null && pass "local-llm/routing.json parses with tasks" || fail "local-llm/routing.json malformed"
else
  warn "local-llm/routing.json absent (nightly-local-llm-evals writes it; run run-evals.mjs --routing)"
fi
if [ ! -f "$CLAUDE_DIR/hooks/pre-read-local-llm.js" ] && ! grep -E '^const ALL_HOOKS = ' "$CLAUDE_DIR/hooks/lib.js" | grep -q "local-llm-pre-reader"; then
  pass "pre-read-local-llm.js archived, id gone from ALL_HOOKS"
else
  fail "pre-read-local-llm.js still live or its id still in ALL_HOOKS"
fi
if node -e "process.exit(require(String.raw\`$LIB_WIN\`).HOOK_PROFILES.standard.has('intent-classifier')?0:1)" 2>/dev/null && grep -q '"ATLAS_DISABLED_HOOKS": "[^"]*intent-classifier' "$CLAUDE_DIR/settings.json"; then
  pass "intent-classifier registered in ALL_HOOKS and disabled by default in settings.json (measured decision, v10.16)"
else
  fail "intent-classifier registration/default drifted (expected: in ALL_HOOKS, listed in ATLAS_DISABLED_HOOKS)"
fi
# v10.31 (audit F21): the PreToolUse injection is gone on purpose — the digest is consumed by crun / the
# local-LLM pipeline (lib/digests.js lookupDigest), never injected ahead of a Read that returns the whole file.
if grep -q '"name": "digests-prune"' "$CLAUDE_DIR/hooks/cleanup-config.json" && grep -q "digests.enqueueRead" "$CLAUDE_DIR/hooks/post-tool-monitor.js" && grep -q "function lookupDigest" "$CLAUDE_DIR/hooks/lib/digests.js" && ! grep -q "lookupDigest" "$CLAUDE_DIR/hooks/path-validator.js"; then
  pass "pre-digest pipeline wired (post-tool-monitor enqueue, lib/digests lookup, cleanup rule; no PreToolUse injection — F21)"
else
  fail "pre-digest pipeline wiring incomplete (or the F21 PreToolUse injection is back)"
fi
if ! grep -qE '^[^#]*\bgit rev-parse\b' "$CLAUDE_DIR/hooks/session-stop.sh" && ! grep -qE '^[^#]*\$\(date ' "$CLAUDE_DIR/hooks/session-stop.sh" && grep -q -- '--extract-stdin' "$CLAUDE_DIR/hooks/session-stop.sh" && grep -q -- '--extract-stdin' "$CLAUDE_DIR/hooks/atlas-action-graph.js"; then
  pass "session-stop.sh diet holds (no git rev-parse / date spawn; single --extract-stdin node call)"
else
  fail "session-stop.sh per-turn diet regressed"
fi
if grep -q 'local-llm-warm.js' "$CLAUDE_DIR/hooks/session-start.sh" && grep -q 'delegation_idle' "$CLAUDE_DIR/hooks/drift-proposer.js" && grep -q 'delegation_idle_min_candidates' "$CLAUDE_DIR/hooks/drift-thresholds.json"; then
  pass "warm-up wired at session start; drift channel delegation_idle registered"
else
  fail "warm-up / delegation_idle wiring missing"
fi

# v10.32: capability index + router — the index parses with ≥ 60 rows across ≥ 5 kinds, the router is a
# prompt-router module AND registered in ALL_HOOKS (an id missing there is silently disabled), the pack is a
# session-start-router module.
CAP_IDX_WIN=$(cygpath -w "$CLAUDE_DIR/config/capability-index.json" 2>/dev/null || echo "$CLAUDE_DIR/config/capability-index.json")
CAP_STAT=$(node -e "const i=JSON.parse(require('fs').readFileSync(String.raw\`$CAP_IDX_WIN\`,'utf8'));console.log(i.rows.length, new Set(i.rows.map(r=>r.kind)).size)" 2>/dev/null)
CAP_ROWS=${CAP_STAT%% *}; CAP_KINDS=${CAP_STAT##* }
if [ -n "$CAP_STAT" ] && [ "$CAP_ROWS" -ge 60 ] && [ "$CAP_KINDS" -ge 5 ]; then
  pass "config/capability-index.json parses: $CAP_ROWS rows across $CAP_KINDS kinds (≥ 60 / ≥ 5)"
else
  fail "config/capability-index.json missing, unparseable or thin (got: ${CAP_STAT:-nothing}) — run node scripts/build-capability-index.js"
fi
if grep -q "'./capability-router'" "$CLAUDE_DIR/hooks/prompt-router.js" && grep -q "'./capability-router.js'" "$CLAUDE_DIR/hooks/session-start-router.js" \
   && node -e "const h=require(String.raw\`$LIB_WIN\`).HOOK_PROFILES.standard;process.exit(h.has('capability-router')&&h.has('capability-pack')?0:1)" 2>/dev/null; then
  pass "capability-router in prompt-router MODULES, capability-pack in session-start-router MODULES, both ids in ALL_HOOKS"
else
  fail "capability router/pack wiring incomplete (prompt-router.js, session-start-router.js, lib.js ALL_HOOKS)"
fi

# ─── 19. v10.14 spawn diet: prompt-router + ported safety checks ─────
echo "[19] v10.14 Prompt Router + Ported Safety Checks"
ROUTER="$CLAUDE_DIR/hooks/prompt-router.js"
if [ -f "$ROUTER" ]; then
  # One process, ONE merged envelope: a URL + delegation-shaped prompt must carry
  # the standing verify reminder, the fetch cascade AND the local-LLM gate together.
  MERGED=$(echo "{\"hook_event_name\":\"UserPromptSubmit\",\"session_id\":\"smoke-merged-$$\",\"prompt\":\"summarize this file from https://example.com/readme\"}" | node "$ROUTER" 2>/dev/null)
  if echo "$MERGED" | grep -q "VERIFY-BEFORE-ASSERT" && echo "$MERGED" | grep -q "FETCH PREFLIGHT" && echo "$MERGED" | grep -q "LOCAL LLM GATE"; then
    pass "prompt-router merges verify + fetch + gate into one envelope"
  else
    fail "prompt-router did NOT merge all three contexts (got: $(echo "$MERGED" | cut -c1-80))"
  fi
  ENVELOPES=$(echo "$MERGED" | grep -o "hookSpecificOutput" | wc -l | tr -d ' ')
  [ "$ENVELOPES" = "1" ] && pass "prompt-router emits exactly one hookSpecificOutput" || fail "prompt-router emitted $ENVELOPES envelopes (harness accepts one)"
  # Every module the router lists must exist and export run().
  for m in $(grep -oE "file: '\./[a-z-]+'" "$ROUTER" | sed -E "s/.*'\.\/([a-z-]+)'.*/\1/"); do
    M_WIN=$(cygpath -w "$CLAUDE_DIR/hooks/$m.js" 2>/dev/null || echo "$CLAUDE_DIR/hooks/$m.js")
    if node -e "process.exit(typeof require(String.raw\`$M_WIN\`).run==='function'?0:1)" 2>/dev/null; then
      pass "prompt-router module $m exports run()"
    else
      fail "prompt-router module $m missing run() export"
    fi
  done
  # >allow-git toggle (ported from allow_git_hook.py) blocks the prompt with a status message.
  ALLOW=$(echo '{"hook_event_name":"UserPromptSubmit","session_id":"smoke","prompt":">allow-git status"}' | node "$ROUTER" 2>/dev/null)
  echo "$ALLOW" | grep -q '"decision":"block"' && pass "allow-git-toggle blocks >allow-git status" || fail "allow-git-toggle did not block >allow-git status"
  # A plain prompt still gets the standing reminder and nothing noisy.
  PLAIN=$(echo "{\"hook_event_name\":\"UserPromptSubmit\",\"session_id\":\"smoke-plain-$$\",\"prompt\":\"fix the typo on line 3\"}" | node "$ROUTER" 2>/dev/null)
  if echo "$PLAIN" | grep -q "VERIFY-BEFORE-ASSERT" && ! echo "$PLAIN" | grep -qE "LOCAL LLM GATE|FETCH PREFLIGHT|SCOPE GUARD|WEB BUILD|APP BUILD"; then
    pass "prompt-router plain prompt → reminder only"
  else
    fail "prompt-router plain prompt carried unexpected context"
  fi
  grep -q "prompt-router.js" "$CLAUDE_DIR/settings.json" && pass "prompt-router.js wired in settings.json" || fail "prompt-router.js NOT in settings.json"
  N_UPS=$(node -e "const s=JSON.parse(require('fs').readFileSync(String.raw\`$SETTINGS_WIN\`,'utf8'));console.log(s.hooks.UserPromptSubmit.reduce((a,g)=>a+g.hooks.length,0))" 2>/dev/null)
  [ "$N_UPS" = "1" ] && pass "UserPromptSubmit runs exactly 1 process" || fail "UserPromptSubmit runs $N_UPS processes (expected 1)"
else
  fail "hooks/prompt-router.js MISSING"
fi
# Ported Python PreToolUse checks now live in Node (v10.14).
ENVREAD=$(echo '{"hook_event_name":"PreToolUse","session_id":"smoke","tool_name":"Read","tool_input":{"file_path":"C:/tmp/project/.env.local"}}' | node "$CLAUDE_DIR/hooks/path-validator.js" 2>/dev/null)
echo "$ENVREAD" | grep -q '"permissionDecision":"deny"' && pass "path-validator denies .env read (ported read_env_protection)" || fail "path-validator does NOT deny .env read"
CREDREAD=$(echo '{"hook_event_name":"PreToolUse","session_id":"smoke","tool_name":"Read","tool_input":{"file_path":"C:/Users/someone/.claude/.credentials.json"}}' | node "$CLAUDE_DIR/hooks/path-validator.js" 2>/dev/null)
echo "$CREDREAD" | grep -q '"permissionDecision":"deny"' && pass "path-validator denies .credentials.json read" || fail "path-validator does NOT deny credentials read"
OKREAD=$(echo "{\"hook_event_name\":\"PreToolUse\",\"session_id\":\"smoke\",\"tool_name\":\"Read\",\"tool_input\":{\"file_path\":\"$CLAUDE_DIR/README.md\"}}" | node "$CLAUDE_DIR/hooks/path-validator.js" 2>/dev/null)
echo "$OKREAD" | grep -q '"permissionDecision":"deny"' && fail "path-validator wrongly denies README.md read" || pass "path-validator allows an ordinary read"
if grep -qE "read_env_protection_hook|file_length_limit_hook|allow_git_hook" "$CLAUDE_DIR/settings.json" 2>/dev/null; then
  fail "python read_env/file_length/allow_git hooks still wired alongside their Node ports (double spawn)"
else
  pass "python read_env/file_length/allow_git hooks unwired (ported to Node)"
fi
if grep -q "python3 " "$CLAUDE_DIR/settings.json" 2>/dev/null; then
  fail "settings.json still spawns the WindowsApps python3 shim (236 ms cold) — use python"
else
  pass "settings.json spawns the real python interpreter"
fi

# ─── 20. v10.15 bash-safety-gate: Node port of the cctools bash gate ──
# The Python bash_hook.py stays on disk as the reference implementation; the
# differential (`node hooks/bash-safety-gate.test.js --diff`) is the deep proof
# and runs on demand. These canaries pin the wiring + the rm-guard envelope.
echo "[20] v10.15 bash-safety-gate (Node port of cctools bash_hook.py)"
GATE="$CLAUDE_DIR/hooks/bash-safety-gate.js"
grep -qE "bash-safety-gate.js|pre-tool-router.js" "$CLAUDE_DIR/settings.json" && pass "bash-safety-gate.js wired in settings.json (directly or via pre-tool-router, v10.31)" || fail "bash-safety-gate.js NOT in settings.json"
if grep -q "bash_hook.py" "$CLAUDE_DIR/settings.json" 2>/dev/null; then
  fail "cctools bash_hook.py still wired alongside its Node port (double gate)"
else
  pass "cctools bash_hook.py unwired (ported to bash-safety-gate.js)"
fi
N_PY_PRE=$(node -e "const s=JSON.parse(require('fs').readFileSync(String.raw\`$SETTINGS_WIN\`,'utf8'));console.log((s.hooks.PreToolUse||[]).flatMap(g=>g.hooks).filter(h=>/python/.test(h.command||'')).length)" 2>/dev/null)
[ "$N_PY_PRE" = "0" ] && pass "no Python process on any PreToolUse path" || fail "$N_PY_PRE PreToolUse hook(s) still spawn python"
if [ -f "$GATE" ]; then
  # Sandbox home: synthetic denials must not land in logs/safety-hook-counts.json.
  GATE_TMP=$(mktemp -d)
  GATE_HOME=$(cygpath -w "$GATE_TMP" 2>/dev/null || echo "$GATE_TMP")
  gate_run() { printf '%s' "{\"hook_event_name\":\"PreToolUse\",\"session_id\":\"smoke\",\"tool_name\":\"Bash\",\"tool_input\":{\"command\":$1}}" | USERPROFILE="$GATE_HOME" node "$GATE" 2>/dev/null; }
  RM_OUT=$(gate_run '"rm foo"')
  if echo "$RM_OUT" | grep -q '"permissionDecision":"deny"' && echo "$RM_OUT" | grep -q "TRASH-FILES.md"; then
    pass "bash-safety-gate denies rm foo with the TRASH guidance"
  else
    fail "bash-safety-gate does NOT deny rm foo (got: $(echo "$RM_OUT" | cut -c1-80))"
  fi
  gate_run '"echo x; rm f"' | grep -q '"permissionDecision":"deny"' && pass "bash-safety-gate denies rm after ;" || fail "bash-safety-gate misses rm after ;"
  gate_run '"echo $(rm x)"' | grep -q '"permissionDecision":"deny"' && pass "bash-safety-gate denies rm inside \$()" || fail "bash-safety-gate misses rm inside \$()"
  gate_run '"cat .env"' | grep -q '"permissionDecision":"deny"' && pass "bash-safety-gate denies cat .env" || fail "bash-safety-gate does NOT deny cat .env"
  gate_run '"git commit -am \"x\""' | grep -q '"permissionDecision":"ask"' && pass "bash-safety-gate asks on a non-routine git commit" || fail "bash-safety-gate does NOT ask on git commit -am"
  gate_run '"ls -la"' | grep -q '"decision":"approve"' && pass "bash-safety-gate approves ls -la" || fail "bash-safety-gate does NOT approve ls -la"
  gate_run '"echo x\nrm f"' | grep -q '"permissionDecision":"deny"' && pass "bash-safety-gate denies rm on a second line (v10.15.2 newline rule)" || fail "bash-safety-gate misses rm on a second line"
  gate_run '"git status\nrm -rf x"' | grep -q '"permissionDecision":"deny"' && pass "bash-safety-gate: git status<newline>rm is not routine git (v10.15.2)" || fail "bash-safety-gate approves git status<newline>rm as routine git"
  [ -f "$CLAUDE_DIR/hooks/cctools-safety-hooks/bash_hook.py" ] && pass "cctools reference bash_hook.py present (the differential's oracle)" || fail "cctools reference bash_hook.py MISSING — the differential cannot run"
  # v10.31 (audit F26): the other eleven test files used to have no runner at all. `npm run test:node` is the explicit
  # list in package.json (node --test treats a bare directory as one file on Node 22+, and a glob would pull in the
  # 23-minute gate differential), `npm run test:py` runs the cctools unittest files from their own directory
  # (the reference modules import each other by bare name). The gate --unit run below stays separate because it must
  # see ATLAS_HOOK_FIXTURE unset.
  NODE_TEST_OUT=$(cd "$CLAUDE_DIR" && npm run -s test:node 2>&1 | grep -E "^ℹ (tests|pass|fail) " | tr '\n' ' ')
  # v10.36 (audit 2026-11-06 #11): the file count is read from package.json (the label said 11 for a
  # 12-file list), and a test file on disk that test:node does not list fails here — skill-gap.test.js
  # sat outside every standing run. bash-safety-gate.test.js is the separate --unit run below.
  TEST_NODE_LINE=$(grep '"test:node"' "$CLAUDE_DIR/package.json")
  NODE_TEST_FILES=$(printf '%s' "$TEST_NODE_LINE" | grep -oE '[A-Za-z0-9_./-]+\.test\.js' | wc -l | tr -d ' ')
  echo "$NODE_TEST_OUT" | grep -q "fail 0" && echo "$NODE_TEST_OUT" | grep -qE "tests [1-9]" \
    && pass "npm run test:node (node --test, $NODE_TEST_FILES files): $NODE_TEST_OUT" \
    || fail "npm run test:node: ${NODE_TEST_OUT:-did not run} (run: npm run test:node)"
  UNLISTED=$(cd "$CLAUDE_DIR" && for t in hooks/*.test.js hooks/lib/*.test.js scripts/*.test.js; do
    [ -e "$t" ] || continue
    [ "$t" = "hooks/bash-safety-gate.test.js" ] && continue
    printf '%s' "$TEST_NODE_LINE" | grep -qF "$t" || printf '%s ' "$t"
  done)
  [ -z "$UNLISTED" ] && pass "every hooks/ and scripts/ *.test.js is in test:node" \
    || fail "test files outside every standing run (add them to package.json test:node): $UNLISTED"
  PY_TEST_OUT=$(cd "$CLAUDE_DIR" && npm run -s test:py 2>&1 | grep -E "^(Ran [0-9]+ tests|OK|FAILED)" | tr '\n' ' ')
  if ! { python -c "" || python3 -c ""; } >/dev/null 2>&1; then warn "Python not found: the cctools tests did not run"
  else echo "$PY_TEST_OUT" | grep -q "OK" && pass "npm run test:py (cctools unittest): $PY_TEST_OUT" || fail "npm run test:py: ${PY_TEST_OUT:-did not run} (run: npm run test:py)"; fi
  UNIT_OUT=$(ATLAS_HOOK_FIXTURE= node "$CLAUDE_DIR/hooks/bash-safety-gate.test.js" --unit 2>&1 | grep -E "[0-9]+ passed, [0-9]+ failed" | tail -1)   # v10.31: the summary line is no longer last
  echo "$UNIT_OUT" | grep -q " 0 failed" && pass "bash-safety-gate.test.js --unit: $UNIT_OUT" || fail "bash-safety-gate.test.js --unit: ${UNIT_OUT:-did not run} (run: node hooks/bash-safety-gate.test.js)"
  rm -rf "$GATE_TMP"
else
  fail "hooks/bash-safety-gate.js MISSING"
fi

# ─── Summary ────────────────────────────────────────────────────────
echo ""
echo "=== Results: $PASS passed, $FAIL failed, $WARN warnings ==="
[ "$FAIL" -eq 0 ] && echo "STATUS: HEALTHY" || echo "STATUS: ISSUES FOUND"
exit $FAIL
