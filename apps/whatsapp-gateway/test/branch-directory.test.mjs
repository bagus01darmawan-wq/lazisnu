import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createBranchDirectory } from '../dist/branch-directory.js';
import { openSessionStore } from '../dist/session-store.js';
import { createApp } from '../dist/app.js';

const serviceToken = randomBytes(32).toString('base64url');
const adminToken = randomBytes(32).toString('base64url');
const headers = { authorization: `Bearer ${adminToken}` };
const route = '/v1/internal/whatsapp-gateway/branches';
async function fakeBackend(t) {
  let state = { status: 200, body: { branches: [] } };
  let calls = 0;
  const server = createServer((req, res) => {
    calls += 1;
    if (req.url !== route || req.headers.authorization !== `Bearer ${serviceToken}`) { res.writeHead(401).end(); return; }
    res.setHeader('content-type', 'application/json');
    if (state.location) res.setHeader('location', state.location);
    res.writeHead(state.status).end(typeof state.body === 'string' ? state.body : JSON.stringify(state.body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  return { url: `http://127.0.0.1:${server.address().port}`, set(next) { state = next; }, get calls() { return calls; } };
}
async function fakeLinked(store) {
  const id = await store.create();
  const creds = await store.loadCredentials(id);
  Object.assign(creds, { registered: true, me: { id: '10000000001@s.whatsapp.net' }, account: {} });
  await store.saveCredentials(id, creds);
  return id;
}

test('direktori loopback menyuplai nama ranting dan memvalidasi pemetaan; kegagalan backend gagal tertutup', async (t) => {
  const server = await fakeBackend(t);
  const dir = await mkdtemp(path.join(tmpdir(), 'gateway-directory-'));
  const key = randomBytes(32);
  const store = await openSessionStore(dir, key);
  t.after(async () => { await store.close().catch(() => {}); await rm(dir, { recursive: true, force: true }); key.fill(0); });
  const branch = { id: randomUUID(), name: 'Ranting Dummy', code: 'DUMMY' };
  server.set({ status: 200, body: { branches: [branch] } });
  const directory = createBranchDirectory(server.url, serviceToken);
  const app = createApp(store, adminToken, undefined, directory);
  t.after(() => app.close());
  const session = await fakeLinked(store);
  assert.deepEqual((await app.inject({ method: 'GET', url: '/v1/branches', headers })).json(), { branches: [branch] });
  const url = `/v1/branches/${branch.id}/sessions`;
  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { primary: session, backup: null, revision: 0 } })).statusCode, 200);
  const other = randomUUID();
  assert.equal((await app.inject({ method: 'PUT', url: `/v1/branches/${other}/sessions`, headers, payload: { primary: session, backup: null, revision: 1 } })).statusCode, 404);
  server.set({ status: 503, body: { error: 'offline' } });
  assert.equal((await app.inject({ method: 'GET', url: '/v1/branches', headers })).statusCode, 503);
  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { primary: session, backup: null, revision: 1 } })).statusCode, 503);
  assert.deepEqual(await store.getBranchMapping(branch.id), { primary: session, backup: null });
  // Removing a stale mapping remains possible during an outage.
  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { primary: null, backup: null, revision: 1 } })).statusCode, 200);
  assert.deepEqual(await store.getBranchMapping(branch.id), { primary: null, backup: null });
  assert.ok(server.calls >= 4);
});

test('tanpa direktori, penetapan ditolak sementara pemetaan masih bisa dilepas', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'gateway-directory-'));
  const key = randomBytes(32); const store = await openSessionStore(dir, key);
  t.after(async () => { await store.close().catch(() => {}); await rm(dir, { recursive: true, force: true }); key.fill(0); });
  const id = await fakeLinked(store); const branch = randomUUID();
  await store.setBranchMapping(branch, { primary: id, backup: null });
  const app = createApp(store, adminToken);
  t.after(() => app.close());
  const url = `/v1/branches/${branch}/sessions`;
  assert.equal((await app.inject({ method: 'GET', url: '/v1/branches', headers })).statusCode, 503);
  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { primary: id, backup: null, revision: 1 } })).statusCode, 503);
  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { primary: null, backup: null, revision: 1 } })).statusCode, 200);
});

test('klien menolak URL berisiko, redirect, respons salah atau terlalu besar', async (t) => {
  const server = await fakeBackend(t);
  for (const url of ['http://localhost:1234', 'http://192.168.1.1:1234', 'https://127.0.0.1:1234', 'http://127.0.0.1:1234/path', 'http://127.0.0.1:1234/?x=1', 'http://user:pass@127.0.0.1:1234']) {
    assert.throws(() => createBranchDirectory(url, serviceToken));
  }
  assert.throws(() => createBranchDirectory(server.url, 'invalid'));
  const directory = createBranchDirectory(server.url, serviceToken);
  server.set({ status: 302, body: '', location: 'http://example.com/' });
  await assert.rejects(directory.list());
  server.set({ status: 200, body: { branches: [{ id: randomUUID(), name: 'Dummy', code: 'DUMMY', extra: 'not_allowed' }] } });
  await assert.rejects(directory.list());
  const duplicated = { id: randomUUID(), name: 'Dummy', code: 'DUMMY' };
  server.set({ status: 200, body: { branches: [duplicated, duplicated] } });
  await assert.rejects(directory.list());
  server.set({ status: 200, body: 'x'.repeat(300 * 1024) });
  await assert.rejects(directory.list());
});

test('direktori membedakan gangguan sementara dari konfigurasi dan respons tidak valid', async (t) => {
  const server = await fakeBackend(t);
  const directory = createBranchDirectory(server.url, serviceToken);
  server.set({ status: 503, body: { error: 'offline' } });
  await assert.rejects(directory.list(), { code: 'DIRECTORY_UNAVAILABLE' });
  server.set({ status: 503, body: { error: 'not_configured' } });
  await assert.rejects(directory.list(), { code: 'DIRECTORY_CONFIG' });
  server.set({ status: 503, body: { error: 'directory_too_large' } });
  await assert.rejects(directory.list(), { code: 'DIRECTORY_INVALID' });
  server.set({ status: 403, body: { error: 'forbidden' } });
  await assert.rejects(directory.list(), { code: 'DIRECTORY_CONFIG' });
  server.set({ status: 200, body: 'not-json' });
  await assert.rejects(directory.list(), { code: 'DIRECTORY_INVALID' });
});
