-- Do not guess which account is still using a shared installation. Only
-- ambiguous push bindings are reset; an active APK can register again.
LOCK TABLE "users" IN SHARE ROW EXCLUSIVE MODE;--> statement-breakpoint
WITH duplicates AS (
  SELECT "fcm_token"
  FROM "users"
  WHERE "fcm_token" IS NOT NULL
  GROUP BY "fcm_token"
  HAVING COUNT(*) > 1
)
UPDATE "users" AS u
SET "fcm_token" = NULL
FROM duplicates AS d
WHERE u."fcm_token" = d."fcm_token";--> statement-breakpoint
CREATE UNIQUE INDEX "users_fcm_token_unique" ON "users" ("fcm_token") WHERE "fcm_token" IS NOT NULL;
