import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { chmod, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openSessionStore } from '../dist/session-store.js';
import { createApp } from '../dist/app.js';
import { createConnectionManager } from '../dist/connection-manager.js';

const token = randomBytes(32).toString('base64url');
const auth = { authorization: `Bearer ${token}` };

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-test-'));
  const key = randomBytes(32);
  const store = await openSessionStore(directory, key);
  t.after(async () => { await store.close().catch(() => {}); await rm(directory, { recursive: true, force: true }); key.fill(0); });
  return { directory, key, store };
}

test('API memerlukan token, membuat sesi acak, dan tidak membuka kredensial', async (t) => {
  const { store, directory } = await fixture(t);
  const app = createApp(store, token);
  t.after(() => app.close());
  const health = await app.inject({ method: 'GET', url: '/health/live' });
  assert.deepEqual(health.json(), { status: 'live' });
  const denied = await app.inject({ method: 'POST', url: '/v1/sessions' });
  assert.equal(denied.statusCode, 401);
  assert.equal((await app.inject({ method: 'GET', url: '/v1/status', headers: { authorization: 'Bearer invalid' } })).statusCode, 401);
  assert.deepEqual((await app.inject({ method: 'GET', url: '/v1/status', headers: auth })).json(), { status: 'available', whatsapp: 'not_implemented' });
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${randomUUID()}/connect`, headers: auth })).statusCode, 503);
  assert.equal((await app.inject({ method: 'POST', url: '/v1/sessions', headers: auth, payload: { phone: 'DUMMY_PRIVATE_PHONE' } })).statusCode, 400);
  const created = await app.inject({ method: 'POST', url: '/v1/sessions', headers: auth });
  assert.equal(created.statusCode, 201);
  assert.equal(created.headers['cache-control'], 'no-store');
  const { id, status } = created.json();
  assert.equal(status, 'disconnected');
  assert.match(id, /^[0-9a-f-]{36}$/);
  const result = await app.inject({ method: 'GET', url: `/v1/sessions/${id}`, headers: auth });
  assert.deepEqual(result.json(), { id, status: 'disconnected' });
  assert.equal((await app.inject({ method: 'GET', url: `/v1/sessions/${randomUUID()}`, headers: auth })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: '/v1/sessions/bad-id', headers: auth })).statusCode, 400);
  const encrypted = await readFile(path.join(directory, `${id}.session`), 'utf8');
  assert.equal(encrypted.includes('signedIdentityKey'), false);
  assert.equal(created.body.includes('signedIdentityKey'), false);
});

test('API eksperimental mengelola status socket palsu tanpa menampilkan data sesi', async (t) => {
  const { store } = await fixture(t);
  let callbacks;
  let made = 0;
  let closed = 0;
  const manager = createConnectionManager(store, async (options) => {
    callbacks = options;
    made += 1;
    return { async close() { closed += 1; } };
  });
  const app = createApp(store, token, manager);
  t.after(() => app.close());
  assert.equal((await app.inject({ method: 'GET', url: '/v1/status', headers: auth })).json().whatsapp, 'experimental');
  const unlinked = (await app.inject({ method: 'POST', url: '/v1/sessions', headers: auth })).json().id;
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${unlinked}/connect`, headers: auth })).statusCode, 409);
  assert.equal(made, 0);
  const credentials = await store.loadCredentials(unlinked);
  Object.assign(credentials, { registered: true, me: { id: '10000000001@s.whatsapp.net' }, account: {} });
  await store.saveCredentials(unlinked, credentials);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${unlinked}/connect` })).statusCode, 401);
  const connected = await app.inject({ method: 'POST', url: `/v1/sessions/${unlinked}/connect`, headers: auth });
  assert.equal(connected.statusCode, 202);
  assert.equal(connected.json().status, 'connecting');
  callbacks.onConnection('open');
  const status = await app.inject({ method: 'GET', url: `/v1/sessions/${unlinked}`, headers: auth });
  assert.deepEqual(status.json(), { id: unlinked, status: 'connected' });
  assert.equal(status.body.includes('10000000001'), false);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${unlinked}/connect`, headers: auth })).statusCode, 409);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${unlinked}/disconnect`, headers: auth })).json().status, 'disconnected');
  assert.equal(made, 1);
  assert.equal(closed, 1);
});

test('sesi terenkripsi bertahan saat restart dan key Signal dummy dapat diperbarui bersamaan', async (t) => {
  const { directory, key, store } = await fixture(t);
  const id = await store.create();
  const credentials = await store.loadCredentials(id);
  assert.ok(credentials.signedIdentityKey.private instanceof Uint8Array);
  await Promise.all([
    store.setKeys(id, { session: { first: Buffer.from('DUMMY_SECRET_FIRST') } }),
    store.setKeys(id, { session: { second: Buffer.from('DUMMY_SECRET_SECOND') } })
  ]);
  const raw = await readFile(path.join(directory, `${id}.session`), 'utf8');
  assert.equal(raw.includes('DUMMY_SECRET'), false);
  await store.close();
  const reopened = await openSessionStore(directory, key);
  try {
    const keys = await reopened.getKeys(id, 'session', ['first', 'second']);
    assert.equal(Buffer.from(keys.first).toString(), 'DUMMY_SECRET_FIRST');
    assert.equal(Buffer.from(keys.second).toString(), 'DUMMY_SECRET_SECOND');
    await reopened.setKeys(id, { session: { first: null } });
    assert.equal(Object.hasOwn(await reopened.getKeys(id, 'session', ['first']), 'first'), false);
  } finally { await reopened.close(); }
});

test('kunci salah, perubahan ciphertext, dan penyalinan lintas ID ditolak', async (t) => {
  const { directory, key, store } = await fixture(t);
  const first = await store.create();
  const second = await store.create();
  const original = await readFile(path.join(directory, `${first}.session`), 'utf8');
  await copyFile(path.join(directory, `${first}.session`), path.join(directory, `${second}.session`));
  await assert.rejects(store.exists(second));
  const envelope = JSON.parse(original);
  const data = Buffer.from(envelope.data, 'base64');
  data[0] ^= 1;
  envelope.data = data.toString('base64');
  await writeFile(path.join(directory, `${first}.session`), JSON.stringify(envelope), { mode: 0o600 });
  await assert.rejects(store.loadCredentials(first));
  await writeFile(path.join(directory, `${first}.session`), original, { mode: 0o600 });
  await store.close();
  await assert.rejects(openSessionStore(directory, randomBytes(32)));
  const correct = await openSessionStore(directory, key);
  try { assert.equal(await correct.exists(first), true); } finally { await correct.close(); }
  assert.equal(key.length, 32);
});

test('kunci direktori eksklusif, dan izin direktori serta ID tidak aman ditolak', async (t) => {
  const { directory, key, store } = await fixture(t);
  await assert.rejects(openSessionStore(directory, key), { code: 'EEXIST' });
  await assert.rejects(store.exists('../bad'));
  const id = await store.create();
  await assert.rejects(store.setKeys(id, { session: { constructor: 'dummy' } }));
  await store.close();
  await chmod(directory, 0o755);
  await assert.rejects(openSessionStore(directory, key));
  await chmod(directory, 0o700);
});

test('key check hilang tidak dibuat ulang jika sesi sudah ada', async (t) => {
  const { directory, key, store } = await fixture(t);
  await store.create();
  await store.close();
  await rm(path.join(directory, '.gateway-keycheck'));
  await assert.rejects(openSessionStore(directory, key));
  await assert.rejects(readFile(path.join(directory, '.gateway.lock')), { code: 'ENOENT' });
});

test('error penyimpanan tidak membocorkan detail melalui API', async (t) => {
  const { directory, store } = await fixture(t);
  const app = createApp(store, token);
  t.after(() => app.close());
  const id = (await app.inject({ method: 'POST', url: '/v1/sessions', headers: auth })).json().id;
  await writeFile(path.join(directory, `${id}.session`), 'DUMMY_SECRET_CORRUPTION', { mode: 0o600 });
  const response = await app.inject({ method: 'GET', url: `/v1/sessions/${id}`, headers: auth });
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.includes('DUMMY_SECRET'), false);
  assert.deepEqual(response.json(), { error: 'internal_error' });
});

test('server loopback dapat dimulai ulang dan membaca status sesi dummy', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-server-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise((resolve, reject) => reservation.close((error) => error ? reject(error) : resolve()));
  const key = randomBytes(32).toString('base64');
  const env = { ...process.env, WA_SESSION_DIR: directory, WA_SESSION_KEY: key, WA_GATEWAY_TOKEN: token, WA_GATEWAY_PORT: String(port), WA_GATEWAY_EXPERIMENTAL_SOCKET: '0', WA_GATEWAY_AUTO_RECOVER: '0' };
  let child;
  async function start() {
    child = spawn(process.execPath, ['dist/index.js'], { env, cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
    const current = child;
    const ready = new Promise((resolve, reject) => {
      current.stdout.once('data', resolve);
      current.once('error', reject);
      current.once('exit', (code) => reject(new Error(`Server exited before ready: ${code}`)));
    });
    let timer;
    try { await Promise.race([ready, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Startup timeout')), 10000); })]); }
    finally { clearTimeout(timer); }
  }
  async function stop() {
    const current = child;
    const exited = once(current, 'exit');
    current.kill('SIGTERM');
    const [code, signal] = await exited;
    assert.equal(code, 0);
    assert.equal(signal, null);
    child = undefined;
  }
  t.after(() => { if (child && child.exitCode === null) child.kill('SIGKILL'); });
  await start();
  const created = await fetch(`http://127.0.0.1:${port}/v1/sessions`, { method: 'POST', headers: auth });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  await stop();
  // Enabling the experimental transport is not itself a connection request.
  env.WA_GATEWAY_EXPERIMENTAL_SOCKET = '1';
  env.WA_GATEWAY_AUTO_RECOVER = '1';
  await start();
  const status = await fetch(`http://127.0.0.1:${port}/v1/status`, { headers: auth });
  assert.equal((await status.json()).whatsapp, 'experimental');
  const result = await fetch(`http://127.0.0.1:${port}/v1/sessions/${id}`, { headers: auth });
  assert.deepEqual(await result.json(), { id, status: 'disconnected' });
  await stop();
});
