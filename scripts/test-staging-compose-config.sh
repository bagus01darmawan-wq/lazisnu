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
compose_config() {
  docker compose --project-directory "$tmp" -f "$tmp/docker-compose.staging.yml" \
    -f "$tmp/docker-compose.gateway-staging.yml" config --format json 2>/dev/null
}

# The config still works when the optional Firebase file is absent.
compose_config | python3 scripts/staging_gateway_config.py

# A staging sender key must never be inherited by the worker, web, or gateway.
printf '%s\n' "FIREBASE_PROJECT_ID=fixture-project" "FIREBASE_CLIENT_EMAIL=fixture@example.invalid" \
  "FIREBASE_PRIVATE_KEY='fixture-first\nfixture-last'" > "$tmp/.secrets/fcm-backend.staging.env"
compose_config | python3 -c '
import json
import sys
services = json.load(sys.stdin)["services"]
expected = {
    "FIREBASE_PROJECT_ID": "fixture-project",
    "FIREBASE_CLIENT_EMAIL": "fixture@example.invalid",
    "FIREBASE_PRIVATE_KEY": r"fixture-first\nfixture-last",
}
backend = services["backend-staging"]["environment"]
if not all(backend.get(key) == value for key, value in expected.items()):
    sys.exit("staging backend FCM env missing or altered")
if any(set(expected).intersection(s.get("environment", {}))
       for name, s in services.items() if name != "backend-staging"):
    sys.exit("staging FCM env inherited by an unexpected service")
print("staging_fcm_env_scope=ok")
'
