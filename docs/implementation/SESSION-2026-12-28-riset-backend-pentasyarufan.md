# Riset: Fakta backend untuk spec pentasyarufan / buku kas

> Catatan riset read-only untuk bahan spec. Tidak ada kode yang diubah.
>
> - **Tanggal:** 28 Des 2026 (snapshot branch `chore/harness-fase6-2026-12-27`)
> - **Snapshot commit:** `0fbf8c8` (27 Des 2026)
> - **Verifikasi ulang:** `git diff 0fbf8c8..HEAD -- apps/backend packages/shared-types` — fakta masih berlaku selama file rujukan tidak berubah.

Read-only research, nothing modified. Facts are from code on branch `chore/harness-fase6-2026-12-27` (HEAD `0fbf8c8`). Line numbers are from the current working tree.

Path convention: all paths below are under `C:\Users\user\Documents\lazisnu\apps\backend\`. `src\` is implied unless a path starts with `scripts\`, `.env` or a config file. Basenames are unique in this report, so later citations use `basename:line`.

## Things most likely to affect the spec

- **The ranting-to-MWC BA signing step no longer exists.** Commit `ace11c9` ("remove branch-to-MWC BA signing step", 13 Nov 2026) deleted the sign and countersign routes. The service functions still exist but are unrouted. No live HTTP path sets `branch_submissions.status = 'FINAL'`; only `kunciPeriode` writes `FINAL_NOL`.
- **Migration 0004 uses PostgreSQL RULEs, not a trigger.** They swallow the write silently (`DO INSTEAD NOTHING`), so a forbidden DELETE or nominal-changing UPDATE affects 0 rows and raises no error.
- **0004's journal `when` is earlier than 0003's** (`1753276800000` vs `1784732995514`). The drizzle migrator only applies entries newer than the last recorded `created_at`, so a database that had recorded 0003 before 0004 was added would skip 0004. I could not check production; `manual_migrate.ts` exists as an "emergency/dev-only rule repair", which suggests it has been repaired before.
- **There are no tables for settings, files, attachments, signatures, or an outbox.** Files live in Cloudflare R2; the DB stores R2 keys in `varchar(500)` columns. Config is env vars only.
- **The 48-hour reopen window is not enforced.** `assertReopenWindowOpen` is a deliberate no-op (`collectionSubmission.ts:195-197`).
- **`.agents/rules/*.md` are stale in places.** They mention Fastify 4, a `meta` pagination key, an `audit_logs` table, a `BENDAHARA` role and `/v1/bendahara`. Code is the source of truth.

---

## 1. DATABASE SCHEMA

File: `C:\Users\user\Documents\lazisnu\apps\backend\src\database\schema.ts` (913 lines; it imports only a type from `services/gatewayDeliveryStatus`). It is the only file that calls `pgTable`.

### All tables (24)

`districts`, `branches`, `users`, `web_push_subscriptions`, `officers`, `dukuhs`, `cans`, `period_can_tasks`, `assignments`, `collections`, `can_condition_proposals`, `can_visits`, `can_state_history`, `notifications`, `activity_logs`, `ppk_submissions`, `branch_submissions`, `ppk_emergency_aggregates`, `ba_pdf_archives`, `ba_counters`, `period_calendar`, `period_drafts`, `period_draft_items`, `collection_summaries`, `user_sessions`.

That list has 25 names; `web_push_subscriptions` is included. `sync_queues` was dropped in 0003. There is no `roles` table (role is a column on `users`), no `periods` table (see below), and no `settings` or `config` table.

### Conventions

- **Ids:** `uuid('id').primaryKey().defaultRandom()` everywhere (DB default `gen_random_uuid()`). No serials. `ba_counters` has no id column at all.
- **Money:** integer rupiah stored as `bigint('x', { mode: 'bigint' })`. There are no `numeric` or `float` money columns; 0001 changed the original `numeric(15,2)` to bigint. Services convert at the boundary with `BigInt(n)` on write and `Number(x)` on read. The original schema had a `CHECK (nominal > 0)`; the current column has none, and 0 is valid.
- **Coordinates:** `decimal(10,8)` and `decimal(11,8)`.
- **Enums:** real PG enum types via `pgEnum(...)`. Exception: `notifications.status`, `can_condition_proposals.status`, and several code columns are `varchar` with values checked in code only.
- **Timestamps:** `timestamp(...)` without time zone, `DEFAULT now()`. Nearly every table has `created_at` and `updated_at`. There is no auto-update trigger; code sets `updated_at` by hand. The server must run in `Asia/Jakarta` (policy in `periodCalendar.ts:13-23`).
- **Soft delete:** no `deleted_at` column anywhere. It is `is_active` flags (see section 7).

### Periods

There is no periods table that other tables reference. A period is two integer columns, `period_year` and `period_month`, repeated on `assignments`, `collections` (via assignment), `ppk_submissions`, `branch_submissions`, `ppk_emergency_aggregates`, `period_drafts`, `period_can_tasks`, `can_visits`, `can_state_history`, `collection_summaries`, `period_calendar`. `periodKey(y, m)` formats `"YYYY-MM"` (`periodCalendar.ts:51`).

`period_calendar` (`schema.ts:700-714`), one row per month:
- `period_year` int NOT NULL, `period_month` int NOT NULL
- `assign_date` timestamp NOT NULL, `due_date` timestamp NOT NULL, `tolerance_end` timestamp NOT NULL
- `status` enum `period_status` `['OPEN','TOLERANCE','LOCKED','DIBUKA_SEBAGIAN']` default `'OPEN'`
- `locked_at` timestamp, `locked_by` uuid FK `users.id`
- Unique `period_calendar_year_month_unq` on (period_year, period_month)

Boundaries come from one helper only, `buildPeriodBoundaries` (`periodCalendar.ts:75-85`): assign on the 20th 00:00, due on the 27th 23:59:59.999, tolerance end on the 9th of the next month 23:59:59.999. Date-based gates were removed on 2026-11-03; the dates are now reminders only.

### Setoran tables (the BA tables)

**`ppk_submissions`** (`schema.ts:529-563`), one row per officer per period. Comment header at 521-528.

| Column | Type | Notes |
|---|---|---|
| `officer_id`, `branch_id` | uuid NOT NULL | FK `officers`, `branches` |
| `period_year`, `period_month` | integer NOT NULL | |
| `total_amount` | bigint NOT NULL default 0 | This is the gross. There is no `bruto` or `gross` column. |
| `collection_count` | integer NOT NULL default 0 | |
| `bisyaroh_amount` | bigint NOT NULL default 0 | |
| `net_amount` | bigint NOT NULL default 0 | |
| `formula_snapshot` | json | |
| `status` | enum `ppk_submission_status` `['DRAFT','PPK_SIGNED','FINAL']` default `'DRAFT'` | |
| `finalized_at`, `finalized_by` | timestamp, uuid FK users | |
| `ppk_signer_id`, `ppk_signed_at`, `ppk_signature_url` | uuid FK users, timestamp, varchar(500) | URL column holds an R2 key |
| `bendahara_signer_id`, `bendahara_signed_at`, `bendahara_signature_url` | same | |
| `version` | integer NOT NULL default 1 | |
| `pdf_url`, `pdf_hash` | varchar(500), varchar(128) | R2 key and SHA-256 hex |
| `ba_number` | varchar(40) | e.g. `001/BA/IX/2026` |
| `reopened_until` | timestamp | Null for a normal DRAFT |
| `created_at`, `updated_at` | timestamp NOT NULL | |

Indexes: unique `ppk_officer_period_unq` (officer_id, period_year, period_month); index `ppk_branch_period_status_idx`.
DB CHECK, SQL only: `ppk_signers_different_chk` (`0008_blue_proteus.sql:106`).

**`branch_submissions`** (`schema.ts:571-615`), one row per branch per period:

| Column | Type | Notes |
|---|---|---|
| `branch_id`, `district_id` | uuid NOT NULL | FK `branches`, `districts` |
| `period_year`, `period_month` | integer NOT NULL | |
| `total_amount` | bigint NOT NULL default 0 | |
| `bisyaroh_total` | bigint NOT NULL default 0 | |
| `share_mwc`, `net_amount`, `expected_share`, `share_variance` | bigint NOT NULL default 0 | |
| `variance_reason` | enum `variance_reason` `['KURANG_BAYAR','LEBIH_BAYAR','GABUNG_PERIODE','KOREKSI_ADMIN','HP_HILANG']` | nullable |
| `linked_periods` | json | |
| `collection_count`, `can_total`, `can_aktif`, `can_nonaktif`, `can_rusak`, `can_hilang`, `can_dikembalikan` | integer NOT NULL default 0 | |
| `formula_snapshot` | json | |
| `status` | enum `branch_submission_status` `['DRAFT','FINAL','FINAL_NOL']` default `'DRAFT'` | |
| `finalized_at`, `finalized_by` | | |
| `ranting_signer_id`, `ranting_signed_at`, `ranting_signature_url` | | |
| `mwc_bendahara_signer_id`, `mwc_bendahara_signed_at`, `mwc_bendahara_signature_url` | | |
| `version`, `pdf_url`, `pdf_hash`, `ba_number`, `reopened_until` | as above | |

Indexes: unique `branch_period_unq` (branch_id, period_year, period_month); index `branch_district_period_status_idx`.
DB CHECK, SQL only: `branch_signers_different_chk` (`0008:107`).

**`ppk_emergency_aggregates`** (`schema.ts:627-645`): `officer_id`, `branch_id`, `period_year`, `period_month`, `amount` bigint NOT NULL, `reason` (enum `variance_reason`), `witness_user_id` NOT NULL FK users, `created_by` NOT NULL FK users, `note` varchar(255) NOT NULL. Unique `emergency_officer_period_unq` (officer_id, period_year, period_month).

**`ba_pdf_archives`** (`schema.ts:657-677`), one row per (tier, submission, version): `tier` varchar(10) `'ppk'` or `'branch'`, `submission_id` uuid NOT NULL (no FK, by design), `version` int NOT NULL, `pdf_key` varchar(500), `pdf_hash` varchar(128), `content_hash` varchar(128) NOT NULL, `status` varchar(20) NOT NULL, `archived_at` default now(), `archived_by` FK users, `reopen_reason` varchar(255). Unique `ba_archive_tier_submission_version_unq`.

**`ba_counters`** (`schema.ts:686-693`): `scope_type` varchar(10) `'RANTING'` or `'MWC'`, `scope_id` uuid NOT NULL, `last_seq` integer default 0, `updated_at`. Unique `ba_counter_scope_unq` (scope_type, scope_id).

**`collection_summaries`** (`schema.ts:764-776`): `period_year`, `period_month`, `district_id`, `branch_id`, `officer_id`, `total_amount` bigint, `collection_count` int, `calculated_at`. Unique `summary_period_dist_br_off_unq`.

### `cans` (`schema.ts:205-242`)

- `id` uuid PK.
- `qr_code` varchar(50) UNIQUE, nullable.
- `branch_id` uuid NOT NULL FK `branches`; `dukuh_id` uuid FK `dukuhs`.
- `owner_name` varchar(100) NOT NULL; `owner_address` text; `dukuh` varchar(100); `rt` varchar(10); `rw` varchar(10).
- `owner_whatsapp` varchar(20) NOT NULL. `owner_phone` was dropped in 0030.
- `latitude` decimal(10,8); `longitude` decimal(11,8); `location_notes` text.
- `is_active` boolean default true.
- `condition` enum `can_condition` `['AKTIF','NON_AKTIF','RUSAK','HILANG','DIKEMBALIKAN']` default `'AKTIF'` (legacy projection).
- `lifecycle_status` enum `can_lifecycle_status` `['AKTIF','NON_AKTIF','DIKEMBALIKAN']` default `'AKTIF'`.
- `physical_condition` enum `can_physical_condition` `['BAIK','RUSAK','HILANG']` default `'BAIK'`.
- `physical_condition_source` enum `['OBSERVED','LEGACY_ASSUMPTION_BAIK','CUTOVER_BASELINE']`.
- `can_version` integer default 1; `last_collected_at` timestamp.
- `total_collected` bigint mode 'bigint' default 0; `collection_count` integer default 0.
- `created_at`, `updated_at`.

No indexes beyond the PK and the unique on `qr_code`. The `DELETE /cans/:id` route's default mode marks the can returned (see section 7).

### `collections` (`schema.ts:307-354`)

- `assignment_id`, `can_id`, `officer_id`: uuid NOT NULL with FKs.
- `nominal` bigint NOT NULL.
- `result_outcome` enum `collection_result_outcome` `['BERISI','KOSONG']` default `'BERISI'`.
- `source_visit_id` uuid (FK to `can_visits` exists in SQL only, 0033).
- `physical_condition` varchar(20); `lifecycle_status_at_collection` varchar(20).
- `empty_streak_eligible` boolean default true; `needs_review` boolean NOT NULL default false.
- `collected_at` timestamp NOT NULL; `submitted_at`; `synced_at`.
- `sync_status` enum `collection_status` `['PENDING','COMPLETED','FAILED','CANCELLED']` default `'PENDING'`.
- `server_timestamp` timestamp; `device_info` json.
- `latitude`, `longitude` decimal.
- `offline_id` varchar(100) UNIQUE.
- `submit_sequence` integer default 1 NOT NULL; `alasan_resubmit` text.
- `correction_operation_id` varchar(100); `correction_source_id` uuid; `corrected_at` timestamp.
- `recipient_phone_snapshot` varchar(20); `recipient_name_snapshot` varchar(100); `offline_payload_hash` varchar(64).
- `created_at`, `updated_at`.

Indexes:
- Unique `collection_assignment_can_sequence_unq` (assignment_id, can_id, submit_sequence).
- Unique `collections_correction_operation_unq` (correction_operation_id).
- Index `collections_officer_status_collected_idx` (officer_id, sync_status, collected_at).
- SQL only: `collections_needs_review_idx` partial (0035).
- SQL only, composite FK `collections_assignment_can_officer_fk` (assignment_id, can_id, officer_id) referencing `assignments(id, can_id, officer_id)`, created NOT VALID (`0015_collections_assignment_integrity.sql:36-47`).

### `users`, roles, `branches`, `districts`, `officers`, `assignments`

**`users`** (`schema.ts:127-147`): `email` varchar(255) UNIQUE NOT NULL; `password_hash` varchar(255) NOT NULL; `password_set_at` timestamp; `full_name` varchar(100) NOT NULL; `phone` varchar(20) UNIQUE NOT NULL; `role` enum `user_role` NOT NULL; `district_id` uuid FK; `branch_id` uuid FK; `is_active` boolean default true; `last_login`; `fcm_token` varchar(255) with partial unique index `users_fcm_token_unique`; `created_at`, `updated_at`.

**Roles** (`schema.ts:9`): PG enum `user_role` `['ADMIN_KECAMATAN','ADMIN_RANTING','PETUGAS','STAF_PENGUMPULAN','STAF_KEUANGAN']`. `BENDAHARA` was removed in 0005. STAF_KEUANGAN is branch-scoped (ranting treasurer) when `branch_id` is set and district-scoped (MWC treasurer) when only `district_id` is set.

**`districts`** (`schema.ts:105-112`): `code` varchar(10) UNIQUE, `name` varchar(100), `region_code` varchar(5), timestamps. A district is the MWC / kecamatan level.

**`branches`** (`schema.ts:115-124`): `district_id` uuid NOT NULL FK cascade; `code` varchar(10) UNIQUE; `name` varchar(100); `kind` enum `branch_kind` `['RANTING','PROGRAM_MWC']` default `'RANTING'`; timestamps. SQL-only index `branches_kind_idx` (0008:109).

**`officers`** (`schema.ts:168-193`): `user_id` uuid UNIQUE NOT NULL FK cascade; `employee_code` varchar(20) UNIQUE; `full_name` varchar(100); `phone` varchar(20) UNIQUE; `photo_url` varchar(500) (a URL string, not an upload); `district_id` NOT NULL; `branch_id` NOT NULL; `dukuh_id` FK `dukuhs`; `assigned_zone` varchar(100); `is_active` default true; timestamps.

**`assignments`** (`schema.ts:260-304`): `can_id` NOT NULL FK cascade; `task_id` uuid FK `period_can_tasks` on delete set null; `officer_id` NOT NULL FK `officers`; `backup_officer_id` FK `officers`; `period_year`, `period_month` int NOT NULL; `kind` enum `assignment_kind` `['PICKUP','VISIT']` default `'PICKUP'`; `closure_outcome` varchar(40); `closure_source_id` uuid; `closed_by` FK users; `closure_reason` varchar(40); `closed_at`; `status` enum `assignment_status` `['ACTIVE','COMPLETED','REASSIGNED','UNCOLLECTED']` default `'ACTIVE'`; `assigned_at` default now(); `completed_at`; `skip_reason_code` varchar(40); `skip_operation_id` uuid; `skip_base_revision` varchar(24); `requires_visit_revision` boolean default false; `notes` text; timestamps.

Indexes:
- Unique `can_officer_period_unq` (can_id, officer_id, period_year, period_month).
- Index `assignments_status_period_idx`.
- Partial unique `assignments_active_one_per_can_period_unq` (can_id, period_year, period_month) WHERE `status = 'ACTIVE'`.
- Partial unique `assignments_task_active_unq` (task_id) WHERE ACTIVE.
- SQL only: `assignments_id_can_officer_unq` (id, can_id, officer_id), `assignments_task_period_idx`, `assignments_closure_outcome_idx`.

**`period_can_tasks`** (`schema.ts:247-257`): `can_id` FK cascade, `period_year`, `period_month`; unique `period_can_tasks_can_period_unq`.

### Notifications

**`notifications`** (`schema.ts:473-503`): `collection_id` uuid FK; `recipient_phone` varchar(20) NOT NULL; `recipient_name` varchar(100); `message_template` varchar(50); `message_content` text NOT NULL; `status` varchar(20) default `'PENDING'` (values seen: PENDING, SENT, FAILED); `sent_at`; `error_message`; `wa_message_id` varchar(100); `gateway_request_id` uuid UNIQUE; `gateway_branch_id` uuid; `gateway_payload_hash` varchar(64); `gateway_delivery_status` varchar(32); `gateway_checked_at`; `gateway_terminal_status` varchar(16); `gateway_had_unknown` boolean; `gateway_late_submitted` boolean; `gateway_attempts` jsonb (typed `GatewayAttempt[]`) default `'[]'::jsonb`; `gateway_poll_attempted_at`; timestamps. Two partial indexes (`notifications_wa_retention_idx`, `notifications_wa_monitor_poll_idx`).

This is both the WhatsApp log and the gateway receipt table. There is no in-app inbox table, no DB outbox, and no dedicated queue table; the queue is BullMQ in Redis. Staff notifications are push-only.

### Other tables

- **`activity_logs`** (the audit table; `schema.ts:506-519`): `user_id` FK users; `officer_id` FK officers; `action_type` varchar(50) NOT NULL; `entity_type` varchar(50); `entity_id` uuid (so non-uuid ids cannot be stored); `request_id` varchar(100); `old_data` json; `new_data` json; `ip_address` varchar(45) (clamped to 45 chars); `user_agent` text; `created_at`.
- **`user_sessions`** (`schema.ts:866-877`): `user_id` FK cascade; `jti` varchar(255) UNIQUE; `device_id` varchar(100); `device_label`; `user_agent`; `ip_address`; `last_used_at`; `created_at`; `revoked_at`.
- **`web_push_subscriptions`** (`schema.ts:153-165`): `user_id`, `endpoint` text UNIQUE, `p256dh` text, `auth` varchar(255), `user_agent`, timestamps.
- **`dukuhs`** (`schema.ts:196-202`): `branch_id` FK cascade, `name` varchar(100).
- **`can_visits`** (`schema.ts:389-417`): `offline_id` varchar(100) with unique index; `assignment_id` FK set null; `period_year`, `period_month` NOT NULL; `purpose` varchar(20); `visited_at` NOT NULL; `outcome` varchar(20) default `'TIDAK_DIKUNJUNGI'`; `condition`; `received_at`; `received_by`; `reason_code`; `notes`.
- **`can_state_history`** (`schema.ts:433-470`): append-only ledger. `can_id` FK cascade; `lifecycle_status`; `physical_condition`; `physical_condition_source`; `branch_id` FK restrict; `effective_at` NOT NULL; `recorded_at` default now(); `can_version` int NOT NULL; `source_type` varchar(40); `source_id` varchar(120); `actor_id`; `reason_code`; `period_year`, `period_month`; `trigger_collection_id`, `trigger_assignment_id`. Unique `can_state_history_source_unq` (source_type, source_id, can_id). SQL-only CHECK `can_state_history_dimension_check` (`0020:111-114`).
- **`can_condition_proposals`** (`schema.ts:359-384`): `from_condition`, `to_condition`, `trigger_source` varchar(30), `reason_code` varchar(40), `reason_note`, `evidence_count`, `status` varchar(20) default `'PENDING'` (`PENDING`/`APPROVED`/`REJECTED`), `approved_by`, `approved_at`.
- **`period_drafts`** (`schema.ts:725-741`) and **`period_draft_items`** (`schema.ts:746-761`): assignment drafts. `status` enum `draft_status` `['DRAFT','APPROVED']`; unique `period_draft_period_branch_unq`.

### DB objects that exist only in SQL migrations

These are not in `schema.ts`: the 0004 RULEs; `ppk_signers_different_chk`; `branch_signers_different_chk`; `branches_kind_idx`; `can_visits_return_pending_idx` and `can_visits_received_by_users_fk`; `officers_dukuh_id_idx`; `assignments_id_can_officer_unq`; `collections_assignment_can_officer_fk`; `collections_source_visit_fk`, `collections_source_visit_base_unq`, `collections_source_visit_idx`; `assignments_task_period_idx`; `assignments_closure_outcome_idx`; `can_state_history_dimension_check`; `collections_needs_review_idx`.

---

## 2. MIGRATIONS

- **Folder:** `C:\Users\user\Documents\lazisnu\apps\backend\src\database\migrations\`, with `meta\_journal.json` and `meta\NNNN_snapshot.json`.
- **Naming:** `NNNN_snake_name.sql`.
  - 0000-0012 have drizzle-generated names (`0000_tired_toxin`).
  - 0013 onward are hand-written descriptive names (`0013_can_visit_outcome`, `0025_whatsapp_gateway_receipts`, `0038_web_push_subscriptions`).
- **Latest:** `0038_web_push_subscriptions.sql`. The journal entry is idx 38, `"when": 1796927238000`.
- **Journal gap:** idx 29 is missing (0028 goes straight to 0030); no 0029 file exists.
- **Snapshots:** only up to `0030_snapshot.json`. Migrations 0031-0038 were committed as hand-written SQL plus a hand-edited `_journal.json` plus a matching `schema.ts` edit (commits `402f7ae`, `68c2d6b`, `cdf8ef0`). No snapshot was generated.
- **How recent migrations are written:** idempotent, using `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, and `DO $$ ... EXCEPTION WHEN duplicate_object` blocks.
- **Orphan check:** `scripts\check-migration-orphans.js` fails if a `.sql` file is not in the journal (`pnpm db:check-orphans`, run at pre-commit and CI).
- **Applied by:** `drizzle-kit migrate` locally and in CI, and `src\database\migrate-cli.ts` in production (the production image has no drizzle-kit; it uses `DIRECT_URL || DATABASE_URL`).
- **Journal ordering rule** (`scripts\0008-journal-recon.sql:5-7`): never record a `created_at` larger than the next migration's `when`, or that migration is silently skipped.

**Migration 0004 (`0004_immutable_rule.sql`, 14 lines):** two rules, no trigger, no function.

```sql
CREATE OR REPLACE RULE disable_delete_koleksi AS
ON DELETE TO collections
DO INSTEAD NOTHING;

CREATE OR REPLACE RULE disable_update_nominal_koleksi AS
ON UPDATE TO collections
WHERE NEW.nominal <> OLD.nominal
DO INSTEAD NOTHING;
```

Consequences:
- Every DELETE on `collections` is silently discarded.
- An UPDATE that changes `nominal` is silently discarded; other column updates succeed.
- Tests must drop and recreate these rules to clean up (for example `withImmutableRulesDisabled` in `cosign.integration.test.ts:50-59`, and `ALTER TABLE collections DISABLE RULE` in `assignment-reopen.integration.test.ts:363`).
- The rules are not representable in `schema.ts`, so only the SQL migration creates them.

**Other append-only or immutability rules:**
- None at the DB level beyond 0004.
- By code and policy only: `can_state_history` is append-only; `ba_pdf_archives` rows are never deleted; `ba-pdfs/` R2 objects are never swept.
- `0030_gw19_drop_owner_phone.sql` takes an `ACCESS EXCLUSIVE` lock and raises if legacy numbers differ from `owner_whatsapp`.
- Hard prohibitions: `AGENTS.md:16` and `.agents\rules\rules.md:16-18` forbid any `DELETE` or `UPDATE` on `collections`; corrections are only INSERT with `submit_sequence + 1` and `alasan_resubmit`.

---

## 3. BA LIFECYCLE

Files:
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\cosign.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\ppkSubmissions.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\reopen.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\beritaAcara.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\baNumbering.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\mwcRecap.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\kunciPeriode.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\mobile\submissions.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\admin\branchSubmissions.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\admin\laporanMwc.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\admin\kunciPeriode.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\admin\signatures.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\admin\incidents.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\verify.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\mobile\roles.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\mobileRoles.ts`

### Endpoints (all mounted under `/v1`)

**PPK tier (`routes/mobile/submissions.ts`)**

| Method | Path | Roles | Lines |
|---|---|---|---|
| GET | `/mobile/submissions/signed-history` | PETUGAS | 57-69 |
| GET | `/mobile/submissions?year=&month=` | any authenticated with `officerId` | 73-100 |
| POST | `/mobile/submissions/:id/sign` | PETUGAS | 104-122 |
| POST | `/mobile/submissions/:id/countersign` | STAF_KEUANGAN | 126-144 |
| POST | `/mobile/submissions/:id/force-finalize` | ADMIN_RANTING | 148-165 |
| POST | `/mobile/submissions/:id/reopen` | ADMIN_RANTING, ADMIN_KECAMATAN | 169-186 |
| GET | `/mobile/submissions/:id/berita-acara` | PETUGAS, STAF_KEUANGAN, ADMIN_RANTING, ADMIN_KECAMATAN | 190-201 |
| GET | `/mobile/submissions/:id/pdf` | same four; 10/min | 204-218 |
| POST | `/mobile/submissions/:id/pdf/generate` | same four; 10/min | 223-237 |
| DELETE | `/mobile/submissions/:id/pdf` | same four; 30/min | 243-261 |
| GET | `/mobile/submissions/:id/pdf-versions` | same four | 265-277 |

**Ranting tier (`routes/admin/branchSubmissions.ts`)**

| Method | Path | Roles | Lines |
|---|---|---|---|
| GET | `/admin/branch-submissions?year=&month=` | ADMIN_RANTING, ADMIN_KECAMATAN, STAF_KEUANGAN | 55-118 |
| GET | `/admin/branch-submissions/:id` | ADMIN_RANTING, ADMIN_KECAMATAN | 121-157 |
| POST | `/admin/branch-submissions/:id/reopen` | ADMIN_RANTING, ADMIN_KECAMATAN | 162-179 |
| GET | `/admin/branch-submissions/:id/berita-acara` | the three read roles | 182-193 |
| GET | `/admin/branch-submissions/:id/pdf` | read roles; 10/min | 196-210 |
| GET | `/admin/branch-submissions/:id/pdf-versions` | read roles | 214-226 |
| POST | `/admin/branch-submissions/:id/pdf/generate` | read roles; 10/min | 232-246 |
| DELETE | `/admin/branch-submissions/:id/pdf` | read roles; 30/min | 253-271 |

**Related**

| Method | Path | Roles | File:lines |
|---|---|---|---|
| GET | `/admin/laporan-mwc?year=&month=` | ADMIN_KECAMATAN | `laporanMwc.ts:15-56` |
| POST | `/admin/kunci-periode` | ADMIN_KECAMATAN | `kunciPeriode.ts:17-45` |
| POST | `/admin/emergency-aggregates` | ADMIN_RANTING, ADMIN_KECAMATAN | `incidents.ts:37-61` |
| POST | `/admin/collections/manual` | ADMIN_RANTING, ADMIN_KECAMATAN | `incidents.ts:63-88` |
| DELETE | `/admin/signatures` | ADMIN_KECAMATAN | `signatures.ts:46-91` |
| GET | `/verify/ba?type=&id=&version=&hash=` | public; 30/min; returns `{ valid }` only | `verify.ts:12-32` |
| GET | `/mobile/keuangan/inbox`, `/mobile/keuangan/history` | STAF_KEUANGAN | `roles.ts:150-174` |
| GET | `/mobile/ranting/setoran` | ADMIN_RANTING | `roles.ts:178-189` |

The `pdf_url` field in responses is the R2 key, not a URL.

**Removed endpoints:** `POST /admin/branch-submissions/:id/sign` and `POST /mobile/branch-submissions/:id/countersign`.

### Request bodies (zod, all `.strict()`)

- `signSubmissionSchema` (`routes/mobile/schemas.ts:255-259`): `{ signature_png: string (min 100, base64), consent: boolean, expected_version?: int >= 1 }`.
- `forceFinalizePpkSchema` (263-266): `{ force_reason: string 5-255, expected_version? }`.
- `reopenSubmissionSchema` (272-275) and `reopenBranchSchema` (`routes/admin/schemas.ts:75-78`): `{ reason: string 10-255, expected_version? }`.
- `kunciPeriodeSchema` (84-87): `{ year, month }`.
- `emergencyAggregateSchema` (93-101): `{ officer_id, year, month, amount (int >= 1), reason: 'HP_HILANG' | 'KOREKSI_ADMIN', witness_user_id, note (10-255) }`.
- `purgeSignatureSchema` (66-69): `{ key, reason (5-255) }`.

### State machines

```
ppk_submissions:     DRAFT -> PPK_SIGNED -> FINAL
                                          FINAL -> DRAFT (reopen, version + 1)

branch_submissions:  DRAFT -> FINAL | FINAL_NOL   (service only, not routed)
                     (no row) -> FINAL_NOL         (kunciPeriode massal)
                     FINAL/FINAL_NOL -> DRAFT     (reopen, version + 1)
```

`tuntas` for a period is defined as all PPK BAs being FINAL (`periodState.ts:4-5`).

### Who signs (exact checks)

- **PPK sign** (`cosign.ts:176-251`).
  - `actor.role !== 'PETUGAS' || !actor.officerId` is rejected (`:182`).
  - The officer's `userId` must equal `actor.userId` (`:205`).
  - `signer_id` always comes from the session, never from the body.
  - Status must be `DRAFT`; a second sign is `CONFLICT` (`:208-210`).
- **PPK countersign** (`cosign.ts:264-424`).
  - `actor.role !== 'STAF_KEUANGAN' || !actor.branchId` is rejected (`:270`).
  - `assertPpkBendaharaScope` (`ppkSubmissions.ts:512-528`) requires role STAF_KEUANGAN and `branch_id === submission.branch_id`.
  - The countersigner must differ from the PPK signer (`cosign.ts:304-306`).
- **Force finalize** (`cosign.ts:440-467`, then `finalizePpkSubmission` at `ppkSubmissions.ts:326-506`).
  - Route gate is ADMIN_RANTING.
  - Requires `PPK_SIGNED` plus both signatures, and a reason of at least 5 characters.
  - In the service, PETUGAS (owner), STAF_KEUANGAN (same branch) and ADMIN_RANTING (same branch, with `forceReason`) pass the role gate (`:354-370`). STAF_KEUANGAN sending `forceReason` is rejected (`:360`).
- **Reopen** (`reopen.ts`): ADMIN_RANTING owning the branch or ADMIN_KECAMATAN in the district (`:125-155`). STAF roles cannot reopen.
- **Kunci periode and laporan MWC:** ADMIN_KECAMATAN only, re-checked in the service (`kunciPeriode.ts:132`, `mwcRecap.ts:95`).
- **Signature purge:** ADMIN_KECAMATAN in the owning district (`signatures.ts:61-63`).
- **Unrouted service functions:** `signBranchSubmission` (`cosign.ts:498`) requires STAF_KEUANGAN with `branch_id` equal to the row's; `countersignBranchSubmission` (`:620`) requires STAF_KEUANGAN with `branch_id` null and matching `district_id` (`assertMwcBendaharaScope`, `ppkSubmissions.ts:534-549`); `finalizeBranchSubmission` (`ppkSubmissions.ts:657`) requires ADMIN_RANTING.

### Rows written

**PPK sign**
1. Upload the PNG to R2 under `signatures/ppk/{submissionId}/ppk-{uuid}.png` (before the transaction).
2. In one transaction, `UPDATE ppk_submissions SET ppk_signer_id, ppk_signed_at, ppk_signature_url, status='PPK_SIGNED', updated_at WHERE id AND status='DRAFT' AND version=:readVersion`, checked via `.returning()` length (`cosign.ts:214-233`).
3. If the transaction fails, delete the R2 object.
4. After commit, best-effort `activity_logs` row with `action_type='PPK_SIGNED'`, `entity_type='ppk_submission'` (`:241-249`).

**PPK countersign** (one transaction, `cosign.ts:281-393`)
1. `pg_advisory_xact_lock` on `ppk-submission:{officerId}:{y}:{m}` (`ppkSubmissionLock.ts:8`).
2. `UPDATE` the three `bendahara_*` columns WHERE `status='PPK_SIGNED' AND version=:v`.
3. Count ACTIVE assignments for the officer and period.
4. If any remain, stop; the row stays `PPK_SIGNED` and the response adds `needs_force: true` and `active_left`.
5. If none remain: recompute totals (`computePpkTotals`, `ppkSubmissions.ts:75-111`); take a BA number if `ba_number` is null (`nextBaNumber`, an upsert on `ba_counters` with `RETURNING`, scope `'RANTING'`); then `UPDATE` totals, `status='FINAL'`, `finalized_at`, `finalized_by`, `reopened_until=NULL`, `ba_number`.
6. Extend `reopened_until` on the partner `branch_submissions` row if it is DRAFT with a non-null `reopened_until`.
7. After commit: audit `PPK_COUNTERSIGNED_FINAL` or `PPK_COUNTERSIGNED`, then `notifyPpkFinal` (push).

`version` is not incremented on FINAL.

**Period completeness is enforced at submission time:** `assertSubmissionOpen` (`collectionSubmission.ts:199-231`) throws `QR_ALREADY_SUBMITTED` (409) when the officer's PPK row is FINAL, unless the client-supplied `correctedAt` is not after `finalizedAt`.

**Kunci periode** (`kunciPeriode.ts:127-394`): inserts `branch_submissions` rows with `status='FINAL_NOL'`, all amounts 0, `variance_reason='KOREKSI_ADMIN'`, both signer column sets null, and a `ba_number` with scope `'MWC'`. This only happens for RANTING-kind branches with no row and no PPK rows, and only in the `KUNCI_KERAS` phase (after the 10th 00:00). It then sets `period_calendar` to `LOCKED`.

**BA numbering** (`baNumbering.ts:27-53`): format `NNN/BA/{roman month}/{year}`, for example `001/BA/IX/2026`. The sequence is per ranting (PPK BA) or per district (ranting BA), continuous across months. The number is assigned once at first FINAL and survives reopen.

### Reopen and re-sign (`reopen.ts`)

One transaction:
1. Insert a `ba_pdf_archives` row (tier, submission_id, version, pdf_key, pdf_hash, `content_hash`, status, archived_by, reopen_reason) with `ON CONFLICT DO NOTHING` (`:159-200`).
2. `UPDATE` to `status='DRAFT'`, `version = version + 1`, `finalized_at` and `finalized_by` null, all six signer columns null, `pdf_url` and `pdf_hash` null, `reopened_until = now + 48h`. `ba_number` is kept.
3. Contagion: if the partner branch row is FINAL or FINAL_NOL, archive it and apply the same reset (`:284-324`).
4. `period_calendar`: `LOCKED` becomes `DIBUKA_SEBAGIAN` (`:327-336`). It goes back to `LOCKED` only in the unrouted `countersignBranchSubmission`.

After commit: delete the signature objects from R2 best-effort (old PDF bytes are kept); audit `PPK_REOPENED` or `BRANCH_REOPENED`; `notifyReopen`. Reopening an already-open row that has `reopened_until` only extends the window and audits `REOPEN_WINDOW_EXTENDED`.

**Idempotency and versioning pattern:** every state change reads the row, then updates `WHERE id AND status = :expected AND version = :readVersion` with `.returning()`. Zero rows returned means `Errors.CONFLICT` (409). A client may also send `expected_version`, which is compared first (`CONFLICT` with `expected_version` and `current_version` in details). Re-signing after reopen is a fresh cycle on `version + 1`; old versions remain verifiable through `ba_pdf_archives`.

**Amount changes after FINAL:** not possible in place. Collections are immutable (new row with `submit_sequence + 1`, `resubmitCollection` at `collectionSubmission.ts:705-941`), and writes are blocked while the PPK row is FINAL. The path is reopen, resubmit, sign, countersign.

### Where the 30% share appears

- `utils\c1Math.ts:15-17`: `BISYAROH_PCT = 10`, `SHARE_PCT = 30`, `SHARE_TOLERANCE = 10_000`.
- `calcExpectedShare` (`:30-32`) is `Math.round((total - bisyaroh) * 30 / 100)`, that is, 30% of the amount after bisyaroh.
- `calcBisyaroh` is 10% of total, rounded up to the nearest 1,000.
- `BRANCH_FORMULA_SNAPSHOT` (`ppkSubmissions.ts:49-54`): `{ bisyaroh_pct: 10, share_pct: 30, share_base: 'sisa_setelah_bisyaroh', rounding: 'ceil_1000_bisyaroh' }`.
- `computeBranchAggregates` (`ppkSubmissions.ts:201-233`) and `ensureBranchSubmission` (`:235-309`) write `expected_share` and `share_variance` (`0 - expectedShare` on insert). `share_mwc` stays 0 unless a sign happens.
- `computeBranchFinalValues` (`:586-655`): requires `variance_reason` when `|variance| > 10,000`, except for `PROGRAM_MWC` branches (`:621-641`). `GABUNG_PERIODE` requires `linked_periods`.
- BA text label `'Share MWC (30%)'` (`beritaAcara.ts:296`).
- Rekap MWC (`mwcRecap.ts:90-202`, `GET /admin/laporan-mwc`): `kartu_ranting` carries `ekspektasi_share` and `share_mwc`; `kartu_program` has no share. Only FINAL and FINAL_NOL rows are counted (`:127`); flags are `BELUM_LAPOR`, `MASIH_DRAFT`, `SELISIH_TANPA_ALASAN`, `GABUNG_PERIODE`, `INSIDEN_HP_HILANG`, `INSIDEN_KOREKSI_ADMIN`, `MEMUAT_AGREGAT`.

Because the tier-2 sign routes are gone, `share_mwc` is never set to a non-zero value by any live path. The rekap reads the snapshots as they are.

---

## 4. PDF & FILES

Files:
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\baPdfService.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\beritaAcara.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\baTerbilang.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\bastLogo.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\r2.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\r2Cleanup.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\qrPdfService.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\qrPdfKeys.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\assets\fonts\calibri.ttf`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\assets\fonts\calibrib.ttf`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\assets\templates\ba-template-mwc.pdf`

**Library:** `pdf-lib` ^1.17.1 with `@pdf-lib/fontkit` ^1.1.1 for embedding TTF. `qrcode` ^1.5.3 is used for QR labels.

**No HTML templates.** PDFs are drawn in code, with builders that live beside the renderer:
- Text builders: `buildPpkBaText` (`beritaAcara.ts:169-238`) and `buildBranchBaText` (`:249-322`). They return typed objects `PpkBaText` and `BranchBaText` (`kind`, `title`, `form_code`, `ba_number`, `period`, `table[]`, `statements[]`, `signatures`, `draft_warning`).
- Form code: `BA_FORM_CODE = 'F-NUCARE/PYL-10 Rev. 0'` (`:104`).
- Title: `'BERITA ACARA SERAH TERIMA (BAST)'`.
- PPK table rows: `Total setoran`, `Bisyaroh (10%)`, `Bersih`, `Jumlah kaleng`, and optionally `Termasuk agregat darurat`. The handover statement uses `net_amount`.
- Branch table rows: `Total`, `Bisyaroh`, `Share MWC (30%)`, `Bersih`, `Kaleng`, plus a `PPK penyusun` list.
- Signer names are taken from the `users` table (`signerDisplayNames`), never typed in.
- Amounts in words come from `baTerbilang.ts` (`terbilangRupiah`).

**Fonts and template:**
- Calibri regular and bold are read once from `assets\fonts\` and embedded with `{ subset: true }` (`baPdfService.ts:103-134`).
- If the assets are missing, the renderer falls back to Helvetica.
- Page 1 is cloned from `assets\templates\ba-template-mwc.pdf` with `copyPages`; content starts at y=700 (`TEMPLATE_CONTENT_TOP`, `:53`).
- Without the template, a synthetic letterhead is drawn with a base64 PNG logo (`drawKop`, `:349-378`).
- A4, margin 48 pt. Metadata dates are fixed at 2026-01-01.

**Signature embedding** (`drawSignatures`, `:224-276`): the PNG bytes are fetched from R2 (`downloadFromR2`) and embedded with `embedPng`. They are scaled to fit 130x60 pt, aspect ratio preserved. PIHAK KEDUA is on the left, PIHAK PERTAMA on the right. A missing image prints `(belum ditandatangani)`; an unreadable one prints `(arsip coretan tidak terbaca)`.

**Output storage:**
- R2 under `ba-pdfs/{tier}/{submissionId}/v{version}-{uuid}.pdf` (`baPdfKey`, `:56-58`).
- Uploaded with `CacheControl: 'private'` (`storePdf`, `:538-570`), then `pdf_url` (the key) and `pdf_hash` (SHA-256 of the bytes) are written to the submission row.
- Generation is lazy and idempotent: `ensurePpkBaPdf` and `ensureBranchBaPdf` (`:572-673`) return the stored key and hash when both exist. They require FINAL (or FINAL_NOL for branch).
- `ensureBaNumber` (`:497-513`) backfills a number on legacy FINAL rows at first download.
- PDF bytes are not guaranteed identical across renders, so idempotency rests on the stored key and hash.

**Two hashes:**
- `pdf_hash` is the SHA-256 of the file.
- `content_hash` is `sha256(JSON.stringify({ type, snapshot }))` over canonical fields (`ppkContentSnapshot` `:416-446`, `branchContentSnapshot` `:448-478`).
- The QR payload is `/v1/verify/ba?type=&id=&version=&hash=` (`beritaAcara.ts:23-30`).
- `verifyBaRecord` (`:686-726`) checks the live row when the version matches, otherwise `ba_pdf_archives`. It returns false for non-FINAL.

**Serving and download authorization:**
- Download never streams from the API. `getBaDownload` (`cosign.ts:976-1003`) runs `resolveBaTarget` (access check plus FINAL check, `:935-969`), ensures the PDF, then returns a presigned URL with `BA_DOWNLOAD_URL_TTL_SECONDS = 600` (`:921`).
- Response: `{ download_url, expires_in_seconds, pdf_hash, reused }`.
- Every generate, download and delete writes an audit row (`BA_PDF_GENERATED`, `BA_DOWNLOADED`, `BA_PDF_DELETED`).
- `deleteBaPdf` (`:1049-1086`) removes the R2 object and nulls `pdf_url` and `pdf_hash`. It refuses keys outside `ba-pdfs/`.
- Read access rules: `assertPpkBaAccess` (`cosign.ts:758-779`) and `assertBranchBaAccess` (`:786-805`). PETUGAS sees only their own PPK BA; STAF_KEUANGAN and ADMIN_RANTING are branch-scoped; ADMIN_KECAMATAN is district-scoped; STAF_PENGUMPULAN cannot read BAs.

**Storage backend:** Cloudflare R2 through `@aws-sdk/client-s3` with the S3 presigner (`r2.ts`).
- The bucket is private. Env vars: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`.
- If unconfigured, every R2 call returns null or false rather than throwing (`:21-40`). Signature upload then fails with `INTERNAL_ERROR`.
- There is no local-disk storage and no multipart plugin (`@fastify/multipart` is not a dependency).

**Upload limits and MIME checks (the only upload in the system is the signature):**
- Base64 PNG inside the JSON body.
- `SIGNATURE_MAX_BYTES = 50 * 1024` (`cosign.ts:61`).
- Magic bytes `89 50 4E 47` are checked (`parseSignaturePng`, `:71-89`), with a base64 round-trip check.
- Uploaded as `image/png` with `cacheControl: 'private'`.
- Key: `signatures/{tier}/{submissionId}/{role}-{uuid}.png`, where role is `ppk`, `bendahara`, `ranting` or `mwc-bendahara`.
- No `bodyLimit` is set on these routes, so Fastify's default of 1 MiB applies. The only custom limit is 4 MiB on `/v1/internal/whatsapp-gateway/history-sync` (`whatsappGatewayDirectory.ts:138`).
- `officers.photo_url` is accepted as a URL string (`z.string().url()`), not uploaded.

**Other R2 prefixes:** `qr-pdfs/` (deterministic keys, `qrPdfKeys.ts:20-36`) for QR label PDFs, served by presigned URL (default 3600 s). The sweeper `sweepQrPdfs` (`r2Cleanup.ts`) deletes only `qr-pdfs/` objects older than 7 days and never touches `ba-pdfs/`.

---

## 5. AUTHORIZATION

Files:
- `C:\Users\user\Documents\lazisnu\apps\backend\src\middleware\auth.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\middleware\ownership.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\utils\role-scope.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\utils\scope.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\periodState.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\admin\index.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\mobile\index.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\laporan.ts`

**Authentication:** `authenticate` (`auth.ts:34-80`) is a `preHandler` hook. It verifies HS256 JWT and checks the user is still active. It sets `request.currentUser` as `JWTPayload { userId, role, officerId?, branchId?, districtId?, did? }` (`:10-19`).
- It is registered per plugin: `fastify.addHook('preHandler', authenticate)` in `admin/index.ts:27` and `mobile/index.ts:13`, and in `laporan.ts:37`.
- `auth.ts` registers its own hooks.
- `/v1/scheduler` uses the `x-internal-api-key` header instead.
- `/v1/verify/ba` and `/v1/mobile/version` are public.

**Role check:** `authorize(...allowedRoles)` (`auth.ts:83-103`) is used as `{ preHandler: [authorize('A', 'B')] }`. A role miss returns 403 `FORBIDDEN`. Routes reuse gate constants:
- `rantingOrKec` = ADMIN_RANTING, ADMIN_KECAMATAN
- `kecamatan` = ADMIN_KECAMATAN
- `managerOnly` = ADMIN_KECAMATAN, ADMIN_RANTING
- `stafOnly` = STAF_PENGUMPULAN, STAF_KEUANGAN (`periodDrafts.ts:19`)
- `baReadRoles` = ADMIN_RANTING, ADMIN_KECAMATAN, STAF_KEUANGAN

Several mobile routes have no `authorize` and rely on an `officerId` check in the handler (`GET /mobile/submissions`, `POST /mobile/collections`).

**There is no generic helper that denies final or approve actions to STAF roles.** Enforcement is explicit in each place:
- Route allowlists as above.
- In-service role checks (`if (actor.role !== ...') throw Errors.FORBIDDEN`): `cosign.ts:182, 270, 504, 626`; `ppkSubmissions.ts:354-370, 666`; `reopen.ts:125-155`; `kunciPeriode.ts:132`; `mwcRecap.ts:95`; `periodDrafts.ts:112, 550, 589`.
- STAF_PENGUMPULAN cannot finalize or countersign. STAF_KEUANGAN can countersign (which finalizes when no ACTIVE tasks remain) but cannot force, reopen, kunci-periode or read rekap MWC.
- `/v1/laporan/*` is limited to ADMIN_KECAMATAN and ADMIN_RANTING (`laporan.ts:38`), so STAF_KEUANGAN cannot read those reports.

**Branch scope enforcement:**
- `getRoleScope(user, tableAlias)` (`role-scope.ts:15-43`, async) returns a Drizzle condition for list queries. Callers: `routes/admin/assignments.ts`, `officers.ts`, `canProposals.ts`, `services/canService.ts`, `services/periodDrafts.ts`.
  - ADMIN_RANTING, and STAF roles with a `branchId`, get `eq(alias.branchId, user.branchId)`.
  - ADMIN_KECAMATAN, and STAF roles with a `districtId`, get `eq(alias.districtId, ...)` or `inArray(alias.branchId, districtBranchIds)`.
  - It returns `undefined` when the table has neither column, which means no filter.
- A second `getRoleScope` in `utils\scope.ts:21-44` returns `{ branchIds, districtIds, officerId }`. It ignores STAF roles and has no production callers. Do not use it.
- `assertBranchAccess`, `assertDistrictAccess`, `assertCollectionAccess`, `assertDukuhAccess` (`ownership.ts:23-135`) are per-record guards called inside handlers. `assertBranchAccess` treats STAF roles like ADMIN_RANTING.
- `scopeForUser` (`periodState.ts:80-92`) gives PETUGAS an officer scope, then falls back to branch, then district.
- Admin list routes also scope inline (for example `branchSubmissions.ts:76-86`).

**PETUGAS own-data enforcement:**
- `officerId` comes from the JWT.
- `validateAssignmentForSubmit` (`collectionSubmission.ts:282-310`) requires `row.officerId === officerId`.
- `signPpkSubmission` requires `officer.userId === actor.userId`.
- `assertCollectionAccess` (`ownership.ts:95-99`) requires `collection.officerId === ctx.officerId`.
- `resubmitCollection` returns `COLLECTION_NOT_FOUND` when `requiredOfficerId` does not match (`:723-725`).

**Scheduler guard** (`routes/scheduler.ts:50-73`): returns 503 if `INTERNAL_API_KEY` is unset, 403 on mismatch, and audits `SCHEDULER_MISMATCH`.

---

## 6. IDEMPOTENCY & OFFLINE SYNC FOR COLLECTIONS

Files:
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\mobile\collections.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\mobile\sync.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\mobileSyncService.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\collectionSubmission.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\collectionCorrectionService.ts`

**Ids and keys:**
- `collections.id` is server-generated.
- The client idempotency key is `offline_id` varchar(100), with a UNIQUE constraint (`collections_offline_id_unique`).
- `offline_payload_hash` varchar(64) is a SHA-256 over `[assignmentId, canId, nominal, collectedAt ISO, condition, physicalCondition, visitOutcome|null, resultOutcome?]` (`hashCollectionOperationPayload`, `collectionSubmission.ts:399-425`). `resultOutcome` is appended only when present, to keep old queues compatible.
- `correction_operation_id` varchar(100) UNIQUE is the idempotency key for resubmits; `correction_source_id` points at the corrected row.
- `can_visits.offline_id` has a unique index (`can_visits_offline_id_unq`).
- `submit_sequence` is a per-(assignment, can) version counter, not a device sequence. Unique index `collection_assignment_can_sequence_unq`. "Latest" means max sequence for that pair (`getLatestCollectionCondition`, `:262-273`).
- **There is no per-device sequence number.** Device identity is the JWT `did` claim, `user_sessions.device_id`, and `collections.device_info` json `{ model, os_version, app_version }`.

**Single submit:** `POST /v1/mobile/collections` (`collections.ts:169-415`).
1. If `offline_id` exists and the stored row is identical (officer, assignment, can, nominal, payload hash, `collected_at`, visit consistency), respond 200 `{ id, offline_id, sync_status: 'ALREADY_SYNCED', message }` (`:187-227`).
2. If it exists but differs, respond 409 `OPERATION_ID_CONFLICT`.
3. Otherwise a transaction: validate the assignment, lock the can row, `submitCollection` (INSERT with `submit_sequence: 1`), optional `can_visits` insert, `evaluateEmptyStreakForCan`. Success responds 201 `{ id, sync_status: 'COMPLETED', whatsapp_status, message }`.
4. On any error, if a replay winner is proven identical, respond `ALREADY_SYNCED`. A post-commit confirmation failure (`CollectionConfirmationError`) stays FAILED. Otherwise 23505 becomes 409 `OPERATION_ID_CONFLICT` (`:355-413`).
5. A first submit for a pair that already has `submit_sequence = 1` throws `QR_ALREADY_SUBMITTED` (409).

**Batch sync:** `POST /v1/mobile/collections/batch` (`sync.ts:12-62`).
- Body `{ collections: [...] }` with 1 to 500 items; `offline_id` is required per item (`batchCollectionItemSchema`, `schemas.ts:175-210`).
- Items are validated in isolation; a bad item becomes a FAILED result with `error_type: 'VALIDATION'` and `can_retry: false` without failing the batch.
- Per item, `processSyncItem` (`mobileSyncService.ts`) does the duplicate check, then `compareCommittedBatchItem` returns MATCH, CONFLICT or FORBIDDEN, then one transaction per item.
- Response: `{ total, succeeded, failed, results: BatchItemResult[] }`, where `BatchItemResult` is `{ offline_id, server_id?, status: 'COMPLETED' | 'ALREADY_SYNCED' | 'FAILED', error?, error_code?, error_type?: 'VALIDATION' | 'SERVER', can_retry? }` (`:56-64`). Classification is by `AppError.code` and `isRetryable` (`:78-90`).

**Conflict handling:**
- Row locks: `lockCanRow` (SELECT ... FOR UPDATE on `cans`).
- Advisory locks: `pg_advisory_xact_lock` on the operation id for resubmits (`collectionSubmission.ts:733`) and on `ppk-submission:{officer}:{y}:{m}` for all submit, resubmit, skip and finalize paths.
- Optimistic revision for visits: `assignment_updated_at` is compared with `assignments.updated_at`; mismatches give 409 `VISIT_REVISION_REQUIRED` or `VISIT_ASSIGNMENT_CHANGED` (`:313-322`).
- Resubmit replay: the same `operation_id` with the same source, officer, nominal and reason returns `replayed: true`; a different payload gives `CONFLICT` (`:737-750`). The new row's `offline_id` is `{old}-rev-{n}`.
- `POST /mobile/collections/:id/resubmit` takes `{ nominal (1..10,000,000), alasan_resubmit (>= 5 chars), operation_id?, corrected_at? }` (`schemas.ts:221-232`). The 24-hour correction window applies only when `corrected_at` is sent.
- `GET /mobile/sync/status` returns `{ pending_count, last_sync_at, oldest_pending }`.

---

## 7. API CONVENTIONS IN PRACTICE

Files:
- `C:\Users\user\Documents\lazisnu\apps\backend\src\app.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\utils\response.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\utils\AppError.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\utils\errorCatalog.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\utils\dbErrorMessages.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\utils\serializer.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\utils\pagination.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\auditLogService.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\middleware\audit-logger.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\jest.config.js`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\test-setup.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\__tests__\helpers\app-helper.ts`
- `C:\Users\user\Documents\lazisnu\packages\shared-types\src\index.ts`

**Stack:** Fastify ^5.12, `@fastify/jwt`, `@fastify/rate-limit`, `@fastify/cors`, zod ^4.6.6, Drizzle ^0.45 with the `postgres` (postgres-js) driver. Swagger UI at `/docs` outside production and test.

**Route registration** (`app.ts:309-320`): `server.register(xRoutes, { prefix: '/v1/...' })` onto plugin functions `export async function xRoutes(fastify)`. Inside, `fastify.get|post|put|patch|delete(path, { preHandler, config: { rateLimit } }, handler)`. Paths are kebab-case for multiword segments and fields are snake_case. Add new admin sub-routers in `routes/admin/index.ts` (register call plus import).

**Handler pattern:**
- `const user = request.currentUser!`, then `actorOf(request)` to build a `SubmissionActor { userId, role, branchId, districtId, officerId }` (`ppkSubmissions.ts:39-45`).
- `ctxOf(request)` gives `{ ipAddress, userAgent }`.
- `body = someSchema.parse(request.body)` inside `try`.
- `sendSuccess(reply, data, statusCode = 200)`.
- The catch block calls a local `sendAppError(reply, error, fastify.log)`, which is duplicated per file.

**Validation:** zod only; there are no Fastify JSON schemas. Schemas are in `routes/admin/schemas.ts` and `routes/mobile/schemas.ts`, mostly `.strict()`. Query params are parsed with `z.coerce.number()`. Errors are caught in the handler or fall to the global handler as 400 `VALIDATION_ERROR` with `details: issues`.

**Response envelope** (`response.ts`):
- Success: `{ success: true, data }`. `data` goes through `serializeOutput`, which converts camelCase keys to snake_case and BigInt to Number (`serializer.ts:35-60`).
- Error: `{ success: false, error: { code, message, details? } }`.
- The type is `ApiResponse<T>` in `packages\shared-types\src\index.ts:645-653`.
- Creates return 201 in some places (`incidents.ts:56`, `collections.ts:354`) and 200 in others.
- A null data result is sent as `{ success: true }`.

**Errors:**
- `AppError(code, message, statusCode = 500, isRetryable = false, details?)`.
- Catalog in `errorCatalog.ts`. Common codes and statuses:

| Code | Status |
|---|---|
| `VALIDATION_ERROR` | 400 |
| `NOT_LATEST` | 400 |
| `COLLECTION_NOT_FOUND` | 404 |
| `ASSIGNMENT_INVALID` | 403 |
| `FORBIDDEN`, `FORBIDDEN_SCOPE`, `QR_NOT_ASSIGNED` | 403 |
| `QR_ALREADY_SUBMITTED`, `CONFLICT`, `QR_WRONG_PERIOD`, `QR_PERIOD_CLOSED` | 409 |
| `REFRESH_REVOKED` | 401 |
| `OTP_TOO_MANY_ATTEMPTS` | 429 |
| `ACCOUNT_LOCKED` | 423 |
| `WA_SEND_FAILED` | 502 |
| `INTERNAL_ERROR` | 500 |

- Codes thrown as raw strings, not in the catalog: `OPERATION_ID_CONFLICT` (409), `VISIT_REVISION_REQUIRED` (409), `VISIT_ASSIGNMENT_CHANGED` (409), `SCOPE_MISSING` (400), `PHYSICAL_RETURN_REQUIRED` (400), `NOT_CONFIGURED` (503), `WA_RETENTION_DISABLED` (503).
- Global handler (`app.ts:178-306`) orders checks as: AppError, ZodError, Fastify validation, SyntaxError, rate limit (429 `TOO_MANY_REQUESTS`), JWT (401 `UNAUTHORIZED`), database translation, then a sanitized 500 `INTERNAL_ERROR`.
- Database translation (`dbErrorMessages.ts:91-131`): 23503 gives 409 `DATA_IN_USE`; 23505 gives 409 `DUPLICATE_DATA`; 23502, 23514 and 22P02 give 400 `VALIDATION_ERROR`; 40001 and 40P01 give 409 `CONFLICT` (retryable). Constraint names map to specific messages.

**Pagination** (`pagination.ts`): `page` and `limit` query params (default 10, max 100). Data shape: `{ items, pagination: { page, limit, total, total_pages } }`. Used by `cans`, `officers`, `assignments`, `canProposals`, `wa`, `userAccounts`. Other lists are unpaginated period arrays.

**Rate limits:** global 200 per minute per IP, plus a system-wide breaker at 3000 per minute (`app.ts:113-132`). Per-route overrides live in `config.rateLimit`.

**Soft delete:** no `deleted_at` column. It is `is_active = false` on `users` and `officers`, and lifecycle `DIKEMBALIKAN` on `cans`.
- `DELETE /admin/officers/:id` deactivates the officer and its user; `?permanent=true` hard-deletes the user (cascade) (`officers.ts:349-386`).
- `DELETE /admin/cans/:id` requires `physical_returned=true` and marks the can returned; `permanent=true` hard-deletes behind guards (`cans.ts:126-166`).
- Routes set `request.auditContext = { oldData, newData }` for the audit hook.

**Audit:**
- `insertActivityLog(input, client = db)` (`auditLogService.ts:85-98`). It accepts a transaction so audit can be atomic with the business write (`collectionSubmission.ts:653-670`), or run after commit wrapped in try/catch.
- It redacts sensitive keys and converts BigInt to Number.
- The global `onResponse` hook `auditLogger` (`audit-logger.ts:13-84`) logs every successful POST, PUT, PATCH and DELETE as `action_type = "METHOD /route/template"`. It skips `/v1/auth` except sessions. It also logs 401 as `AUTH_FAILED` and 403 as `AUTH_FAILED` or `OWNERSHIP_DENIED` (the latter when the code is `FORBIDDEN_SCOPE`).

**Tests:**
- Framework: Jest 30 with `ts-jest`, `testEnvironment: node`, `testTimeout: 30000`, `forceExit: true` (`jest.config.js`).
- Unit tests are colocated in `__tests__` next to `src\services`, `src\middleware` and `src\utils` (`pnpm test:unit`, `--runInBand`). Naming is `*.test.ts`, with some `*.unit.test.ts` and `*.integration.test.ts`.
- Route integration tests live in `src\routes\__tests__`, `src\routes\admin\__tests__` and `src\routes\mobile\__tests__` (`pnpm test:integration`, `NODE_ENV=test`). Many service tests in `services\__tests__` with the `.integration` suffix also hit the real database under `test:unit`.
- Database strategy: a real PostgreSQL `lazisnu_test` with real migrations applied.
  - Env comes from `.env.test`, loaded by `src\test-setup.ts`.
  - CI (`C:\Users\user\Documents\lazisnu\.github\workflows\ci.yml:327-387`) uses a `postgres:16` service and runs `pnpm --filter lazisnu-backend db:migrate` before tests.
  - Locally, `scripts\db-sync-test.sh` (`pnpm db:reset-test`) drops and recreates the schema, then migrates.
  - No pglite, no schema mocks.
- Redis: `ioredis-mock` when `REDIS_URL` is unset (`config\redis.ts:5-18`); CI sets a real Redis.
- R2: mocked per file with `jest.mock('../r2', ...)`.
- Route tests use Supertest against `buildApp()` through `getApp()`, `resetApp()` and `closeApp()` in `app-helper.ts`.
- Fixtures are created per test with distinctive emails and branch codes and cleaned in `afterAll`, deleting `activity_logs` first.

---

## 8. BACKGROUND WORK

Files:
- `C:\Users\user\Documents\lazisnu\apps\backend\src\index.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\worker.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\queues.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\workers\whatsapp.worker.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\routes\scheduler.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\config\redis.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\config\database.ts`
- `C:\Users\user\Documents\lazisnu\apps\backend\src\services\notifications.ts`

**There is no in-process cron or job scheduler.** `index.ts:36-37`: "Job scheduler dihapus per D-06". Periodic work is expected from an external cron calling HTTP endpoints:

- `/v1/scheduler/*` (`routes\scheduler.ts`), guarded by `x-internal-api-key`.
- Endpoints: `POST /generate-tasks`, `POST /prepare-draft`, `POST /calculate-summaries`, `GET /stats`, `POST /notifikasi-sapu`, `POST /cleanup-qr-pdfs`, `POST /rekonsiliasi-whatsapp`, `POST /retensi-whatsapp`.
- Schedules exist only as comments in the code: WhatsApp reconciliation every 5 minutes, QR cleanup daily at 03:30 WIB, `notifikasi-sapu` daily at 07:00 WIB.
- I found no crontab or `.cron` file in the repo for these. If pentasyarufan needs deferred or periodic work, it must either add a BullMQ queue (the documented pattern) or a new `/v1/scheduler` endpoint plus a cron entry outside the repo.

**Queue infrastructure:** BullMQ ^6.3 on ioredis.
- One queue, `'whatsapp-notifications'` (`queues.ts:5-16`), with `attempts: 10` and exponential backoff from 3 s.
- Job name `'send-notification'`, jobId `collection-{collectionId}`.
- The worker (`workers\whatsapp.worker.ts:13-73`) runs in the API process when `whatsappWorkerEnabled` (`index.ts:25-28`). That is off in development by default and on elsewhere. It can also run standalone via `src\worker.ts`. Concurrency is 1, limited to 2 jobs per second.
- In production and staging the worker only hands off to the external gateway (`WA_GATEWAY_QUEUE_URL`); direct provider sending is disabled there.
- `sendWhatsAppNotification` is called after the collection commit and must not fail the request (`collections.ts:328-347`).
- Push notifications (FCM and Web Push) are sent inline, not queued (`notifications.ts:213` `dispatchNotif`, never throws).

**Redis:** `ioredis` when `REDIS_URL` is set; otherwise `ioredis-mock`, except that production exits if it is unset (`config\redis.ts:9-14`).

**Transactions:** `db.transaction(async (tx) => { ... })` on the postgres-js driver (`config\database.ts:43`).
- No isolation level is ever set, so it is the default READ COMMITTED.
- Pool: `max: 20`, `idle_timeout: 20`, `max_lifetime: 1800`, `connect_timeout: 10`, with `prepare: false` on the Supavisor transaction pooler (`:33-41`).
- About 50 call sites; the heaviest are `routes\admin\assignments.ts`, `canService.ts`, `routes\mobile\tasks.ts`, `ppkSubmissions.ts` and `cosign.ts`.
- Shared transaction type: `DbOrTx = PgTransaction<...> | typeof db` (`ppkSubmissions.ts:69`). Helper signatures accept either.
- Locking:
  - Row locks with `.for('update')`: `lockCanRow` (`canStateHistory.ts:91-99`), assignments, officers, `notifications`.
  - Advisory transaction locks `pg_advisory_xact_lock(hashtextextended(key, 0))`, keyed on:
    - `ppk-submission:{officerId}:{y}:{m}` (`ppkSubmissionLock.ts:8`);
    - `branch-submission:{branchId}:{y}:{m}` (`ppkSubmissions.ts:244`);
    - a correction `operationId`;
    - an fcm token;
    - a web-push endpoint.
  - Optimistic concurrency: `WHERE version = :v` plus `.returning()` length, giving `CONFLICT`.
  - Inserts that must be race-safe use `.onConflictDoNothing({ target: uniqueCols }).returning()` followed by a re-read of the winner (`ensurePpkSubmissionTx`, `:159-185`).
  - Audit and notifications: audit that must roll back with the write is passed `tx`; everything else runs after commit in try/catch, and notifications run after commit. R2 writes happen outside the transaction, with best-effort cleanup on failure (`cosign.ts:191-239`).
