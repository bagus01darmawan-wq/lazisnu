ALTER TABLE "notifications" ADD COLUMN "gateway_terminal_status" varchar(16);--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "gateway_had_unknown" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "gateway_late_submitted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "gateway_attempts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "gateway_poll_attempted_at" timestamp;--> statement-breakpoint
CREATE INDEX "notifications_wa_retention_idx" ON "notifications" ("collection_id", "created_at") WHERE "message_template" = 'collection_receipt' AND "collection_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "notifications_wa_monitor_poll_idx" ON "notifications" ("gateway_poll_attempted_at", "created_at") WHERE "gateway_request_id" IS NOT NULL AND "gateway_branch_id" IS NOT NULL;
