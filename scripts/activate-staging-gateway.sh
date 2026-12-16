#!/usr/bin/env bash
# Called by the approved staging deploy after preflight, build, and migration.
set -euo pipefail

compose=(docker compose -f docker-compose.staging.yml -f docker-compose.gateway-staging.yml)
reload_needed=1

reload_staging_proxy() {
  docker exec lazisnu-nginx-1 nginx -s reload
}

reload_on_exit() {
  local result=$?
  trap - EXIT
  if [ "$reload_needed" = '1' ]; then
    reload_staging_proxy || echo "⚠️ Reload nginx setelah kegagalan tidak berhasil"
  fi
  exit "$result"
}
trap reload_on_exit EXIT

"${compose[@]}" down
"${compose[@]}" up -d --force-recreate --no-build --pull never --wait --wait-timeout 180

# Reload before later checks so a failed probe does not leave nginx on the old IP.
if reload_staging_proxy; then
  reload_needed=0
else
  echo "❌ Reload nginx gagal"
  exit 1
fi

probe_gateway() {
  docker exec -i lazisnu-whatsapp-gateway-staging-1 node --input-type=module - gateway < scripts/probe-staging-gateway.mjs &&
  docker exec -i lazisnu-backend-staging-1 node --input-type=module - consumer < scripts/probe-staging-gateway.mjs &&
  docker exec -i lazisnu-worker-staging-1 node --input-type=module - consumer < scripts/probe-staging-gateway.mjs
}

attempt=1
until probe_gateway; do
  if [ "$attempt" -ge 6 ]; then echo "❌ Probe gateway staging gagal"; exit 1; fi
  echo "⚠️ Probe gateway belum siap; mencoba lagi"
  attempt=$((attempt+1))
  sleep 5
done
