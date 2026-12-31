#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────
# db-sync-test.sh — Reset test DB & apply Drizzle migrations (TD-03)
# ─────────────────────────────────────────────────────────────────────
#
# Akar masalah: `drizzle-kit push` tidak reliable untuk deteksi drift
# di test DB. Setelah schema berubah, test DB tidak auto-sync dan harus
# di-ALTER manual. Solusi: drop schema public + apply migration files.
#
# Usage:
#   pnpm db:reset-test          # reset & migrate test DB
#   bash scripts/db-sync-test.sh
#
# Environment (.env.test):
#   DATABASE_URL=postgresql://postgres:lazisnu_test_2026@localhost:5432/lazisnu_test
#
# Idempotent: aman dijalankan berulang.
# ─────────────────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${BACKEND_DIR}"

# Load .env.test (override process env yang ada)
if [ ! -f ".env.test" ]; then
  echo "❌ ERROR: .env.test tidak ditemukan di ${BACKEND_DIR}"
  exit 1
fi

# shellcheck disable=SC1091
set -a; source .env.test; set +a

if [ -z "${DATABASE_URL:-}" ]; then
  echo "❌ ERROR: DATABASE_URL kosong di .env.test"
  exit 1
fi

# PENGAMAN PROD (insiden 2026-09-23): drizzle.config.ts memakai
# DIRECT_URL || DATABASE_URL, dan dotenv() memuat .env yang DIRECT_URL-nya
# menunjuk Supabase PRODUKSI. Tolak URL non-test + paksa DIRECT_URL = test
# agar migrate dari laptop TAK PERNAH menyentuh prod.
case "${DATABASE_URL}" in
  *lazisnu_test*) ;;
  *)
    echo "❌ REFUSE: DATABASE_URL bukan DB test — abort (tidak menyentuh apa pun)"
    exit 1
    ;;
esac
export DIRECT_URL="${DATABASE_URL}"

# psql tidak selalu ada di PATH (Windows: C:\Program Files\PostgreSQL\<ver>\bin).
if ! command -v psql >/dev/null 2>&1; then
  for dir in "/c/Program Files/PostgreSQL/"*/bin; do
    if [ -x "${dir}/psql.exe" ]; then export PATH="${dir}:${PATH}"; break; fi
  done
fi
if ! command -v psql >/dev/null 2>&1; then
  echo "❌ ERROR: psql tidak ditemukan. Install PostgreSQL client lalu ulangi."
  exit 1
fi

# Opsi psql diletakkan SEBELUM URL: di Windows, psql mengabaikan opsi yang
# muncul setelah argumen posisional, sehingga perintah -c diam-diam tidak
# jalan (tetap exit 0) dan DROP SCHEMA tidak pernah terjadi.
PSQL=(psql -X -v ON_ERROR_STOP=1 -t -A)

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "TD-03: Reset Test DB & Apply Migrations"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "DB: $(printf '%s' "${DATABASE_URL}" | sed -E 's#:([^:@/]+)@#:***@#')"
echo ""

# ─── Step 1: Drop schema public + drizzle ───
# Skema drizzle menyimpan __drizzle_migrations; bila tidak ikut dihapus,
# drizzle-kit migrate menganggap semua migrasi sudah diterapkan dan melewati
# langkah berikutnya tanpa membuat tabel apa pun.
echo "▶ [1/4] Drop schema public + drizzle..."
"${PSQL[@]}" -c "DROP SCHEMA IF EXISTS public CASCADE;" -c "DROP SCHEMA IF EXISTS drizzle CASCADE;" -c "CREATE SCHEMA public;" -c "GRANT ALL ON SCHEMA public TO public;" "${DATABASE_URL}"
echo "  ✅ Schema public dropped & re-created"
echo ""

# ─── Step 2: Apply migrations via drizzle-kit ───
echo "▶ [2/4] Apply migrations via drizzle-kit migrate..."
# DATABASE_URL + DIRECT_URL sudah dipin ke test (lihat pengaman di atas).
DATABASE_URL="${DATABASE_URL}" DIRECT_URL="${DIRECT_URL}" npx drizzle-kit migrate --config=drizzle.config.ts
echo "  ✅ Migrations applied"
echo ""

# ─── Step 3: Verify table count ───
echo "▶ [3/4] Verify table count..."
TABLE_COUNT=$("${PSQL[@]}" -c "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public';" "${DATABASE_URL}")
echo "  ℹ️  Tables in public: ${TABLE_COUNT}"

# Hitungan kosong/bukan angka berarti psql gagal — jangan dibiarkan lolos.
if ! [[ "${TABLE_COUNT}" =~ ^[0-9]+$ ]]; then
  echo "  ❌ ERROR: jumlah tabel tidak terbaca (psql gagal)."
  exit 1
fi

if [ "${TABLE_COUNT}" -lt 5 ]; then
  echo "  ⚠️  WARNING: Hanya ${TABLE_COUNT} tables. Seharusnya ≥ 5 (users, officers, donations, dll)"
  exit 1
fi
echo "  ✅ Table count looks healthy"
echo ""

# ─── Step 4: List applied migrations ───
echo "▶ [4/4] List applied migrations..."
MIGRATION_DIR="${BACKEND_DIR}/src/database/migrations"
if [ -d "${MIGRATION_DIR}" ]; then
  echo "  Migration files:"
  ls -1 "${MIGRATION_DIR}"/*.sql 2>/dev/null | while read -r f; do
    echo "    - $(basename "$f")"
  done
fi

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "✅ Test DB siap. Jalankan integration test dengan:"
echo "   pnpm test:integration"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
