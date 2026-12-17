import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'fake-indexeddb/auto';
import { canRestoreOffline, MAX_COLLECTION_NOMINAL, OFFLINE_SESSION_AGE, toBatchItem, validCollectionNominal } from '../src/domain.ts';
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
  const incomplete = entry(account, 'tugas-7');
  const pending = [complete, replayed, denied, missing, retry, unsent, incomplete];
  await Promise.all(pending.map(item => storage.enqueue(item)));

  await storage.acknowledge(account, pending.filter(item => item !== unsent), [
    { offline_id: complete.offline_id, status: 'COMPLETED', server_id: 'server-1' },
    { offline_id: replayed.offline_id, status: 'ALREADY_SYNCED', server_id: 'server-2' },
    { offline_id: denied.offline_id, status: 'FAILED', can_retry: false, error: 'Tugas berubah' },
    { offline_id: retry.offline_id, status: 'FAILED', can_retry: true, error: 'Server sibuk' },
    { offline_id: unsent.offline_id, status: 'COMPLETED', server_id: 'server-6' },
    { offline_id: incomplete.offline_id, status: 'COMPLETED' },
  ]);
  const result = await storage.entries(account);
  assert.deepEqual(result.map(item => item.state), ['synced', 'synced', 'review', 'queued', 'queued', 'queued', 'queued']);
  assert.equal(result[1].server_id, 'server-2');
  assert.equal(result[2].error, 'Tugas berubah');
  assert.equal(result[4].error, 'Server sibuk');
  assert.deepEqual(result.map(item => item.offline_id), pending.map(item => item.offline_id));
});

test('replay dari prototipe mempertahankan payload lama termasuk Rp0', () => {
  const item = { ...entry('petugas-d', 'tugas'), nominal: 0 };
  assert.deepEqual(toBatchItem(item), {
    assignment_id: item.assignment_id, can_id: item.can_id, collected_at: item.collected_at,
    offline_id: item.offline_id, nominal: 0, physical_condition: 'BAIK',
  });
});

test('catatan baru memakai hasil eksplisit; hanya Berisi membawa nominal', () => {
  const item = { ...entry('petugas-d', 'tugas-baru'), payload_version: 2 };
  const empty = toBatchItem({ ...item, nominal: 0 });
  assert.equal(empty.result_outcome, 'KOSONG');
  assert.equal(Object.hasOwn(empty, 'nominal'), false);
  const filled = toBatchItem({ ...item, nominal: 10000 });
  assert.equal(filled.result_outcome, 'BERISI');
  assert.equal(filled.nominal, 10000);
});

test('batas nominal berlaku sebelum masuk antrean, dan Rp0 hanya berlaku untuk penjemputan biasa', async () => {
  assert.equal(validCollectionNominal(0), true);
  assert.equal(validCollectionNominal(0, true), false);
  assert.equal(validCollectionNominal(MAX_COLLECTION_NOMINAL), true);
  for (const amount of [-1, 0.5, Infinity, MAX_COLLECTION_NOMINAL + 1]) {
    assert.equal(validCollectionNominal(amount), false);
  }
  const account = 'nominal-uji';
  await assert.rejects(storage.enqueue({ ...entry(account, 'tugas'), nominal: MAX_COLLECTION_NOMINAL + 1 }), /di luar batas/);
  await assert.rejects(storage.enqueue({ ...entry(account, 'kunjungan'), nominal: 0, visit_outcome: 'ISI' }), /di luar batas/);
  assert.deepEqual(await storage.entries(account), []);
  await storage.enqueue({ ...entry(account, 'tugas'), nominal: MAX_COLLECTION_NOMINAL });
  assert.equal((await storage.entries(account))[0].nominal, MAX_COLLECTION_NOMINAL);
});

test('nominal lokal bisa diubah sebelum percobaan pertama, bukan saat ACK belum diketahui', async () => {
  const item = { ...entry('nominal-local', 'tugas-edit'), collected_at: new Date().toISOString(), attempted: false };
  await storage.enqueue(item);
  assert.equal(await storage.updatePendingNominal(item.account, item.assignment_id, 9000), true);
  const [sent] = await storage.prepareBatch(item.account, [item.assignment_id]);
  assert.equal(sent.nominal, 9000);
  assert.equal(await storage.updatePendingNominal(item.account, item.assignment_id, 10000), false);
  assert.deepEqual(await storage.entries(item.account), [{ ...item, nominal: 9000, attempted: true }]);
});

test('sesi offline perlu bukti verifikasi yang masih berlaku', () => {
  assert.equal(canRestoreOffline(1, OFFLINE_SESSION_AGE), true);
  assert.equal(canRestoreOffline(1, OFFLINE_SESSION_AGE + 1), false);
  assert.equal(canRestoreOffline(100, 99), false);
});
