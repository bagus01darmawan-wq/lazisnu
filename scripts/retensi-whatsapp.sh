#!/usr/bin/env bash
# Pembersihan retensi rincian riwayat WhatsApp koleksi 3 bulan kalender (GW-11).
# Memanggil POST /v1/scheduler/retensi-whatsapp (dijaga x-internal-api-key).
#
# Hanya membersihkan baris `notifications` `collection_receipt` yang sudah
# melewati tiga bulan kalender sejak catatan pertama koleksi tersebut.
# Transaksi donasi, notifikasi push staf, dan status berhenti tetap dijaga.
#
# Pemakaian:
#   bash retensi-whatsapp.sh        # hitung saja, tidak menghapus (bawaan)
#   bash retensi-whatsapp.sh dry    # hitung saja
#   bash retensi-whatsapp.sh run    # hapus secara eksplisit
#
# Env:
#   ENVIRONMENT          production (bawaan) | staging
#   SCHEDULER_BASE_URL   override penuh (menang atas ENVIRONMENT)
#   SCHEDULER_ENV_FILE   berkas rahasia berisi INTERNAL_API_KEY= (root, 0600)
#   SCHEDULER_LOG_FILE   default /var/log/lazisnu-retensi-whatsapp.log
set -u

MODE="${1:-dry}"
ENVIRONMENT="${ENVIRONMENT:-production}"

case "$MODE" in
  dry|run) ;;
  *) printf 'Mode harus dry atau run\n' >&2; exit 2 ;;
esac

case "$ENVIRONMENT" in
  staging)
    DEFAULT_BASE="https://staging-api.lazisnu.site"
    DEFAULT_SECRET="/opt/lazisnu/secrets/env.scheduler-staging"
    ;;
  production)
    DEFAULT_BASE="https://api.lazisnu.site"
    DEFAULT_SECRET="/opt/lazisnu/secrets/env.scheduler"
    ;;
  *) printf 'ENVIRONMENT harus staging atau production\n' >&2; exit 2 ;;
esac

SECRET_FILE="${SCHEDULER_ENV_FILE:-$DEFAULT_SECRET}"
BASE="${SCHEDULER_BASE_URL:-$DEFAULT_BASE}"
LOG_FILE="${SCHEDULER_LOG_FILE:-/var/log/lazisnu-retensi-whatsapp.log}"

if [ -f "$SECRET_FILE" ]; then
  # shellcheck disable=SC1090
  set -a; . "$SECRET_FILE"; set +a
fi
KEY="${INTERNAL_API_KEY:?INTERNAL_API_KEY kosong (cek $SECRET_FILE)}"

if [ "$MODE" = "dry" ]; then
  PAYLOAD='{"dry_run":true}'
else
  PAYLOAD='{"dry_run":false}'
fi

RESP=$(curl -s --max-time 300 -X POST "$BASE/v1/scheduler/retensi-whatsapp" \
  -H "Content-Type: application/json" \
  -H "x-internal-api-key: $KEY" \
  -d "$PAYLOAD" 2>&1) || RESP="CURL_FAIL"

printf '%s env=%s mode=%s resp=%s\n' \
  "$(date '+%F %T %Z')" "$ENVIRONMENT" "$MODE" "$(printf '%s' "$RESP" | head -c 500)" \
  >> "$LOG_FILE" 2>/dev/null || true

printf '%s\n' "$RESP"
