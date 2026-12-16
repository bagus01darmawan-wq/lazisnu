import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openSessionStore } from '../dist/session-store.js';
import { createConnectionManager } from '../dist/connection-manager.js';
import { recoverEligibleSessions } from '../dist/recovery.js';
import { createApp } from '../dist/app.js';

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-safe-dummy-'));
  const key = randomBytes(32);
  let store = await openSessionStore(dir, key);
  t.after(async () => { await store.close().catch(() => {}); await rm(dir, { recursive: true, force: true }); key.fill(0); });
  return { dir, get store() { return store; }, async restart() { await store.close(); store = await openSessionStore(dir, key); } };
}
async function linked(store) {
  const id = await store.create();
  const creds = await store.loadCredentials(id);
  Object.assign(creds, { registered: true, me: { id: '10000000001@s.whatsapp.net' }, account: {} });
  await store.saveCredentials(id, creds);
  return id;
}
const makeToken = () => randomBytes(32).toString('base64url');

// All sessions, credentials and transports below are dummy; no WhatsApp access.
test('penghentian manual menonaktifkan pemulihan otomatis bahkan setelah restart', async (t) => {
  const f = await fixture(t);
  const id = await linked(f.store);
  await f.store.setRecovery(id, true);
  let closed = 0;
  const manager = createConnectionManager(f.store, async () => ({ async close() { closed += 1; } }));
  const token = makeToken();
  const headers = { authorization: `Bearer ${token}` };
  const app = createApp(f.store, token, manager);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/connect`, headers })).statusCode, 202);
  const response = await app.inject({ method: 'POST', url: `/v1/sessions/${id}/disconnect`, headers });
  assert.deepEqual(response.json(), { id, status: 'disconnected' });
  assert.equal(closed, 1);
  assert.deepEqual(await f.store.getRecovery(id), { enabled: false, dirty: false, paused: true });
  await app.close();
  await f.restart();
  const again = createConnectionManager(f.store, async () => { throw new Error('must not connect'); });
  assert.deepEqual(await recoverEligibleSessions(f.store, again), { candidates: 0, started: 0, failed: 0, blocked: 0 });
  await again.close();
});

test('permintaan pemulihan dan berhenti berurutan per sesi; berhenti terakhir menang', async (t) => {
  const f = await fixture(t);
  const id = await linked(f.store);
  let release;
  let entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const ready = new Promise((resolve) => { entered = resolve; });
  const slow = { ...f.store, async setRecovery(sessionId, enabled, options) {
    if (enabled) { entered(); await gate; }
    return f.store.setRecovery(sessionId, enabled, options);
  } };
  const token = makeToken();
  const headers = { authorization: `Bearer ${token}` };
  const app = createApp(slow, token);
  const enabling = app.inject({ method: 'PUT', url: `/v1/sessions/${id}/recovery`, headers, payload: { enabled: true } });
  await ready;
  const stopping = app.inject({ method: 'POST', url: `/v1/sessions/${id}/disconnect`, headers });
  release();
  assert.equal((await enabling).statusCode, 200);
  assert.equal((await stopping).statusCode, 200);
  assert.deepEqual(await f.store.getRecovery(id), { enabled: false, dirty: false, paused: true });
  await app.close();
});

test('pemulihan otomatis yang sudah terjadwal tidak memulai sesi setelah pengguna menghentikan', async (t) => {
  const f = await fixture(t);
  const id = await linked(f.store);
  await f.store.setRecovery(id, true);
  let release;
  let entered;
  let made = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const ready = new Promise((resolve) => { entered = resolve; });
  const manager = createConnectionManager(f.store, async () => { made += 1; return { async close() {} }; });
  const delayed = { ...manager, async start(sessionId, options) { entered(); await gate; return manager.start(sessionId, options); } };
  const recovering = recoverEligibleSessions(f.store, delayed);
  await ready;
  const token = makeToken();
  const app = createApp(f.store, token, manager);
  const response = await app.inject({ method: 'POST', url: `/v1/sessions/${id}/disconnect`, headers: { authorization: `Bearer ${token}` } });
  assert.equal(response.statusCode, 200);
  release();
  assert.deepEqual(await recovering, { candidates: 1, started: 0, failed: 1, blocked: 0 });
  assert.equal(made, 0);
  assert.equal(manager.status(id), 'disconnected');
  assert.deepEqual(await f.store.getRecovery(id), { enabled: false, dirty: false, paused: true });
  await app.close();
});

test('gagal menyimpan penghentian eksplisit mem-fence koneksi dan mempertahankan status tidak pasti', async (t) => {
  const f = await fixture(t);
  const id = await linked(f.store);
  await f.store.setRecovery(id, true);
  const faulty = { ...f.store, async setRecovery() { throw new Error('DUMMY_PRIVATE_STORAGE_ERROR'); } };
  let closed = 0;
  const manager = createConnectionManager(faulty, async () => ({ async close() { closed += 1; } }));
  await manager.start(id);
  const token = makeToken();
  const app = createApp(faulty, token, manager);
  const response = await app.inject({ method: 'POST', url: `/v1/sessions/${id}/disconnect`, headers: { authorization: `Bearer ${token}` } });
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.includes('DUMMY_PRIVATE'), false);
  assert.equal(manager.isFenced(), true);
  assert.equal(manager.status(id), 'failed');
  assert.equal(closed, 1);
  assert.deepEqual(await f.store.getRecovery(id), { enabled: true, dirty: true });
  await assert.rejects(app.close());
});

test('arsip aman mempertahankan kredensial dan kunci serta menolak pemakaian ulang', async (t) => {
  const f = await fixture(t);
  const id = await linked(f.store);
  const other = await linked(f.store);
  await f.store.setKeys(id, { session: { dummy: Buffer.from('DUMMY_SESSION_KEY') } });
  await f.store.setRecovery(id, true);
  await f.store.markConnectionStarting(id);
  const before = await f.store.loadCredentials(id);
  const token = makeToken();
  const headers = { authorization: `Bearer ${token}` };
  const manager = createConnectionManager(f.store, async () => { throw new Error('must not connect'); });
  const app = createApp(f.store, token, manager);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/retire`, payload: { confirm: 'RETIRE_SESSION' } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/retire`, headers, payload: { confirm: 'wrong' } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${other}/retire`, headers, payload: { confirm: 'RETIRE_SESSION' } })).statusCode, 409);
  const retired = await app.inject({ method: 'POST', url: `/v1/sessions/${id}/retire`, headers, payload: { confirm: 'RETIRE_SESSION' } });
  assert.deepEqual(retired.json(), { id, status: 'retired' });
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/retire`, headers, payload: { confirm: 'RETIRE_SESSION' } })).statusCode, 200);
  assert.deepEqual((await app.inject({ method: 'GET', url: `/v1/sessions/${id}`, headers })).json(), { id, status: 'retired' });
  assert.deepEqual((await app.inject({ method: 'GET', url: `/v1/sessions/${id}/recovery`, headers })).json(), { enabled: false, inspection_required: false, retired: true });
  assert.deepEqual(await f.store.loadCredentials(id), before);
  assert.equal(Buffer.from((await f.store.getKeys(id, 'session', ['dummy'])).dummy).toString(), 'DUMMY_SESSION_KEY');
  assert.equal((await readFile(path.join(f.dir, `${id}.session`), 'utf8')).includes('DUMMY_SESSION_KEY'), false);
  await assert.rejects(f.store.markConnectionStarting(id));
  await assert.rejects(f.store.markConnectionClean(id));
  await assert.rejects(f.store.setRecovery(id, true));
  await assert.rejects(f.store.setKeys(id, { session: { dummy: null } }));
  await assert.rejects(f.store.saveCredentials(id, before));
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/connect`, headers })).statusCode, 409);
  assert.deepEqual(await f.store.listRecovery(), { candidates: [], blocked: 0 });
  assert.equal(await f.store.exists(other), true);
  const replacement = (await app.inject({ method: 'POST', url: '/v1/sessions', headers })).json();
  assert.notEqual(replacement.id, id);
  assert.equal(replacement.status, 'disconnected');
  await app.close();
  await f.restart();
  assert.equal((await f.store.getRecovery(id)).retired, true);
  assert.deepEqual(await f.store.listRecovery(), { candidates: [], blocked: 0 });
});

test('sesi yang masih dikelola tidak dapat diarsipkan walau bertanda tidak pasti', async (t) => {
  const f = await fixture(t);
  const id = await linked(f.store);
  const manager = createConnectionManager(f.store, async () => ({ async close() {} }));
  await manager.start(id);
  const token = makeToken();
  const headers = { authorization: `Bearer ${token}` };
  const app = createApp(f.store, token, manager);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/retire`, headers, payload: { confirm: 'RETIRE_SESSION' } })).statusCode, 409);
  assert.notEqual((await f.store.getRecovery(id)).retired, true);
  await manager.stop(id);
  await app.close();
});

test('reservasi arsip mencegah balapan dengan memulai socket palsu', async (t) => {
  const f = await fixture(t);
  const id = await linked(f.store);
  await f.store.markConnectionStarting(id);
  let release;
  let entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const ready = new Promise((resolve) => { entered = resolve; });
  const slow = { ...f.store, async retireSession(value) { entered(); await gate; return f.store.retireSession(value); } };
  let made = 0;
  const manager = createConnectionManager(slow, async () => { made += 1; return { async close() {} }; });
  const retiring = manager.retire(id);
  await ready;
  await assert.rejects(manager.start(id));
  release();
  await retiring;
  assert.equal((await f.store.getRecovery(id)).retired, true);
  assert.equal(made, 0);
  await manager.close();
});
