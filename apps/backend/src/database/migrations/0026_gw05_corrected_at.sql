ALTER TABLE "collections" ADD COLUMN "corrected_at" timestamp;--> statement-breakpoint
UPDATE "collections" SET "corrected_at" = "submitted_at" WHERE "submit_sequence" > 1 AND "corrected_at" IS NULL;
