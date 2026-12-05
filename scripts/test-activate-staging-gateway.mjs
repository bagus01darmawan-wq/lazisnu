import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./activate-staging-gateway.sh', import.meta.url));

async function fixture(t, extra = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'staging-gateway-deploy-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bin = path.join(root, 'bin');
  const scripts = path.join(root, 'scripts');
  const log = path.join(root, 'docker.log');
  await mkdir(bin);
  await mkdir(scripts);
  await writeFile(path.join(scripts, 'probe-staging-gateway.mjs'), '// dummy fixture\n');
  await writeFile(path.join(bin, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  await writeFile(path.join(bin, 'docker'), `#!/bin/sh
printf '%s\\n' "$*" >> "$MOCK_LOG"
case "$*" in
  *" up -d "*) [ "\${MOCK_FAIL_UP:-0}" != "1" ] || exit 2 ;;
  "exec -i lazisnu-worker-staging-1 "*) [ "\${MOCK_FAIL_WORKER:-0}" != "1" ] || exit 3 ;;
esac
exit 0
`, { mode: 0o755 });
  const result = spawnSync('bash', [script], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MOCK_LOG: log, ...extra },
  });
  return { result, calls: (await readFile(log, 'utf8')).trim().split('\n') };
}

test('deploy menunggu gateway, reload nginx, dan memeriksa kedua consumer', async (t) => {
  const { result, calls } = await fixture(t);
  assert.equal(result.status, 0);
  assert.match(calls[0], /^compose .* down$/);
  assert.doesNotMatch(calls[0], /--remove-orphans|(?:^| )-v(?: |$)/);
  assert.match(calls[1], / up -d .*--no-build .*--wait --wait-timeout 180$/);
  const reload = calls.findIndex((line) => line === 'exec lazisnu-nginx-1 nginx -s reload');
  const gateway = calls.findIndex((line) => line.startsWith('exec -i lazisnu-whatsapp-gateway-staging-1 '));
  const backend = calls.findIndex((line) => line.startsWith('exec -i lazisnu-backend-staging-1 '));
  const worker = calls.findIndex((line) => line.startsWith('exec -i lazisnu-worker-staging-1 '));
  assert.ok(reload >= 0 && reload < gateway && gateway < backend && backend < worker);
});

test('up gagal tetap mencoba reload nginx dan mempertahankan status gagal', async (t) => {
  const { result, calls } = await fixture(t, { MOCK_FAIL_UP: '1' });
  assert.equal(result.status, 2);
  assert.equal(calls.filter((line) => line === 'exec lazisnu-nginx-1 nginx -s reload').length, 1);
  assert.equal(calls.some((line) => line.startsWith('exec -i ')), false);
});

test('autentikasi worker gagal tidak melaporkan deploy berhasil', async (t) => {
  const { result, calls } = await fixture(t, { MOCK_FAIL_WORKER: '1' });
  assert.equal(result.status, 1);
  assert.equal(calls.filter((line) => line.startsWith('exec -i lazisnu-worker-staging-1 ')).length, 6);
  assert.match(result.stdout, /Probe gateway staging gagal/);
});
