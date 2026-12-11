import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'fake-indexeddb/auto';
import { api } from '../src/api.ts';
import { storage } from '../src/storage.ts';

const account = 'petugas-detail';
const period = '2026-12';
const task = { id: 'tugas-1', can_id: 'kaleng-1', qr_code: 'LAZ-UJI-001',
  owner_name: 'Pemilik Uji', period, kind: 'PICKUP', status: 'ACTIVE', physical_condition: 'BAIK' };
const detail = { owner_whatsapp: '080000000099', owner_address: 'Alamat sintetis', rt: '001', rw: '002' };
const context = { display_period: { year: 2026, month: 12 } };
const pages = { total_pages: 1 };
const json = data => Response.json({ success: true, data });

function mockApi(t, handler) {
  globalThis.window = globalThis;
  t.after(() => { delete globalThis.window; });
  return t.mock.method(globalThis, 'fetch', (path, options) => {
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers['X-PWA-Account'], account);
    return handler(path);
  });
}

test('detail tugas hanya diterima untuk penugasan dan kaleng yang diminta; cache tugas tetap minimal', async (t) => {
  let correct = true;
  mockApi(t, path => {
    if (path === '/api/period-context') return json(context);
    if (path.startsWith('/api/tasks?')) return json({ items: [{ ...task, ...detail }], pagination: pages });
    assert.equal(path, '/api/assignments/tugas-1/can-details');
    return json({ ...detail, assignment_id: task.id, can_id: correct ? task.can_id : 'kaleng-lain',
      last_collection: { nominal: 0, date: '2026-11-25T00:00:00Z' } });
  });

  const workspace = await api.workspace(account);
  assert.equal(workspace.tasks[0].id, task.id);
  const online = await api.taskDetails(account, workspace.tasks[0]);
  assert.equal(online.owner_whatsapp, detail.owner_whatsapp);
  assert.equal(online.last_collection.nominal, 0);
  const cached = await storage.workspace(account);
  assert.equal(cached.tasks[0].owner_whatsapp, undefined);
  assert.equal(cached.tasks[0].owner_address, undefined);
  assert.equal(cached.tasks[0].last_collection, undefined);
  correct = false;
  await assert.rejects(api.taskDetails(account, workspace.tasks[0]), /tidak cocok/);
});

test('riwayat menampilkan kontak online tanpa menulis kontak dan alamat ke IndexedDB', async (t) => {
  const record = { id: 'koleksi-1', offline_id: null, assignment_id: task.id, nominal: 12000,
    collected_at: '2026-12-08T00:00:00Z', owner_name: task.owner_name, period, submit_sequence: 1 };
  mockApi(t, path => {
    assert.equal(path, '/api/history?page=1&limit=30');
    return json({ items: [{ ...record, ...detail, qr_code: task.qr_code }], pagination: pages });
  });
  const history = await api.history(account, 1);
  assert.equal(history.pages, 1);
  assert.deepEqual(history.details.get(record.id), { ...detail, qr_code: task.qr_code });
  assert.deepEqual(await storage.history(account), [{ ...record, account }]);
});

test('pengingat memakai kalender server dan hanya tanda tangan periode aksi', async (t) => {
  const calendar = { period, period_status: 'TOLERANCE', due_date: '2026-12-27T16:59:59Z',
    tolerance_end: '2027-01-09T16:59:59Z', days_to_due: 0, days_to_lock: 2 };
  let waiting = 'PPK';
  let display = context.display_period;
  let schedule = calendar;
  mockApi(t, path => {
    if (path === '/api/period-context') return json({ display_period: display, awaiting_signature: [
      { period: '2026-11', waiting_for: 'BENDAHARA_RANTING' }, { period, waiting_for: waiting },
    ] });
    assert.equal(path, '/api/period-info?year=2026&month=12');
    return json(schedule);
  });
  assert.deepEqual(await api.periodReminders(account, period), { calendar, waitingFor: 'PPK', incomplete: false });
  waiting = 'BENDAHARA_RANTING';
  assert.equal((await api.periodReminders(account, period)).waitingFor, waiting);
  waiting = 'ADMIN';
  assert.equal((await api.periodReminders(account, period)).waitingFor, undefined);
  waiting = 'PPK';
  schedule = { ...calendar, period: '2026-11' };
  display = { year: 2026, month: 11 };
  assert.deepEqual(await api.periodReminders(account, period), { calendar: undefined, waitingFor: undefined, incomplete: true });
});
