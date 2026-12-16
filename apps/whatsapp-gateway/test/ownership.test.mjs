import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openSessionStore } from '../dist/session-store.js';

// Local filesystem and dummy credentials only; no sockets or WhatsApp.
test('lease kernel mencegah pemilik kedua dan pulih setelah proses pertama SIGKILL', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-lease-crash-'));
  const key = randomBytes(32);
  const moduleUrl = pathToFileURL(path.resolve('dist/session-store.js')).href;
  const script = `
    import { openSessionStore } from ${JSON.stringify(moduleUrl)};
    const store = await openSessionStore(process.env.TEST_DIR, Buffer.from(process.env.TEST_KEY, 'base64'));
    const id = await store.create();
    const creds = await store.loadCredentials(id);
    Object.assign(creds, { registered: true, me: { id: '10000000001@s.whatsapp.net' }, account: {} });
    await store.saveCredentials(id, creds);
    await store.setRecovery(id, true);
    await store.markConnectionStarting(id);
    process.stdout.write(id + '\\n');
    setInterval(() => {}, 1000);
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, TEST_DIR: directory, TEST_KEY: key.toString('base64') },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await rm(directory, { recursive: true, force: true });
    key.fill(0);
  });
  let timer;
  const ready = new Promise((resolve, reject) => {
    child.stdout.once('data', resolve);
    child.once('error', reject);
    child.once('exit', () => reject(new Error('dummy owner exited early')));
  });
  let id;
  try { id = String(await Promise.race([ready, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('dummy owner timeout')), 10000); })])).trim(); }
  finally { clearTimeout(timer); }
  assert.match(id, /^[0-9a-f-]{36}$/);
  await assert.rejects(openSessionStore(directory, key), { code: 'EEXIST' });
  const ended = once(child, 'exit');
  child.kill('SIGKILL');
  const [, signal] = await ended;
  assert.equal(signal, 'SIGKILL');
  const recovered = await openSessionStore(directory, key);
  try {
    assert.equal(await recovered.exists(id), true);
    assert.deepEqual(await recovered.getRecovery(id), { enabled: true, dirty: true });
    assert.deepEqual(await recovered.listRecovery(), { candidates: [id], blocked: 0 });
    await assert.rejects(recovered.markConnectionStarting(id));
  } finally { await recovered.close(); }
  // The file remains intentionally: only the kernel lease is released.
  assert.equal((await readFile(path.join(directory, '.gateway.lease'))).length, 0);
});

test('lock lama tidak dipulihkan atau dihapus secara otomatis', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-legacy-lock-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const legacy = path.join(directory, '.gateway.lock');
  await writeFile(legacy, 'DUMMY_LEGACY_OWNER', { mode: 0o600 });
  await assert.rejects(openSessionStore(directory, randomBytes(32)), { code: 'EEXIST' });
  assert.equal(await readFile(legacy, 'utf8'), 'DUMMY_LEGACY_OWNER');
});

test('penggantian file lease dideteksi dan penyimpanan berhenti', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-lease-replaced-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = await openSessionStore(directory, randomBytes(32));
  const id = await store.create();
  await rename(path.join(directory, '.gateway.lease'), path.join(directory, '.old-lease'));
  await writeFile(path.join(directory, '.gateway.lease'), '', { mode: 0o600 });
  await assert.rejects(store.exists(id));
  await assert.rejects(store.close());
});
