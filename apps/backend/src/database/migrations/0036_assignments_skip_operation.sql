ALTER TABLE "assignments" ADD COLUMN "skip_operation_id" uuid;
--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "skip_base_revision" varchar(24);
