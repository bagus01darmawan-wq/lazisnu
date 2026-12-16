#!/usr/bin/env bash
# Rekonsiliasi ucapan WhatsApp yang tugasnya gagal dibuat (GW-04).
# Memanggil POST /v1/scheduler/rekonsiliasi-whatsapp (dijaga x-internal-api-key).
#
# Transaksi penjemputan yang sudah tersimpan tetapi belum memiliki tugas WA
# (mis. antrean gagal sesudah commit) dibuatkan tugasnya oleh pemindai
# server dengan identitas deterministik yang sama, sehingga tidak dobel.
#
# Pemakaian:
#   bash rekonsiliasi-whatsapp.sh        # jalan normal
#   bash rekonsiliasi-whatsapp.sh dry    # uji coba: hanya melaporkan kandidat
#
# Cron (root, zona WIB) — setiap 5 menit:
#   */5 * * * * /opt/lazisnu/scripts/rekonsiliasi-whatsapp.sh
#
# Env:
#   ENVIRONMENT          production (bawaan) | staging
#   SCHEDULER_BASE_URL   override penuh (menang atas ENVIRONMENT)
#   SCHEDULER_ENV_FILE   berkas rahasia berisi INTERNAL_API_KEY= (root, 0600)
#   SCHEDULER_LOG_FILE   default /var/log/lazisnu-rekonsiliasi-whatsapp.log
set -u

MODE="${1:-run}"
ENVIRONMENT="${ENVIRONMENT:-production}"

case "$ENVIRONMENT" in
  staging)
    DEFAULT_BASE="https://staging-api.lazisnu.site"
    DEFAULT_SECRET="/opt/lazisnu/secrets/env.scheduler-staging"
    ;;
  *)
    DEFAULT_BASE="https://api.lazisnu.site"
    DEFAULT_SECRET="/opt/lazisnu/secrets/env.scheduler"
    ;;
esac

SECRET_FILE="${SCHEDULER_ENV_FILE:-$DEFAULT_SECRET}"
BASE="${SCHEDULER_BASE_URL:-$DEFAULT_BASE}"
LOG_FILE="${SCHEDULER_LOG_FILE:-/var/log/lazisnu-rekonsiliasi-whatsapp.log}"

if [ -f "$SECRET_FILE" ]; then
  # shellcheck disable=SC1090
  set -a; . "$SECRET_FILE"; set +a
fi
KEY="${INTERNAL_API_KEY:?INTERNAL_API_KEY kosong (cek $SECRET_FILE)}"

if [ "$MODE" = "dry" ]; then
  PAYLOAD='{"dry_run":true}'
else
  PAYLOAD='{}'
fi

RESP=$(curl -s --max-time 300 -X POST "$BASE/v1/scheduler/rekonsiliasi-whatsapp" \
  -H "Content-Type: application/json" \
  -H "x-internal-api-key: $KEY" \
  -d "$PAYLOAD" 2>&1) || RESP="CURL_FAIL"

printf '%s env=%s mode=%s resp=%s\n' \
  "$(date '+%F %T %Z')" "$ENVIRONMENT" "$MODE" "$(printf '%s' "$RESP" | head -c 500)" \
  >> "$LOG_FILE" 2>/dev/null || true

printf '%s\n' "$RESP"
