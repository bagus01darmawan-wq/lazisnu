import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'fake-indexeddb/auto';
import { api, withFieldLock } from '../src/api.ts';
import { mergeFieldHistory, pendingCloseCount } from '../src/domain.ts';
import { storage } from '../src/storage.ts';

const period = '2026-12';
const prior = '2026-11';
const time = '2026-12-11T00:00:00.000Z';
const later = '2026-12-11T00:00:01.000Z';
const task = { id: 'tugas-lintas-perangkat', owner_name: 'Pemilik', period, updated_at: time, reopenable: true };
const ok = data => Response.json({ success: true, data });

function network(t, handler) {
  globalThis.window = globalThis;
  t.after(() => { delete globalThis.window; });
  return t.mock.method(globalThis, 'fetch', handler);
}

function localSkip(account, assignment_id = task.id) {
  return { account, assignment_id, period: prior, owner_name: 'Pemilik', operation_id: 'skip-' + assignment_id,
    assignment_updated_at: time, state: 'queued', reason_code: 'OWNER_ABSENT', created_at: time };
}

test('reopen lintas perangkat memverifikasi ACK yang hilang tanpa replay atau menghapus skip lokal', async t => {
  const account = 'reopen-device';
  const confirmed = { ...localSkip(account), state: 'synced' };
  await storage.enqueue(confirmed);
  const fetch = network(t, async (path, options) => {
    if (options.method === 'POST') {
      assert.match(path, /\/reopen$/);
      assert.deepEqual(JSON.parse(options.body), { assignment_updated_at: time });
      throw new Error('ACK hilang setelah commit');
    }
    assert.match(path, /\/field-state$/);
    return ok({ id: task.id, status: 'ACTIVE', updated_at: later });
  });
  assert.equal(await api.reopenAssignment(account, task), 'reconciled');
  assert.deepEqual(await storage.skips(account), [confirmed]);
  assert.equal(fetch.mock.callCount(), 2);
});

test('reopen resmi berhasil tanpa skip setempat; konflik tidak dijadikan keberhasilan', async t => {
  let request = 0;
  network(t, async (path, options) => {
    assert.equal(options.method, 'POST');
    assert.match(path, /\/reopen$/);
    if (++request === 1) return ok({ id: task.id, status: 'ACTIVE' });
    return Response.json({ success: false, error: { code: 'ASSIGNMENT_CHANGED', message: 'Tugas berubah.' } }, { status: 409 });
  });
  assert.equal(await api.reopenAssignment('device-2', task), 'acknowledged');
  await assert.rejects(api.reopenAssignment('device-2', task), /Tugas berubah/);
  assert.equal(request, 2);
});

test('reopen dan close tertahan oleh antrean/prototipe yang belum dikonfirmasi', async t => {
  const account = 'device-blocked';
  const old = localSkip(account);
  await storage.enqueue(old);
  const fetch = network(t, () => assert.fail('Antrean harus diperiksa sebelum kirim POST'));
  await assert.rejects(api.reopenAssignment(account, task), /Tinjau catatan lokal/);
  await assert.rejects(api.completePeriod(account, period), /1 catatan/);
  assert.deepEqual(await storage.skips(account), [old]);
  assert.equal(fetch.mock.callCount(), 0);
  const entry = p => ({ period: p, state: 'review' });
  assert.equal(pendingCloseCount(period, [entry(period), entry('2027-01')], [entry(prior)], [entry('')],
    [{ source: { period: prior }, state: 'queued' }, { source: { period: prior }, state: 'synced' }]), 4);
});

test('close ACK hilang: periksa seluruh halaman ACTIVE, jangan ulangi POST', async t => {
  let posts = 0;
  let reads = 0;
  network(t, async (path, options) => {
    if (options.method === 'POST') {
      assert.equal(path, '/api/periods/complete?year=2026&month=12');
      posts++;
      throw new Error('ACK hilang');
    }
    const url = new URL(path, 'https://pwa.test');
    assert.equal(url.searchParams.get('all'), 'true');
    assert.equal(url.searchParams.get('status'), 'ACTIVE');
    const page = Number(url.searchParams.get('page'));
    reads++;
    return ok({ items: [{ status: 'ACTIVE', period: posts === 1 && page === 2 ? prior : '2027-01' }], pagination: { total_pages: 2 } });
  });
  await assert.rejects(api.completePeriod('close-unknown', period), /belum dapat dipastikan/);
  assert.equal(posts, 1);
  assert.equal(reads, 2);
  assert.equal(await api.completePeriod('close-reconciled', period), 'reconciled');
  assert.equal(posts, 2);
  assert.equal(reads, 4);
});

test('riwayat resmi tidak menduplikasi ID server/offline atau menimpa catatan lokal lain', () => {
  const local = [{ id: 'confirmed' }, { id: 'review' }, { id: 'queued' }];
  const official = [{ id: 'receipt', identity: 'confirmed' }, { id: 'receipt', identity: 'confirmed' },
    { id: 'device-2', identity: null }];
  const rows = mergeFieldHistory(official, local, x => x.identity, x => x.id);
  assert.deepEqual(rows.map(row => [row.item.id, row.official]), [
    ['receipt', true], ['device-2', true], ['review', false], ['queued', false],
  ]);
  assert.deepEqual(local.map(row => row.id), ['confirmed', 'review', 'queued']);
});

test('riwayat penutupan baru tidak menyatukan skip lokal lama yang pernah di-reopen', async t => {
  const account = 'new-period-close';
  const local = { ...localSkip(account), state: 'synced' };
  await storage.enqueue(local);
  network(t, async path => {
    if (path.startsWith('/api/visits?')) return ok({ items: [], pagination: { total: 0 } });
    assert.match(path, /status=UNCOLLECTED/);
    return ok({ items: [{ ...task, status: 'UNCOLLECTED', updated_at: later,
      kind: 'PICKUP', condition: 'AKTIF', skip_reason_code: null, skip_operation_id: null }], pagination: { total_pages: 1 } });
  });
  const history = await api.fieldHistory(account, 1);
  assert.deepEqual(history.skips[0], { ...task, updated_at: later, skip_reason_code: null, skip_operation_id: null });
  const merged = mergeFieldHistory(history.skips, await storage.skips(account), item => item.skip_operation_id, item => item.operation_id);
  assert.equal(merged.length, 2);
  assert.deepEqual(merged[1], { item: local, official: false });
});

test('kunjungan tersinkron yang di-reopen dapat dicatat lagi tanpa menghapus riwayat v5', async t => {
  const account = 'visit-reopened';
  const visit = { account, assignment_id: task.id, can_id: 'can-visit', period, owner_name: task.owner_name,
    visited_at: time, offline_id: 'visit-original', state: 'queued', outcome: 'TIDAK_DIKUNJUNGI',
    protocol_version: 1, assignment_updated_at: time };
  const newVisit = { ...visit, offline_id: 'visit-second', visited_at: later, assignment_updated_at: later, outcome: 'KOSONG' };
  let status = 'ACTIVE';
  let revision = time;
  const serverVisits = [];
  const sentVisits = [];
  const currentTask = () => ({ ...task, can_id: visit.can_id, qr_code: 'LAZ-UJI-001',
    updated_at: revision, is_active: true, kind: 'VISIT', status, condition: 'NON_AKTIF' });
  network(t, async (path, options) => {
    if (path === '/api/period-context') return ok({ display_period: { year: 2026, month: 12 } });
    if (path.startsWith('/api/tasks?')) {
      const listed = path.includes('status=' + status);
      return ok({ items: listed ? [currentTask()] : [], pagination: { total_pages: Number(listed) } });
    }
    if (path.startsWith('/api/visits?')) return ok({ items: serverVisits, pagination: { total: serverVisits.length } });
    if (path.endsWith('/reopen')) {
      assert.equal(status, 'UNCOLLECTED');
      assert.equal(JSON.parse(options.body).assignment_updated_at, revision);
      status = 'ACTIVE';
      revision = later;
      return ok({ id: task.id, status });
    }
    assert.equal(path, '/api/cans/can-visit/visits');
    const payload = JSON.parse(options.body);
    sentVisits.push(payload);
    const committed = serverVisits.find(item => item.offline_id === payload.offline_id);
    if (committed) return ok(committed);
    assert.equal(status, 'ACTIVE');
    assert.equal(payload.assignment_id, task.id);
    assert.equal(payload.assignment_updated_at, revision);
    const saved = { id: 'server-' + payload.offline_id, owner_name: task.owner_name, period, ...payload };
    serverVisits.push(saved);
    status = payload.outcome === 'TIDAK_DIKUNJUNGI' ? 'UNCOLLECTED' : 'COMPLETED';
    revision = later;
    if (payload.offline_id === visit.offline_id) throw new Error('ACK hilang setelah server commit');
    return ok(saved);
  });
  await storage.enqueue(visit);
  await assert.rejects(api.sync(account), /Koneksi/);
  assert.deepEqual(await storage.visits(account), [visit]);
  await api.sync(account);
  assert.deepEqual(sentVisits[0], sentVisits[1]);
  assert.deepEqual((await api.workspace(account)).tasks, []);
  const previous = (await storage.visits(account))[0];
  assert.equal(previous.state, 'synced');
  assert.equal(previous.archived, undefined);
  const official = (await api.fieldHistory(account, 1)).skips[0];
  assert.equal(await api.reopenAssignment(account, official), 'acknowledged');
  const reopened = (await api.workspace(account)).tasks[0];
  assert.equal(reopened.updated_at, later);
  assert.deepEqual(await storage.visits(account), [{ ...previous, archived: true }]);
  assert.equal((await storage.visits(account)).some(item => !item.archived && item.assignment_id === reopened.id), false);
  await storage.enqueue(newVisit, reopened.updated_at);
  await api.sync(account);
  const rows = await storage.visits(account);
  assert.deepEqual(rows.find(item => item.offline_id === visit.offline_id), { ...previous, archived: true });
  assert.equal(rows.find(item => item.offline_id === newVisit.offline_id).state, 'synced');
  // An older v5 bundle reads the same account index without an upgrade;
  // only the second visit owns the live assignment key after rollback.
  const oldRows = await new Promise((resolve, reject) => {
    const open = indexedDB.open('lazisnu-pwa', 5);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = db.transaction('visits').objectStore('visits').index('account').getAll(account);
      request.onsuccess = () => { db.close(); resolve(request.result); };
      request.onerror = () => { db.close(); reject(request.error); };
    };
  });
  assert.equal(oldRows.length, 2);
  assert.equal(oldRows.find(item => item.offline_id === visit.offline_id).assignment_id, 'visit-history:' + visit.offline_id);
  assert.equal(oldRows.find(item => item.offline_id === newVisit.offline_id).assignment_id, task.id);
  const history = await api.fieldHistory(account, 1);
  const merged = mergeFieldHistory(history.visits, rows, item => item.offline_id, item => item.offline_id);
  assert.equal(merged.length, 2);
  assert.ok(merged.every(row => row.official));
});

test('antrean perangkat A tidak menutup kembali tugas yang di-reopen perangkat B', async t => {
  const account = 'offline-device-a';
  const common = { account, assignment_id: task.id, can_id: 'can-visit', period, owner_name: task.owner_name, state: 'queued' };
  const stale = { ...common, visited_at: time, offline_id: 'stale-visit', outcome: 'TIDAK_DIKUNJUNGI',
    protocol_version: 1, assignment_updated_at: time };
  const unversioned = { ...stale, assignment_id: 'legacy-visit-task', offline_id: 'legacy-visit', assignment_updated_at: undefined };
  const isi = { ...common, assignment_id: 'filled-visit-task', offline_id: 'stale-isi', collected_at: time,
    physical_condition: 'BAIK', nominal: 1000, payload_version: 2, visit_outcome: 'ISI', assignment_updated_at: time, attempted: false };
  for (const entry of [stale, unversioned, isi]) await storage.enqueue(entry);
  const fetch = network(t, async (path, options) => {
    const payload = JSON.parse(options.body);
    const legacy = payload.offline_id === unversioned.offline_id;
    assert.equal(path, payload.offline_id === isi.offline_id ? '/api/collections' : '/api/cans/can-visit/visits');
    if (legacy) assert.equal(payload.replay_only, true);
    else assert.equal(payload.assignment_updated_at, time);
    return Response.json({ success: false, error: { code: legacy ? 'VISIT_REVISION_REQUIRED' : 'VISIT_ASSIGNMENT_CHANGED',
      message: 'Tinjau catatan perangkat.' } }, { status: 409 });
  });
  await api.sync(account);
  await api.sync(account);
  assert.equal(fetch.mock.callCount(), 3);
  assert.deepEqual(await storage.visits(account), [unversioned, stale].map(entry => ({ ...entry, error: 'Tinjau catatan perangkat.', state: 'review' })));
  assert.deepEqual(await storage.entries(account), [{ ...isi, attempted: true, error: 'Tinjau catatan perangkat.', state: 'review' }]);
});

test('aksi periode dan sinkronisasi memakai serialisasi per akun tanpa Web Locks', async () => {
  let finish;
  const waiting = new Promise(resolve => { finish = resolve; });
  const calls = [];
  const close = withFieldLock('lock-account', async () => {
    calls.push('close-start');
    await waiting;
    calls.push('close-end');
  });
  const sync = withFieldLock('lock-account', async () => { calls.push('sync'); });
  await withFieldLock('other-account', async () => { calls.push('other'); });
  assert.deepEqual(calls, ['close-start', 'other']);
  finish();
  await Promise.all([close, sync]);
  assert.deepEqual(calls, ['close-start', 'other', 'close-end', 'sync']);
});
