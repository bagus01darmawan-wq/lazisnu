-- Exclude concurrent legacy writes between checking data and dropping the column.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
LOCK TABLE "cans" IN ACCESS EXCLUSIVE MODE;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "cans"
    WHERE nullif(btrim("owner_phone"), '') IS NOT NULL
      AND btrim("owner_phone") IS DISTINCT FROM btrim("owner_whatsapp")
  ) THEN
    RAISE EXCEPTION 'GW-19: a legacy owner number differs from owner_whatsapp; review before dropping owner_phone'
      USING ERRCODE = 'check_violation';
  END IF;
END;
$$;--> statement-breakpoint
ALTER TABLE "cans" DROP COLUMN "owner_phone";
