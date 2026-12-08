import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  createMessageQueue,
  isPrunableQueueJob,
  selectPrunableQueueJobs,
  OTP_QUEUE_RETENTION_MS,
  TEXT_QUEUE_RETENTION_MS,
} from '../dist/message-queue.js';
import { openSessionStore } from '../dist/session-store.js';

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

function fakeStore(initialJobs) {
  let jobs = structuredClone(initialJobs);
  return {
    snapshot() { return structuredClone(jobs); },
    async getQueue() { return structuredClone(jobs); },
    async mutateQueue(work) {
      const result = work(jobs);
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
