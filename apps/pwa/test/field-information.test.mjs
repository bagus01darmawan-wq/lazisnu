import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'fake-indexeddb/auto';
import { api } from '../src/api.ts';
import { readOnline, signatureReminder } from '../src/online-view.ts';
import { storage } from '../src/storage.ts';

const task = { id: 'task-a', can_id: 'can-a' };
const account = 'field-information-account';
const ok = data => Response.json({ success: true, data });

function network(t, handler) {
  globalThis.window = globalThis;
  t.after(() => { delete globalThis.window; });
  return t.mock.method(globalThis, 'fetch', handler);
}

test('detail/usulan memerlukan kecocokan tugas dan kaleng, tanpa cache atau tulis IndexedDB', async t => {
  const response = { assignment_id: task.id, can_id: task.can_id, owner_address: 'alamat uji', owner_whatsapp: '0800001',
    last_collection: { nominal: 1000, date: '2026-12-11T00:00:00Z' } };
  let data = response;
  network(t, async (path, options) => {
    assert.match(path, /^\/api\/assignments\/task-a\/(?:can-details|proposal-status)$/);
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers['X-PWA-Account'], account);
    return ok(data);
  });
  assert.deepEqual(await api.taskCanDetails(account, task), response);
  data = { ...response, can_id: 'can-b' };
  await assert.rejects(api.taskCanDetails(account, task), /bukan milik tugas/);
  data = { assignment_id: 'task-b', can_id: task.can_id, proposal: { status: 'APPROVED' } };
  await assert.rejects(api.proposalStatus(account, task), /bukan milik tugas/);
  data.assignment_id = task.id;
  assert.deepEqual(await api.proposalStatus(account, task), { status: 'APPROVED' });
  assert.equal(await storage.workspace(account), undefined);
  assert.deepEqual(await storage.history(account), []);
});

test('respons lama tidak tampil setelah berpindah tugas atau offline; offline tidak membaca jaringan', async () => {
  let resolveOld;
  const old = new Promise(resolve => { resolveOld = resolve; });
  const accepted = [];
  const cleanOld = readOnline(true, () => old, value => accepted.push(value), assert.fail);
  cleanOld();
  const cleanNext = readOnline(true, async () => 'tugas baru', value => accepted.push(value), assert.fail);
  await Promise.resolve();
  resolveOld('detail tugas lama');
  await Promise.resolve();
  cleanNext();
  readOnline(false, () => assert.fail('offline harus tidak memuat data sensitif'), assert.fail, assert.fail)();
  assert.deepEqual(accepted, ['tugas baru']);
});

test('pengingat hanya untuk peran penanda tangan di periode aksi server', async t => {
  const period = '2026-12';
  const awaiting = [
    { period, waiting_for: 'PPK' }, { period: '2026-11', waiting_for: 'BENDAHARA_RANTING' },
  ];
  assert.equal(signatureReminder('PETUGAS', period, period, awaiting), 'PPK');
  assert.equal(signatureReminder('STAF_KEUANGAN', period, period, awaiting), undefined);
  assert.equal(signatureReminder('STAF_KEUANGAN', '2026-11', period, awaiting), undefined);
  assert.equal(signatureReminder('STAF_KEUANGAN', '2026-11', '2026-11', awaiting), 'BENDAHARA_RANTING');
  assert.equal(signatureReminder('ADMIN_RANTING', period, period, awaiting), undefined);
  const fetch = network(t, async path => {
    if (path === '/api/period-context') return ok({ display_period: { year: 2026, month: 12 }, awaiting_signature: awaiting });
    assert.equal(path, '/api/period-info?year=2026&month=12');
    return ok({ period: '2026-11', due_date: '2026-11-27', tolerance_end: '2026-12-09' });
  });
  assert.equal(await api.periodReminders(account, 'PETUGAS', '2026-11'), undefined);
  assert.deepEqual(await api.periodReminders(account, 'PETUGAS', period), { waitingFor: 'PPK', calendar: undefined });
  assert.equal(fetch.mock.callCount(), 3);
});
