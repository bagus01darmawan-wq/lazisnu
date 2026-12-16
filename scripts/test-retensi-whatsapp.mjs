import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./retensi-whatsapp.sh', import.meta.url));

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'wa-retention-script-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bin = path.join(root, 'bin');
  const calls = path.join(root, 'curl-calls');
  await mkdir(bin);
  // No HTTP request: only record the JSON body that would be sent.
  await writeFile(path.join(bin, 'curl'), `#!/bin/sh
while [ "$#" -gt 0 ]; do
  if [ "$1" = "-d" ]; then shift; printf '%s\\n' "$1" >> "$MOCK_CALLS"; fi
  shift
done
printf '{"success":true}\\n'
`, { mode: 0o755 });
  const run = (args = [], extra = {}) => spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: root,
      INTERNAL_API_KEY: 'dummy-fixture-key',
      ENVIRONMENT: 'staging',
      SCHEDULER_BASE_URL: 'http://never-contacted.invalid',
      SCHEDULER_ENV_FILE: path.join(root, 'no-secrets'),
      SCHEDULER_LOG_FILE: path.join(root, 'scheduler.log'),
      MOCK_CALLS: calls,
      ...extra,
    },
  });
  return { run, calls: async () => (await readFile(calls, 'utf8')).trim().split('\n') };
}

test('mode bawaan hanya menghitung; penghapusan harus diminta secara eksplisit', async (t) => {
  const f = await fixture(t);
  assert.equal(f.run().status, 0);
  assert.equal(f.run(['dry']).status, 0);
  assert.equal(f.run(['run']).status, 0);
  assert.deepEqual(await f.calls(), ['{"dry_run":true}', '{"dry_run":true}', '{"dry_run":false}']);
});

test('mode atau lingkungan tidak dikenal ditolak sebelum menjalankan curl', async (t) => {
  const f = await fixture(t);
  assert.equal(f.run(['dryy']).status, 2);
  assert.equal(f.run(['run'], { ENVIRONMENT: 'salah' }).status, 2);
  await assert.rejects(f.calls(), { code: 'ENOENT' });
});
