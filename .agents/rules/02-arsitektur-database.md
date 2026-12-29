---
trigger: manual
---

# Rule: Database Architecture
# Scope: Backend agent, all tasks touching the database

---

## ⚠️ Most Critical Rule — Immutable Collections (policy vs enforcement)

```
POLICY (must hold in all code):
  FORBIDDEN to DELETE from collections or UPDATE its nominal / transaction
  identity. Corrections only via re-submit: INSERT a new record with
  submit_sequence + 1. There is NO is_latest exception — that column was
  dropped from the schema in migration 0002_great_virginia_dare.sql.

DATABASE ENFORCEMENT (narrower than the policy — do not overclaim):
  apps/backend/src/database/migrations/0004_immutable_rule.sql creates two
  PostgreSQL RULEs only:
    - DELETE on collections            → DO INSTEAD NOTHING
    - UPDATE where NEW.nominal <> OLD.nominal → DO INSTEAD NOTHING
  Updates to other columns are NOT blocked by the database rule; they are
  forbidden by policy/code review only.
  Caveat: the backend `migrate` / `db:push` scripts run `drizzle-kit push`,
  which syncs from schema.ts and can skip migration files, so the presence
  of these RULEs in a deployed database is not proven by this repo alone.
  Strengthening the fence is deferred (owner decision 2026-12-29); write
  rules/docs honestly to match the fence that exists.
```

---

## Schema — Pointer to Source of Truth (no copied table list)

Do not maintain a copy of the schema in this file; a copied list goes stale.
The source of truth is:

- `apps/backend/src/database/schema.ts` — every table/column/enum/index
  (find a table with `grep -n "pgTable('<name>'" apps/backend/src/database/schema.ts`).
- `apps/backend/src/database/migrations/` — the applied history, in order
  (`0000_…` onwards); check here before claiming a column/rule exists in a
  deployed database, keeping the `drizzle-kit push` caveat above in mind.

Facts agents repeatedly get wrong (verify in schema.ts, do not re-copy tables):

- `collections.nominal` is `bigint NOT NULL` with **no** `CHECK (nominal > 0)`:
  `BERISI` rows are positive, `KOSONG` rows store internal nominal 0.
  The BERISI/KOSONG contract is enforced at the API boundary — see
  BR-06 in `04-business-rules.md` and
  `apps/backend/src/routes/mobile/schemas.ts`.
- `collections` has **no `branch_id` column** (and no `is_latest`): branch
  scope must go through joins via `cans` / `officers` / `assignments`.
  See `apps/backend/src/utils/role-scope.ts` and `utils/scope.ts`.
- `collections.officer_id` references `officers.id`, not `users.id`.

---

*Lazisnu Infaq Collection System — rules/02-arsitektur-database.md*
