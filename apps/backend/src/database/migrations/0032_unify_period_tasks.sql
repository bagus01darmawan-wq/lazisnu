-- Penyatuan tugas penjemputan/kunjungan menjadi satu tugas logis per kaleng
-- per periode. Additive dan idempotent: baris assignment lama tidak dihapus,
-- `kind` tetap disimpan sebagai provenance historis.

-- ─── Hasil eksplisit Berisi/Kosong pada koleksi ────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'collection_result_outcome') THEN
    CREATE TYPE "public"."collection_result_outcome" AS ENUM ('BERISI', 'KOSONG');
  END IF;
END $$;

ALTER TABLE "collections"
  ADD COLUMN IF NOT EXISTS "result_outcome" "collection_result_outcome" DEFAULT 'BERISI' NOT NULL;

ALTER TABLE "collections"
  ADD COLUMN IF NOT EXISTS "physical_condition" varchar(20);

ALTER TABLE "collections"
  ADD COLUMN IF NOT EXISTS "lifecycle_status_at_collection" varchar(20);

ALTER TABLE "collections"
  ADD COLUMN IF NOT EXISTS "empty_streak_eligible" boolean DEFAULT true NOT NULL;

-- Data lama: nominal 0 adalah Kosong; bernominal positif adalah Berisi.
UPDATE "collections"
SET "result_outcome" = 'KOSONG'
WHERE "nominal" = 0 AND "result_outcome" <> 'KOSONG';

UPDATE "collections"
SET "result_outcome" = 'BERISI'
WHERE "nominal" > 0 AND "result_outcome" <> 'BERISI';

-- ─── Alasan tindakan pada kunjungan ────────────────────────────────────────
ALTER TABLE "can_visits"
  ADD COLUMN IF NOT EXISTS "reason_code" varchar(40);

-- ─── Identitas tugas logis (kaleng, periode) ───────────────────────────────
CREATE TABLE IF NOT EXISTS "period_can_tasks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "can_id" uuid NOT NULL REFERENCES "cans"("id") ON DELETE CASCADE,
  "period_year" integer NOT NULL,
  "period_month" integer NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "period_can_tasks_can_period_unq"
  ON "period_can_tasks" ("can_id", "period_year", "period_month");

INSERT INTO "period_can_tasks" ("can_id", "period_year", "period_month")
SELECT DISTINCT "can_id", "period_year", "period_month"
FROM "assignments"
ON CONFLICT ("can_id", "period_year", "period_month") DO NOTHING;

ALTER TABLE "assignments"
  ADD COLUMN IF NOT EXISTS "task_id" uuid REFERENCES "period_can_tasks"("id") ON DELETE SET NULL;

UPDATE "assignments" a
SET "task_id" = t."id"
FROM "period_can_tasks" t
WHERE a."task_id" IS NULL
  AND a."can_id" = t."can_id"
  AND a."period_year" = t."period_year"
  AND a."period_month" = t."period_month";

-- Satu segmen aktif per tugas logis.
CREATE UNIQUE INDEX IF NOT EXISTS "assignments_task_active_unq"
  ON "assignments" ("task_id")
  WHERE "status" = 'ACTIVE' AND "task_id" IS NOT NULL;

-- Indeks jenis tugas lama tidak lagi menjadi aturan bisnis. Satu kaleng boleh
-- punya banyak baris VISIT historis/transfer; yang dijaga adalah satu ACTIVE
-- per kaleng/periode (indeks 0015).
DROP INDEX IF EXISTS "assignments_visit_period_unq";
DROP INDEX IF EXISTS "assignments_kind_period_idx";

CREATE INDEX IF NOT EXISTS "assignments_task_period_idx"
  ON "assignments" ("task_id", "period_year", "period_month", "status");
