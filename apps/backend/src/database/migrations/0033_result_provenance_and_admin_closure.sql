-- Jejak hasil historis dan penutupan tugas oleh admin.
-- Additive; tidak mengubah transaksi, ledger, atau dokumen yang sudah ada.

-- Koleksi dasar untuk Kosong lama yang berasal dari can_visits.
ALTER TABLE "collections"
  ADD COLUMN IF NOT EXISTS "source_visit_id" uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'collections_source_visit_fk'
  ) THEN
    ALTER TABLE "collections"
      ADD CONSTRAINT "collections_source_visit_fk"
      FOREIGN KEY ("source_visit_id") REFERENCES "can_visits"("id")
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "collections_source_visit_unq"
  ON "collections" ("source_visit_id")
  WHERE "source_visit_id" IS NOT NULL;

-- Penutupan tugas oleh admin (bukan hasil petugas).
ALTER TABLE "assignments"
  ADD COLUMN IF NOT EXISTS "closure_outcome" varchar(40);

ALTER TABLE "assignments"
  ADD COLUMN IF NOT EXISTS "closure_source_id" uuid;

ALTER TABLE "assignments"
  ADD COLUMN IF NOT EXISTS "closed_by" uuid REFERENCES "users"("id");

ALTER TABLE "assignments"
  ADD COLUMN IF NOT EXISTS "closure_reason" varchar(40);

ALTER TABLE "assignments"
  ADD COLUMN IF NOT EXISTS "closed_at" timestamp;

CREATE INDEX IF NOT EXISTS "assignments_closure_outcome_idx"
  ON "assignments" ("closure_outcome", "period_year", "period_month");
