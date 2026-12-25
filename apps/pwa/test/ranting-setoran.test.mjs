import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'fake-indexeddb/auto';
import { forceNotice } from '../src/domain.ts';
import { rantingApi } from '../src/ranting-api.ts';

const ok = data => Response.json({ success: true, data });

test('peringatan kartu setoran macet menyesuaikan status (wajib sama dengan mobile)', () => {
  assert.equal(forceNotice({ status: 'FINAL', needs_force: false }), null);
  assert.deepEqual(
    ['DRAFT', 'PPK_SIGNED', 'FINAL', 'LAIN'].map(status => forceNotice({ status, needs_force: true })),
    [
      'Masih ada tugas ACTIVE. Setoran belum ditandatangani PPK.',
      'Masih ada tugas ACTIVE. Baca BA dulu, lalu Admin Ranting dapat memfinalkan dengan alasan.',
      'Setoran sudah Final, tetapi masih ada tugas ACTIVE pada periode ini.',
      'Masih ada tugas ACTIVE pada periode ini.',
    ],
  );
});

function network(t, respond = () => ok({})) {
  const calls = [];
  globalThis.window = globalThis;
  t.after(() => { delete globalThis.window; });
  t.mock.method(globalThis, 'fetch', async (route, options) => {
    const url = new URL(route, 'http://pwa.test');
    calls.push({
      url: url.pathname + url.search,
      method: options.method,
      account: options.headers['X-PWA-Account'],
      body: options.body ? JSON.parse(options.body) : undefined,
    });
    return respond(calls.at(-1));
  });
  return calls;
}

test('ringkasan ranting memakai months (jamak) agar periode tidak diam-diam menjadi bulan berjalan', async t => {
  const calls = network(t);
  await rantingApi.branchDashboard('a1', '2026-11');
  assert.deepEqual(calls, [{
    url: '/api/admin/branch/dashboard?year=2026&months=11', method: 'GET', account: 'a1', body: undefined,
  }]);
});

test('daftar setoran, force-finalize, dan reopen mengirim jalur serta isi yang disepakati server', async t => {
  const calls = network(t);
  await rantingApi.rantingSetoran('a1', '2026-11');
  await rantingApi.forceFinalize('a1', 'sub 1', 2, 'PPK sakit');
  await rantingApi.reopen('a1', 'sub 1', 3, 'ada koreksi nominal');
  assert.deepEqual(calls.map(call => [call.method, call.url, call.body]), [
    ['GET', '/api/ranting/setoran?year=2026&month=11', undefined],
    ['POST', '/api/submissions/sub%201/force-finalize', { force_reason: 'PPK sakit', expected_version: 2 }],
    ['POST', '/api/submissions/sub%201/reopen', { reason: 'ada koreksi nominal', expected_version: 3 }],
  ]);
  assert.ok(calls.every(call => call.account === 'a1'));
});

test('pesan tolak server (versi berubah, 409) sampai ke pemanggil apa adanya', async t => {
  network(t, () => Response.json({
    success: false, error: { code: 'CONFLICT', message: 'Setoran berubah — muat ulang lalu coba lagi.' },
  }, { status: 409 }));
  await assert.rejects(rantingApi.forceFinalize('a1', 'sub-1', 2, 'PPK sakit'), error => {
    assert.equal(error.status, 409);
    return /Setoran berubah — muat ulang lalu coba lagi\./.test(error.message);
  });
});
