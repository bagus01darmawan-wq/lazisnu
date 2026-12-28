import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { Script } from 'node:vm';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDashboardAccounts } from '../dist/dashboard-accounts.js';
import { openSessionStore } from '../dist/session-store.js';
import { createDashboard } from '../dist/dashboard.js';
import { dashboardJs } from '../dist/dashboard-ui.js';

const port = 43117;
const origin = `http://127.0.0.1:${port}`;
const host = `127.0.0.1:${port}`;
const initPass = 'dummy-initial-admin-pass';
const adminPass = 'dummy-changed-admin-pass';
const firstPass = 'dummy-initial-branch-pass';
const changedPass = 'dummy-changed-branch-pass';
const resetPass = 'dummy-reset-branch-pass';
const branchA = { id: randomUUID(), name: 'Ranting A dummy', code: 'DUMA' };
const branchB = { id: randomUUID(), name: 'Ranting B dummy', code: 'DUMB' };
const branches = [branchA, branchB];
const directory = { async list() { return branches; }, async find(id) { return branches.find((item) => item.id === id); } };
const base = { host, origin };
async function fixture(t, manager) {
  const root = await mkdtemp(path.join(tmpdir(), 'wa-dashboard-'));
  const accountDir = path.join(root, 'accounts'); const sessionDir = path.join(root, 'sessions');
  const { mkdir } = await import('node:fs/promises'); await mkdir(accountDir, { mode: 0o700 }); await mkdir(sessionDir, { mode: 0o700 });
  const key = randomBytes(32); const sessionKey = randomBytes(32);
  const accounts = await openDashboardAccounts(accountDir, key, { username: 'admin-test', password: initPass });
  const store = await openSessionStore(sessionDir, sessionKey);
  const app = createDashboard(accounts, store, directory, manager, port);
  t.after(async () => { await app.close().catch(() => {}); await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }); key.fill(0); sessionKey.fill(0); });
  return { app, accounts, store, accountDir, key, sessionDir, sessionKey };
}
function call(app, method, url, options = {}) {
  return app.inject({ method, url, remoteAddress: options.remoteAddress ?? '127.0.0.1', headers: { ...base, ...(options.cookie ? { cookie: options.cookie } : {}), ...(options.csrf ? { 'x-csrf-token': options.csrf } : {}), ...options.headers }, ...(options.body !== undefined ? { payload: options.body } : {}) });
}
async function login(app, username, password) {
  const response = await call(app, 'POST', '/api/login', { body: { username, password } });
  assert.equal(response.statusCode, 200);
  const cookie = response.headers['set-cookie'].split(';')[0];
  const info = await call(app, 'GET', '/api/me', { cookie });
  assert.equal(info.statusCode, 200);
  return { cookie, csrf: info.json().csrf, info: info.json() };
}
async function change(app, session, current, next) {
  return call(app, 'POST', '/api/password', { ...session, body: { current, next } });
}

async function adminReady(app) {
  const initial = await login(app, 'admin-test', initPass);
  assert.equal(initial.info.mustChange, true);
  assert.equal((await call(app, 'GET', '/api/accounts', initial)).statusCode, 403);
  assert.equal((await change(app, initial, initPass, adminPass)).statusCode, 200);
  assert.equal((await call(app, 'GET', '/api/me', initial)).statusCode, 401);
  return login(app, 'admin-test', adminPass);
}

test('akun admin awal dibuat eksplisit, terenkripsi dan tidak menimpa penyimpanan', async (t) => {
  const f = await fixture(t);
  const file = await readFile(path.join(f.accountDir, '.dashboard-accounts'), 'utf8');
  assert.equal(file.includes('admin-test'), false); assert.equal(file.includes(initPass), false);
  await f.app.close();
  await assert.rejects(openDashboardAccounts(f.accountDir, f.key, { username: 'another-admin', password: initPass }), { code: 'EEXIST' });
  const reopened = await openDashboardAccounts(f.accountDir, f.key);
  try {
    assert.equal((await reopened.authenticate('admin-test', initPass)).mustChange, true);
    assert.equal(await reopened.authenticate('admin-test', 'dummy-wrong-password'), undefined);
  } finally { await reopened.close(); }
});

test('file akun yang diubah atau kunci yang salah tidak membuka dashboard', async (t) => {
  const f = await fixture(t); const accountFile = path.join(f.accountDir, '.dashboard-accounts');
  const encrypted = JSON.parse(await readFile(accountFile, 'utf8'));
  const tag = Buffer.from(encrypted.tag, 'base64'); tag[0] ^= 1; encrypted.tag = tag.toString('base64');
  await writeFile(accountFile, JSON.stringify(encrypted), { mode: 0o600 });
  await assert.rejects(f.accounts.list());
  await f.app.close();
  await assert.rejects(openDashboardAccounts(f.accountDir, f.key));
  await assert.rejects(openDashboardAccounts(f.accountDir, randomBytes(32)));
});

test('sesi masuk bertahan restart, logout mencabut sesi, dan cookie tidak tersimpan mentah', async (t) => {
  const f = await fixture(t); const loginBeforeRestart = await adminReady(f.app);
  const raw = await readFile(path.join(f.accountDir, '.dashboard-accounts'), 'utf8');
  assert.equal(raw.includes(loginBeforeRestart.cookie.split('=')[1]), false);
  assert.equal(raw.includes(loginBeforeRestart.csrf), false);
  await f.app.close();
  const accounts = await openDashboardAccounts(f.accountDir, f.key);
  const app = createDashboard(accounts, f.store, directory, undefined, port);
  t.after(async () => { await app.close().catch(() => {}); });
  const after = await call(app, 'GET', '/api/me', loginBeforeRestart);
  assert.equal(after.statusCode, 200); assert.equal(after.json().username, 'admin-test'); assert.equal(after.json().csrf, loginBeforeRestart.csrf);
  assert.equal((await call(app, 'POST', '/api/logout', { ...loginBeforeRestart, body: {} })).statusCode, 200);
  assert.equal((await call(app, 'GET', '/api/me', loginBeforeRestart)).statusCode, 401);
  await app.close();
  const reopened = await openDashboardAccounts(f.accountDir, f.key);
  const again = createDashboard(reopened, f.store, directory, undefined, port);
  t.after(async () => { await again.close().catch(() => {}); });
  assert.equal((await call(again, 'GET', '/api/me', loginBeforeRestart)).statusCode, 401);
});

test('admin dan pengurus dibatasi di server; reset/nonaktif mencabut sesi tanpa menyentuh sesi WhatsApp', async (t) => {
  const { app, store } = await fixture(t);
  const admin = await adminReady(app);
  const waId = await store.create(); const creds = await store.loadCredentials(waId);
  Object.assign(creds, { registered: true, me: { id: '10000000001@s.whatsapp.net' }, account: {} });
  await store.saveCredentials(waId, creds); await store.setBranchMapping(branchA.id, { primary: waId, backup: null });
  const created = await call(app, 'POST', '/api/accounts', { ...admin, body: { username: 'ranting-a', password: firstPass, role: 'branch', branchId: branchA.id } });
  assert.equal(created.statusCode, 201); const userId = created.json().id;
  assert.equal((await call(app, 'POST', '/api/accounts', { ...admin, body: { username: 'second-a', password: firstPass, role: 'branch', branchId: branchA.id } })).statusCode, 409);
  assert.equal((await call(app, 'POST', '/api/accounts', { ...admin, body: { username: 'not-exists', password: firstPass, role: 'branch', branchId: randomUUID() } })).statusCode, 404);
  let branch = await login(app, 'ranting-a', firstPass);
  assert.equal((await call(app, 'GET', '/api/branches', branch)).statusCode, 403);
  assert.equal((await change(app, branch, firstPass, changedPass)).statusCode, 200);
  branch = await login(app, 'ranting-a', changedPass);
  const listed = await call(app, 'GET', '/api/branches', branch);
  assert.deepEqual(listed.json().branches, [branchA]);
  assert.equal(listed.body.includes(branchB.name), false);
  const own = await call(app, 'GET', `/api/branches/${branchA.id}`, branch);
  assert.deepEqual(own.json(), { revision: 1, primary: { status: 'not_monitored', masked_number: '••••0001' }, backup: null,
    owned: [{ session_id: waId, status: 'not_monitored', masked_number: '••••0001' }] });
  assert.equal(own.body.includes('10000000001'), false);
  assert.equal((await call(app, 'GET', `/api/branches/${branchB.id}`, branch)).statusCode, 403);
  assert.equal((await call(app, 'GET', '/api/accounts', branch)).statusCode, 403);
  assert.equal((await call(app, 'POST', '/api/accounts', { ...branch, body: { username: 'no-admin', password: firstPass, role: 'admin', branchId: null } })).statusCode, 403);
  assert.equal((await call(app, 'PUT', `/api/accounts/${userId}/password`, { ...admin, body: { password: resetPass } })).statusCode, 200);
  assert.equal((await call(app, 'GET', '/api/me', branch)).statusCode, 401);
  assert.equal((await call(app, 'POST', '/api/login', { body: { username: 'ranting-a', password: changedPass } })).statusCode, 401);
  branch = await login(app, 'ranting-a', resetPass);
  assert.equal(branch.info.mustChange, true);
  assert.equal((await call(app, 'PUT', `/api/accounts/${userId}/active`, { ...admin, body: { active: false } })).statusCode, 200);
  assert.equal((await call(app, 'GET', '/api/me', branch)).statusCode, 401);
  assert.deepEqual(await store.getBranchMapping(branchA.id), { primary: waId, backup: null });
  assert.equal((await store.loadCredentials(waId)).registered, true);
});

test('pengurus hanya menukar dan melepas nomornya; revisi dan audit melindungi perubahan', async (t) => {
  const { app, store } = await fixture(t);
  const admin = await adminReady(app);
  const created = await call(app, 'POST', '/api/accounts', { ...admin, body: { username: 'ranting-a', password: firstPass, role: 'branch', branchId: branchA.id } });
  const id = created.json().id;
  let branch = await login(app, 'ranting-a', firstPass);
  assert.equal((await change(app, branch, firstPass, changedPass)).statusCode, 200);
  branch = await login(app, 'ranting-a', changedPass);
  const ids = [];
  for (const number of ['10000000001', '10000000002']) {
    const session = await store.create(); const creds = await store.loadCredentials(session);
    Object.assign(creds, { registered: true, me: { id: `${number}@s.whatsapp.net` }, account: {} });
    await store.saveCredentials(session, creds); ids.push(session);
  }
  await store.setBranchMapping(branchA.id, { primary: ids[0], backup: ids[1] });
  const details = await call(app, 'GET', `/api/branches/${branchA.id}`, branch);
  const revision = details.json().revision;
  const action = `/api/branches/${branchA.id}/mapping`;
  assert.equal((await call(app, 'POST', `/api/branches/${branchB.id}/mapping`, { ...branch, body: { action: 'swap', revision } })).statusCode, 403);
  assert.equal((await call(app, 'POST', action, { ...branch, body: { action: 'swap', revision } })).statusCode, 200);
  assert.deepEqual(await store.getBranchMapping(branchA.id), { primary: ids[1], backup: ids[0] });
  const stale = await call(app, 'POST', action, { ...branch, body: { action: 'remove_primary', revision } });
  assert.equal(stale.statusCode, 409); assert.equal(stale.json().error, 'mapping_stale');
  assert.equal((await call(app, 'GET', '/api/audit', branch)).statusCode, 403);
  const audit = await call(app, 'GET', '/api/audit', admin);
  assert.equal(audit.statusCode, 200);
  assert.ok(audit.json().accounts.some((event) => event.action === 'create' && event.target === id));
  assert.ok(audit.json().accounts.some((event) => event.action === 'login' && event.actor === id));
  const entry = audit.json().mappings.find((event) => event.actor === id);
  assert.equal(entry.branch, branchA.id); assert.deepEqual(entry.before, { primary: ids[0], backup: ids[1] });
  assert.deepEqual(entry.after, { primary: ids[1], backup: ids[0] });
  assert.equal(audit.body.includes('10000000001'), false);
  assert.equal(audit.body.includes(firstPass), false);
  const fresh = (await call(app, 'GET', `/api/branches/${branchA.id}`, branch)).json().revision;
  assert.equal((await call(app, 'POST', action, { ...branch, body: { action: 'clear', revision: fresh } })).statusCode, 200);
  assert.deepEqual(await store.getBranchMapping(branchA.id), { primary: null, backup: null });
  const empty = (await call(app, 'GET', `/api/branches/${branchA.id}`, branch)).json();
  assert.equal(empty.owned.length, 2);
  assert.equal((await call(app, 'POST', action, { ...branch, body: { action: 'assign_primary', revision: empty.revision, session_id: randomUUID() } })).statusCode, 404);
  assert.equal((await call(app, 'POST', action, { ...branch, body: { action: 'assign_primary', revision: empty.revision, session_id: ids[0] } })).statusCode, 200);
  assert.deepEqual(await store.getBranchMapping(branchA.id), { primary: ids[0], backup: null });
  assert.equal((await store.loadCredentials(ids[0])).registered, true);
});

test('script dashboard dapat diparsing tanpa eksekusi browser', () => {
  assert.doesNotThrow(() => new Script(dashboardJs));
});

test('penautan dashboard menyimpan hanya sesi terhubung ke slot kosong dan membatasi akses', async (t) => {
  let state = 'pairing';
  const manager = { isFenced: () => false, startPairCode: async () => 'ABCD1234', status: () => state };
  const { app, store } = await fixture(t, manager); const admin = await adminReady(app);
  const start = `/api/branches/${branchA.id}/pair`;
  const started = await call(app, 'POST', start, { ...admin, body: { phone: '628123456789', revision: 0, slot: 'primary' } });
  assert.equal(started.statusCode, 200); assert.equal(started.json().code, 'ABCD1234');
  const session = started.json().session_id; const finish = `${start}/${session}/finish`;
  assert.equal((await call(app, 'POST', start, { ...admin, body: { phone: '628123456789', revision: 0, slot: 'primary' } })).statusCode, 409);
  assert.equal((await call(app, 'POST', finish, { ...admin, body: {} })).json().error, 'pair_not_ready');
  state = 'connected';
  assert.equal((await call(app, 'POST', finish, { ...admin, body: {} })).json().error, 'pair_not_ready');
  const creds = await store.loadCredentials(session);
  Object.assign(creds, { registered: true, me: { id: '628123456789@s.whatsapp.net' }, account: {} });
  await store.saveCredentials(session, creds);
  const created = await call(app, 'POST', '/api/accounts', { ...admin, body: { username: 'ranting-b', password: firstPass, role: 'branch', branchId: branchB.id } });
  assert.equal(created.statusCode, 201);
  let branch = await login(app, 'ranting-b', firstPass); await change(app, branch, firstPass, changedPass); branch = await login(app, 'ranting-b', changedPass);
  assert.equal((await call(app, 'POST', finish, { ...branch, body: {} })).statusCode, 403);
  assert.equal((await call(app, 'GET', start, branch)).statusCode, 403);
  assert.equal((await call(app, 'POST', finish, { ...admin, body: {} })).statusCode, 200);
  assert.deepEqual(await store.getBranchMapping(branchA.id), { primary: session, backup: null });
  assert.equal((await call(app, 'GET', start, admin)).json().pairings.length, 0);
});

test('slot yang terisi selama penautan tidak tertimpa', async (t) => {
  const manager = { isFenced: () => false, startPairCode: async () => 'ABCD1234', status: () => 'connected' };
  const { app, store } = await fixture(t, manager); const admin = await adminReady(app);
  const start = `/api/branches/${branchA.id}/pair`;
  const started = await call(app, 'POST', start, { ...admin, body: { phone: '628123456789', revision: 0, slot: 'primary' } });
  const session = started.json().session_id;
  const existing = await store.create();
  for (const [id, number] of [[session, '628123456789'], [existing, '628123456780']]) {
    const creds = await store.loadCredentials(id); Object.assign(creds, { registered: true, me: { id: `${number}@s.whatsapp.net` }, account: {} }); await store.saveCredentials(id, creds);
  }
  await store.setBranchMapping(branchA.id, { primary: existing, backup: null });
  const result = await call(app, 'POST', `${start}/${session}/finish`, { ...admin, body: {} });
  assert.equal(result.statusCode, 409); assert.equal(result.json().error, 'mapping_stale');
  assert.deepEqual(await store.getBranchMapping(branchA.id), { primary: existing, backup: null });
});

test('penautan menyimpan nomor otomatis setelah koneksi dan kredensial siap', async (t) => {
  let status = 'pairing';
  const manager = { isFenced: () => false, startPairCode: async () => 'ABCD1234', status: () => status };
  const { app, store } = await fixture(t, manager); const admin = await adminReady(app);
  const url = `/api/branches/${branchA.id}/pair`;
  const started = await call(app, 'POST', url, { ...admin, body: { phone: '628123456789', revision: 0, slot: 'backup' } });
  assert.equal(started.statusCode, 200); const id = started.json().session_id;
  await new Promise((resolve) => setTimeout(resolve, 1650));
  assert.equal((await store.getBranchMapping(branchA.id)).backup, null);
  const creds = await store.loadCredentials(id); Object.assign(creds, { registered: true, me: { id: '628123456789@s.whatsapp.net' }, account: {} });
  await store.saveCredentials(id, creds); status = 'connected';
  for (let i = 0; i < 60 && (await store.getBranchMapping(branchA.id)).backup !== id; i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal((await store.getBranchMapping(branchA.id)).backup, id);
  assert.deepEqual((await call(app, 'GET', url, admin)).json().pairings, []);
});

test('finish manual setelah penyimpanan otomatis tidak menghasilkan 404', async (t) => {
  let status = 'pairing';
  const manager = { isFenced: () => false, startPairCode: async () => 'ABCD1234', status: () => status };
  const { app, store } = await fixture(t, manager); const admin = await adminReady(app);
  const url = `/api/branches/${branchA.id}/pair`;
  const started = await call(app, 'POST', url, { ...admin, body: { phone: '628123456789', revision: 0, slot: 'backup' } });
  assert.equal(started.statusCode, 200); const id = started.json().session_id;
  const creds = await store.loadCredentials(id); Object.assign(creds, { registered: true, me: { id: '628123456789@s.whatsapp.net' }, account: {} });
  await store.saveCredentials(id, creds); status = 'connected';
  for (let i = 0; i < 60 && (await store.getBranchMapping(branchA.id)).backup !== id; i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal((await store.getBranchMapping(branchA.id)).backup, id);
  const finish = await call(app, 'POST', `${url}/${id}/finish`, { ...admin, body: {} });
  assert.equal(finish.statusCode, 200);
  assert.deepEqual(await store.getBranchMapping(branchA.id), { primary: null, backup: id });
  assert.deepEqual((await call(app, 'GET', url, admin)).json().pairings, []);
});

test('penautan QR dashboard hanya untuk pembuatnya dan tidak mengembalikan QR pada pembuatan', async (t) => {
  const manager = { isFenced: () => false, startPairQr: () => {}, pairingQr: () => 'QRDUMMY', status: () => 'pairing' };
  const { app, store } = await fixture(t, manager); const admin = await adminReady(app);
  const url = `/api/branches/${branchA.id}/pair`;
  assert.equal((await call(app, 'POST', url, { ...admin, body: { method: 'qrcode', phone: '628123456789', revision: 0, slot: 'backup' } })).statusCode, 400);
  const started = await call(app, 'POST', url, { ...admin, body: { method: 'qrcode', revision: 0, slot: 'backup' } });
  assert.equal(started.statusCode, 202);
  assert.equal(started.json().method, 'qrcode');
  assert.equal(started.body.includes('QRDUMMY'), false);
  const sessionId = started.json().session_id;
  const qrUrl = `${url}/${sessionId}/qrcode`;
  const qrResponse = await call(app, 'GET', qrUrl, admin);
  assert.equal(qrResponse.statusCode, 200);
  assert.match(qrResponse.headers['content-type'], /image\/svg\+xml/);
  assert.ok(qrResponse.body.includes('<svg'));
  assert.equal(qrResponse.body.includes('QRDUMMY'), false);
  assert.equal((await call(app, 'GET', `${url}/${randomUUID()}/qrcode`, admin)).statusCode, 404);
  const createdA = await call(app, 'POST', '/api/accounts', { ...admin, body: { username: 'ranting-qr-a', password: firstPass, role: 'branch', branchId: branchA.id } });
  assert.equal(createdA.statusCode, 201);
  let branchAUser = await login(app, 'ranting-qr-a', firstPass); await change(app, branchAUser, firstPass, changedPass); branchAUser = await login(app, 'ranting-qr-a', changedPass);
  assert.equal((await call(app, 'GET', qrUrl, branchAUser)).statusCode, 404);
  const createdB = await call(app, 'POST', '/api/accounts', { ...admin, body: { username: 'ranting-qr-b', password: firstPass, role: 'branch', branchId: branchB.id } });
  assert.equal(createdB.statusCode, 201);
  let branchBUser = await login(app, 'ranting-qr-b', firstPass); await change(app, branchBUser, firstPass, changedPass); branchBUser = await login(app, 'ranting-qr-b', changedPass);
  assert.equal((await call(app, 'GET', qrUrl, branchBUser)).statusCode, 403);
  assert.deepEqual(await store.getBranchMapping(branchA.id), { primary: null, backup: null });
});

test('penyimpanan otomatis tidak menimpa slot yang terisi selama penautan', async (t) => {
  let status = 'pairing';
  const manager = { isFenced: () => false, startPairCode: async () => 'ABCD1234', status: () => status };
  const { app, store } = await fixture(t, manager); const admin = await adminReady(app);
  const url = `/api/branches/${branchA.id}/pair`;
  const started = await call(app, 'POST', url, { ...admin, body: { phone: '628123456789', revision: 0, slot: 'primary' } });
  const id = started.json().session_id; const existing = await store.create();
  for (const [session, number] of [[id, '628123456789'], [existing, '628123456780']]) {
    const creds = await store.loadCredentials(session); Object.assign(creds, { registered: true, me: { id: `${number}@s.whatsapp.net` }, account: {} }); await store.saveCredentials(session, creds);
  }
  await store.setBranchMapping(branchA.id, { primary: existing, backup: null }); status = 'connected';
  let pending;
  for (let i = 0; i < 60; i++) { pending = (await call(app, 'GET', url, admin)).json().pairings; if (pending[0]?.error) break; await new Promise((resolve) => setTimeout(resolve, 100)); }
  assert.equal(pending[0].error, 'mapping_conflict');
  assert.equal((await store.getBranchMapping(branchA.id)).primary, existing);
});

test('penautan yang belum dipetakan ditemukan setelah restart dan sesi bersih dapat disambung', async (t) => {
  let status = 'pairing';
  const manager = { isFenced: () => false, startPairCode: async () => 'ABCD1234', status: () => status, start: async () => { status = 'connecting'; } };
  const f = await fixture(t, manager); const admin = await adminReady(f.app);
  const url = `/api/branches/${branchA.id}/pair`;
  const started = await call(f.app, 'POST', url, { ...admin, body: { phone: '628123456789', revision: 0, slot: 'backup' } });
  assert.equal(started.statusCode, 200); const sessionId = started.json().session_id;
  const creds = await f.store.loadCredentials(sessionId); Object.assign(creds, { registered: true, me: { id: '628123456789@s.whatsapp.net' }, account: {} });
  await f.store.saveCredentials(sessionId, creds);
  await f.app.close(); await f.store.close();
  const reopenedStore = await openSessionStore(f.sessionDir, f.sessionKey);
  const reopenedAccounts = await openDashboardAccounts(f.accountDir, f.key);
  status = 'disconnected'; const app = createDashboard(reopenedAccounts, reopenedStore, directory, manager, port);
  t.after(async () => { await app.close().catch(() => {}); await reopenedStore.close().catch(() => {}); });
  const again = await login(app, 'admin-test', adminPass);
  const pending = (await call(app, 'GET', url, again)).json().pairings;
  assert.deepEqual(pending, [{ session_id: sessionId, slot: 'backup', status: 'disconnected', linked: true }]);
  assert.equal((await call(app, 'POST', `${url}/${sessionId}/resume`, { ...again, body: {} })).statusCode, 202);
  status = 'connected';
  assert.equal((await call(app, 'POST', `${url}/${sessionId}/finish`, { ...again, body: {} })).statusCode, 200);
  assert.deepEqual(await reopenedStore.getBranchMapping(branchA.id), { primary: null, backup: sessionId });
});

test('sesi penautan dirty ditemukan dan hanya disambung atas permintaan', async (t) => {
  let starts = 0;
  const manager = { isFenced: () => false, startPairCode: async () => 'ABCD1234', status: () => 'disconnected', start: async (_id, options) => { assert.equal(options.resumeLinked, true); starts++; } };
  const { app, store } = await fixture(t, manager); const admin = await adminReady(app);
  const url = `/api/branches/${branchA.id}/pair`;
  const response = await call(app, 'POST', url, { ...admin, body: { phone: '628123456789', revision: 0, slot: 'primary' } });
  const id = response.json().session_id;
  const creds = await store.loadCredentials(id); Object.assign(creds, { registered: true, me: { id: '628123456789@s.whatsapp.net' }, account: {} }); await store.saveCredentials(id, creds);
  await store.markConnectionStarting(id, { automatic: false });
  assert.equal((await call(app, 'GET', url, admin)).json().pairings[0].status, 'disconnected');
  const result = await call(app, 'POST', `${url}/${id}/resume`, { ...admin, body: {} });
  assert.equal(result.statusCode, 202); assert.equal(starts, 1);
});

test('nomor ranting yang sudah dipetakan dapat disambung kembali tanpa mengubah pemetaan', async (t) => {
  let starts = 0; let current = 'disconnected';
  const manager = { isFenced: () => false, status: () => current, start: async (_id, options) => { assert.equal(options.resumeLinked, true); starts++; current = 'connecting'; } };
  const { app, store } = await fixture(t, manager); const admin = await adminReady(app);
  const session = await store.create(); const creds = await store.loadCredentials(session);
  Object.assign(creds, { registered: true, me: { id: '628123456789@s.whatsapp.net' }, account: {} }); await store.saveCredentials(session, creds);
  await store.setBranchMapping(branchA.id, { primary: session, backup: null }); await store.markConnectionStarting(session);
  const endpoint = `/api/branches/${branchA.id}/slots/primary/connect`;
  assert.equal((await call(app, 'POST', endpoint, { ...admin, body: { revision: 0 } })).json().error, 'mapping_stale');
  assert.equal(starts, 0);
  assert.equal((await call(app, 'POST', endpoint, { ...admin, body: { revision: 1 } })).statusCode, 202);
  assert.equal((await call(app, 'POST', endpoint, { ...admin, body: { revision: 1 } })).statusCode, 409);
  assert.equal(starts, 1); assert.deepEqual(await store.getBranchMapping(branchA.id), { primary: session, backup: null });
  const created = await call(app, 'POST', '/api/accounts', { ...admin, body: { username: 'ranting-b', password: firstPass, role: 'branch', branchId: branchB.id } });
  assert.equal(created.statusCode, 201); let branch = await login(app, 'ranting-b', firstPass);
  await change(app, branch, firstPass, changedPass); branch = await login(app, 'ranting-b', changedPass);
  assert.equal((await call(app, 'POST', endpoint, { ...branch, body: { revision: 1 } })).statusCode, 403);
});

test('dashboard mengirim hanya dari ranting yang diizinkan melalui nomor utama', async (t) => {
  const sends = [];
  const manager = { isFenced: () => false, status: () => 'connected', async sendText(id, phone, text) { sends.push({ id, phone, text }); return 'submitted'; } };
  const { app, store } = await fixture(t, manager); const admin = await adminReady(app);
  const id = await store.create(); const creds = await store.loadCredentials(id);
  Object.assign(creds, { registered: true, me: { id: '628100000001@s.whatsapp.net' }, account: {} }); await store.saveCredentials(id, creds);
  await store.setBranchMapping(branchA.id, { primary: id, backup: null });
  assert.equal((await call(app, 'POST', '/api/accounts', { ...admin, body: { username: 'ranting-b', password: firstPass, role: 'branch', branchId: branchB.id } })).statusCode, 201);
  let branch = await login(app, 'ranting-b', firstPass); await change(app, branch, firstPass, changedPass); branch = await login(app, 'ranting-b', changedPass);
  const url = `/api/branches/${branchA.id}/messages`; const body = { phone: '628123456789', text: 'Pesan dummy' };
  assert.equal((await call(app, 'POST', url, { ...branch, body })).statusCode, 403);
  assert.equal((await call(app, 'POST', url, { cookie: admin.cookie, body })).statusCode, 403);
  assert.equal(sends.length, 0);
  const result = await call(app, 'POST', url, { ...admin, body });
  assert.equal(result.statusCode, 200); assert.equal(result.json().result, 'submitted');
  assert.deepEqual(sends, [{ id, phone: body.phone, text: body.text }]);
  assert.equal(result.body.includes(body.phone), false); assert.equal(result.body.includes(body.text), false);
});

test('pengiriman yang menunggu respons tidak mengunci akses dashboard', async (t) => {
  let release; let entered;
  const gate = new Promise((resolve) => { release = resolve; }); const started = new Promise((resolve) => { entered = resolve; });
  const manager = { isFenced: () => false, status: () => 'connected', async sendText() { entered(); return gate; } };
  const { app, store } = await fixture(t, manager); const admin = await adminReady(app);
  const id = await store.create(); const creds = await store.loadCredentials(id);
  Object.assign(creds, { registered: true, me: { id: '628100000001@s.whatsapp.net' }, account: {} }); await store.saveCredentials(id, creds);
  await store.setBranchMapping(branchA.id, { primary: id, backup: null });
  const sending = call(app, 'POST', `/api/branches/${branchA.id}/messages`, { ...admin, body: { phone: '628123456789', text: 'uji' } });
  await started;
  const status = await Promise.race([call(app, 'GET', '/api/me', admin), new Promise((resolve) => setTimeout(() => resolve(null), 1000))]);
  assert.ok(status); assert.equal(status.statusCode, 200);
  release('submitted'); assert.equal((await sending).json().result, 'submitted');
});

test('pengurus dapat memutus nomor ranting dan perubahan slot terlindungi revisi', async (t) => {
  const stopped = []; const manager = { async stop(id) { stopped.push(id); }, status: () => 'connected' };
  const { app, store } = await fixture(t, manager); const admin = await adminReady(app);
  const id = await store.create(); const creds = await store.loadCredentials(id);
  Object.assign(creds, { registered: true, me: { id: '628100000001@s.whatsapp.net' }, account: {} }); await store.saveCredentials(id, creds);
  await store.setBranchMapping(branchA.id, { primary: id, backup: null });
  const endpoint = `/api/branches/${branchA.id}/slots/primary/disconnect`;
  assert.equal((await call(app, 'POST', endpoint, { ...admin, body: { revision: 0 } })).json().error, 'mapping_stale');
  assert.equal(stopped.length, 0);
  assert.equal((await call(app, 'POST', endpoint, { ...admin, body: { revision: 1 } })).statusCode, 200);
  assert.deepEqual(stopped, [id]); assert.equal((await store.getRecovery(id)).paused, true);
  assert.deepEqual(await store.getBranchMapping(branchA.id), { primary: id, backup: null });
});

test('akses lokal, origin, CSRF, cookie dan isolasi token layanan diberlakukan', async (t) => {
  const { app } = await fixture(t);
  assert.equal((await call(app, 'GET', '/', { headers: { host: 'evil.example' } })).statusCode, 404);
  assert.equal((await call(app, 'GET', '/', { remoteAddress: '10.0.0.8' })).statusCode, 404);
  assert.equal((await call(app, 'POST', '/api/login', { headers: { origin: 'http://evil.example' }, body: { username: 'admin-test', password: initPass } })).statusCode, 403);
  assert.equal((await call(app, 'POST', '/api/login', { headers: { origin: 'null' }, body: { username: 'admin-test', password: initPass } })).statusCode, 403);
  assert.equal((await call(app, 'GET', '/api/me', { headers: { authorization: `Bearer ${randomBytes(32).toString('base64url')}` } })).statusCode, 401);
  const logged = await login(app, 'admin-test', initPass);
  assert.equal((await call(app, 'POST', '/api/password', { cookie: logged.cookie, body: { current: initPass, next: adminPass } })).statusCode, 403);
  const raw = await call(app, 'POST', '/api/login', { body: { username: 'admin-test', password: initPass } });
  assert.match(raw.headers['set-cookie'], /HttpOnly/); assert.match(raw.headers['set-cookie'], /SameSite=Strict/);
  assert.match(raw.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(raw.headers['content-security-policy'], /(?:^|;\s*)img-src 'self'(?:;|$)/);
  assert.equal(raw.headers['cache-control'], 'no-store');
  assert.equal(raw.headers['referrer-policy'], 'same-origin');
  assert.equal(raw.body.includes(initPass), false);
});

test('dashboard opsional berjalan sebagai listener loopback dan berhenti bersama gateway', async (t) => {
  const { mkdir } = await import('node:fs/promises');
  const root = await mkdtemp(path.join(tmpdir(), 'wa-dashboard-process-'));
  const aDir = path.join(root, 'accounts'); const sDir = path.join(root, 'sessions');
  await mkdir(aDir, { mode: 0o700 }); await mkdir(sDir, { mode: 0o700 });
  const key = randomBytes(32); const sessionKey = randomBytes(32);
  const provisioned = await openDashboardAccounts(aDir, key, { username: 'admin-test', password: initPass });
  await provisioned.close();
  async function freePort() {
    const server = createServer(); await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const value = server.address().port; await new Promise((resolve) => server.close(resolve)); return value;
  }
  const apiPort = await freePort(); let dashboardPort = await freePort();
  while (dashboardPort === apiPort) dashboardPort = await freePort();
  const child = spawn(process.execPath, ['dist/index.js'], { cwd: process.cwd(), env: { ...process.env,
    WA_SESSION_DIR: sDir, WA_SESSION_KEY: sessionKey.toString('base64'), WA_GATEWAY_TOKEN: randomBytes(32).toString('base64url'), WA_GATEWAY_PORT: String(apiPort),
    WA_GATEWAY_EXPERIMENTAL_SOCKET: '0', WA_GATEWAY_AUTO_RECOVER: '0', WA_GATEWAY_DIRECTORY_URL: '', WA_GATEWAY_DIRECTORY_TOKEN: '',
    WA_DASHBOARD_PORT: String(dashboardPort), WA_DASHBOARD_DIR: aDir, WA_DASHBOARD_KEY: key.toString('base64')
  }, stdio: 'ignore' });
  t.after(async () => { if (child.exitCode === null) child.kill('SIGKILL'); await rm(root, { recursive: true, force: true }); key.fill(0); sessionKey.fill(0); });
  let response; const end = Date.now() + 6000;
  while (Date.now() < end) {
    if (child.exitCode !== null) throw new Error('Dummy gateway exited prematurely');
    try { response = await fetch(`http://127.0.0.1:${dashboardPort}/`); if (response.ok) break; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(response?.status, 200);
  assert.match(await response.text(), /Gateway WhatsApp/);
  const exited = new Promise((resolve) => child.once('exit', resolve)); child.kill('SIGTERM');
  assert.equal(await exited, 0);
  const reopened = await openDashboardAccounts(aDir, key); await reopened.close();
  const reopenedSessions = await openSessionStore(sDir, sessionKey); await reopenedSessions.close();
});

test('demo dashboard memakai data palsu terisolasi tanpa backend atau WhatsApp', async (t) => {
  const server = createServer(); await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const demoPort = server.address().port; await new Promise((resolve) => server.close(resolve));
  const demoUrl = `http://127.0.0.1:${demoPort}`;
  const child = spawn(process.execPath, ['dist/dashboard-demo.js'], { cwd: process.cwd(), env: { ...process.env, WA_DASHBOARD_DEMO_PORT: String(demoPort) }, stdio: 'ignore' });
  t.after(() => { if (child.exitCode === null) child.kill('SIGKILL'); });
  let page; const end = Date.now() + 8000;
  while (Date.now() < end) {
    if (child.exitCode !== null) throw new Error('Dummy dashboard demo exited prematurely');
    try { page = await fetch(demoUrl); if (page.ok) break; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(page?.status, 200);
  const loginRes = await fetch(`${demoUrl}/api/login`, { method: 'POST', headers: { origin: demoUrl, 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin.demo', password: 'contoh-sandi-admin-123' }) });
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];
  const listed = await fetch(`${demoUrl}/api/branches`, { headers: { cookie } });
  assert.equal(listed.status, 200);
  assert.deepEqual((await listed.json()).branches.map((b) => b.name), ['Ranting Contoh A', 'Ranting Contoh B']);
  const exited = new Promise((resolve) => child.once('exit', resolve)); child.kill('SIGTERM');
  assert.equal(await exited, 0);
});

test('admin dinonaktifkan tidak dapat menyelesaikan mutasi menggunakan snapshot lama', async (t) => {
  const { app, accounts } = await fixture(t);
  const adminSession = await adminReady(app);
  const first = (await accounts.list())[0];
  const created = await accounts.create(first, { username: 'admin-dua', password: initPass, role: 'admin', branchId: null });
  await accounts.changePassword(created.id, created.version, adminPass, false);
  const second = (await accounts.list()).find((item) => item.id === created.id);
  await accounts.setActive(second, first.id, false);
  await assert.rejects(accounts.create(first, { username: 'revoked', password: initPass, role: 'admin', branchId: null }), { code: 'ACTOR_REVOKED' });
  assert.equal((await call(app, 'GET', '/api/me', adminSession)).statusCode, 401);
});

test('login dan ganti kata sandi dibatasi 20 permintaan per menit per route', async (t) => {
  const { app } = await fixture(t);
  for (let index = 0; index < 20; index += 1) {
    assert.equal((await call(app, 'POST', '/api/login', { body: {} })).statusCode, 400);
  }
  const limitedLogin = await call(app, 'POST', '/api/login', { body: {} });
  assert.equal(limitedLogin.statusCode, 429);
  assert.deepEqual(limitedLogin.json(), { error: 'rate_limited' });
  assert.equal(limitedLogin.headers['x-ratelimit-limit'], '20');
  assert.ok(limitedLogin.headers['retry-after']);
  for (let index = 0; index < 20; index += 1) {
    assert.equal((await call(app, 'POST', '/api/password', { body: {} })).statusCode, 401);
  }
  const limitedPassword = await call(app, 'POST', '/api/password', { body: {} });
  assert.equal(limitedPassword.statusCode, 429);
  assert.deepEqual(limitedPassword.json(), { error: 'rate_limited' });
});
