# Security and Concurrency

Row-level security (RLS), privileges, locks, timeouts and access patterns; indexes, EXPLAIN and pooling live in `performance.md`. Each rule: a plain-Postgres example, why, then the Supabase or Neon + Drizzle form where it differs. Provenance and the upstream errors fixed here: `../NOTICE.md`.

### 1. RLS: enable it and query as a role it binds
```sql
alter table notes enable row level security;   -- no policy yet = no rows; policies on a disabled table are ignored
create policy notes_own on notes for all to app_user
  using (user_id = (select app_user_id()));     -- app_user_id(): rule 2
```
Why: superusers and `BYPASSRLS` roles skip every policy, even under `force row level security`; the table owner skips them unless the table is forced. Run the app as a role that owns nothing and lacks `BYPASSRLS` (rule 4); run migrations as the owner.
- `for all` or `for update` with only `using` reuses it as `with check`, so no write can hand a row to another user.
- An `update` or `delete` whose `where` or `returning` reads the table also needs a passing `select` policy; without one it silently affects 0 rows.
- Supabase: add `to authenticated`; `service_role` bypasses RLS, so it stays server-side.
- Neon: `neondb_owner` has `BYPASSRLS`, as do Console/API admin roles (via `neon_superuser`); create the app's login role with SQL `create role`.
- Drizzle: a `pgPolicy` in the table's third argument enables RLS in the generated migration; `force` and grants go in a custom migration (`drizzle-kit generate --custom`).

### 2. RLS: set the user per transaction, never per session
```sql
create function app_user_id() returns uuid language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
begin;
select set_config('app.user_id', $1, true);    -- true: the value ends with this transaction
select * from notes;
commit;
```
Why: a pooled connection carries session state into the next request, so a session `SET` serves one user's rows to the next; Neon's transaction-mode pooler does not support session `SET` at all. `current_setting(name, true)` is NULL before the first set and `''` after a transaction-local value ends, hence `nullif`; NULL matches no row.
- Drizzle on Neon: interactive transactions need the WebSocket driver (`Pool` + `drizzle-orm/neon-serverless`):
  ``await db.transaction(async (tx) => { await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`); return tx.select().from(notes); });``
- Supabase: `auth.uid()` returns the id of the user making the request.
- Neon Data API: `auth.user_id()` (`pg_session_jwt`) returns the JWT `sub`; a backend verifies the token, then sets `request.jwt.claims` the same transaction-local way.

### 3. RLS: keep policies cheap
```sql
-- rule 1's user_id = (select app_user_id()) is an InitPlan: evaluated once per query
create index on notes (user_id);                    -- index every column a policy filters on
create function private.my_team_ids() returns setof bigint      -- row-independent helper
  language sql stable security definer set search_path = ''
  as $$ select team_id from public.team_members where user_id = (select public.app_user_id()) $$;
revoke execute on function private.my_team_ids() from public;
grant execute on function private.my_team_ids() to app_user;
create policy notes_team on notes for select to app_user
  using (team_id in (select private.my_team_ids()));            -- uncorrelated: can run once, hashed
```
Why: the policy runs on every row the query touches. `(select f())` runs once only when it does not reference the row; `(select is_member(team_id))` passes the row's column, so it reruns per row.
- `security definer` reads `team_members` with the owner's rights (RLS still applies if the owner is subject to it). Policy expressions run with the caller's rights, so the querying role keeps `execute`; revoking it makes every query fail with permission denied. Empty `search_path` plus schema-qualified names blocks object shadowing.
- Drizzle on Neon: `authUid(t.userId)` emits `(select auth.user_id() = user_id)`, which references the row; write `` sql`${t.userId} = (select auth.user_id())` `` instead. Drizzle's Supabase `authUid` is `(select auth.uid())`, already once per query.
- Supabase: a `security definer` function in an exposed schema is callable through the Data API; keep helpers in an unexposed schema.

### 4. Least-privilege app role
```sql
create role app_user login;                       -- owns nothing, no BYPASSRLS
grant usage on schema public to app_user;
grant select, insert, update, delete on notes to app_user;
alter default privileges for role migrator in schema public
  grant select, insert, update, delete on tables to app_user;   -- tables migrator creates later
```
Why: a bug or an injection can do only what the connected role may do. Functions are executable by `PUBLIC` by default, so revoke that on `security definer` helpers (rule 3). PostgreSQL 15+ no longer lets `PUBLIC` create in schema `public`; on a database upgraded from 14 or earlier, run `revoke create on schema public from public`.
- Drizzle: Drizzle Kit does not emit grants; put them in a custom migration.
- Supabase: on projects that still grant `anon` and `authenticated` by default, revoke what a role does not need; adding policies does not remove grants.

### 5. Short transactions, explicit timeouts
```sql
-- call payment or email APIs before BEGIN; inside the transaction, only the writes
alter role app_user set idle_in_transaction_session_timeout = '30s';
alter role app_user set statement_timeout = '15s';
set lock_timeout = '5s';    -- top of a hand-written migration, before ALTER TABLE
```
Why: a lock request waits indefinitely by default, and an idle open transaction keeps its locks and stops vacuum from removing dead rows. `statement_timeout` caps each statement, `transaction_timeout` (PostgreSQL 17+) the whole transaction, `lock_timeout` each lock wait; many `ALTER TABLE` forms take `ACCESS EXCLUSIVE`, which conflicts even with reads. `SET` lasts for the session, `SET LOCAL` for the transaction (outside one it only warns).
- Set defaults per role or database: `ALTER SYSTEM` needs superuser, which Neon does not give. Neon already sets `idle_in_transaction_session_timeout` to 5 min.
- Leave `idle_session_timeout` off for pooled roles: the docs warn that poolers may not handle the server closing idle connections.

### 6. Lock rows in one order
```sql
begin;
select id from accounts where id in (1, 2) order by id for update;   -- sorted, then locked
update accounts set balance = balance - 100 where id = 1;
update accounts set balance = balance + 100 where id = 2;
commit;
```
Why: two transactions that lock the same rows in opposite orders deadlock, and Postgres aborts one with SQLSTATE `40P01`. `ORDER BY` runs before `FOR UPDATE` takes the locks, so every transaction locks in id order. Still retry a transaction that fails with `40P01`.

### 7. Queue workers: `FOR UPDATE SKIP LOCKED`
```sql
update jobs set status = 'running', started_at = now()
where id = (select id from jobs where status = 'pending'
            order by created_at limit 1 for update skip locked)
returning *;
```
Why: with plain `FOR UPDATE` every worker waits on the same first row; `SKIP LOCKED` passes over rows that other transactions hold, so each worker claims a different job. The view it gives is deliberately inconsistent: use it on queue tables only.

### 8. Advisory locks: transaction scope
```sql
begin;
select pg_try_advisory_xact_lock(42);   -- false: another session holds key 42, so skip
-- exclusive work
commit;                                 -- released here, no unlock call
```
Why: an advisory lock is an app-defined mutex with no dummy lock rows (faster, no table bloat). A session lock (`pg_advisory_lock`) survives commit and rollback until unlock or disconnect, and behind a transaction-mode pooler the session belongs to the pool; Neon lists session advisory locks as unsupported there. A key is one `bigint` or two `int`s; keep the key numbers in one place in code.
- Neon HTTP driver: each query is its own transaction, so take the lock inside `db.transaction` on the WebSocket `Pool`.

### 9. Keyset pagination, not OFFSET
```sql
select id, created_at, title from posts
where (created_at, id) < ($1, $2)          -- the last row of the previous page
order by created_at desc, id desc limit 20;
create index on posts (created_at, id);
```
Why: rows skipped by `OFFSET` are still computed, so deep pages slow down; the row comparison becomes an index condition that starts at the cursor. The cursor holds every sort column plus a unique tiebreaker; keep those columns `not null` (a NULL makes the comparison null) and sort them all the same direction.
- Drizzle: ``.where(sql`(${posts.createdAt}, ${posts.id}) < (${cur.createdAt}, ${cur.id})`)``.

### 10. Upsert with `ON CONFLICT`
```sql
insert into settings (user_id, key, value) values ($1, $2, $3)
on conflict (user_id, key) do update set value = excluded.value;
```
Why: select-then-insert races (both requests see no row, one hits a duplicate-key error); `ON CONFLICT DO UPDATE` guarantees an insert or an update even under concurrency. The target needs a unique index or constraint on exactly those columns. Under RLS the conflict path also checks `select` and `update` policies and errors instead of skipping.
- Drizzle: ``.onConflictDoUpdate({ target: [settings.userId, settings.key], set: { value: sql`excluded.value` } })``.

### 11. Index foreign-key columns
```sql
create index posts_author_id_idx on posts (author_id);
-- foreign keys whose columns do not lead any index:
select c.conrelid::regclass as table_name, c.conname as fk
from pg_constraint c
where c.contype = 'f'
  and not exists (select 1 from pg_index i where i.indrelid = c.conrelid
                    and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey);
```
Why: Postgres indexes the referenced key, not the referencing columns, so each parent `delete` (including `on delete cascade`) or key update scans the child table.
- Drizzle: declare the index beside `.references()`: `index('posts_author_id_idx').on(t.authorId)` in the table's third argument.

### 12. Lowercase, unquoted names
```sql
create table blog_posts (author_id uuid);   -- not "BlogPosts" / "authorId"
```
Why: unquoted names fold to lower case and quoted names are case-sensitive, so `"authorId"` needs quotes in every query (`select authorId` looks for `authorid`).
- Drizzle quotes the names it emits, so the string you pass is the exact column name: `authorId: uuid('author_id')`.

### 13. Idempotent constraints in hand-written migrations
```sql
do $$ begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.posts'::regclass and conname = 'posts_title_len') then
    alter table public.posts add constraint posts_title_len check (length(title) <= 200);
  end if;
end $$;
```
Why: `add constraint if not exists` is a syntax error (`add column if not exists` and `drop constraint if exists` do exist). The same constraint name can exist on another table, so match `conrelid` too.
- Drizzle Kit writes constraint DDL itself; this is for `drizzle-kit generate --custom` files.
