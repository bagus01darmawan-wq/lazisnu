#!/usr/bin/env bash
# Apply 0036 from the audit base, seed historical fixtures, then upgrade to 0037.
# Requires a dedicated EMPTY, local PostgreSQL database named pwa241_upgrade_*.
set -euo pipefail
cd "$(dirname "$0")/.."
export DATABASE_URL=${PWA_MIGRATION_TEST_DB:?Set PWA_MIGRATION_TEST_DB to a dedicated empty localhost DB}
unset DIRECT_URL
node -e '
  const value = new URL(process.env.DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(value.protocol) || value.hostname !== "127.0.0.1"
      || !/^\/pwa241_upgrade_[a-z0-9_]+$/.test(value.pathname)) throw new Error("Use a dedicated empty 127.0.0.1/pwa241_upgrade_* database");
'
[[ $(psql -XAt "$DATABASE_URL" -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public';") == 0 ]]
temporary=$(mktemp -d)
trap 'rm -rf "$temporary"' EXIT
git archive 1922b49 apps/backend/src/database/migrations | tar -x -C "$temporary"
node -e '
  const root = process.argv[1];
  const fs = require("node:fs");
  fs.writeFileSync(`${root}/baseline.config.cjs`, "module.exports = " + JSON.stringify({
    dialect: "postgresql", out: `${root}/apps/backend/src/database/migrations`,
    dbCredentials: { url: process.env.DATABASE_URL },
  }));
' "$temporary"
chmod 600 "$temporary/baseline.config.cjs"
pnpm --filter lazisnu-backend exec drizzle-kit migrate --config "$temporary/baseline.config.cjs"
psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO districts (id, code, name, region_code)
VALUES ('70000000-0000-4000-8000-000000000001', 'PWA-MIG37', 'Fixture district', '37');
INSERT INTO branches (id, district_id, code, name)
VALUES ('70000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000001', 'PWAMIG37B', 'Fixture branch');
INSERT INTO users (id, email, password_hash, full_name, phone, role)
VALUES ('70000000-0000-4000-8000-000000000003', 'pwa-mig37@example.test', 'fixture', 'Synthetic Officer', '628880000037', 'PETUGAS');
INSERT INTO officers (id, user_id, employee_code, full_name, phone, district_id, branch_id)
VALUES ('70000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-000000000003', 'PWA-MIG37', 'Synthetic Officer', '628880000037', '70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002');
INSERT INTO cans (id, branch_id, owner_name, owner_whatsapp)
VALUES ('70000000-0000-4000-8000-000000000005', '70000000-0000-4000-8000-000000000002', 'Synthetic Owner', '628990000037');
INSERT INTO assignments (id, can_id, officer_id, period_year, period_month, status, notes)
SELECT ('70000000-0000-4000-8000-00000000001' || n)::uuid,
  '70000000-0000-4000-8000-000000000005'::uuid, '70000000-0000-4000-8000-000000000004'::uuid,
  2025, n, 'UNCOLLECTED',
  CASE n WHEN 1 THEN 'Diaktifkan kembali oleh petugas pada 2025-01-25T01:00:00.000Z'
         WHEN 2 THEN 'Catatan skip terbaru menimpa notes sebelumnya' ELSE 'Tidak pernah dibuka kembali' END
FROM generate_series(1, 5) AS n;
INSERT INTO activity_logs (user_id, officer_id, action_type, entity_type, entity_id, new_data, ip_address)
SELECT '70000000-0000-4000-8000-000000000003'::uuid, '70000000-0000-4000-8000-000000000004'::uuid,
  action, 'assignments', ('70000000-0000-4000-8000-00000000001' || n)::uuid, data::json, '127.0.0.1'
FROM (VALUES (2, 'POST /v1/mobile/assignments/:id/reopen', '{"status":"ACTIVE"}'),
             (3, 'POST /v1/mobile/assignments/:id/reopen', NULL),
             (4, 'POST /v1/mobile/assignments/:id/skip', '{"status":"ACTIVE"}')) AS fixture(n, action, data);
SQL
pnpm --filter lazisnu-backend db:migrate
psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE observed boolean[];
BEGIN
  SELECT array_agg(requires_visit_revision ORDER BY period_month) INTO observed FROM assignments
  WHERE officer_id = '70000000-0000-4000-8000-000000000004';
  IF observed IS DISTINCT FROM ARRAY[true,true,false,false,false] THEN
    RAISE EXCEPTION 'Unexpected backfill: %', observed;
  END IF;
END $$;
SELECT period_month, notes, requires_visit_revision FROM assignments
WHERE officer_id = '70000000-0000-4000-8000-000000000004' ORDER BY period_month;
SQL
printf 'Historical 0036 → 0037 upgrade verified (notes-only, overwritten notes + valid audit, negative controls).\n'
