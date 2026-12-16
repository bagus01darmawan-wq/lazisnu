import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  archiveRetentionDeadline,
  createMessageQueue,
  isPrunableQueueJob,
  selectPruneBatch,
  selectPrunableQueueJobs,
  OTP_QUEUE_RETENTION_MS,
  TEXT_QUEUE_RETENTION_MS,
} from '../dist/message-queue.js';
import { openSessionStore, QUEUE_MAX_ARCHIVES } from '../dist/session-store.js';

const DAY_MS = 24 * 60 * 60_000;

const makeJob = (overrides = {}) => ({
  id: randomUUID(),
  branch: randomUUID(),
  phone: '6281234567890',
  text: 'uji',
  kind: 'text',
  created: 1_000_000,
  expires: 2_000_000,
  status: 'submitted',
  nextAt: 0,
  activeSession: null,
  activeCount: 0,
  visited: [],
  eventSignature: '',
  eventSeen: false,
  attempts: [],
  ...overrides,
});

test('retensi teks 60 hari dan OTP 5 detik dihitung dari expires_at', () => {
  const now = 100 * DAY_MS;
  const textJob = makeJob({ expires: now - TEXT_QUEUE_RETENTION_MS });
  assert.equal(TEXT_QUEUE_RETENTION_MS, 60 * DAY_MS);
  assert.equal(isPrunableQueueJob(textJob, now - 1), false);
  assert.equal(isPrunableQueueJob(textJob, now), true);

  const otpJob = makeJob({
    kind: 'otp',
    status: 'expired',
    expires: now - OTP_QUEUE_RETENTION_MS,
  });
  assert.equal(OTP_QUEUE_RETENTION_MS, 5_000);
  assert.equal(isPrunableQueueJob(otpJob, now - 1), false);
  assert.equal(isPrunableQueueJob(otpJob, now), true);
});

test('job non-terminal tidak pernah layak hapus walau sudah sangat tua', () => {
  const now = 200 * DAY_MS;
  for (const status of ['queued', 'sending', 'waiting_retry', 'waiting_event', 'waiting_directory', 'blocked']) {
    assert.equal(isPrunableQueueJob(makeJob({ status, expires: 1 }), now), false, status);
  }
  for (const status of ['submitted', 'unknown', 'expired', 'cancelled']) {
    assert.equal(isPrunableQueueJob(makeJob({ status, expires: 1 }), now), true, status);
  }
});

test('pemilihan hapus bertahap mengambil yang paling tua lebih dulu', () => {
  const now = 100 * DAY_MS;
  const jobs = Array.from({ length: 105 }, (_, index) => makeJob({
    created: index,
    expires: now - TEXT_QUEUE_RETENTION_MS - (105 - index) * 1000,
  }));
  const selected = selectPrunableQueueJobs([...jobs].reverse(), now);
  assert.equal(selected.length, 100);
  assert.equal(selected[0].id, jobs[0].id);
  assert.equal(selected.at(-1).id, jobs[99].id);
  assert.equal(selected.some((job) => job.id === jobs[104].id), false);
});

function fakeStore(initialJobs, initialArchives = []) {
  let jobs = structuredClone(initialJobs);
  const stops = {};
  const archives = structuredClone(initialArchives);
  return {
    snapshot() { return structuredClone(jobs); },
    async getQueue() { return structuredClone(jobs); },
    async getArchives() { return structuredClone(archives); },
    async mutateQueue(work) {
      const result = work(jobs, stops, archives);
      return structuredClone(result);
    },
    async getBranchMappingVersion() {
      return { mapping: { primary: 'session-a', backup: null }, revision: 1 };
    },
    async getLinkStatus() {
      return { registered: true, structurally_linked: true, retired: false };
    },
  };
}

const fakeManager = {
  onReceipt() { return () => {}; },
  onReceiptObservation() { return () => {}; },
  status() { return 'connected'; },
  async sendText() { return 'submitted'; },
};

const fakeDirectory = {
  async find(id) { return { id }; },
};

test('startup memangkas teks melewati retensi dan OTP melewati 5 detik, bukan yang lebih baru', async () => {
  const now = Date.now();
  const oldText = makeJob({ status: 'submitted', expires: now - TEXT_QUEUE_RETENTION_MS - 1000 });
  const recentText = makeJob({ status: 'submitted', expires: now - TEXT_QUEUE_RETENTION_MS + 60_000 });
  const oldOtp = makeJob({ kind: 'otp', status: 'expired', expires: now - OTP_QUEUE_RETENTION_MS - 1000 });
  const recentOtp = makeJob({ kind: 'otp', status: 'expired', expires: now - OTP_QUEUE_RETENTION_MS + 60_000 });
  const queued = makeJob({ status: 'queued', expires: now + 60_000 });
  const store = fakeStore([recentText, oldOtp, queued, recentOtp, oldText]);
  const queue = createMessageQueue(store, fakeManager, fakeDirectory);
  try {
    await queue.start();
    const remainingIds = new Set(store.snapshot().map((job) => job.id));
    assert.equal(remainingIds.has(oldText.id), false);
    assert.equal(remainingIds.has(oldOtp.id), false);
    assert.equal(remainingIds.has(recentText.id), true);
    assert.equal(remainingIds.has(recentOtp.id), true);
  } finally {
    await queue.close();
  }
});

test('plafon antrean penyimpanan sekarang 10000 job, bukan 1000', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-queue-capacity-'));
  const key = randomBytes(32);
  const store = await openSessionStore(directory, key);
  t.after(async () => {
    await store.close().catch(() => {});
    key.fill(0);
    await rm(directory, { recursive: true, force: true });
  });

  await store.mutateQueue((jobs) => {
    for (let index = 0; index < 10_001; index += 1) jobs.push({ id: `job-${index}` });
    assert.equal(jobs.length, 10_001);
  }).then(
    () => { throw new Error('10001 job seharusnya ditolak plafon'); },
    (error) => assert.equal(error.message, 'Queue full'),
  );

  // Penolakan di atas tidak tersimpan; 10000 job diterima pada batas plafon.
  await store.mutateQueue((jobs) => {
    for (let index = 0; index < 10_000; index += 1) jobs.push({ id: `job-${index}` });
  });
  assert.equal((await store.getQueue()).length, 10_000);
});

test('penyerahan riwayat sebelum pruning: redaksi teks/nomor, bertahan saat backend mati & restart, dan aman terhadap receipt terlambat', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-history-handoff-'));
  const key = randomBytes(32);
  t.after(async () => {
    key.fill(0);
    await rm(directory, { recursive: true, force: true });
  });

  const branchId = randomUUID();
  const sessionId = randomUUID();
  const messageId = 'msg-late-1';
  const now = Date.now();
  const oldJob = makeJob({
    branch: branchId,
    phone: '6281234567890',
    text: 'Isi pesan rahasia donatur',
    created: now - 62 * DAY_MS,
    expires: now - TEXT_QUEUE_RETENTION_MS - 10_000,
    status: 'unknown',
    attempts: [{ id: randomUUID(), session: sessionId, messageId, started: now - 62 * DAY_MS, result: 'unknown' }],
  });
  const oldOtp = makeJob({
    branch: branchId,
    kind: 'otp',
    status: 'expired',
    expires: now - OTP_QUEUE_RETENTION_MS - 1000,
  });
  const oldService = makeJob({
    branch: branchId,
    kind: 'service',
    replyPurpose: 'stop-hint',
    status: 'submitted',
    expires: now - TEXT_QUEUE_RETENTION_MS - 1000,
  });

  let store = await openSessionStore(directory, key);
  await store.mutateQueue((jobs) => {
    jobs.push(oldJob, oldOtp, oldService);
  });

  // Backend mati saat startup: teks/nomor langsung diredaksi ke archives, OTP/service terhapus.
  const failingDirectory = {
    async find(id) { return { id }; },
    async acknowledgeHistory() { throw new Error('backend offline'); },
  };
  let receiptHandler;
  const manager = {
    onReceipt(cb) { receiptHandler = cb; return () => { receiptHandler = undefined; }; },
    onReceiptObservation() { return () => {}; },
    status() { return 'connected'; },
    async sendText() { return 'submitted'; },
  };
  let queue = createMessageQueue(store, manager, failingDirectory);
  await queue.start();
  await queue.close();
  await store.close();

  // Reopen store setelah restart: arsip tetap ada tanpa teks maupun nomor HP.
  store = await openSessionStore(directory, key);
  assert.equal((await store.getQueue()).length, 0);
  const persistedArchives = await store.getArchives();
  assert.equal(persistedArchives.length, 1);
  assert.equal(persistedArchives[0].id, oldJob.id);
  assert.equal(persistedArchives[0].version, 1);
  assert.equal('text' in persistedArchives[0], false);
  assert.equal('phone' in persistedArchives[0], false);

  // Simulasikan balapan: receipt terlambat tiba saat request ACK versi 1 sedang berjalan.
  let releaseAck;
  const sentBatches = [];
  const racingDirectory = {
    async find(id) { return { id }; },
    async acknowledgeHistory(items) {
      sentBatches.push(structuredClone(items));
      if (sentBatches.length === 1) {
        await new Promise((resolve) => { releaseAck = resolve; });
      }
      return items.map((item) => ({
        id: item.id,
        branch_id: item.branch_id,
        version: item.version,
        outcome: 'saved',
        retain_until: now + 30 * DAY_MS,
      }));
    },
  };

  queue = createMessageQueue(store, manager, racingDirectory);
  t.after(async () => {
    await queue.close().catch(() => {});
    await store.close().catch(() => {});
  });

  const listedBeforeAck = await queue.list(branchId);
  assert.equal(listedBeforeAck.length, 1);
  assert.equal(listedBeforeAck[0].recipient_masked, '••••');

  const firstFlush = queue.flushHistory();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(sentBatches.length, 1);
  assert.equal(sentBatches[0][0].version, 1);

  // Receipt terlambat masuk sebelum ACK versi 1 selesai -> menaikkan versi menjadi 2.
  receiptHandler(sessionId, messageId, 'delivered');
  await new Promise((resolve) => setTimeout(resolve, 30));
  releaseAck();
  await firstFlush;

  // Karena versi sudah naik ke 2, ACK versi 1 tidak menghapus arsip!
  const afterStaleAck = await store.getArchives();
  assert.equal(afterStaleAck.length, 1);
  assert.equal(afterStaleAck[0].version, 2);
  assert.equal(afterStaleAck[0].status, 'submitted');
  assert.equal(afterStaleAck[0].attempts[0].receipt, 'delivered');

  // Handoff berikutnya mengirim versi 2. Arsip minimal tetap ada sampai
  // batas retensi backend agar receipt berikutnya masih bisa dicocokkan.
  await queue.flushHistory();
  assert.equal(sentBatches.length, 2);
  assert.equal(sentBatches[1][0].version, 2);
  assert.equal(sentBatches[1][0].receipt, 'delivered');
  assert.equal((await store.getArchives())[0].acknowledgedVersion, 2);
  receiptHandler(sessionId, messageId, 'read');
  await store.getArchives(); // Tunggu mutasi receipt yang terserialisasi.
  await queue.flushHistory();
  assert.equal(sentBatches[2][0].version, 3);
  assert.equal(sentBatches[2][0].receipt, 'read');
  assert.equal((await store.getArchives())[0].acknowledgedVersion, 3);
  await queue.lateDirect(oldJob.id, oldJob.attempts[0].id, 'submitted');
  await queue.lateDirect(oldJob.id, oldJob.attempts[0].id, 'unknown');
  const afterWeakerLate = (await store.getArchives())[0];
  assert.equal(afterWeakerLate.attempts[0].late, 'submitted');
  assert.equal(afterWeakerLate.version, 4);
  await queue.flushHistory();
  assert.equal(sentBatches[3][0].version, 4);
  await store.mutateQueue((_jobs, _stops, archives) => { archives[0].retainUntil = Date.now() - 1; });
  await queue.flushHistory();
  assert.equal((await store.getArchives()).length, 0);
});

test('retensi arsip fallback memakai tiga bulan kalender, bukan 90 hari', () => {
  assert.equal(new Date(archiveRetentionDeadline(Date.parse('2026-03-01T12:00:00Z'))).toISOString(), '2026-06-01T12:00:00.000Z');
  assert.equal(new Date(archiveRetentionDeadline(Date.parse('2026-01-31T12:00:00Z'))).toISOString(), '2026-04-30T12:00:00.000Z');
});

test('riwayat yang belum ditemukan backend ditahan dan tidak menghalangi arsip lain', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-archive-not-found-'));
  const key = randomBytes(32);
  const store = await openSessionStore(directory, key);
  t.after(async () => {
    await store.close().catch(() => {});
    key.fill(0);
    await rm(directory, { recursive: true, force: true });
  });
  const now = Date.now();
  const branch = randomUUID();
  const missingId = randomUUID();
  const template = { branch, kind: 'text', status: 'expired', created: now - 62 * DAY_MS,
    expires: now - 61 * DAY_MS, attempts: [], archivedAt: now - 1000, version: 1 };
  await store.mutateQueue((_jobs, _stops, archives) => {
    archives.push({ ...template, id: missingId });
    for (let i = 0; i < 50; i += 1) archives.push({ ...template, id: randomUUID(), archivedAt: now + i });
  });
  const calls = [];
  const backend = {
    async find(id) { return { id }; },
    async acknowledgeHistory(items) {
      calls.push(items.length);
      return items.map((item) => item.id === missingId
        ? { id: item.id, branch_id: item.branch_id, version: item.version, outcome: 'not_found', retain_until: null }
        : { id: item.id, branch_id: item.branch_id, version: item.version, outcome: 'saved', retain_until: now + DAY_MS });
    },
  };
  const queue = createMessageQueue(store, fakeManager, backend);
  try {
    await queue.flushHistory();
    const archives = await store.getArchives();
    assert.equal(archives.length, 51);
    assert.equal(archives.find((item) => item.id === missingId).acknowledgedVersion, undefined);
    assert.equal(archives.filter((item) => item.acknowledgedVersion === 1).length, 50);
    assert.ok(calls.length >= 2, 'arsip berikutnya tetap diproses');

    await store.mutateQueue((_jobs, _stops, entries) => {
      entries.find((item) => item.id === missingId).created = now - 100 * DAY_MS;
    });
    await queue.flushHistory();
    assert.equal((await store.getArchives()).some((item) => item.id === missingId), false);
  } finally {
    await queue.close();
  }
});

test('handoff membagi arsip besar agar batas ukuran endpoint tidak terlampaui', async () => {
  const now = Date.now();
  const attempts = Array.from({ length: 9000 }, (_, index) => ({
    id: randomUUID(), session: randomUUID(), started: now - 62 * DAY_MS + index,
    result: 'unknown', finished: now - 61 * DAY_MS, late: 'submitted', lateAt: now - 60 * DAY_MS,
    receipt: 'delivered', receiptAt: now - 59 * DAY_MS,
  }));
  const archives = Array.from({ length: 4 }, () => ({
    id: randomUUID(), branch: randomUUID(), kind: 'text', status: 'expired',
    created: now - 62 * DAY_MS, expires: now - 61 * DAY_MS, attempts, archivedAt: now, version: 1,
  }));
  const store = fakeStore([], archives);
  const batches = [];
  const directory = {
    async find(id) { return { id }; },
    async acknowledgeHistory(items) {
      batches.push(Buffer.byteLength(JSON.stringify({ items })));
      return items.map((item) => ({
        id: item.id, branch_id: item.branch_id, version: item.version, outcome: 'saved', retain_until: now + DAY_MS,
      }));
    },
  };
  const queue = createMessageQueue(store, fakeManager, directory);
  try {
    for (let i = 0; i < 4; i += 1) await queue.flushHistory();
    assert.ok(batches.length > 1);
    assert.ok(batches.every((bytes) => bytes <= 3 * 1024 * 1024));
    assert.equal((await store.getArchives()).filter((entry) => entry.acknowledgedVersion === 1).length, 4);
  } finally {
    await queue.close();
  }
});

test('satu arsip raksasa yang melewati batas handoff tidak menghalangi arsip lain', async () => {
  const now = Date.now();
  const hugeAttempts = Array.from({ length: 20000 }, (_, index) => ({
    id: randomUUID(), session: randomUUID(), started: now - 62 * DAY_MS + index,
    result: 'unknown', finished: now - 61 * DAY_MS, late: 'submitted', lateAt: now - 60 * DAY_MS,
    receipt: 'delivered', receiptAt: now - 59 * DAY_MS,
  }));
  const huge = {
    id: randomUUID(), branch: randomUUID(), kind: 'text', status: 'expired',
    created: now - 62 * DAY_MS, expires: now - 61 * DAY_MS, attempts: hugeAttempts, archivedAt: now - 1000, version: 1,
  };
  const normal = {
    id: randomUUID(), branch: randomUUID(), kind: 'text', status: 'submitted',
    created: now - 62 * DAY_MS, expires: now - 61 * DAY_MS, attempts: [], archivedAt: now, version: 1,
  };
  const store = fakeStore([], [huge, normal]);
  const sent = [];
  const directory = {
    async find(id) { return { id }; },
    async acknowledgeHistory(items) {
      sent.push(...items.map((item) => item.id));
      return items.map((item) => ({
        id: item.id, branch_id: item.branch_id, version: item.version, outcome: 'saved', retain_until: now + DAY_MS,
      }));
    },
  };
  const queue = createMessageQueue(store, fakeManager, directory);
  try {
    await queue.flushHistory();
    assert.deepEqual(sent, [normal.id]);
    const archives = await store.getArchives();
    assert.equal(archives.find((entry) => entry.id === normal.id).acknowledgedVersion, 1);
    assert.equal(archives.find((entry) => entry.id === huge.id).acknowledgedVersion, undefined);
  } finally {
    await queue.close();
  }
});

test('arsip penuh tetap menghapus OTP dan meredaksi isi pesan yang tertahan', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-archive-full-'));
  const key = randomBytes(32);
  const store = await openSessionStore(directory, key);
  t.after(async () => {
    await store.close().catch(() => {});
    key.fill(0);
    await rm(directory, { recursive: true, force: true });
  });

  const now = Date.now();
  const branchId = randomUUID();
  const recentArchive = {
    id: randomUUID(),
    branch: branchId,
    kind: 'text',
    status: 'submitted',
    created: now - 70 * DAY_MS,
    expires: now - 69 * DAY_MS,
    attempts: [],
    archivedAt: now - 1000,
    version: 1,
  };
  await store.mutateQueue((jobs, _stops, archives) => {
    for (let i = 0; i < QUEUE_MAX_ARCHIVES; i += 1) {
      archives.push({ ...recentArchive, id: randomUUID() });
    }
    jobs.push(
      makeJob({ branch: branchId, kind: 'otp', status: 'expired', expires: now - OTP_QUEUE_RETENTION_MS - 1000 }),
      makeJob({ branch: branchId, kind: 'text', status: 'submitted', created: now - 65 * DAY_MS, expires: now - TEXT_QUEUE_RETENTION_MS - 1000 }),
    );
  });

  const queue = createMessageQueue(store, fakeManager, fakeDirectory);
  await queue.start();
  await queue.close();

  // OTP terhapus dan job teks tertahan tanpa teks/nomor ketika arsip penuh.
  const remainingJobs = await store.getQueue();
  assert.equal(remainingJobs.length, 1);
  assert.equal(remainingJobs[0].kind, 'text');
  assert.equal(remainingJobs[0].redacted, true);
  assert.equal(remainingJobs[0].text, '');
  assert.equal(remainingJobs[0].phone, '');
  assert.equal((await store.getArchives()).length, QUEUE_MAX_ARCHIVES);

  // Arsip yang melewati tiga bulan kalender boleh digusur untuk metadata baru.
  await store.mutateQueue((_jobs, _stops, archives) => {
    archives[0].created = now - 100 * DAY_MS;
  });
  const queue2 = createMessageQueue(store, fakeManager, fakeDirectory);
  await queue2.start();
  await queue2.close();
  assert.equal((await store.getQueue()).length, 0);
  assert.equal((await store.getArchives()).length, QUEUE_MAX_ARCHIVES);
});

test('OTP tidak tertahan oleh lebih dari satu batch teks kedaluwarsa ketika arsip penuh', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-archive-otp-'));
  const key = randomBytes(32);
  const store = await openSessionStore(directory, key);
  t.after(async () => {
    await store.close().catch(() => {});
    key.fill(0);
    await rm(directory, { recursive: true, force: true });
  });
  const now = Date.now();
  const branchId = randomUUID();
  const archive = { branch: branchId, kind: 'text', status: 'submitted', created: now - 70 * DAY_MS,
    expires: now - 69 * DAY_MS, attempts: [], archivedAt: now - 1000, version: 1 };
  const otps = Array.from({ length: 110 }, () =>
    makeJob({ kind: 'otp', status: 'expired', expires: now - OTP_QUEUE_RETENTION_MS - 1000 }));
  assert.equal(selectPruneBatch(otps, now).length, 110, 'semua OTP layak hapus dalam satu batch');
  await store.mutateQueue((jobs, _stops, archives) => {
    for (let i = 0; i < QUEUE_MAX_ARCHIVES; i += 1) archives.push({ ...archive, id: randomUUID() });
    for (let i = 0; i < 110; i += 1) jobs.push(makeJob({ created: now - 80 * DAY_MS, expires: now - 79 * DAY_MS }));
    jobs.push(...otps);
  });
  const queue = createMessageQueue(store, fakeManager, fakeDirectory);
  try {
    await queue.start();
    assert.equal((await store.getQueue()).some((job) => job.kind === 'otp'), false);
  } finally {
    await queue.close();
  }
});
