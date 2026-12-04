import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { addTransactionCapability } from '@whiskeysockets/baileys';
import { openSessionStore } from '../dist/session-store.js';
import { createBaileysAuth } from '../dist/baileys-auth.js';
import { createConnectionManager } from '../dist/connection-manager.js';

const logger = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, child() { return this; } };
async function waitFor(predicate) {
  const deadline = Date.now() + 3000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Dummy operation timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-adapter-test-'));
  const key = randomBytes(32);
  const store = await openSessionStore(directory, key);
  t.after(async () => { await store.close().catch(() => {}); await rm(directory, { recursive: true, force: true }); key.fill(0); });
  return { directory, store };
}

// These tests never instantiate a real socket or connect to WhatsApp.
test('adapter menyimpan snapshot kredensial dan data Signal dummy terenkripsi setelah restart', async (t) => {
  const { store, directory } = await fixture(t);
  const id = await store.create();
  const adapter = await createBaileysAuth(store, id);
  const update = { platform: 'DUMMY_PLATFORM' };
  const persist = adapter.persistCredentials(update);
  update.platform = 'MUTATED_AFTER_CALL';
  const keyData = { session: { dummy: Buffer.from('DUMMY_SIGNAL_SECRET') } };
  const write = adapter.state.keys.set(keyData);
  keyData.session.dummy.fill(0);
  await Promise.all([persist, write]);
  await adapter.close();
  await assert.rejects(adapter.state.keys.get('session', ['dummy']));
  const reopened = await createBaileysAuth(store, id);
  try {
    assert.equal(reopened.state.creds.platform, 'DUMMY_PLATFORM');
    const keys = await reopened.state.keys.get('session', ['dummy']);
    assert.equal(Buffer.from(keys.dummy).toString(), 'DUMMY_SIGNAL_SECRET');
    const file = await readFile(path.join(directory, `${id}.session`), 'utf8');
    assert.equal(file.includes('DUMMY_SIGNAL_SECRET'), false);
    assert.equal(file.includes('DUMMY_PLATFORM'), false);
  } finally { await reopened.close(); }
});

test('wrapper transaksi Baileys commit dan rollback data dummy pada store terisolasi', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  const auth = await createBaileysAuth(store, id);
  const keys = addTransactionCapability(auth.state.keys, logger, { maxCommitRetries: 1, delayBetweenTriesMs: 0 });
  try {
    await keys.transaction(async () => {
      await keys.set({ session: { one: Buffer.from('FIRST') }, 'lid-mapping': { dummy: 'DUMMY_VALUE' } });
      assert.equal(Buffer.from((await keys.get('session', ['one'])).one).toString(), 'FIRST');
    }, 'DUMMY_TRANSACTION');
    assert.equal((await keys.get('lid-mapping', ['dummy'])).dummy, 'DUMMY_VALUE');
    await assert.rejects(keys.transaction(async () => {
      await keys.set({ session: { one: Buffer.from('SECOND') } });
      throw new Error('DUMMY_ROLLBACK');
    }, 'DUMMY_TRANSACTION'));
    assert.equal(Buffer.from((await keys.get('session', ['one'])).one).toString(), 'FIRST');
  } finally { await auth.close(); }
});

test('flush adapter tidak menunggu transaksi Baileys yang belum mencapai commit', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  const auth = await createBaileysAuth(store, id);
  const keys = addTransactionCapability(auth.state.keys, logger, { maxCommitRetries: 1, delayBetweenTriesMs: 0 });
  let release;
  let started;
  const gate = new Promise((resolve) => { release = resolve; });
  const ready = new Promise((resolve) => { started = resolve; });
  const transaction = keys.transaction(async () => {
    await keys.set({ session: { pending: Buffer.from('DUMMY_PENDING') } });
    started();
    await gate;
  }, 'DUMMY_PENDING_TRANSACTION');
  try {
    await ready;
    await auth.flush();
    assert.deepEqual(Object.keys(await store.getKeys(id, 'session', ['pending'])), []);
    release();
    await transaction;
    assert.equal(Buffer.from((await store.getKeys(id, 'session', ['pending'])).pending).toString(), 'DUMMY_PENDING');
  } finally {
    release();
    await transaction.catch(() => {});
    await auth.close();
  }
});

test('gagal penyimpanan membuat adapter gagal tertutup dan tidak meneruskan operasi berikutnya', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  const fake = { ...store, async saveCredentials() { throw new Error('DUMMY_SECRET_ERROR'); } };
  const adapter = await createBaileysAuth(fake, id);
  await assert.rejects(adapter.persistCredentials({ platform: 'dummy' }));
  await assert.rejects(adapter.state.keys.set({ session: { key: Buffer.from('DUMMY') } }));
  await assert.rejects(adapter.flush());
  await assert.rejects(adapter.close());
  assert.deepEqual(Object.keys(await store.getKeys(id, 'session', ['key'])), []);
});

test('data kredensial dummy yang tidak dapat diserialkan juga membuat adapter berhenti aman', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  const adapter = await createBaileysAuth(store, id);
  const cycle = {};
  cycle.self = cycle;
  await assert.rejects(adapter.persistCredentials({ additionalData: cycle }));
  await assert.rejects(adapter.state.keys.get('session', ['dummy']));
  await assert.rejects(adapter.close());
});

test('manajer socket palsu membatasi satu koneksi dan menyimpan pembaruan sebelum berhenti', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  const linked = await store.loadCredentials(id);
  Object.assign(linked, { registered: true, me: { id: '10000000001@s.whatsapp.net' }, account: {} });
  await store.saveCredentials(id, linked);
  let callbacks;
  let closes = 0;
  const manager = createConnectionManager(store, async (options) => {
    callbacks = options;
    return { async close() { closes += 1; } };
  });
  await manager.start(id);
  assert.equal(manager.status(id), 'connecting');
  await assert.rejects(manager.start(id));
  callbacks.onConnection('open');
  await waitFor(() => manager.status(id) === 'connected');
  assert.equal(manager.status(id), 'connected');
  callbacks.onCredentials({ platform: 'DUMMY_CONNECTED_PLATFORM' });
  await manager.stop(id);
  assert.equal(closes, 1);
  assert.equal(manager.status(id), 'disconnected');
  assert.equal((await store.loadCredentials(id)).platform, 'DUMMY_CONNECTED_PLATFORM');
  await manager.close();
});

test('pembaruan kredensial saat transport palsu ditutup tetap disimpan sebelum store dilepas', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  const manager = createConnectionManager(store, async (options) => ({
    async close() {
      options.onCredentials({ platform: 'DUMMY_DURING_CLOSE' });
      await new Promise((resolve) => setImmediate(resolve));
    }
  }));
  await manager.start(id);
  await manager.stop(id);
  assert.equal((await store.loadCredentials(id)).platform, 'DUMMY_DURING_CLOSE');
  await manager.close();
});

test('pembaruan kredensial macet saat stop menahan sesi untuk inspeksi', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  const fake = { ...store, saveCredentials: () => new Promise(() => {}) };
  const manager = createConnectionManager(fake, async (options) => ({
    async close() { options.onCredentials({ platform: 'dummy' }); }
  }), { closeTimeoutMs: 20 });
  await manager.start(id);
  await assert.rejects(manager.stop(id));
  assert.equal(manager.status(id), 'failed');
  await assert.rejects(manager.start(id));
});

test('stop saat pembuatan socket palsu belum selesai tetap mengunci sesi sampai transport ditutup', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  let release;
  let entered;
  let closes = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const started = new Promise((resolve) => { entered = resolve; });
  const manager = createConnectionManager(store, async () => {
    entered();
    await gate;
    return { async close() { closes += 1; } };
  });
  const connecting = manager.start(id).catch(() => 'cancelled');
  await started;
  const stopping = manager.stop(id);
  await assert.rejects(manager.start(id));
  release();
  assert.equal(await connecting, 'cancelled');
  await stopping;
  assert.equal(closes, 1);
  assert.equal(manager.status(id), 'disconnected');
  await manager.close();
});

test('transport palsu yang gagal berhenti dibatasi waktu dan sesi tetap diblokir', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  const manager = createConnectionManager(store, async () => ({ close: () => new Promise(() => {}) }), { closeTimeoutMs: 20 });
  await manager.start(id);
  await assert.rejects(manager.stop(id));
  assert.equal(manager.status(id), 'failed');
  await assert.rejects(manager.start(id));
  await assert.rejects(manager.close());
});

test('factory yang macet tidak melepas kepemilikan sesi saat batas berhenti habis', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  let release;
  let entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const ready = new Promise((resolve) => { entered = resolve; });
  const manager = createConnectionManager(store, async () => {
    entered();
    await gate;
    return { async close() {} };
  }, { closeTimeoutMs: 20 });
  const start = manager.start(id).catch(() => {});
  await ready;
  await assert.rejects(manager.stop(id));
  assert.equal(manager.status(id), 'failed');
  await assert.rejects(manager.start(id));
  release();
  await start;
  await assert.rejects(manager.close());
});

test('gagal membaca kunci Signal juga menutup socket palsu dan memblokir sesi', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  const fake = { ...store, async getKeys() { throw new Error('DUMMY_SECRET_ERROR'); } };
  let callbacks;
  let closes = 0;
  const manager = createConnectionManager(fake, async (options) => {
    callbacks = options;
    return { async close() { closes += 1; } };
  });
  await manager.start(id);
  await assert.rejects(callbacks.auth.keys.get('session', ['dummy']));
  await waitFor(() => manager.status(id) === 'failed' && closes === 1);
  assert.equal(manager.status(id), 'failed');
  assert.equal(closes, 1);
  await assert.rejects(manager.start(id));
  await assert.rejects(manager.close());
});

test('fence global menghentikan semua transport palsu dan menolak koneksi baru', async (t) => {
  const { store } = await fixture(t);
  const ids = await Promise.all([store.create(), store.create()]);
  let closed = 0;
  const manager = createConnectionManager(store, async () => ({ async close() { closed += 1; } }));
  await Promise.all(ids.map((id) => manager.start(id)));
  await manager.fenceAll();
  assert.equal(closed, 2);
  assert.equal(manager.isFenced(), true);
  for (const id of ids) {
    assert.equal(manager.status(id), 'failed');
    await assert.rejects(manager.start(id));
  }
  await assert.rejects(manager.close());
});

test('gagal menyimpan kredensial menutup socket palsu dan mencegah sambungan ulang otomatis', async (t) => {
  const { store } = await fixture(t);
  const id = await store.create();
  const fake = { ...store, async saveCredentials() { throw new Error('DUMMY_PRIVATE_DETAIL'); } };
  let callbacks;
  let closes = 0;
  const manager = createConnectionManager(fake, async (options) => {
    callbacks = options;
    return { async close() { closes += 1; } };
  });
  await manager.start(id);
  callbacks.onCredentials({ platform: 'dummy' });
  await waitFor(() => manager.status(id) === 'failed' && closes === 1);
  assert.equal(manager.status(id), 'failed');
  assert.equal(closes, 1);
  await assert.rejects(manager.start(id));
  await assert.rejects(manager.close());
});
