import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { initAuthCreds } from '@whiskeysockets/baileys';
import { installDependencyGuard } from '../dist/dependency-guard.js';
import { createBaileysTransportFactory } from '../dist/baileys-transport.js';
import { createConnectionManager } from '../dist/connection-manager.js';
import { openSessionStore } from '../dist/session-store.js';

const auth = () => ({
  creds: { ...initAuthCreds(), registered: true, me: { id: '10000000001@s.whatsapp.net' }, account: {} },
  keys: { async get() { return {}; }, async set() {} }
});
const callbacks = () => ({ onCredentials() {}, onConnection() {} });

test('transport mengirim teks ke JID pengguna sekali dan tidak mengembalikan isi', async () => {
  const guard = installDependencyGuard({ target: {}, onFatal() {} }); const events = new EventEmitter(); const calls = [];
  const factory = createBaileysTransportFactory(guard, () => ({ ev: events, ws: new EventEmitter(), async end() {}, async sendMessage(jid, body) { calls.push({ jid, body }); return { key: { id: 'dummy-id' } }; } }));
  try {
    const transport = await factory({ auth: auth(), ...callbacks() });
    assert.equal(await transport.sendText('628123456789', 'Pesan dummy'), true);
    assert.deepEqual(calls, [{ jid: '628123456789@s.whatsapp.net', body: { text: 'Pesan dummy' } }]);
    await assert.rejects(transport.sendText('+628123456789', 'uji'));
    await transport.close(); await assert.rejects(transport.sendText('628123456789', 'uji'));
  } finally { guard.restore(); }
});

test('guard menyamarkan argumen console tanpa mematikan koneksi untuk galat pesan biasa', () => {
  const leaked = [];
  const target = { log: (...args) => leaked.push(args), warn: (...args) => leaked.push(args), error: (...args) => leaked.push(args) };
  let failures = 0;
  const guard = installDependencyGuard({ target, onFatal: () => { failures += 1; } });
  target.log('DUMMY_SECRET_CONTENT', { key: 'DUMMY_PRIVATE_KEY' });
  target.warn('DUMMY_SECRET_WARNING');
  target.error('Failed to decrypt message with any known session...', { data: 'DUMMY_SECRET_SESSION' });
  target.error('Session error:Error: Bad MAC', 'DUMMY_SECRET_STACK');
  assert.deepEqual(leaked, []);
  assert.equal(guard.isFailed(), false);
  assert.equal(failures, 0);
  guard.fatal();
  assert.equal(guard.isFailed(), true);
  assert.equal(failures, 1);
  guard.restore();
  target.log('SAFE');
  assert.deepEqual(leaked, [['SAFE']]);
});

test('transport menolak guard tidak aktif, guard gagal, dan sesi belum tertaut sebelum socket dibuat', async () => {
  let made = 0;
  const maker = () => { made += 1; throw new Error('unexpected'); };
  const guard = installDependencyGuard({ target: {}, onFatal() {} });
  const factory = createBaileysTransportFactory(guard, maker);
  const unlinked = auth();
  unlinked.creds.registered = false;
  await assert.rejects(factory({ auth: unlinked, ...callbacks() }));
  guard.fatal();
  await assert.rejects(factory({ auth: auth(), ...callbacks() }));
  guard.restore();
  await assert.rejects(factory({ auth: auth(), ...callbacks() }));
  assert.equal(made, 0);
});

test('versi WhatsApp Web terbaru diteruskan dan kegagalan pembacaan tidak membuka socket', async () => {
  const guard = installDependencyGuard({ target: {}, onFatal() {} });
  const events = new EventEmitter();
  let options;
  let created = 0;
  const maker = (config) => { created++; options = config; return { ev: events, ws: new EventEmitter(), async end() {} }; };
  const version = [2, 3000, 1234567890];
  try {
    const transport = await createBaileysTransportFactory(guard, maker, async () => ({ version, isLatest: true }))({ auth: auth(), ...callbacks() });
    assert.deepEqual(options.version, version);
    await transport.close();
    await assert.rejects(createBaileysTransportFactory(guard, maker, async () => ({ version, isLatest: false }))({ auth: auth(), ...callbacks() }));
    assert.equal(created, 1);
  } finally { guard.restore(); }
});

test('mode kode hanya meneruskan sinyal kesiapan, bukan QR dummy atau nomor', async () => {
  const guard = installDependencyGuard({ target: {}, onFatal() {} });
  const events = new EventEmitter();
  let ready = 0;
  let calls = 0;
  const empty = { creds: initAuthCreds(), keys: { async get() { return {}; }, async set() {} } };
  const factory = createBaileysTransportFactory(guard, () => ({
    ev: events,
    ws: new EventEmitter(),
    async requestPairingCode(phone) { calls += 1; assert.equal(phone, '10000000002'); return 'ABCD1234'; },
    async end() {}
  }));
  try {
    const transport = await factory({ auth: empty, mode: 'pair-code', onPairingReady(...args) { assert.equal(args.length, 0); ready += 1; }, ...callbacks() });
    events.emit('connection.update', { qr: 'DUMMY_SECRET_QR' });
    assert.equal(ready, 1);
    assert.equal(await transport.requestPairingCode('10000000002'), 'ABCD1234');
    assert.equal(calls, 1);
    await transport.close();
    events.emit('connection.update', { qr: 'DUMMY_SECRET_QR' });
    assert.equal(ready, 1);
    await assert.rejects(transport.requestPairingCode('10000000002'));
  } finally { guard.restore(); }
});

test('mode penautan menolak sesi yang sudah terhubung sebelum membuat socket', async () => {
  const guard = installDependencyGuard({ target: {}, onFatal() {} });
  let created = 0;
  const factory = createBaileysTransportFactory(guard, () => { created += 1; throw new Error('unexpected'); });
  try {
    await assert.rejects(factory({ auth: auth(), mode: 'pair-code', ...callbacks() }));
    assert.equal(created, 0);
  } finally { guard.restore(); }
});

test('transport memetakan event palsu tanpa membocorkan data dan tidak meneruskan event setelah stop', async () => {
  const guard = installDependencyGuard({ target: {}, onFatal() {} });
  const events = new EventEmitter();
  const statuses = [];
  const credentials = [];
  let closes = 0;
  let options;
  const factory = createBaileysTransportFactory(guard, (config) => {
    options = config;
    return { ev: events, ws: new EventEmitter(), async end() { closes += 1; } };
  });
  try {
    const transport = await factory({ auth: auth(), onCredentials: (update) => credentials.push(update.platform), onConnection: (state) => statuses.push(state) });
    assert.equal(options.enableRecentMessageCache, false);
    assert.equal(options.enableAutoSessionRecreation, false);
    assert.equal(await options.getMessage({}), undefined);
    events.emit('connection.update', { connection: 'open', qr: 'DUMMY_PRIVATE_QR' });
    events.emit('creds.update', { platform: 'dummy', secret: 'DUMMY_PRIVATE_KEY' });
    assert.deepEqual(statuses, ['open']);
    assert.deepEqual(credentials, ['dummy']);
    assert.equal(transport.quiescenceUnproven, true);
    await Promise.all([transport.close(), transport.close()]);
    events.emit('connection.update', { connection: 'close' });
    events.emit('creds.update', { platform: 'late' });
    assert.equal(closes, 1);
    assert.deepEqual(statuses, ['open']);
    assert.deepEqual(credentials, ['dummy']);
  } finally { guard.restore(); }
});

test('transport hanya meneruskan kategori restart 515 tanpa detail error', async () => {
  const guard = installDependencyGuard({ target: {}, onFatal() {} });
  const events = new EventEmitter();
  const statuses = [];
  const transport = await createBaileysTransportFactory(guard, () => ({ ev: events, ws: new EventEmitter(), async end() {} }))({
    auth: auth(), onCredentials() {}, onConnection: (...args) => statuses.push(args)
  });
  try {
    events.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 }, secret: 'DUMMY' } } });
    events.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } });
    assert.deepEqual(statuses, [['close', 'restart_required', 515], ['close', undefined, 401]]);
  } finally { await transport.close(); guard.restore(); }
});

test('transport meneruskan pembaruan kredensial yang muncul saat end sedang berjalan', async () => {
  const guard = installDependencyGuard({ target: {}, onFatal() {} });
  const events = new EventEmitter();
  const updates = [];
  const factory = createBaileysTransportFactory(guard, () => ({
    ev: events,
    ws: new EventEmitter(),
    async end() { events.emit('creds.update', { platform: 'DUMMY_DURING_CLOSE' }); }
  }));
  try {
    const transport = await factory({ auth: auth(), onCredentials: (update) => updates.push(update.platform), onConnection() {} });
    await transport.close();
    events.emit('creds.update', { platform: 'DUMMY_AFTER_CLOSE' });
    assert.deepEqual(updates, ['DUMMY_DURING_CLOSE']);
  } finally { guard.restore(); }
});

test('galat dekripsi satu pesan saat konstruksi tidak mematikan socket', async () => {
  const guard = installDependencyGuard({ target: {}, onFatal() {} });
  let closed = 0;
  const events = new EventEmitter();
  const factory = createBaileysTransportFactory(guard, (config) => {
    config.logger.error({ dummy: 'SECRET' }, 'failed to decrypt message');
    return { ev: events, ws: new EventEmitter(), async end() { closed += 1; } };
  });
  try {
    const transport = await factory({ auth: auth(), ...callbacks() });
    assert.equal(guard.isFailed(), false);
    assert.equal(closed, 0);
    await transport.close();
    assert.equal(closed, 1);
    assert.equal(events.listenerCount('creds.update'), 0);
  } finally { guard.restore(); }
});

test('logger Baileys menyembunyikan galat dekripsi tanpa mencetak detail atau fence global', async () => {
  const leaked = [];
  const guard = installDependencyGuard({ target: { error: (...args) => leaked.push(args) }, onFatal() {} });
  let options;
  const events = new EventEmitter();
  const transport = await createBaileysTransportFactory(guard, (config) => {
    options = config;
    return { ev: events, ws: new EventEmitter(), async end() {} };
  })({ auth: auth(), ...callbacks() });
  try {
    options.logger.error({ err: 'DUMMY_PRIVATE_ERROR', key: 'DUMMY_PRIVATE_ID' }, 'failed to decrypt message');
    assert.equal(guard.isFailed(), false);
    assert.deepEqual(leaked, []);
  } finally { await transport.close(); guard.restore(); }
});

test('transport yang selesai ditutup dapat dibuka lagi tanpa mensyaratkan bukti drain', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-drain-test-'));
  const key = randomBytes(32);
  const store = await openSessionStore(directory, key);
  t.after(async () => { await store.close().catch(() => {}); await rm(directory, { recursive: true, force: true }); key.fill(0); });
  const id = await store.create();
  const manager = createConnectionManager(store, async () => ({ quiescenceUnproven: true, async close() {} }));
  await manager.start(id);
  await manager.stop(id);
  assert.equal(manager.status(id), 'disconnected');
  await manager.start(id);
  await manager.close();
});
