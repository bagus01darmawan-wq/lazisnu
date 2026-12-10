#!/usr/bin/env bash
# Invoked by the opt-in staging timer. No WhatsApp connection or send request.
set -euo pipefail
umask 027

dir=/var/lib/lazisnu-gw16
[[ -d "$dir" && ! -L "$dir" ]]
tmp=$(mktemp "$dir/.gateway-staging.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
# The token stays inside the existing gateway container environment.
docker exec lazisnu-whatsapp-gateway-staging-1 node /app/dist/export-metrics.js > "$tmp"
grep -q '^lazisnu_wa_gateway_snapshot_timestamp_seconds{environment="staging"} ' "$tmp"

# This is process state only, not proof the backend worker processes jobs.
worker=$(docker inspect --format '{{.State.Running}}' lazisnu-worker-staging-1 2>/dev/null || true)
case "$worker" in
  true) printf 'lazisnu_wa_backend_worker_container_running{environment="staging"} 1\n' >> "$tmp" ;;
  false) printf 'lazisnu_wa_backend_worker_container_running{environment="staging"} 0\n' >> "$tmp" ;;
esac

chmod 0640 "$tmp"
mv -fT -- "$tmp" "$dir/gateway-staging.prom"
