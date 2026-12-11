import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'fake-indexeddb/auto';
import { canRestoreOffline, OFFLINE_SESSION_AGE, toBatchItem } from '../src/domain.ts';
import { storage } from '../src/storage.ts';

function entry(account, assignment) {
  return {
    account, assignment_id: assignment, can_id: 'kaleng-' + assignment, offline_id: account + '-' + assignment,
    nominal: 5000, collected_at: new Date(0).toISOString(), physical_condition: 'BAIK',
    owner_name: 'Nama Uji', period: '2026-12', state: 'queued',
  };
}

test('satu penjemputan per tugas dipertahankan secara atomik dan terpisah per akun', async () => {
  const a = entry('petugas-a', 'tugas-1');
  const b = entry('petugas-b', 'tugas-1');
  const results = await Promise.allSettled([storage.enqueue(a), storage.enqueue(a), storage.enqueue(b)]);
  assert.deepEqual(results.map(item => item.status), ['fulfilled', 'rejected', 'fulfilled']);
  assert.deepEqual(await storage.entries(a.account), [a]);
  assert.deepEqual(await storage.entries(b.account), [b]);
});

test('ACK parsial mengubah hanya item terkirim dari akun yang sesuai', async () => {
  const account = 'petugas-c';
  const complete = entry(account, 'tugas-1');
  const replayed = entry(account, 'tugas-2');
  const denied = entry(account, 'tugas-3');
  const missing = entry(account, 'tugas-4');
  const retry = entry(account, 'tugas-5');
  const unsent = entry(account, 'tugas-6');
  const pending = [complete, replayed, denied, missing, retry, unsent];
  await Promise.all(pending.map(item => storage.enqueue(item)));

  await storage.acknowledge(account, pending.slice(0, 5), [
    { offline_id: complete.offline_id, status: 'COMPLETED' },
    { offline_id: replayed.offline_id, status: 'ALREADY_SYNCED' },
    { offline_id: denied.offline_id, status: 'FAILED', can_retry: false, error: 'Tugas berubah' },
    { offline_id: retry.offline_id, status: 'FAILED', can_retry: true },
    { offline_id: unsent.offline_id, status: 'COMPLETED' },
  ]);
  const result = await storage.entries(account);
  assert.deepEqual(result.map(item => item.state), ['synced', 'synced', 'review', 'queued', 'queued', 'queued']);
  assert.equal(result[2].error, 'Tugas berubah');
  assert.deepEqual(result.map(item => item.offline_id), pending.map(item => item.offline_id));
});

test('batch hanya berisi field yang diterima backend dan mempertahankan Rp0', () => {
  const item = { ...entry('petugas-d', 'tugas'), nominal: 0 };
  assert.deepEqual(toBatchItem(item), {
    assignment_id: item.assignment_id, can_id: item.can_id, collected_at: item.collected_at,
    offline_id: item.offline_id, nominal: 0, physical_condition: 'BAIK',
  });
});

test('sesi offline perlu bukti verifikasi yang masih berlaku', () => {
  assert.equal(canRestoreOffline(1, OFFLINE_SESSION_AGE), true);
  assert.equal(canRestoreOffline(1, OFFLINE_SESSION_AGE + 1), false);
  assert.equal(canRestoreOffline(100, 99), false);
});
