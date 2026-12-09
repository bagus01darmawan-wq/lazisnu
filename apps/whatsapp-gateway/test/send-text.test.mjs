import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openSessionStore } from '../dist/session-store.js';
import { createConnectionManager } from '../dist/connection-manager.js';
import { createApp } from '../dist/app.js';

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-send-test-')); const key = randomBytes(32);
  const store = await openSessionStore(dir, key);
  t.after(async () => { await store.close().catch(() => {}); await rm(dir, { recursive: true, force: true }); key.fill(0); });
  return store;
}
async function linked(store, phone) {
  const id = await store.create(); const creds = await store.loadCredentials(id);
  Object.assign(creds, { registered: true, me: { id: `${phone}@s.whatsapp.net` }, account: {} }); await store.saveCredentials(id, creds); return id;
}
const directory = { async find(id) { return { id, name: 'Uji', code: 'UJI' }; }, async list() { return []; } };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('API mengirim lewat utama dan memakai cadangan ranting yang sama ketika utama terputus, tanpa tukar slot', async (t) => {
  const store = await fixture(t); const branch = randomUUID();
  const primary = await linked(store, '628100000001'); const backup = await linked(store, '628100000002');
  await store.setBranchMapping(branch, { primary, backup });
  const calls = []; const manager = { isFenced: () => false, status: () => 'connected', async sendText(id, phone, text) { calls.push({ id, phone, text }); return 'submitted'; }, async close() {} };
  const token = randomBytes(32).toString('base64url'); const app = createApp(store, token, manager, directory); t.after(() => app.close());
  const url = `/v1/branches/${branch}/messages`; const headers = { authorization: `Bearer ${token}` };
  assert.equal((await app.inject({ method: 'POST', url, payload: { phone: '628123456789', text: 'Pesan dummy' } })).statusCode, 401);
  for (const payload of [{ phone: '+628123456789', text: 'uji' }, { phone: '628123456789', text: ' ' }, { phone: '628123456789', text: 'x'.repeat(513) }, { phone: '628123456789', text: 'uji', extra: true }]) {
    assert.equal((await app.inject({ method: 'POST', url, headers, payload })).statusCode, 400);
  }
  const response = await app.inject({ method: 'POST', url, headers, payload: { phone: '628123456789', text: 'Pesan dummy' } });
  assert.equal(response.statusCode, 200); assert.deepEqual(response.json(), { result: 'submitted' });
  assert.deepEqual(calls, [{ id: primary, phone: '628123456789', text: 'Pesan dummy' }]);
  assert.equal(response.body.includes('628123456789'), false); assert.equal(response.body.includes('Pesan dummy'), false);
  manager.status = (id) => id === primary ? 'disconnected' : 'connected';
  const auditBefore = await store.listMappingAudit();
  const viaBackup = await app.inject({ method: 'POST', url, headers, payload: { phone: '628123456789', text: 'uji' } });
  assert.equal(viaBackup.statusCode, 200); assert.deepEqual(viaBackup.json(), { result: 'submitted', used_backup: true });
  assert.equal(calls.length, 2); assert.equal(calls[1].id, backup);
  // GW-08: failover tidak menukar slot dan tidak menulis audit pemetaan baru.
  assert.deepEqual(await store.getBranchMapping(branch), { primary, backup });
  assert.equal((await store.listMappingAudit()).length, auditBefore.length);
  manager.status = () => 'connected'; manager.sendText = async () => 'unknown';
  const unknown = await app.inject({ method: 'POST', url, headers, payload: { phone: '628123456789', text: 'uji' } });
  assert.equal(unknown.statusCode, 202); assert.equal(unknown.json().result, 'unknown');
});

test('kedua nomor terputus tidak memicu pengiriman; utama masih menghubungkan memakai cadangan tanpa tukar slot', async (t) => {
  const store = await fixture(t); const branch = randomUUID(); const other = randomUUID();
  const primary = await linked(store, '628100000001'); const backup = await linked(store, '628100000002'); const unrelated = await linked(store, '628100000003');
  await store.setBranchMapping(branch, { primary, backup }); await store.setBranchMapping(other, { primary: unrelated, backup: null });
  let primaryStatus = 'disconnected'; let calls = 0;
  const manager = { isFenced: () => false, status: (id) => id === unrelated ? 'connected' : id === primary ? primaryStatus : 'disconnected', async sendText() { calls++; return 'submitted'; }, async close() {} };
  const token = randomBytes(32).toString('base64url'); const app = createApp(store, token, manager, directory); t.after(() => app.close());
  const url = `/v1/branches/${branch}/messages`; const options = { method: 'POST', url, headers: { authorization: `Bearer ${token}` }, payload: { phone: '628123456789', text: 'uji' } };
  assert.equal((await app.inject(options)).json().error, 'primary_unavailable'); assert.equal(calls, 0);
  manager.status = (id) => id === primary ? primaryStatus : 'connected'; primaryStatus = 'connecting';
  const viaBackup = await app.inject(options);
  assert.equal(viaBackup.json().result, 'submitted'); assert.equal(viaBackup.json().used_backup, true); assert.equal(calls, 1);
  assert.deepEqual(await store.getBranchMapping(branch), { primary, backup });
});

test('hasil utama unknown saat koneksi terputus dilaporkan bersama percobaan cadangan', async (t) => {
  const store = await fixture(t); const branch = randomUUID(); const primary = await linked(store, '628100000001'); const backup = await linked(store, '628100000002');
  await store.setBranchMapping(branch, { primary, backup }); let primaryStatus = 'connected'; const calls = [];
  const manager = { isFenced: () => false, status: (id) => id === primary ? primaryStatus : 'connected', async sendText(id) { calls.push(id); if (id === primary) { primaryStatus = 'failed'; return 'unknown'; } return 'submitted'; }, async close() {} };
  const token = randomBytes(32).toString('base64url'); const app = createApp(store, token, manager, directory); t.after(() => app.close());
  const response = await app.inject({ method: 'POST', url: `/v1/branches/${branch}/messages`, headers: { authorization: `Bearer ${token}` }, payload: { phone: '628123456789', text: 'uji' } });
  assert.deepEqual(response.json(), { result: 'submitted', used_backup: true, previous_unknown: true });
  assert.deepEqual(calls, [primary, backup]); assert.deepEqual(await store.getBranchMapping(branch), { primary, backup });
});

test('direktori yang tidak tersedia saat failover tidak mengubah pemetaan atau mengirim', async (t) => {
  const store = await fixture(t); const branch = randomUUID(); const primary = await linked(store, '628100000001'); const backup = await linked(store, '628100000002');
  await store.setBranchMapping(branch, { primary, backup }); let lookups = 0; let sends = 0;
  const changingDirectory = { async find(id) { if (++lookups === 1) return { id }; throw new Error('unavailable'); } };
  const manager = { isFenced: () => false, status: (id) => id === primary ? 'disconnected' : 'connected', async sendText() { sends++; return 'submitted'; }, async close() {} };
  const token = randomBytes(32).toString('base64url'); const app = createApp(store, token, manager, changingDirectory); t.after(() => app.close());
  const response = await app.inject({ method: 'POST', url: `/v1/branches/${branch}/messages`, headers: { authorization: `Bearer ${token}` }, payload: { phone: '628123456789', text: 'uji' } });
  assert.equal(response.statusCode, 503); assert.equal(response.json().error, 'directory_unavailable'); assert.equal(sends, 0);
  assert.deepEqual(await store.getBranchMapping(branch), { primary, backup });
});

test('satu ranting hanya menunggu satu pengiriman; ranting lain dapat berjalan', async (t) => {
  const store = await fixture(t); const a = randomUUID(); const b = randomUUID(); const first = await linked(store, '628100000001'); const second = await linked(store, '628100000002');
  await store.setBranchMapping(a, { primary: first, backup: null }); await store.setBranchMapping(b, { primary: second, backup: null });
  let release; let entered; const gate = new Promise((resolve) => { release = resolve; }); const started = new Promise((resolve) => { entered = resolve; });
  const manager = { isFenced: () => false, status: () => 'connected', async sendText(id) { if (id === first) { entered(); return gate; } return 'submitted'; }, async close() {} };
  const token = randomBytes(32).toString('base64url'); const app = createApp(store, token, manager, directory); t.after(() => app.close());
  const request = (branch) => app.inject({ method: 'POST', url: `/v1/branches/${branch}/messages`, headers: { authorization: `Bearer ${token}` }, payload: { phone: '628123456789', text: 'uji' } });
  const firstSend = request(a); await started;
  assert.equal((await request(a)).json().error, 'busy'); assert.equal((await request(b)).json().result, 'submitted');
  release('submitted'); assert.equal((await firstSend).json().result, 'submitted');
});

test('manager mencegah pengiriman bersamaan dan melepas slot setelah timeout unknown', async (t) => {
  const store = await fixture(t); const id = await linked(store, '628100000001'); let callbacks; let release; let calls = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const manager = createConnectionManager(store, async (options) => { callbacks = options; return { async close() {}, async sendText() { calls++; return gate; } }; }, { sendTimeoutMs: 40 });
  await manager.start(id); callbacks.onConnection('open');
  for (let i = 0; i < 50 && manager.status(id) !== 'connected'; i++) await pause(10);
  assert.equal(manager.status(id), 'connected');
  const first = manager.sendText(id, '628123456789', 'uji');
  assert.equal(await manager.sendText(id, '628123456789', 'lain'), 'busy');
  assert.equal(await first, 'unknown');
  assert.equal(await manager.sendText(id, '628123456789', 'ulang'), 'unknown');
  assert.equal(calls, 2); release(true); await pause(0);
  assert.equal(await manager.sendText(id, '628123456789', 'sesudah selesai'), 'submitted');
  await manager.close();
});
