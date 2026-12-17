ALTER TABLE "assignments" ADD COLUMN "requires_visit_revision" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Backfill persisted reopen history; notes may have been overwritten by a
-- subsequent skip, so also consult successful reopen audit entries.
UPDATE "assignments" SET "requires_visit_revision" = true
WHERE "notes" LIKE '%Diaktifkan kembali oleh petugas pada %'
   OR "id" IN (
     SELECT "entity_id" FROM "activity_logs"
     WHERE "action_type" = 'POST /v1/mobile/assignments/:id/reopen'
       AND "new_data"->>'status' = 'ACTIVE'
   );
