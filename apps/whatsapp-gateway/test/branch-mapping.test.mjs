import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openSessionStore } from '../dist/session-store.js';
import { createApp } from '../dist/app.js';

const token = randomBytes(32).toString('base64url');
const headers = { authorization: `Bearer ${token}` };
const NUMBER_1 = '10000000001';
const NUMBER_2 = '10000000002';
const fakeDirectory = { async list() { return []; }, async find(id) { return { id, name: 'Dummy', code: 'DUMMY' }; } };
async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'gateway-mapping-'));
  const key = randomBytes(32);
  const store = await openSessionStore(dir, key);
  t.after(async () => { await store.close().catch(() => {}); await rm(dir, { recursive: true, force: true }); key.fill(0); });
  return { dir, key, store };
}
async function fakeLinked(store, number, device = '') {
  const id = await store.create();
  const creds = await store.loadCredentials(id);
  Object.assign(creds, { registered: true, me: { id: `${number}${device}@s.whatsapp.net` }, account: {} });
  await store.saveCredentials(id, creds);
  return id;
}
const mappingUrl = (branch) => `/v1/branches/${branch}/sessions`;
const put = async (app, branch, primary, backup = null) => {
  const current = await app.inject({ method: 'GET', url: mappingUrl(branch), headers });
  return app.inject({ method: 'PUT', url: mappingUrl(branch), headers, payload: { primary, backup, revision: current.json().revision } });
};

test('pemetaan menunggu registered dari kredensial yang tersimpan', async (t) => {
  const { store } = await fixture(t);
  const branch = randomUUID();
  const id = await store.create();
  const creds = await store.loadCredentials(id);
  Object.assign(creds, { registered: false, me: { id: `${NUMBER_1}@s.whatsapp.net` }, account: {} });
  await store.saveCredentials(id, creds);
  const app = createApp(store, token, undefined, fakeDirectory);
  t.after(() => app.close());
  assert.equal((await put(app, branch, id)).statusCode, 409);
  creds.registered = true;
  await store.saveCredentials(id, creds);
  assert.equal((await put(app, branch, id)).statusCode, 200);
});

test('pemetaan utama/cadangan terenkripsi, bertahan restart, dapat ditukar dan dilepas tanpa mengubah sesi', async (t) => {
  const { dir, key, store } = await fixture(t);
  const branch = randomUUID();
  const primary = await fakeLinked(store, NUMBER_1);
  const backup = await fakeLinked(store, NUMBER_2);
  const app = createApp(store, token, undefined, fakeDirectory);
  assert.equal((await put(app, branch, primary, backup)).statusCode, 200);
  const get = await app.inject({ method: 'GET', url: mappingUrl(branch), headers });
  assert.deepEqual(get.json(), { branch_id: branch, revision: 1, primary: { session_id: primary, status: 'disconnected' }, backup: { session_id: backup, status: 'disconnected' } });
  assert.equal(get.body.includes(NUMBER_1), false);
  const encrypted = await readFile(path.join(dir, '.gateway-keycheck'), 'utf8');
  for (const secret of [branch, primary, backup, NUMBER_1, NUMBER_2]) assert.equal(encrypted.includes(secret), false);
  await app.close();

  const reopened = await openSessionStore(dir, key);
  try {
    assert.deepEqual(await reopened.getBranchMapping(branch), { primary, backup });
    await reopened.setBranchMapping(branch, { primary: backup, backup: primary });
    assert.deepEqual(await reopened.getBranchMapping(branch), { primary: backup, backup: primary });
    await reopened.setBranchMapping(branch, { primary: null, backup: null });
    assert.deepEqual(await reopened.getBranchMapping(branch), { primary: null, backup: null });
    assert.deepEqual((await reopened.listOwnedSessions(branch)).sort(), [primary, backup].sort());
    const altered = await reopened.loadCredentials(primary); altered.me.id = `${NUMBER_2}@s.whatsapp.net`;
    await assert.rejects(reopened.saveCredentials(primary, altered), { code: 'MAPPED_IDENTITY_CHANGED' });
    assert.equal((await reopened.loadCredentials(primary)).me.id, `${NUMBER_1}@s.whatsapp.net`);
    assert.equal((await reopened.loadCredentials(backup)).registered, true);
  } finally { await reopened.close(); }
});

test('satu sesi dan nomor identik tidak dapat dipakai di ranting lain termasuk permintaan bersamaan', async (t) => {
  const { store } = await fixture(t);
  const app = createApp(store, token, undefined, fakeDirectory);
  t.after(() => app.close());
  const a = randomUUID(); const b = randomUUID();
  const first = await fakeLinked(store, NUMBER_1);
  const same = await fakeLinked(store, NUMBER_1, ':42');
  assert.equal((await put(app, a, first, same)).statusCode, 409);
  const responses = await Promise.all([put(app, a, first), put(app, b, same)]);
  assert.deepEqual(responses.map((r) => r.statusCode).sort(), [200, 409]);
  assert.equal(responses.some((r) => r.body.includes(NUMBER_1)), false);
  const winner = responses[0].statusCode === 200 ? a : b;
  const loser = winner === a ? b : a;
  const winnerSession = winner === a ? first : same;
  assert.equal((await put(app, loser, winnerSession)).statusCode, 409);
  assert.deepEqual(await store.getBranchMapping(loser), { primary: null, backup: null });
  assert.equal((await put(app, winner, null)).statusCode, 200);
  // Removing a slot does not silently transfer the account to another branch.
  assert.equal((await put(app, loser, winner === a ? same : first)).statusCode, 409);
  assert.equal((await put(app, winner, winnerSession)).statusCode, 200);
});

test('revisi mencegah perubahan serentak menimpa dan audit tersimpan tanpa nomor', async (t) => {
  const { store, dir, key } = await fixture(t);
  const app = createApp(store, token, undefined, fakeDirectory);
  const branch = randomUUID(); const first = await fakeLinked(store, NUMBER_1); const second = await fakeLinked(store, NUMBER_2);
  const before = await app.inject({ method: 'GET', url: mappingUrl(branch), headers });
  const revision = before.json().revision;
  const results = await Promise.all([
    app.inject({ method: 'PUT', url: mappingUrl(branch), headers, payload: { primary: first, backup: null, revision } }),
    app.inject({ method: 'PUT', url: mappingUrl(branch), headers, payload: { primary: second, backup: null, revision } }),
  ]);
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
  assert.equal(results.find((r) => r.statusCode === 409).json().error, 'mapping_stale');
  const events = await store.listMappingAudit();
  assert.equal(events.length, 1); assert.equal(events[0].actor, 'service'); assert.equal(events[0].branch, branch);
  assert.equal(JSON.stringify(events).includes(NUMBER_1), false);
  await app.close();
  const reopened = await openSessionStore(dir, key);
  try { assert.deepEqual(await reopened.listMappingAudit(), events); } finally { await reopened.close(); }
});

test('API menolak akses tanpa token, permintaan salah, sesi belum tertaut dan sesi arsip', async (t) => {
  const { store } = await fixture(t);
  const app = createApp(store, token, undefined, fakeDirectory);
  t.after(() => app.close());
  const branch = randomUUID(); const id = await store.create();
  assert.equal((await app.inject({ method: 'GET', url: mappingUrl(branch) })).statusCode, 401);
  assert.equal((await app.inject({ method: 'PUT', url: mappingUrl('bad'), headers, payload: { primary: id, backup: null } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'PUT', url: mappingUrl(branch), headers, payload: { primary: id } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'PUT', url: mappingUrl(branch), headers, payload: { primary: id, backup: id } })).statusCode, 400);
  assert.equal((await put(app, branch, randomUUID())).statusCode, 404);
  assert.equal((await put(app, branch, id)).statusCode, 409);
  const linked = await fakeLinked(store, NUMBER_1);
  await store.markConnectionStarting(linked);
  await store.retireSession(linked);
  assert.equal((await put(app, branch, linked)).statusCode, 409);
  assert.deepEqual(await store.getBranchMapping(branch), { primary: null, backup: null });
});

test('sesi yang diarsipkan tetap terlihat dalam pemetaan dan bisa dilepas tanpa menghapusnya', async (t) => {
  const { store } = await fixture(t);
  const app = createApp(store, token, undefined, fakeDirectory);
  t.after(() => app.close());
  const branch = randomUUID(); const id = await fakeLinked(store, NUMBER_1);
  assert.equal((await put(app, branch, id)).statusCode, 200);
  await store.markConnectionStarting(id);
  await store.retireSession(id);
  const response = await app.inject({ method: 'GET', url: mappingUrl(branch), headers });
  assert.deepEqual(response.json().primary, { session_id: id, status: 'retired' });
  assert.equal((await put(app, branch, null)).statusCode, 200);
  assert.equal((await store.getRecovery(id)).retired, true);
  assert.equal((await store.loadCredentials(id)).me.id, `${NUMBER_1}@s.whatsapp.net`);
});

test('identitas sesi yang telah dipetakan tidak dapat berubah diam-diam', async (t) => {
  const { store } = await fixture(t);
  const branch = randomUUID(); const id = await fakeLinked(store, NUMBER_1);
  await store.setBranchMapping(branch, { primary: id, backup: null });
  const updated = await store.loadCredentials(id);
  updated.me.id = `${NUMBER_2}@s.whatsapp.net`;
  await assert.rejects(store.saveCredentials(id, updated), { code: 'MAPPED_IDENTITY_CHANGED' });
  assert.equal((await store.loadCredentials(id)).me.id, `${NUMBER_1}@s.whatsapp.net`);
  const same = await store.loadCredentials(id);
  same.me.id = `${NUMBER_1}:42@s.whatsapp.net`;
  await store.saveCredentials(id, same);
  assert.equal((await store.loadCredentials(id)).me.id, `${NUMBER_1}:42@s.whatsapp.net`);
});

test('key check pemetaan yang rusak gagal tertutup saat akses atau restart', async (t) => {
  const { dir, key, store } = await fixture(t);
  const branch = randomUUID(); const id = await fakeLinked(store, NUMBER_1);
  await store.setBranchMapping(branch, { primary: id, backup: null });
  const file = path.join(dir, '.gateway-keycheck');
  const envelope = JSON.parse(await readFile(file, 'utf8'));
  const tag = Buffer.from(envelope.tag, 'base64'); tag[0] ^= 1;
  envelope.tag = tag.toString('base64');
  await writeFile(file, JSON.stringify(envelope), { mode: 0o600 });
  await assert.rejects(store.getBranchMapping(branch));
  await assert.rejects(store.setBranchMapping(branch, { primary: null, backup: null }));
  await store.close();
  await assert.rejects(openSessionStore(dir, key));
});
