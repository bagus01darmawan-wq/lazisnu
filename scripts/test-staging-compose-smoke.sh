#!/usr/bin/env bash
# Fake services only: loopback-only namespace, no real secrets or WhatsApp.
set -euo pipefail
cd "$(dirname "$0")/.."
project="wa-gateway-ci-${GITHUB_RUN_ID:-local}-$$"
compose=(docker compose --project-name "$project" -f scripts/fixtures/staging-gateway-compose.yml)
cleanup() { "${compose[@]}" down || true; }
trap cleanup EXIT

previous_backend=''
for iteration in 1 2; do
  "${compose[@]}" up -d --force-recreate --wait --wait-timeout 60
  backend=$("${compose[@]}" ps -q backend-staging)
  worker=$("${compose[@]}" ps -q worker-staging)
  gateway=$("${compose[@]}" ps -q whatsapp-gateway-staging)
  [ -n "$backend" ] && [ -n "$worker" ] && [ -n "$gateway" ]
  backend=$(docker inspect --format '{{.Id}}' "$backend")
  if [ -n "$previous_backend" ] && [ "$backend" = "$previous_backend" ]; then
    echo "Backend dummy tidak dibuat ulang"
    exit 1
  fi
  previous_backend=$backend
  for consumer in "$worker" "$gateway"; do
    mode=$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$consumer")
    [ "$mode" = "container:$backend" ]
  done
  docker exec -i "$gateway" node --input-type=module - gateway < scripts/probe-staging-gateway.mjs
  docker exec -i "$backend" node --input-type=module - consumer < scripts/probe-staging-gateway.mjs
  docker exec -i "$worker" node --input-type=module - consumer < scripts/probe-staging-gateway.mjs
done

if docker exec -i -e WA_GATEWAY_QUEUE_TOKEN=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx \
  "$worker" node --input-type=module - consumer < scripts/probe-staging-gateway.mjs; then
  echo "Token dummy yang salah seharusnya ditolak"
  exit 1
fi
echo "Staging Compose dummy: recreate, readiness, namespace, dan autentikasi lulus"
