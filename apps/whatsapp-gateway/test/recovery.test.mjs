import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openSessionStore } from '../dist/session-store.js';
import { createConnectionManager } from '../dist/connection-manager.js';
import { recoverEligibleSessions, reconnectMappedSessions, superviseMappedReconnect } from '../dist/recovery.js';
import { createApp } from '../dist/app.js';

async function setup(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'wa-recovery-dummy-'));
  const key = randomBytes(32);
  let current = await openSessionStore(directory, key);
  t.after(async () => { await current.close().catch(() => {}); await rm(directory, { recursive: true, force: true }); key.fill(0); });
  return {
    directory, key,
    get store() { return current; },
    async restart() { await current.close(); current = await openSessionStore(directory, key); }
  };
}
async function linked(store, jid = '10000000001@s.whatsapp.net') {
  const id = await store.create();
  const credentials = await store.loadCredentials(id);
  Object.assign(credentials, { registered: true, me: { id: jid }, account: {} });
  await store.saveCredentials(id, credentials);
  return id;
}

test('sesi dummy opted-in dipulihkan termasuk yang memiliki penanda sebelumnya', async (t) => {
  const f = await setup(t);
  const eligible = await linked(f.store);
  const unselected = await linked(f.store);
  const dirty = await linked(f.store);
  const unlinked = await f.store.create();
  await assert.rejects(f.store.setRecovery(unlinked, true));
  await f.store.setRecovery(eligible, true);
  await f.store.setRecovery(dirty, true);
  await f.store.markConnectionStarting(dirty);
  await f.restart();
  const started = [];
  const manager = createConnectionManager(f.store, async () => ({ async close() {} }));
  const proxy = { ...manager, async start(id, options) { started.push(id); await manager.start(id, options); } };
  assert.deepEqual(await recoverEligibleSessions(f.store, proxy), { candidates: 2, started: 2, failed: 0, blocked: 0 });
  assert.deepEqual(started.sort(), [eligible, dirty].sort());
  assert.deepEqual(await f.store.getRecovery(eligible), { enabled: true, dirty: true });
  assert.deepEqual(await f.store.getRecovery(dirty), { enabled: true, dirty: true });
  assert.deepEqual(await f.store.getRecovery(unselected), { enabled: false, dirty: false });
  await manager.stop(eligible);
  await manager.stop(dirty);
  assert.deepEqual(await f.store.getRecovery(eligible), { enabled: true, dirty: false });
  await manager.close();
  await f.restart();
  const list = await f.store.listRecovery(); assert.deepEqual(list.candidates.sort(), [eligible, dirty].sort()); assert.equal(list.blocked, 0);
});

test('transport yang ditutup selesai dapat dipulihkan otomatis tanpa syarat bukti drain', async (t) => {
  const f = await setup(t);
  const id = await linked(f.store);
  await f.store.setRecovery(id, true);
  const manager = createConnectionManager(f.store, async () => ({ quiescenceUnproven: true, async close() {} }));
  await manager.start(id);
  await manager.stop(id);
  assert.deepEqual(await f.store.getRecovery(id), { enabled: true, dirty: false });
  await manager.close();
  await f.restart();
  let launches = 0;
  const again = createConnectionManager(f.store, async () => { launches++; return { async close() {} }; });
  assert.deepEqual(await recoverEligibleSessions(f.store, again), { candidates: 1, started: 1, failed: 0, blocked: 0 });
  assert.equal(launches, 1);
  const token = randomBytes(32).toString('base64url');
  const app = createApp(f.store, token, again);
  const headers = { authorization: `Bearer ${token}` };
  assert.deepEqual((await app.inject({ method: 'GET', url: `/v1/sessions/${id}`, headers })).json(), { id, status: 'connecting' });
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/connect`, headers })).statusCode, 409);
  assert.equal((await app.inject({ method: 'PUT', url: `/v1/sessions/${id}/recovery`, headers, payload: { enabled: true } })).statusCode, 409);
  assert.equal((await app.inject({ method: 'PUT', url: `/v1/sessions/${id}/recovery`, headers, payload: { enabled: false } })).statusCode, 200);
  assert.deepEqual(await f.store.getRecovery(id), { enabled: false, dirty: true });
  await app.close();
});

test('penyambungan manual sesi tertaut dirty memakai kredensial lama dan menolak socket ganda', async (t) => {
  const f = await setup(t); const id = await linked(f.store);
  await f.store.markConnectionStarting(id); await f.restart();
  let launches = 0; let callbacks;
  const manager = createConnectionManager(f.store, async (options) => { launches++; callbacks = options; return { async close() {} }; });
  await manager.start(id, { resumeLinked: true });
  assert.equal(launches, 1); assert.equal(callbacks.mode, 'resume');
  await assert.rejects(manager.start(id, { resumeLinked: true })); assert.equal(launches, 1);
  callbacks.onConnection('open');
  for (let i = 0; i < 50 && manager.status(id) !== 'connected'; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(manager.status(id), 'connected');
  assert.equal((await f.store.getRecovery(id)).dirty, true);
  await manager.close();
  const unlinked = await f.store.create();
  const other = createConnectionManager(f.store, async () => { throw new Error('must not launch'); });
  await assert.rejects(other.start(unlinked, { resumeLinked: true }));
});

test('startup mencoba nomor yang dipetakan termasuk dirty tanpa membuat socket ganda', async (t) => {
  const f = await setup(t); const branch = '90000000-0000-4000-8000-000000000001';
  const primary = await linked(f.store); const unused = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary, backup: null });
  await f.store.markConnectionStarting(primary); await f.restart();
  let launches = 0; let callback;
  const manager = createConnectionManager(f.store, async (options) => { launches++; callback = options; return { async close() {} }; });
  const directory = { async find(id) { return id === branch ? { id } : undefined; } };
  assert.deepEqual(await reconnectMappedSessions(f.store, manager, directory), { candidates: 1, started: 1, failed: 0 });
  assert.equal(launches, 1); assert.equal(callback.mode, 'resume');
  assert.equal(manager.status(unused), 'disconnected');
  assert.deepEqual(await reconnectMappedSessions(f.store, manager, directory), { candidates: 1, started: 0, failed: 1 });
  assert.equal(launches, 1); callback.onConnection('open');
  for (let i = 0; i < 50 && manager.status(primary) !== 'connected'; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(manager.status(primary), 'connected'); await manager.close();
});

test('startup tidak menyambungkan nomor yang dilepas saat menunggu direktori', async (t) => {
  const f = await setup(t); const branch = '90000000-0000-4000-8000-000000000001'; const id = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary: id, backup: null });
  let launches = 0;
  const manager = createConnectionManager(f.store, async () => { launches++; return { async close() {} }; });
  const directory = { async find(value) { await f.store.setBranchMapping(branch, { primary: null, backup: null }); return { id: value }; } };
  assert.deepEqual(await reconnectMappedSessions(f.store, manager, directory), { candidates: 1, started: 0, failed: 1 });
  assert.equal(launches, 0);
});

test('perintah berhenti mencegah sambungan otomatis sampai nomor disambungkan lagi', async (t) => {
  const f = await setup(t); const branch = '90000000-0000-4000-8000-000000000001'; const id = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary: id, backup: null });
  const manager = createConnectionManager(f.store, async () => ({ async close() {} }));
  const token = randomBytes(32).toString('base64url'); const headers = { authorization: `Bearer ${token}` };
  const app = createApp(f.store, token, manager);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/disconnect`, headers })).statusCode, 200);
  const directory = { async find(value) { return { id: value }; } };
  assert.deepEqual(await reconnectMappedSessions(f.store, manager, directory), { candidates: 0, started: 0, failed: 0 });
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/connect`, headers })).statusCode, 202);
  assert.equal((await f.store.getRecovery(id)).paused, false);
  await app.close();
});

test('endpoint recovery menolak permintaan tak sah dan hanya mengaktifkan sesi terhubung dummy', async (t) => {
  const f = await setup(t);
  const unlinked = await f.store.create();
  const id = await linked(f.store);
  const token = randomBytes(32).toString('base64url');
  const headers = { authorization: `Bearer ${token}` };
  const app = createApp(f.store, token);
  assert.equal((await app.inject({ method: 'PUT', url: `/v1/sessions/${id}/recovery`, payload: { enabled: true } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'PUT', url: `/v1/sessions/${unlinked}/recovery`, headers, payload: { enabled: true } })).statusCode, 409);
  assert.equal((await app.inject({ method: 'PUT', url: `/v1/sessions/${id}/recovery`, headers, payload: { enabled: true, extra: 'no' } })).statusCode, 400);
  assert.deepEqual((await app.inject({ method: 'PUT', url: `/v1/sessions/${id}/recovery`, headers, payload: { enabled: true } })).json(), { enabled: true });
  assert.deepEqual((await app.inject({ method: 'GET', url: `/v1/sessions/${id}/recovery`, headers })).json(), { enabled: true, inspection_required: false, retired: false });
  await app.close();
});

const transientDirectory = () => { const error = new Error('directory unavailable'); error.code = 'DIRECTORY_UNAVAILABLE'; return error; };
const configDirectory = () => { const error = new Error('bad token'); error.code = 'DIRECTORY_CONFIG'; return error; };

test('direktori gagal sementara lalu siap: sesi terpetakan disambung sekali', async (t) => {
  const f = await setup(t);
  const branch = '90000000-0000-4000-8000-000000000001';
  const id = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary: id, backup: null });
  let lists = 0;
  let launches = 0;
  const manager = createConnectionManager(f.store, async () => { launches += 1; return { async close() {} }; });
  const directory = {
    async list() { lists += 1; if (lists < 3) throw transientDirectory(); return [{ id: branch, name: 'Uji', code: 'UJI' }]; },
    async find(value) { return value === branch ? { id: value } : undefined; },
  };
  const statuses = [];
  const result = await reconnectMappedSessions(f.store, manager, directory, {
    waitForDirectory: true, sleep: async () => {}, timeoutMs: 5000, onStatus: (status) => statuses.push(status),
  });
  assert.deepEqual(result, { candidates: 1, started: 1, failed: 0, status: 'ready', waits: 2, skipped: 0 });
  assert.deepEqual(statuses, ['ready']);
  assert.equal(launches, 1);
  assert.equal(manager.status(id), 'connecting');
  await manager.close();
});

test('konfigurasi direktori ditolak: gagal jelas tanpa retry cepat', async (t) => {
  const f = await setup(t);
  const branch = '90000000-0000-4000-8000-000000000001';
  const id = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary: id, backup: null });
  let launches = 0;
  const manager = createConnectionManager(f.store, async () => { launches += 1; return { async close() {} }; });
  const directory = { async list() { throw configDirectory(); }, async find() { throw new Error('tidak boleh dipanggil'); } };
  const result = await reconnectMappedSessions(f.store, manager, directory, {
    waitForDirectory: true, timeoutMs: 5000, sleep: async () => { throw new Error('tidak boleh menunggu'); },
  });
  assert.deepEqual(result, { candidates: 0, started: 0, failed: 0, status: 'configuration_error', waits: 0 });
  const supervised = await superviseMappedReconnect(f.store, manager, directory, {
    timeoutMs: 5000, sleep: async () => { throw new Error('tidak boleh menunggu'); },
  });
  assert.equal(supervised.status, 'configuration_error');
  assert.equal(launches, 0);
  await manager.close();
});

test('direktori tidak siap sampai batas waktu: dilaporkan belum siap dan tidak menyambung', async (t) => {
  const f = await setup(t);
  const branch = '90000000-0000-4000-8000-000000000001';
  const id = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary: id, backup: null });
  let launches = 0;
  const manager = createConnectionManager(f.store, async () => { launches += 1; return { async close() {} }; });
  const directory = { async list() { throw transientDirectory(); }, async find() { throw new Error('tidak boleh dipanggil'); } };
  const result = await reconnectMappedSessions(f.store, manager, directory, {
    waitForDirectory: true, sleep: async () => {}, timeoutMs: 1,
  });
  assert.equal(result.status, 'not_ready');
  assert.ok(result.waits >= 1);
  assert.equal(result.started, 0);
  assert.equal(launches, 0);
  await manager.close();
});

test('pemetaan dilepas saat menunggu dan shutdown membatalkan sambungan', async (t) => {
  const f = await setup(t);
  const branch = '90000000-0000-4000-8000-000000000001';
  const id = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary: id, backup: null });
  let lists = 0;
  let launches = 0;
  const manager = createConnectionManager(f.store, async () => { launches += 1; return { async close() {} }; });
  const directory = {
    async list() {
      lists += 1;
      if (lists === 1) throw transientDirectory();
      await f.store.setBranchMapping(branch, { primary: null, backup: null });
      return [{ id: branch, name: 'Uji', code: 'UJI' }];
    },
    async find(value) { return value === branch ? { id: value } : undefined; },
  };
  const first = await reconnectMappedSessions(f.store, manager, directory, { waitForDirectory: true, sleep: async () => {} });
  assert.deepEqual(first, { candidates: 0, started: 0, failed: 0, status: 'ready', waits: 1, skipped: 0 });
  const controller = new AbortController();
  controller.abort();
  const second = await reconnectMappedSessions(f.store, manager, directory, {
    waitForDirectory: true, signal: controller.signal, sleep: async () => {},
  });
  assert.equal(second.status, 'cancelled');
  assert.equal(second.started, 0);
  assert.equal(launches, 0);
  await manager.close();
});

test('sesi dengan penanda sebelumnya tidak menerima socket kedua', async (t) => {
  const f = await setup(t);
  const branch = '90000000-0000-4000-8000-000000000001';
  const id = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary: id, backup: null });
  await f.store.markConnectionStarting(id);
  await f.restart();
  let launches = 0;
  const manager = createConnectionManager(f.store, async () => { launches += 1; return { async close() {} }; });
  const directory = {
    async list() { return [{ id: branch, name: 'Uji', code: 'UJI' }]; },
    async find(value) { return value === branch ? { id: value } : undefined; },
  };
  const options = { waitForDirectory: true, sleep: async () => {} };
  const first = await reconnectMappedSessions(f.store, manager, directory, options);
  assert.equal(first.started, 1);
  assert.equal(launches, 1);
  const second = await reconnectMappedSessions(f.store, manager, directory, options);
  assert.equal(second.started, 0);
  assert.equal(launches, 1);
  await manager.close();
});

test('shutdown saat pemeriksaan ranting berlangsung tidak memulai socket', async (t) => {
  const f = await setup(t); const branch = '90000000-0000-4000-8000-000000000001';
  const id = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary: id, backup: null });
  let launches = 0;
  const manager = createConnectionManager(f.store, async () => { launches++; return { async close() {} }; });
  const controller = new AbortController();
  const directory = {
    async list() { return [{ id: branch, name: 'Uji', code: 'UJI' }]; },
    async find() { controller.abort(); return { id: branch }; },
  };
  const result = await reconnectMappedSessions(f.store, manager, directory, { waitForDirectory: true, signal: controller.signal });
  assert.equal(result.status, 'cancelled');
  assert.equal(result.started, 0);
  assert.equal(launches, 0);
  await manager.close();
});

test('shutdown saat factory berjalan menghentikan percobaan tanpa reconnect lagi', async (t) => {
  const f = await setup(t); const branch = '90000000-0000-4000-8000-000000000001';
  const id = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary: id, backup: null });
  let entered; let release; let launches = 0; let closed = 0;
  const ready = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const manager = createConnectionManager(f.store, async () => {
    launches++; entered(); await gate;
    return { async close() { closed++; } };
  });
  const controller = new AbortController();
  const directory = {
    async list() { return [{ id: branch, name: 'Uji', code: 'UJI' }]; },
    async find() { return { id: branch }; },
  };
  const pending = reconnectMappedSessions(f.store, manager, directory, { waitForDirectory: true, signal: controller.signal });
  await ready;
  controller.abort();
  release();
  const result = await pending;
  await manager.close();
  assert.equal(result.status, 'cancelled');
  assert.equal(result.started, 0);
  assert.equal(launches, 1);
  assert.equal(closed, 1);
});

test('retry latar belakang melanjutkan setelah batas awal dan direktori kembali', async (t) => {
  const f = await setup(t); const branch = '90000000-0000-4000-8000-000000000001';
  const id = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary: id, backup: null });
  let now = 0; let launches = 0;
  const cycles = [];
  const manager = createConnectionManager(f.store, async () => { launches++; return { async close() {} }; });
  const directory = {
    async list() { if (now < 91_000) throw transientDirectory(); return [{ id: branch, name: 'Uji', code: 'UJI' }]; },
    async find(value) { return value === branch ? { id: value } : undefined; },
  };
  const result = await superviseMappedReconnect(f.store, manager, directory, {
    timeoutMs: 90_000, now: () => now, sleep: async (ms) => { now += ms; },
    onCycle: (cycle) => cycles.push(cycle.status),
  });
  assert.deepEqual(cycles, ['not_ready', 'ready']);
  assert.ok(now >= 91_000);
  assert.equal(result.started, 1);
  assert.equal(launches, 1);
  await manager.close();
});

test('direktori terganggu setelah siap dicoba lagi tanpa menggandakan sesi yang sudah dimulai', async (t) => {
  const f = await setup(t);
  const firstBranch = '90000000-0000-4000-8000-000000000001';
  const secondBranch = '90000000-0000-4000-8000-000000000002';
  const first = await linked(f.store); const second = await linked(f.store, '10000000002@s.whatsapp.net');
  await f.store.setBranchMapping(firstBranch, { primary: first, backup: null });
  await f.store.setBranchMapping(secondBranch, { primary: second, backup: null });
  let secondAttempts = 0; let launches = 0;
  const manager = createConnectionManager(f.store, async () => { launches++; return { async close() {} }; });
  const directory = {
    async list() { return []; },
    async find(value) {
      if (value === secondBranch && secondAttempts++ === 0) throw transientDirectory();
      return { id: value };
    },
  };
  const cycles = [];
  const result = await superviseMappedReconnect(f.store, manager, directory, {
    sleep: async () => {}, onCycle: (cycle) => cycles.push(cycle.status),
  });
  assert.deepEqual(cycles, ['not_ready', 'ready']);
  assert.equal(result.started, 1);
  assert.equal(launches, 2);
  assert.equal(manager.status(first), 'connecting');
  assert.equal(manager.status(second), 'connecting');
  await manager.close();
});

test('sesi yang dihentikan saat menunggu tidak dicoba lagi', async (t) => {
  const f = await setup(t); const branch = '90000000-0000-4000-8000-000000000001';
  const id = await linked(f.store);
  await f.store.setBranchMapping(branch, { primary: id, backup: null });
  let lists = 0; let launches = 0;
  const manager = createConnectionManager(f.store, async () => { launches++; return { async close() {} }; });
  const directory = {
    async list() { if (++lists === 1) throw transientDirectory(); return [{ id: branch, name: 'Uji', code: 'UJI' }]; },
    async find(value) { return { id: value }; },
  };
  const result = await superviseMappedReconnect(f.store, manager, directory, {
    sleep: async () => { await f.store.setRecovery(id, false, { pauseMapped: true }); },
  });
  assert.equal(result.status, 'ready');
  assert.equal(result.started, 0);
  assert.equal(launches, 0);
  await manager.close();
});
