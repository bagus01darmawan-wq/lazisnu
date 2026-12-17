#!/usr/bin/env bash
# Isolated Docker smoke: no registry push, live credentials, or staging network.
set -euo pipefail
cd "$(dirname "$0")/.."
image=${1:?Usage: bash scripts/test-pwa-staging-image.sh IMAGE EXPECTED_REVISION}
revision=${2:?Set EXPECTED_REVISION}
root=$PWD
host=pwa-staging.example.invalid
id="pwa-smoke-$$-$RANDOM"
work=$(mktemp -d)
export PWA_STAGING_IMAGE=$image PWA_STAGING_ORIGIN="https://$host" PWA_STAGING_NETWORK="$id-net"
compose=(docker compose -p "$id" -f docker-compose.pwa-staging.yml)
cleanup() {
  status=$?
  if [[ $status != 0 ]]; then
    "${compose[@]}" logs --no-color >&2 || true
    docker logs "$id-nginx" >&2 || true
  fi
  docker rm -f "$id-nginx" "$id-backend" >/dev/null 2>&1 || true
  "${compose[@]}" down >/dev/null 2>&1 || true
  docker network rm "$PWA_STAGING_NETWORK" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' | grep -Fx "$revision"
"${compose[@]}" config --quiet
docker network create "$PWA_STAGING_NETWORK" >/dev/null
docker run --detach --name "$id-backend" --network "$PWA_STAGING_NETWORK" --network-alias backend-staging \
  --entrypoint node -v "$root/apps/pwa/test/fixture.mjs:/fixture.mjs:ro" "$image" --input-type=module -e '
    import { createFixture } from "/fixture.mjs";
    createFixture().server.listen(4001, "0.0.0.0");' >/dev/null
"${compose[@]}" up -d --wait --wait-timeout 60

# Independent readiness probe via actual Docker DNS, not PWA /health.
"${compose[@]}" exec -T pwa-staging node -e '
  fetch(process.env.LAZISNU_API_URL + "/health/ready", { signal: AbortSignal.timeout(5000) })
    .then(async r => { if (!r.ok || (await r.json()).status !== "ready") process.exitCode = 1; })
    .catch(() => { process.exitCode = 1; });'

certs="$work/certs/$host"
mkdir -p "$certs"
openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 1 -subj "/CN=$host" \
  -addext "subjectAltName=DNS:$host" -keyout "$certs/privkey.pem" -out "$certs/fullchain.pem" 2>/dev/null
docker run --detach --name "$id-nginx" --network "$PWA_STAGING_NETWORK" \
  -p 127.0.0.1::80 -p 127.0.0.1::443 \
  -v "$root/nginx/pwa-staging.conf.example:/etc/nginx/conf.d/default.conf:ro" \
  -v "$work/certs:/etc/letsencrypt/live:ro" nginx:1.28-alpine >/dev/null
http=$(docker port "$id-nginx" 80/tcp); https=$(docker port "$id-nginx" 443/tcp)
http=${http##*:}; https=${https##*:}
plain=(curl --silent --show-error --max-time 8 --noproxy '*' --connect-to "$host:80:127.0.0.1:$http")
secure=(curl --silent --show-error --max-time 8 --noproxy '*' --connect-to "$host:443:127.0.0.1:$https" --cacert "$certs/fullchain.pem")
"${secure[@]}" --retry 3 --retry-connrefused --fail "$PWA_STAGING_ORIGIN/health" > "$work/health.json"
"${plain[@]}" -D "$work/http" -o /dev/null "http://$host/health?example=1"
grep -Eq '^HTTP/1\.[01] 308 ' "$work/http"
grep -Fi "location: $PWA_STAGING_ORIGIN/health?example=1" "$work/http"
node --input-type=module - "$work/health.json" "$revision" <<'NODE'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const [file, revision] = process.argv.slice(2);
assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { success: true, data: { status: 'ready', revision } });
NODE
"${secure[@]}" --fail "$PWA_STAGING_ORIGIN/" > "$work/index.html"
node --input-type=module - "$work/index.html" > "$work/assets" <<'NODE'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const html = await readFile(process.argv[2], 'utf8');
const paths = [...html.matchAll(/(?:src|href)="(\/assets\/[A-Za-z0-9_.-]+\.(?:js|css))"/g)].map(match => match[1]);
assert.ok(paths.some(path => path.endsWith('.js')));
assert.ok(paths.some(path => path.endsWith('.css')));
console.log(paths.join('\n'));
NODE
for asset in /manifest.webmanifest /sw.js; do "${secure[@]}" --fail "$PWA_STAGING_ORIGIN$asset" > /dev/null; done
while IFS= read -r asset; do "${secure[@]}" --fail "$PWA_STAGING_ORIGIN$asset" > /dev/null; done < "$work/assets"
login='{"identifier":"petugas-uji","password":"uji-saja","device_id":"pwa-ci-fixture"}'
"${secure[@]}" --fail -D "$work/login" -c "$work/ppk-cookie" -o "$work/ppk.json" \
  -H "Origin: $PWA_STAGING_ORIGIN" -H 'Content-Type: application/json' --data "$login" "$PWA_STAGING_ORIGIN/api/login"
[[ $(grep -icE '^set-cookie: .*HttpOnly; SameSite=Strict; Max-Age=[0-9]+; Secure' "$work/login") -eq 2 ]]
grep -Eiq '^cache-control: no-store' "$work/login"
wrong=$("${secure[@]}" -o /dev/null -w '%{http_code}' -H 'Origin: https://wrong.example.invalid' \
  -H 'Content-Type: application/json' --data "$login" "$PWA_STAGING_ORIGIN/api/login")
[[ $wrong == 403 ]]

# The same near-limit canvas PNG used by the app tests now traverses TLS/Nginx
# and the actual proxy limits. The backend (including its PDF URL) is a fixture.
"${secure[@]}" --fail -c "$work/keu-cookie" -o "$work/keu.json" -H "Origin: $PWA_STAGING_ORIGIN" \
  -H 'Content-Type: application/json' -d '{"identifier":"keuangan-uji","password":"uji-saja","device_id":"pwa-ci-fixture"}' \
  "$PWA_STAGING_ORIGIN/api/login"
node --input-type=commonjs -e 'process.stdout.write(JSON.stringify({ signature_png: require("./apps/pwa/test/signature-fixture.cjs").syntheticSignature().toString("base64"), consent: true, expected_version: 1 }))' > "$work/signature.json"
[[ $(wc -c < "$work/signature.json") -gt 65536 ]]
ppk=$(node -pe 'JSON.parse(require("node:fs").readFileSync(process.argv[1])).data.id' "$work/ppk.json")
keu=$(node -pe 'JSON.parse(require("node:fs").readFileSync(process.argv[1])).data.id' "$work/keu.json")
ba="$PWA_STAGING_ORIGIN/api/submissions/10000000-0000-4000-8000-000000000001"
"${secure[@]}" --fail -b "$work/ppk-cookie" -H "X-PWA-Account: $ppk" -H "Origin: $PWA_STAGING_ORIGIN" \
  -H 'Content-Type: application/json' --data-binary "@$work/signature.json" "$ba/sign" > "$work/sign.json"
"${secure[@]}" --fail -b "$work/keu-cookie" -H "X-PWA-Account: $keu" -H "Origin: $PWA_STAGING_ORIGIN" \
  -H 'Content-Type: application/json' --data-binary "@$work/signature.json" "$ba/countersign" > "$work/countersign.json"
for path in berita-acara pdf pdf-versions; do
  "${secure[@]}" --fail -b "$work/keu-cookie" -H "X-PWA-Account: $keu" "$ba/$path" > "$work/$path.json"
done
node --input-type=module - "$work" <<'NODE'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const dir = process.argv[2];
const result = async name => JSON.parse(await readFile(`${dir}/${name}.json`, 'utf8')).data;
assert.equal((await result('sign')).status, 'PPK_SIGNED');
assert.equal((await result('countersign')).status, 'FINAL');
assert.equal((await result('berita-acara')).draft_warning, null);
assert.equal(new URL((await result('pdf')).download_url).protocol, 'https:');
assert.equal((await result('pdf-versions'))[0].is_current, true);
NODE
docker exec "$id-nginx" nginx -t
echo 'Isolated PWA image, Compose, Docker DNS, TLS and cookie smoke passed.'
