ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "gateway_request_id" uuid;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "gateway_branch_id" uuid;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "gateway_payload_hash" varchar(64);
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "gateway_delivery_status" varchar(32);
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "gateway_checked_at" timestamp;
CREATE UNIQUE INDEX IF NOT EXISTS "notifications_gateway_request_id_unique" ON "notifications" ("gateway_request_id");
