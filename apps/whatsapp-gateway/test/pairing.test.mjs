import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openSessionStore } from '../dist/session-store.js';
import { createConnectionManager } from '../dist/connection-manager.js';
import { createApp } from '../dist/app.js';

const PHONE = '10000000002';
const CODE = 'ABCD1234';
const body = { phone: PHONE, confirm: 'LINK_TEST_ACCOUNT' };
async function waitFor(predicate) {
  const deadline = Date.now() + 3000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Dummy operation timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'gateway-pairing-test-'));
  const key = randomBytes(32);
  let store = await openSessionStore(dir, key);
  t.after(async () => { await store.close().catch(() => {}); await rm(dir, { recursive: true, force: true }); key.fill(0); });
  const token = randomBytes(32).toString('base64url');
  return {
    dir, token, headers: { authorization: `Bearer ${token}` },
    get store() { return store; },
    async restart() { await store.close(); store = await openSessionStore(dir, key); }
  };
}

// Entire suite uses an injected fake factory, a temporary directory and dummy
// credentials only. Never create a real WhatsApp socket from these tests.
test('kode dummy hanya dikembalikan setelah kredensial tersimpan; status mengikuti koneksi', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let callbacks;
  let requested = 0;
  let closed = 0;
  const manager = createConnectionManager(f.store, async (options) => {
    callbacks = options;
    assert.equal(options.mode, 'pair-code');
    // Ready can precede factory resolution: manager must still request once.
    options.onPairingReady();
    options.onPairingReady();
    return {
      async requestPairingCode(phone) {
        requested += 1;
        assert.equal(phone, PHONE);
        options.onCredentials({ pairingCode: CODE, me: { id: `${PHONE}@s.whatsapp.net` } });
        return CODE;
      },
      async close() { closed += 1; }
    };
  });
  const app = createApp(f.store, f.token, manager);
  const response = await app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: body });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { id, status: 'pairing', code: CODE });
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers.pragma, 'no-cache');
  assert.equal(response.body.includes(PHONE), false);
  assert.equal(requested, 1);
  const creds = await f.store.loadCredentials(id);
  assert.equal(creds.pairingCode, CODE);
  const encrypted = await readFile(path.join(f.dir, `${id}.session`), 'utf8');
  assert.equal(encrypted.includes(PHONE), false);
  assert.equal(encrypted.includes(CODE), false);
  assert.equal((await app.inject({ method: 'GET', url: `/v1/sessions/${id}`, headers: f.headers })).json().status, 'pairing');
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: body })).statusCode, 409);
  callbacks.onCredentials({ registered: true, me: { id: `${PHONE}@s.whatsapp.net` }, account: {} });
  callbacks.onConnection('open');
  await waitFor(() => manager.status(id) === 'connected');
  assert.equal(manager.status(id), 'connected');
  assert.equal((await f.store.loadCredentials(id)).registered, true);
  const status = await app.inject({ method: 'GET', url: `/v1/sessions/${id}`, headers: f.headers });
  assert.deepEqual(status.json(), { id, status: 'connected' });
  assert.equal(status.body.includes(PHONE), false);
  assert.equal(status.body.includes(CODE), false);
  await app.close();
  assert.equal(closed, 1);
});

test('dua permintaan kode bersamaan tidak membuat dua socket atau dua kode', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let callbacks;
  let entered;
  let made = 0;
  let requests = 0;
  const ready = new Promise((resolve) => { entered = resolve; });
  const manager = createConnectionManager(f.store, async (options) => {
    callbacks = options;
    made += 1;
    entered();
    return { async requestPairingCode() { requests += 1; options.onCredentials({ pairingCode: CODE, me: { id: `${PHONE}@s.whatsapp.net` } }); return CODE; }, async close() {} };
  });
  const app = createApp(f.store, f.token, manager);
  const first = app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: body });
  await ready;
  const second = app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: body });
  callbacks.onPairingReady();
  assert.equal((await first).statusCode, 200);
  assert.equal((await second).statusCode, 409);
  assert.equal(made, 1);
  assert.equal(requests, 1);
  await app.close();
});

test('event terbuka tanpa kredensial lengkap tidak dianggap terhubung', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let callbacks;
  const manager = createConnectionManager(f.store, async (options) => {
    callbacks = options;
    options.onPairingReady();
    return { quiescenceUnproven: true, async requestPairingCode() { options.onCredentials({ pairingCode: CODE, me: { id: `${PHONE}@s.whatsapp.net` } }); return CODE; }, async close() {} };
  });
  assert.equal(await manager.startPairCode(id, PHONE), CODE);
  callbacks.onConnection('open');
  await waitFor(() => manager.status(id) === 'failed');
  assert.equal((await f.store.getRecovery(id)).dirty, true);
  await assert.rejects(manager.close());
});

test('kredensial mutasi socket tetap tersimpan meski event kredensial tertunda', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  const manager = createConnectionManager(f.store, async (options) => {
    options.onPairingReady();
    return {
      async requestPairingCode() {
        options.auth.creds.pairingCode = CODE;
        options.auth.creds.me = { id: `${PHONE}@s.whatsapp.net` };
        // Intentionally do not emit onCredentials: simulate event buffering.
        return CODE;
      },
      async close() {}
    };
  });
  assert.equal(await manager.startPairCode(id, PHONE), CODE);
  const saved = await f.store.loadCredentials(id);
  assert.equal(saved.pairingCode, CODE);
  assert.equal(saved.me.id, `${PHONE}@s.whatsapp.net`);
  await manager.stop(id);
  await manager.close();
});

test('kode yang tidak cocok dengan kredensial atau nomor tidak dikembalikan', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let closed = 0;
  const manager = createConnectionManager(f.store, async (options) => {
    options.onPairingReady();
    return { async requestPairingCode() { return CODE; }, async close() { closed += 1; } };
  });
  const app = createApp(f.store, f.token, manager);
  const response = await app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: body });
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.includes(CODE), false);
  await waitFor(() => manager.status(id) === 'failed' && closed === 1);
  assert.equal((await f.store.getRecovery(id)).dirty, true);
  await assert.rejects(app.close());
});

test('permintaan tanpa izin, format salah, sesi lama dan koneksi nonaktif ditolak tanpa socket', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let made = 0;
  const manager = createConnectionManager(f.store, async () => { made += 1; throw new Error('must not connect'); });
  const app = createApp(f.store, f.token, manager);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, payload: body })).statusCode, 401);
  for (const invalid of [
    { phone: '+10000000002', confirm: 'LINK_TEST_ACCOUNT' },
    { phone: PHONE, confirm: 'no' },
    { phone: PHONE, confirm: 'LINK_TEST_ACCOUNT', extra: 'DUMMY_PRIVATE' }
  ]) {
    const response = await app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: invalid });
    assert.equal(response.statusCode, 400);
    assert.equal(response.body.includes(PHONE), false);
  }
  const creds = await f.store.loadCredentials(id);
  creds.pairingCode = 'DUMMYOLD';
  await f.store.saveCredentials(id, creds);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: body })).statusCode, 409);
  assert.equal(made, 0);
  await app.close();
  await f.restart();
  const disabled = createApp(f.store, f.token);
  assert.equal((await disabled.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: body })).statusCode, 503);
  await disabled.close();
});

test('timeout tanpa kode menghentikan dan mempertahankan sesi untuk pemeriksaan', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let closed = 0;
  const manager = createConnectionManager(f.store, async () => ({ quiescenceUnproven: true, async close() { closed += 1; } }), { pairTimeoutMs: 1000 });
  const app = createApp(f.store, f.token, manager);
  const result = await app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: body });
  assert.equal(result.statusCode, 503);
  assert.equal(result.json().stage, 'timeout');
  assert.equal(result.body.includes(PHONE), false);
  await waitFor(() => manager.status(id) === 'failed' && closed === 1);
  assert.equal(manager.status(id), 'failed');
  assert.equal(closed, 1);
  assert.equal((await f.store.getRecovery(id)).dirty, true);
  assert.equal((await app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: body })).statusCode, 409);
  await assert.rejects(app.close());
});

test('kegagalan menyimpan kredensial tidak membocorkan atau mengembalikan kode', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  const faulty = { ...f.store, async saveCredentials() { throw new Error('DUMMY_SECRET_STORAGE'); } };
  let closed = 0;
  const manager = createConnectionManager(faulty, async (options) => {
    options.onPairingReady();
    return {
      async requestPairingCode() { options.onCredentials({ pairingCode: CODE, me: { id: `${PHONE}@s.whatsapp.net` } }); return CODE; },
      async close() { closed += 1; }
    };
  }, { pairTimeoutMs: 1000 });
  const app = createApp(faulty, f.token, manager);
  const result = await app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: body });
  assert.equal(result.statusCode, 503);
  assert.equal(result.json().stage, 'storage_error');
  assert.equal(result.body.includes(CODE), false);
  assert.equal(result.body.includes(PHONE), false);
  assert.equal(result.body.includes('DUMMY_SECRET'), false);
  await waitFor(() => manager.status(id) === 'failed' && closed === 1);
  assert.equal(manager.status(id), 'failed');
  assert.equal(closed, 1);
  assert.equal((await f.store.getRecovery(id)).dirty, true);
  await assert.rejects(app.close());
});

test('kode tidak dipakai sampai batas waktu: socket palsu berhenti tanpa retry atau logout', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let requests = 0;
  let closed = 0;
  const manager = createConnectionManager(f.store, async (options) => {
    options.onPairingReady();
    return { quiescenceUnproven: true, async requestPairingCode() { requests += 1; options.onCredentials({ pairingCode: CODE, me: { id: `${PHONE}@s.whatsapp.net` } }); return CODE; }, async close() { closed += 1; } };
  }, { pairTimeoutMs: 1000, pairingWindowMs: 30 });
  assert.equal(await manager.startPairCode(id, PHONE), CODE);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(requests, 1);
  assert.equal(closed, 1);
  assert.equal(manager.status(id), 'failed');
  assert.equal((await f.store.getRecovery(id)).dirty, true);
  await assert.rejects(manager.close());
});

test('koneksi palsu tertutup setelah penautan tidak diam-diam membuka ulang sesi', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let callbacks;
  let made = 0;
  const manager = createConnectionManager(f.store, async (options) => {
    callbacks = options;
    made += 1;
    options.onPairingReady();
    return { quiescenceUnproven: true, async requestPairingCode() { options.onCredentials({ pairingCode: CODE, me: { id: `${PHONE}@s.whatsapp.net` } }); return CODE; }, async close() {} };
  });
  assert.equal(await manager.startPairCode(id, PHONE), CODE);
  callbacks.onCredentials({ registered: true, me: { id: `${PHONE}@s.whatsapp.net` }, account: {} });
  callbacks.onConnection('close');
  await waitFor(() => manager.status(id) === 'failed');
  assert.equal(manager.status(id), 'failed');
  assert.equal(made, 1);
  assert.equal((await f.store.getRecovery(id)).dirty, true);
  await assert.rejects(manager.close());
  // Simulate an exited fake process; linked credentials remain available.
  await f.restart();
  const app = createApp(f.store, f.token);
  const state = await app.inject({ method: 'GET', url: `/v1/sessions/${id}`, headers: f.headers });
  assert.equal(state.json().status, 'disconnected');
  assert.equal(state.body.includes(PHONE), false);
  assert.equal(state.body.includes(CODE), false);
  await app.close();
});

test('restart 515 setelah penautan membuat satu socket pengganti dengan kredensial tersimpan', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  const calls = [];
  let active = 0;
  const manager = createConnectionManager(f.store, async (options) => {
    calls.push(options);
    active++;
    assert.equal(active, 1);
    if (options.mode === 'pair-code') options.onPairingReady();
    return {
      async requestPairingCode() { options.onCredentials({ pairingCode: CODE, me: { id: `${PHONE}@s.whatsapp.net` } }); return CODE; },
      async close() { active--; }
    };
  });
  assert.equal(await manager.startPairCode(id, PHONE), CODE);
  calls[0].onCredentials({ me: { id: `${PHONE}@s.whatsapp.net` }, account: {} });
  calls[0].onConnection('close', 'restart_required');
  await waitFor(() => calls.length === 2);
  assert.equal(calls[1].mode, 'pair-resume');
  assert.ok((await f.store.loadCredentials(id)).account);
  calls[1].onConnection('open');
  await waitFor(() => manager.status(id) === 'connected');
  assert.equal((await f.store.getRecovery(id)).dirty, true);
  await manager.stop(id);
  await manager.close();
});

test('sesi dummy setelah penautan dan reconnect dapat dipetakan ke ranting uji', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  const branch = '00000000-0000-4000-8000-000000000001';
  const calls = [];
  const manager = createConnectionManager(f.store, async (options) => {
    calls.push(options);
    if (options.mode === 'pair-code') options.onPairingReady();
    return {
      async requestPairingCode() { options.onCredentials({ pairingCode: CODE, me: { id: `${PHONE}@s.whatsapp.net` } }); return CODE; },
      async close() {}
    };
  });
  const directory = { async list() { return [{ id: branch, name: 'Ranting Uji', code: 'UJI' }]; }, async find(id) { return id === branch ? { id, name: 'Ranting Uji', code: 'UJI' } : undefined; } };
  const app = createApp(f.store, f.token, manager, directory);
  assert.equal(await manager.startPairCode(id, PHONE), CODE);
  calls[0].onCredentials({ registered: true, me: { id: `${PHONE}@s.whatsapp.net` }, account: {} });
  calls[0].onConnection('close', 'restart_required');
  await waitFor(() => calls.length === 2);
  calls[1].onConnection('open');
  await waitFor(() => manager.status(id) === 'connected');
  const url = `/v1/branches/${branch}/sessions`;
  const current = await app.inject({ method: 'GET', url, headers: f.headers });
  const mapped = await app.inject({ method: 'PUT', url, headers: f.headers, payload: { primary: id, backup: null, revision: current.json().revision } });
  assert.equal(mapped.statusCode, 200);
  const result = await app.inject({ method: 'GET', url, headers: f.headers });
  assert.equal(result.json().primary.session_id, id);
  assert.equal(result.json().primary.status, 'connected');
  assert.equal(result.body.includes(PHONE), false);
  await app.close();
});

test('stop saat reconnect 515 menunggu socket lama dan tidak membuat socket pengganti', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let callbacks;
  let release;
  let entered;
  let made = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const ready = new Promise((resolve) => { entered = resolve; });
  const manager = createConnectionManager(f.store, async (options) => {
    made++;
    callbacks = options;
    options.onPairingReady();
    return {
      async requestPairingCode() { options.onCredentials({ pairingCode: CODE, me: { id: `${PHONE}@s.whatsapp.net` } }); return CODE; },
      async close() { entered(); await gate; }
    };
  });
  assert.equal(await manager.startPairCode(id, PHONE), CODE);
  callbacks.onCredentials({ me: { id: `${PHONE}@s.whatsapp.net` }, account: {} });
  callbacks.onConnection('close', 'restart_required');
  await ready;
  const stopped = manager.stop(id);
  release();
  await stopped;
  assert.equal(made, 1);
  await manager.close();
});

test('gagal menyimpan kredensial pada transisi 515 tidak membuat socket pengganti', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let fail = false;
  const store = { ...f.store, async saveCredentials(...args) {
    if (fail) throw new Error('DUMMY_STORAGE_FAILURE');
    return f.store.saveCredentials(...args);
  } };
  let callbacks;
  let made = 0;
  const manager = createConnectionManager(store, async (options) => {
    made++;
    callbacks = options;
    options.onPairingReady();
    return {
      async requestPairingCode() { options.onCredentials({ pairingCode: CODE, me: { id: `${PHONE}@s.whatsapp.net` } }); return CODE; },
      async close() {}
    };
  });
  assert.equal(await manager.startPairCode(id, PHONE), CODE);
  callbacks.onCredentials({ registered: true, me: { id: `${PHONE}@s.whatsapp.net` }, account: {} });
  await waitFor(() => callbacks.auth.creds.registered && callbacks.auth.creds.account);
  // Wait until the update reaches the serialized store before injecting failure.
  const deadline = Date.now() + 3000;
  while (!(await f.store.loadCredentials(id)).account) {
    if (Date.now() > deadline) throw new Error('Dummy persistence timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  fail = true;
  callbacks.onConnection('close', 'restart_required');
  await waitFor(() => manager.status(id) === 'failed');
  assert.equal(made, 1);
  assert.equal((await f.store.getRecovery(id)).dirty, true);
  await assert.rejects(manager.close());
});

test('status penautan menunjukkan kesiapan struktural tanpa mengungkap nomor', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  const app = createApp(f.store, f.token);
  const url = `/v1/sessions/${id}/link-status`;
  assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401);
  let result = await app.inject({ method: 'GET', url, headers: f.headers });
  assert.deepEqual(result.json(), { registered: false, structurally_linked: false, retired: false });
  const creds = await f.store.loadCredentials(id);
  Object.assign(creds, { me: { id: `${PHONE}@s.whatsapp.net` }, account: {} });
  await f.store.saveCredentials(id, creds);
  result = await app.inject({ method: 'GET', url, headers: f.headers });
  assert.equal(result.json().structurally_linked, false);
  creds.registered = true;
  await f.store.saveCredentials(id, creds);
  result = await app.inject({ method: 'GET', url, headers: f.headers });
  assert.deepEqual(result.json(), { registered: true, structurally_linked: true, retired: false });
  assert.equal(result.body.includes(PHONE), false);
  assert.equal(result.headers['cache-control'], 'no-store');
  await app.close();
});

test('penautan QR menyimpan QR terbaru hanya di memori dan membersihkannya setelah terhubung', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let callbacks;
  const manager = createConnectionManager(f.store, async (options) => {
    callbacks = options;
    assert.equal(options.mode, 'pair-qrcode');
    return { async close() {} };
  });
  manager.startPairQr(id);
  await waitFor(() => !!callbacks);
  assert.equal(manager.pairingQr(id), undefined);
  callbacks.onPairingQr('QRDUMMY1');
  assert.equal(manager.pairingQr(id), 'QRDUMMY1');
  assert.equal(manager.status(id), 'pairing');
  callbacks.onPairingQr('QRDUMMY2');
  assert.equal(manager.pairingQr(id), 'QRDUMMY2');
  const creds = await f.store.loadCredentials(id);
  assert.equal(JSON.stringify(creds).includes('QRDUMMY'), false);
  callbacks.onCredentials({ registered: true, me: { id: `${PHONE}@s.whatsapp.net` }, account: {} });
  callbacks.onConnection('open');
  await waitFor(() => manager.status(id) === 'connected');
  assert.equal(manager.pairingQr(id), undefined);
  await manager.stop(id);
  await manager.close();
});

test('kegagalan koneksi mengembalikan tahap dan kode yang aman', async (t) => {
  const f = await fixture(t);
  const id = await f.store.create();
  let callbacks;
  const manager = createConnectionManager(f.store, async (options) => { callbacks = options; return { async close() {} }; });
  const app = createApp(f.store, f.token, manager);
  const pending = app.inject({ method: 'POST', url: `/v1/sessions/${id}/pair-code`, headers: f.headers, payload: body });
  await waitFor(() => !!callbacks);
  callbacks.onConnection('close', undefined, 503);
  const result = await pending;
  assert.equal(result.statusCode, 503);
  assert.deepEqual(result.json(), { error: 'pairing_unavailable', stage: 'connection_closed', disconnect_code: 503 });
  assert.equal(result.body.includes(PHONE), false);
  await assert.rejects(app.close());
});
