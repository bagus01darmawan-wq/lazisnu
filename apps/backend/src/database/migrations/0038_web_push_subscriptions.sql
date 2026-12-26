-- Batch 12: langganan Web Push browser (VAPID) untuk semua peran PWA.
-- Additive; token FCM Android di users.fcm_token tidak disentuh.
CREATE TABLE IF NOT EXISTS "web_push_subscriptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "endpoint" text NOT NULL,
  "p256dh" text NOT NULL,
  "auth" varchar(255) NOT NULL,
  "user_agent" varchar(255),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "web_push_subscriptions_endpoint_unq"
  ON "web_push_subscriptions" ("endpoint");

CREATE INDEX IF NOT EXISTS "web_push_subscriptions_user_idx"
  ON "web_push_subscriptions" ("user_id");
