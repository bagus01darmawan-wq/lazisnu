#!/usr/bin/env bash
# Resolve the real Compose files in a disposable directory with dummy secrets.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d "${TMPDIR:-/tmp}/gateway-compose-ci.XXXXXX")
cleanup() {
  case "$tmp" in "${TMPDIR:-/tmp}"/gateway-compose-ci.*) rm -rf -- "$tmp" ;; esac
}
trap cleanup EXIT
mkdir -p "$tmp/.secrets" "$tmp/apps/backend" "$tmp/apps/whatsapp-gateway"
mkdir -p "$tmp/gateway-staging-data/sessions" "$tmp/gateway-staging-data/accounts"
cp docker-compose.staging.yml docker-compose.gateway-staging.yml "$tmp/"
cp apps/whatsapp-gateway/Dockerfile "$tmp/apps/whatsapp-gateway/Dockerfile"
: > "$tmp/apps/backend/.env.staging"
queue=qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq
directory=ddddddddddddddddddddddddddddddddddddddddddd
session=$(node -e 'process.stdout.write(Buffer.alloc(32, 1).toString("base64"))')
dashboard=$(node -e 'process.stdout.write(Buffer.alloc(32, 2).toString("base64"))')
printf 'WA_GATEWAY_QUEUE_TOKEN=%s\nWA_GATEWAY_DIRECTORY_TOKEN=%s\n' "$queue" "$directory" > "$tmp/.secrets/wa-gateway-backend.staging.env"
printf 'WA_GATEWAY_TOKEN=%s\nWA_GATEWAY_DIRECTORY_TOKEN=%s\nWA_SESSION_KEY=%s\nWA_DASHBOARD_KEY=%s\n' \
  "$queue" "$directory" "$session" "$dashboard" > "$tmp/.secrets/wa-gateway.staging.env"
docker compose --project-directory "$tmp" -f "$tmp/docker-compose.staging.yml" \
  -f "$tmp/docker-compose.gateway-staging.yml" config --format json 2>/dev/null |
  python3 scripts/staging_gateway_config.py
