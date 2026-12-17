# NOTICE — Third-Party Material

This notice covers `references/security-and-concurrency.md` only. For the rest of this skill, see the `author` and `license` keys in `SKILL.md`.

## Source

- **Repository:** https://github.com/supabase/agent-skills
- **Commit (pinned):** `c9be0e931b7930f7d02126d04774d904c381e7d7` (2026-10-02, "chore: release main (#609)")
- **Upstream path:** `skills/supabase-postgres-best-practices/references/`
- **License:** MIT — Copyright (c) 2026 Supabase (`LICENSE` at the pinned commit; `gh api repos/supabase/agent-skills/license` returned MIT on 2026-11-06)
- **Harvested:** 2026-11-06, from the quarantine copy `C:/tmp/claude-scratchpad/code-vendor-quarantine/c9be0e93/`, after the skills.sh sweep vet (`C:/tmp/claude-scratchpad/skills-sweep-2026-11-06/vet-code.md`). The 16 upstream files read match their blob SHAs at the pinned commit (`git hash-object` against `gh api .../contents`). Docs only; no upstream script or installer was run.

## What was taken

Rewritten, not copied. Each rule was restated for plain Postgres, given Supabase and Neon + Drizzle forms, and its SQL re-run on PostgreSQL 17; claims were checked against the PostgreSQL 18 docs and the Drizzle, Neon and Supabase docs.

| Local rule | Upstream file |
|---|---|
| 1. RLS: enable it and query as a role it binds | `security-rls-basics.md` |
| 2. RLS: set the user per transaction | `security-rls-basics.md` |
| 3. RLS: keep policies cheap | `security-rls-performance.md` |
| 4. Least-privilege app role | `security-privileges.md` |
| 5. Short transactions, explicit timeouts | `lock-short-transactions.md`, `conn-idle-timeout.md` |
| 6. Lock rows in one order | `lock-deadlock-prevention.md` |
| 7. Queue workers: `FOR UPDATE SKIP LOCKED` | `lock-skip-locked.md` |
| 8. Advisory locks: transaction scope | `lock-advisory.md` |
| 9. Keyset pagination | `data-pagination.md` |
| 10. Upsert with `ON CONFLICT` | `data-upsert.md` |
| 11. Index foreign-key columns | `schema-foreign-key-indexes.md` |
| 12. Lowercase, unquoted names | `schema-lowercase-identifiers.md` |
| 13. Idempotent constraints | `schema-constraints.md` |

Not taken: the other 18 rules (query indexes, EXPLAIN, pg_stat_statements, VACUUM, JSONB, full-text search, partitioning, pooling, connection limits, prepared statements, batch inserts, N+1, data types, primary keys). They sit outside the vet's harvest list because `performance.md`, `maintenance.md` or `sql-pro` already cover most of them.

## Upstream errors and how they were handled

| Upstream file | Error | Handling |
|---|---|---|
| `conn-prepared-statements.md` (vet 1) | "Node.js pg: `{ prepare: false }`": `prepare` is a postgres.js option; node-postgres prepares only when a query has a `name` | Not carried: rule not taken |
| `conn-pooling.md`, `conn-prepared-statements.md` (vet 2) | "Session mode needed for prepared statements": PgBouncer supports protocol-level prepared statements in transaction mode (Neon: PgBouncer 1.22+, `max_prepared_statements=1000`) | Not carried: rules not taken |
| `schema-primary-keys.md` (vet 3) | UUIDv7 "requires pg_uuidv7": PostgreSQL 18 has a built-in `uuidv7()` | Not carried: rule not taken |
| `security-rls-performance.md` (vet 4) | `(select private.is_team_member(team_id))` labelled "not per-row": it passes the row's column, so it is a correlated SubPlan run per row | Fixed in rule 3: row-independent `team_id in (select private.my_team_ids())` |
| `security-rls-performance.md` | Revokes `EXECUTE` on the policy helper from `authenticated`; policy expressions run with the caller's rights, so every query fails with permission denied | Fixed in rule 3: revoke from `PUBLIC`, grant to the app role |
| `security-rls-basics.md` | Session `set app.current_user_id` (leaks across pooled requests; unsupported on Neon's pooler); `current_setting(...)::bigint` errors when the setting is unset or `''` | Fixed in rule 2: `set_config(..., true)` inside the transaction, `nullif(current_setting(..., true), '')` |
| `lock-short-transactions.md` | Comments swap `SET` (session) and `SET LOCAL` (transaction); `statement_timeout` presented as a transaction limit | Fixed in rule 5 |
| `conn-idle-timeout.md` | `ALTER SYSTEM` (superuser only, unavailable on Neon); `idle_session_timeout` on every connection, which the docs warn against behind poolers; unsourced "30-50%" figure | Fixed in rule 5: per-role settings, `idle_session_timeout` off for pooled roles, figure dropped |
| `lock-deadlock-prevention.md` | "Single statement acquires all locks atomically" (no docs support); `log_lock_waits` and `deadlock_timeout` set with `SET` (superuser-only parameters) | Dropped; rule 6 keeps ordered `FOR UPDATE` plus retry on `40P01` |
| `lock-advisory.md` | Keys from `hashtext()`, which the function reference does not document; session locks shown without the pooler caveat | Fixed in rule 8: integer keys, transaction-scoped locks |
| `schema-foreign-key-indexes.md` | Finder accepts an FK column at any index position, so an `(other, fk)` index hides a missing one; "locks table" on cascade delete, which takes only the `ROW EXCLUSIVE` lock of any `DELETE` | Fixed in rule 11: FK columns must lead an index; claim dropped |
| `schema-constraints.md` | CHECK and FK existence checks match `conname` without `conrelid`, but names repeat across tables | Fixed in rule 13 |
| `data-pagination.md` | Keyset pagination called "O(1)" | Rule 9 states the measured behaviour (index condition at the cursor) instead |
