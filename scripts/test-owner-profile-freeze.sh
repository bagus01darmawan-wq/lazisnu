#!/usr/bin/env bash
# Uji snippet pada nginx lokal sementara saja. Tidak membaca konfigurasi VM.
set -euo pipefail
command -v nginx >/dev/null && command -v node >/dev/null && command -v curl >/dev/null
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/owner-freeze.XXXXXXXX")"
backend_pid=''; nginx_pid=''
cleanup() {
  if [[ -n "$nginx_pid" ]]; then kill "$nginx_pid" 2>/dev/null || true; wait "$nginx_pid" 2>/dev/null || true; fi
  if [[ -n "$backend_pid" ]]; then kill "$backend_pid" 2>/dev/null || true; wait "$backend_pid" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
ports=$(node -e 'const net=require("net"),a=net.createServer(),b=net.createServer();a.listen(0,"127.0.0.1",()=>b.listen(0,"127.0.0.1",()=>{console.log(a.address().port,b.address().port);a.close();b.close()}))')
read -r backend_port nginx_port <<< "$ports"
PORT="$backend_port" node -e 'require("http").createServer((q,r)=>{r.statusCode=204;r.end()}).listen(process.env.PORT,"127.0.0.1")' > "$work/backend.log" 2>&1 & backend_pid=$!
cat > "$work/nginx.conf" <<EOF
pid $work/nginx.pid;
error_log $work/error.log notice;
events { worker_connections 64; }
http {
    access_log off;
    include $root/nginx/maintenance/owner-profile-freeze-map.conf;
    server {
        listen 127.0.0.1:$nginx_port;
        include $root/nginx/maintenance/owner-profile-freeze-server.conf;
        location / { proxy_pass http://127.0.0.1:$backend_port; }
    }
}
EOF
nginx -t -c "$work/nginx.conf" -p "$work/"
nginx -c "$work/nginx.conf" -p "$work/" -g 'daemon off;' > "$work/nginx.log" 2>&1 & nginx_pid=$!
for _ in {1..40}; do
  if curl -s -o /dev/null "http://127.0.0.1:$nginx_port/health"; then break; fi
  sleep 0.1
done
check() {
  local method="$1" path="$2" expected="$3" actual
  actual=$(curl --path-as-is -s -o /dev/null -w '%{http_code}' -X "$method" "http://127.0.0.1:$nginx_port$path")
  if [[ "$actual" != "$expected" ]]; then echo "FAIL $method $path: $actual != $expected"; exit 1; fi
  echo "OK $method $path -> $actual"
}
check POST /v1/admin/cans 503
check POST /v1/admin/cans/bulk 503
check PUT /v1/admin/cans/example 503
check PATCH /v1/admin/cans/example 503
check DELETE /v1/admin/cans/example 503
check POST '/v1/admin/cans/?test=1' 503
check POST /v1/admin/cans%2Fbulk 503
check POST /v1//admin/cans/bulk 503
check POST /V1/ADMIN/CANS/bulk 503
check GET /v1/admin/cans/example 204
check HEAD /v1/admin/cans 204
check OPTIONS /v1/admin/cans 204
check POST /v1/mobile/collections/batch 204
check POST /v1/admin/cans-extra 204
# Reload konfigurasi harus mempertahankan freeze; ini bukan simulasi switch
# upstream produksi atau bukti tidak ada request in-flight.
nginx -s reload -c "$work/nginx.conf" -p "$work/"
sleep 0.3
check PUT /v1/admin/cans/example 503
check POST /v1/mobile/collections/batch 204
printf 'Uji snippet lokal selesai; akses langsung dan penulis non-HTTP belum diuji.\n'
