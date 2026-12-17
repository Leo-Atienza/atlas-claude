// lib/paths.js — the ONE answer to "where is the vault?" (v10.31, audit F25).
//
// Four environment variables named one location at three different depths, each read
// by a different script, plus hard-coded `Documents/Wiki/wiki` joins beside them. All
// four are honoured here so no runner, fixture or smoke test changes; first set wins,
// in this order:
//
//   1. ATLAS_VAULT          the `wiki/` directory itself          (atlas-kg-vault-sync, graphify-dedup)
//   2. WIKI_LINT_VAULT      the `wiki/` directory (fixture tests)  (wiki-lint)
//   3. ATLAS_WIKI_ROOT      its PARENT (`Documents/Wiki`, raw/ sits beside wiki/)  (wiki-hot-refresh, wiki-ingest-pending)
//   4. KNOWLEDGE_VAULT_DIR  one level BELOW it (`wiki/engineering`, the topic pages) (knowledge-append, validate-knowledge, post-tool-monitor)
//   5. ~/Documents/Wiki/wiki
//
// A caller that needs the parent uses `wikiParent()`; one that needs the topic pages
// uses `engineeringDir()`, which keeps KNOWLEDGE_VAULT_DIR as a DIRECT override because the
// smoke test and hook-fixtures point it at a flat scratch directory that is not named
// `engineering`. Lives in its own module (not hooks/lib.js) so plain scripts can require it
// without triggering lib.js's hook-health auto-instrument IIFE.

'use strict';

const os = require('os');
const path = require('path');

function vaultRoot() {
  const env = process.env;
  if (env.ATLAS_VAULT) return path.resolve(env.ATLAS_VAULT);
  if (env.WIKI_LINT_VAULT) return path.resolve(env.WIKI_LINT_VAULT);
  if (env.ATLAS_WIKI_ROOT) return path.join(path.resolve(env.ATLAS_WIKI_ROOT), 'wiki');
  if (env.KNOWLEDGE_VAULT_DIR) return path.dirname(path.resolve(env.KNOWLEDGE_VAULT_DIR));
  return path.join(os.homedir(), 'Documents', 'Wiki', 'wiki');
}

/** `Documents/Wiki` — the directory that holds both `wiki/` and `raw/`. */
function wikiParent() {
  if (process.env.ATLAS_WIKI_ROOT) return path.resolve(process.env.ATLAS_WIKI_ROOT);
  return path.dirname(vaultRoot());
}

/** `wiki/engineering` — the topic pages knowledge-append.js writes. */
function engineeringDir() {
  if (process.env.KNOWLEDGE_VAULT_DIR) return process.env.KNOWLEDGE_VAULT_DIR;
  return path.join(vaultRoot(), 'engineering');
}

module.exports = { vaultRoot, wikiParent, engineeringDir };
