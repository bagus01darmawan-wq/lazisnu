import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'fake-indexeddb/auto';
import { api } from '../src/api.ts';
import { storage } from '../src/storage.ts';

const time = '2026-12-11T00:00:00.000Z';
const later = '2026-12-11T00:00:01.000Z';

function skip(account, assignment = 'tugas-1') {
  return { account, assignment_id: assignment, operation_id: 'op-' + assignment, owner_name: 'Petugas Uji',
    qr_code: 'LAZ-UJI-001', period: '2026-12', assignment_updated_at: time, created_at: time,
    reason_code: 'OWNER_ABSENT', notes: 'Petugas tidak bertemu pemilik.', state: 'queued' };
}

function collection(account, assignment = 'tugas-1') {
  return { account, assignment_id: assignment, offline_id: 'donasi-' + assignment, can_id: 'kaleng-uji',
    collected_at: time, nominal: 1000, owner_name: 'Nama Uji', period: '2026-12',
    physical_condition: 'BAIK', state: 'queued' };
}

const legacyCollection = { ...collection('akun-versi-4'), attempted: true, nominal: 0 };
const legacyVisit = {
  account: legacyCollection.account, assignment_id: 'kunjungan-v4', can_id: 'kaleng-kunjungan',
  offline_id: 'op-kunjungan-v4', owner_name: 'Nama Uji', period: '2026-12',
  outcome: 'KOSONG', visited_at: time, state: 'queued',
};
const legacyCorrection = {
  account: legacyCollection.account, operation_id: 'op-koreksi-v4',
  source: { id: 'koleksi-v4', assignment_id: 'asal-koreksi', owner_name: 'Nama Uji', period: '2026-12',
    nominal: 1500, collected_at: time, submit_sequence: 1 },
  nominal: 2000, alasan_resubmit: 'Koreksi catatan lama', corrected_at: later, state: 'queued',
};
const legacyReview = { ...collection(legacyCollection.account, 'tugas-review-v4'), state: 'review', error: 'Tugas berubah' };

// Recreate the previous IndexedDB schema before any app connection is opened.
await new Promise((resolve, reject) => {
  const open = indexedDB.open('lazisnu-pwa', 4);
  open.onupgradeneeded = () => {
    const db = open.result;
    db.createObjectStore('workspaces', { keyPath: 'account' });
    db.createObjectStore('dashboards', { keyPath: 'account' });
    db.createObjectStore('taskOrders', { keyPath: ['account', 'period'] });
    for (const name of ['collections', 'history', 'visits', 'corrections']) {
      const store = db.createObjectStore(name, { keyPath: ['account', name === 'corrections' ? 'source.id' : 'assignment_id'] });
      store.createIndex('account', 'account');
    }
    open.transaction.objectStore('collections').add(legacyCollection);
    open.transaction.objectStore('collections').add(legacyReview);
    open.transaction.objectStore('visits').add(legacyVisit);
    open.transaction.objectStore('corrections').add(legacyCorrection);
    open.transaction.objectStore('collections').add(collection('akun-lain-v4'));
  };
  open.onsuccess = () => { open.result.close(); resolve(); };
  open.onerror = () => reject(open.error);
});

const json = (value, status = 200) => Response.json(value, { status });

function stubFetch(t, handler) {
  globalThis.window = globalThis;
  t.after(() => { delete globalThis.window; });
  return t.mock.method(globalThis, 'fetch', handler);
}

test('upgrade penyimpanan mempertahankan antrean v4 dan mengunci aksi bertentangan per akun', async () => {
  assert.deepEqual(await storage.entries(legacyCollection.account), [legacyCollection, legacyReview]);
  assert.deepEqual(await storage.visits(legacyCollection.account), [legacyVisit]);
  assert.deepEqual(await storage.corrections(legacyCollection.account), [legacyCorrection]);
  assert.deepEqual(await storage.entries('akun-lain-v4'), [collection('akun-lain-v4')]);
  const first = skip('akun-a');
  const second = skip('akun-b');
  const results = await Promise.allSettled([
    storage.enqueue(first), storage.enqueue(collection('akun-a'), time), storage.enqueue(second),
  ]);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected', 'fulfilled']);
  assert.deepEqual(await storage.skips(first.account), [first]);
  assert.deepEqual(await storage.skips(second.account), [second]);
  await storage.finishSkip(first, 'synced');
  await assert.rejects(storage.enqueue(collection('akun-a'), time), { name: 'ConstraintError' });
  await storage.enqueue({ ...first, operation_id: 'op-baru', assignment_updated_at: later });
  assert.equal((await storage.skips(first.account)).length, 2);
});

test('penjemputan v4 dapat dikirim ulang dengan payload yang sama setelah respons hilang', async (t) => {
  const { account, offline_id } = legacyCollection;
  const target = { kind: 'collection', id: offline_id };
  const committed = new Map();
  const request = stubFetch(t, async (path, options) => {
    assert.equal(path, '/api/collections/batch');
    const { collections } = JSON.parse(options.body);
    assert.equal(collections.length, 1);
    const [item] = collections;
    assert.equal(item.offline_id, offline_id);
    assert.equal(item.nominal, 0);
    if (!committed.has(offline_id)) {
      committed.set(offline_id, item);
      throw new Error('Respons hilang setelah commit pada fixture server');
    }
    assert.deepEqual(item, committed.get(offline_id));
    return json({ success: true, data: { results: [{ offline_id, status: 'ALREADY_SYNCED', server_id: 'koleksi-tercatat' }] } });
  });
  await assert.rejects(api.sync(account, target), /Koneksi/);
  assert.deepEqual(await storage.entries(account), [legacyCollection, legacyReview]);
  await api.sync(account, target);
  assert.deepEqual(await storage.entries(account), [{ ...legacyCollection, state: 'synced', server_id: 'koleksi-tercatat', error: undefined }, legacyReview]);
  assert.deepEqual(await storage.visits(account), [legacyVisit]);
  assert.deepEqual(await storage.corrections(account), [legacyCorrection]);
  assert.equal(committed.size, 1);
  assert.equal(request.mock.callCount(), 2);
});

test('Tidak Dijemput dari prototipe tanpa versi kontrak tetap lokal', async (t) => {
  const item = skip('akun-aksi-ditunda');
  await storage.enqueue(item);
  const request = stubFetch(t, () => assert.fail('Aksi Tidak Dijemput belum diaktifkan'));
  await api.sync(item.account);
  assert.deepEqual(await storage.skips(item.account), [item]);
  assert.equal(request.mock.callCount(), 0);
});

test('skip offline: ACK hilang direkonsiliasi dari operasi server tanpa replay', async (t) => {
  const item = { ...skip('akun-skip-baru'), protocol_version: 1, operation_id: crypto.randomUUID() };
  await storage.enqueue(item);
  const sent = [];
  stubFetch(t, async (path, options) => {
    if (path.endsWith('/field-state')) return json({ success: true, data: { id: item.assignment_id,
      status: sent.length ? 'UNCOLLECTED' : 'ACTIVE', updated_at: sent.length ? later : time,
      skip_operation_id: sent.length ? item.operation_id : null } });
    assert.equal(path, '/api/assignments/' + item.assignment_id + '/skip');
    sent.push(JSON.parse(options.body));
    throw new Error('Respons hilang setelah commit');
  });
  await assert.rejects(api.sync(item.account), /Koneksi/);
  assert.deepEqual(await storage.skips(item.account), [item]);
  await api.sync(item.account);
  assert.deepEqual(await storage.skips(item.account), [{ ...item, state: 'synced', error: undefined }]);
  assert.deepEqual(sent, [{ operation_id: item.operation_id,
    assignment_updated_at: item.assignment_updated_at, reason_code: item.reason_code, notes: item.notes }]);
});

test('skip offline yang revisinya ditolak tetap disimpan dan tidak dikirim ulang', async (t) => {
  const item = { ...skip('akun-skip-review'), protocol_version: 1, operation_id: crypto.randomUUID() };
  await storage.enqueue(item);
  const request = stubFetch(t, async (path, opts) => {
    assert.equal(opts.method, 'GET');
    assert.match(path, /field-state$/);
    return json({ success: true, data: { id: item.assignment_id, status: 'ACTIVE', updated_at: later,
      skip_operation_id: item.operation_id } });
  });
  await api.sync(item.account);
  assert.deepEqual(await storage.skips(item.account), [{ ...item, state: 'review', error: 'Status atau revisi tugas berubah. Catatan lama tidak dikirim ulang.' }]);
  await api.sync(item.account, { kind: 'skip', id: item.operation_id });
  assert.equal(request.mock.callCount(), 1);
});

test('kunjungan dan koreksi memakai ID tetap, hanya ACK cocok mengeluarkan catatan dari antrean', async (t) => {
  const account = 'akun-kunjungan-koreksi';
  const visit = { ...legacyVisit, account, protocol_version: 1 };
  const correction = { ...legacyCorrection, account, protocol_version: 1 };
  await storage.enqueue(visit);
  await storage.enqueueCorrection(correction);
  const request = stubFetch(t, async (path, options) => {
    const body = JSON.parse(options.body);
    if (path === '/api/cans/' + visit.can_id + '/visits') {
      assert.equal(body.assignment_id, visit.assignment_id);
      assert.equal(body.offline_id, visit.offline_id);
      return json({ success: true, data: { id: 'visit-confirmed', offline_id: visit.offline_id } });
    }
    assert.equal(path, '/api/collections/' + correction.source.id + '/resubmit');
    assert.equal(body.operation_id, correction.operation_id);
    assert.equal(body.corrected_at, correction.corrected_at);
    return json({ success: true, data: { id: 'correction-confirmed', submit_sequence: 2 } });
  });
  await api.sync(account, { kind: 'visit', id: visit.offline_id });
  assert.equal((await storage.visits(account))[0].state, 'synced');
  assert.equal((await storage.corrections(account))[0].state, 'queued');
  await api.sync(account);
  assert.equal((await storage.corrections(account))[0].server_id, 'correction-confirmed');
  await api.sync(account);
  assert.equal(request.mock.callCount(), 2);
});
