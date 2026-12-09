import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openSessionStore } from '../dist/session-store.js';
import { createMessageQueue, normalizeRecipientPhone, stopCommandOf } from '../dist/message-queue.js';
import { createBaileysTransportFactory } from '../dist/baileys-transport.js';

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-stop-test-'));
  const key = randomBytes(32);
  const store = await openSessionStore(directory, key);
  t.after(async () => {
    await store.close().catch(() => {});
    key.fill(0);
    await rm(directory, { recursive: true, force: true });
  });
  return store;
}

async function linked(store, phone) {
  const id = await store.create();
  const creds = await store.loadCredentials(id);
  Object.assign(creds, { registered: true, me: { id: `${phone}@s.whatsapp.net` }, account: {} });
  await store.saveCredentials(id, creds);
  return id;
}

function makeJob(branch, phone, overrides = {}) {
  const now = Date.now();
  return {
    id: randomUUID(), branch, phone, text: 'ucapan uji', kind: 'text',
    created: now - 1000, expires: now + 3600_000, status: 'queued',
    nextAt: now + 60_000, activeSession: null, activeCount: 0, visited: [],
    eventSignature: '', eventSeen: false, attempts: [],
    ...overrides,
  };
}

function fakeManager(sendBehavior) {
  let inbound;
  const calls = [];
  return {
    calls,
    emitInbound(sessionId, message) { inbound(sessionId, message); },
    onReceipt() { return () => {}; },
    onReceiptObservation() { return () => {}; },
    onMessage(listener) { inbound = listener; return () => { inbound = undefined; }; },
    status() { return 'connected'; },
    isFenced() { return false; },
    async sendText(id, phone, text) { calls.push({ id, phone, text }); return sendBehavior ? sendBehavior(id, phone, text) : 'submitted'; },
    async close() {},
  };
}

async function waitFor(predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('kondisi tes tidak tercapai dalam batas waktu');
}

test('normalisasi nomor dan perintah berhenti', () => {
  assert.equal(normalizeRecipientPhone('6281234567890@s.whatsapp.net'), '6281234567890');
  assert.equal(normalizeRecipientPhone('081234567890@s.whatsapp.net'), '6281234567890');
  assert.equal(normalizeRecipientPhone('12345@g.us'), undefined);
  assert.equal(normalizeRecipientPhone('status@broadcast'), undefined);
  assert.equal(stopCommandOf('  berhenti '), 'BERHENTI');
  assert.equal(stopCommandOf('Setuju'), 'SETUJU');
  assert.equal(stopCommandOf('AKTIFKAN '), 'AKTIFKAN');
  assert.equal(stopCommandOf('tolong berhenti'), 'OTHER');
});

test('OTP: unknown di utama langsung failover ke cadangan dalam siklus yang sama (GW-10)', async (t) => {
  const store = await fixture(t);
  const branch = randomUUID();
  const primary = await linked(store, '628100000001');
  const backup = await linked(store, '628100000002');
  await store.setBranchMapping(branch, { primary, backup });
  const otpJob = makeJob(branch, '6281234567890', { kind: 'otp', text: 'Kode OTP Lazisnu Anda: *123456*', status: 'queued', nextAt: 0 });
  await store.mutateQueue((jobs) => { jobs.push(otpJob); });
  const manager = fakeManager(async (id) => (id === primary ? 'unknown' : 'submitted'));
  const directory = { async find(id) { return { id }; }, async list() { return []; } };
  const queue = createMessageQueue(store, manager, directory);
  try {
    await queue.start();
    await waitFor(async () => (await store.getQueue()).find((job) => job.id === otpJob.id)?.status === 'submitted', 8000);
    assert.deepEqual(manager.calls.map((call) => call.id), [primary, backup]);
    const saved = (await store.getQueue()).find((job) => job.id === otpJob.id);
    assert.equal(saved.attempts.length, 2);
    assert.equal(saved.attempts[0].result, 'unknown');
    assert.deepEqual(await store.getBranchMapping(branch), { primary, backup });
  } finally {
    await queue.close();
  }
});

test('transport meneruskan teks pesan masuk pribadi tanpa mencatat isi ke log', async () => {
  const handlers = {};
  const socket = {
    ws: { on(event, listener) { handlers[`ws:${event}`] = listener; }, off() {} },
    ev: { on(event, listener) { handlers[event] = listener; }, off() {} },
    end: async () => {},
    requestPairingCode: async () => 'ABCD1234',
    sendMessage: async () => ({}),
  };
  const guard = { isActive: () => true, isFailed: () => false };
  const factory = createBaileysTransportFactory(guard, () => socket, async () => undefined);
  const received = [];
  const transport = await factory({
    auth: { creds: { registered: true, me: { id: '628100000001@s.whatsapp.net' }, account: {} }, keys: {} },
    onCredentials() {}, onConnection() {}, onMessage: (message) => received.push(message), mode: 'resume',
  });
  try {
    handlers['messages.upsert']({ messages: [
      { key: { id: 'in-1', remoteJid: '6281234567890@s.whatsapp.net', fromMe: false }, message: { conversation: 'BERHENTI' } },
      { key: { id: 'out-1', remoteJid: '6281234567890@s.whatsapp.net', fromMe: true }, message: { conversation: 'halo' } },
      { key: { id: 'grp-1', remoteJid: '120363@g.us', fromMe: false }, message: { extendedTextMessage: { text: 'halo grup' } } },
    ] });
    assert.equal(received.length, 2);
    assert.equal(received[0].text, 'BERHENTI');
    assert.equal(received[0].remoteJid, '6281234567890@s.whatsapp.net');
    assert.equal(received[1].text, 'halo grup');
  } finally {
    await transport.close();
  }
});

test('alur BERHENTI lalu SETUJU membatalkan job teks tertunda, OTP dikecualikan, lalu AKTIFKAN memulihkan', async (t) => {
  const store = await fixture(t);
  const branch = randomUUID();
  const primary = await linked(store, '628100000001');
  const backup = await linked(store, '628100000002');
  await store.setBranchMapping(branch, { primary, backup });
  const recipient = '6281234567890';
  const pendingText = makeJob(branch, recipient, { status: 'waiting_retry', activeSession: primary, activeCount: 1 });
  const otpJob = makeJob(branch, recipient, { kind: 'otp', text: '123456' });
  await store.mutateQueue((jobs) => { jobs.push(pendingText, otpJob); });

  const manager = fakeManager();
  const directory = {
    async find(id) { return { id }; },
    async list() { return []; },
    async recipientEligible(_branch, phone) { return phone === recipient; },
  };
  const queue = createMessageQueue(store, manager, directory);
  try {
    await queue.start();
    const remoteJid = `${recipient}@s.whatsapp.net`;
    manager.emitInbound(primary, { id: 'm-berhenti', remoteJid, fromMe: false, text: 'BERHENTI' });
    await waitFor(async () => (await store.getStops())[branch]?.[recipient]?.pending === true);
    let jobs = await store.getQueue();
    assert.equal(jobs.filter((job) => job.replyPurpose === 'verify-stop').length, 1);

    // Duplikat event yang sama tidak membuat balasan kedua.
    manager.emitInbound(primary, { id: 'm-berhenti', remoteJid, fromMe: false, text: 'BERHENTI' });
    manager.emitInbound(backup, { id: 'm-setuju', remoteJid, fromMe: false, text: 'setuju' });
    await waitFor(async () => (await store.getStops())[branch]?.[recipient]?.stopped === true);
    jobs = await store.getQueue();
    assert.equal(jobs.filter((job) => job.replyPurpose === 'verify-stop').length, 1);
    assert.equal(jobs.find((job) => job.id === pendingText.id)?.status, 'cancelled');
    assert.equal(jobs.find((job) => job.id === otpJob.id)?.status, 'queued');
    assert.equal(jobs.some((job) => job.replyPurpose === 'stop-hint'), true);

    const submitted = await queue.submit(branch, {
      request_id: randomUUID(), phone: recipient, text: 'ucapan baru', kind: 'text', expires_at: Date.now() + 3600_000,
    });
    assert.equal(submitted.status, 'cancelled');

    manager.emitInbound(primary, { id: 'm-aktifkan', remoteJid, fromMe: false, text: 'AKTIFKAN' });
    await waitFor(async () => {
      const stops = await store.getStops();
      return stops[branch]?.[recipient]?.stopped === false;
    });
    jobs = await store.getQueue();
    assert.equal(jobs.some((job) => job.replyPurpose === 'activated'), true);
  } finally {
    await queue.close();
  }
});

test('pesan lain menghanguskan pending, SETUJU berikutnya hanya panduan; nomor tidak layak diabaikan', async (t) => {
  const store = await fixture(t);
  const branch = randomUUID();
  const primary = await linked(store, '628100000001');
  const backup = await linked(store, '628100000002');
  await store.setBranchMapping(branch, { primary, backup });
  const recipient = '6281234567890';
  const stranger = '6289876543210';
  const manager = fakeManager();
  const directory = {
    async find(id) { return { id }; },
    async list() { return []; },
    async recipientEligible(_branch, phone) { return phone === recipient; },
  };
  const queue = createMessageQueue(store, manager, directory);
  try {
    await queue.start();
    const remoteJid = `${recipient}@s.whatsapp.net`;
    manager.emitInbound(primary, { id: 's-1', remoteJid, fromMe: false, text: 'BERHENTI' });
    await waitFor(async () => (await store.getStops())[branch]?.[recipient]?.pending === true);

    manager.emitInbound(primary, { id: 's-2', remoteJid, fromMe: false, text: 'halo' });
    await waitFor(async () => (await store.getStops())[branch]?.[recipient]?.pending === false);

    manager.emitInbound(backup, { id: 's-3', remoteJid, fromMe: false, text: 'SETUJU' });
    await waitFor(async () => (await store.getQueue()).some((job) => job.replyPurpose === 'stop-guidance'));
    assert.equal((await store.getStops())[branch]?.[recipient]?.stopped, false);

    manager.emitInbound(primary, { id: 's-4', remoteJid: `${stranger}@s.whatsapp.net`, fromMe: false, text: 'BERHENTI' });
    await new Promise((resolve) => setTimeout(resolve, 60));
    const stops = await store.getStops();
    assert.equal(stops[branch]?.[stranger], undefined);
    assert.equal((await store.getQueue()).some((job) => job.phone === stranger), false);
  } finally {
    await queue.close();
  }
});
