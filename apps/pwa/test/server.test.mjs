import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { createPwaServer } from '../server.mjs';
import { createFixture, listen } from './fixture.mjs';

const fixture = createFixture();
const origin = 'http://127.0.0.1';
let server;
let host;

before(async () => {
  const apiUrl = await listen(fixture.server);
  server = createPwaServer({ apiUrl, origin });
  host = await listen(server);
});

after(() => Promise.all([server, fixture.server].map(service => new Promise(resolve => service.close(resolve)))));

function post(route, body, headers = {}) {
  return fetch(host + '/api/' + route, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}
function cookieHeader(response) {
  return response.headers.getSetCookie().map(line => line.split(';')[0]).join('; ');
}

test('login, profil, unggah batch, replay dan logout lewat origin PWA', async () => {
  const login = await post('login', { identifier: 'petugas-uji', password: 'uji-saja', device_id: 'pwa' });
  assert.equal(login.status, 200);
  assert.equal(login.headers.get('cache-control'), 'no-store');
  assert.ok(login.headers.getSetCookie().every(cookie => /HttpOnly; SameSite=Strict/.test(cookie)));
  const { data } = await login.json();
  assert.equal(data.id, fixture.user.id);
  assert.deepEqual(Object.keys(data).sort(), ['branch_name', 'full_name', 'id', 'role']);
  const cookie = cookieHeader(login);
  const headers = { Cookie: cookie, 'X-PWA-Account': data.id };
  const profile = await fetch(host + '/api/session', { headers });
  assert.equal((await profile.json()).data.id, data.id);

  const tasks = await fetch(host + '/api/tasks?kind=PICKUP', { headers });
  assert.equal((await tasks.json()).data.items.length, 1);
  assert.equal(fixture.requests.at(-1).url, '/v1/mobile/tasks?kind=PICKUP');
  const wrong = await fetch(host + '/api/tasks', { headers: { ...headers, 'X-PWA-Account': 'different' } });
  assert.equal(wrong.status, 403);

  const item = { assignment_id: fixture.task.id, can_id: fixture.task.can_id, offline_id: 'uji-1', result_outcome: 'KOSONG' };
  const first = await post('collections/batch', { collections: [item] }, headers);
  const firstResult = (await first.json()).data.results[0];
  assert.equal(firstResult.status, 'COMPLETED');
  const replay = await post('collections/batch', { collections: [item] }, headers);
  assert.equal((await replay.json()).data.results[0].status, 'ALREADY_SYNCED');
  assert.equal(fixture.saved.size, 1);

  const refresh = await post('refresh', {}, headers);
  assert.equal(refresh.status, 200);
  assert.equal((await refresh.json()).data, undefined);
  const logout = await post('logout', {}, headers);
  assert.ok(logout.headers.getSetCookie().every(line => line.includes('Max-Age=0')));
});

test('scope peran, origin permintaan, dan daftar route', async () => {
  const login = await post('login', { identifier: 'staf-uji', password: 'uji-saja' });
  assert.equal(login.status, 403);
  assert.equal(login.headers.getSetCookie().length, 0);
  const count = fixture.requests.length;
  const crossOrigin = await post('login', { identifier: 'petugas-uji', password: 'uji-saja' },
    { Origin: 'https://elsewhere.invalid' });
  assert.equal(crossOrigin.status, 403);
  const privateRoute = await fetch(host + '/api/admin/config');
  assert.equal(privateRoute.status, 404);
  const reopen = await post('assignments/' + fixture.task.id + '/reopen', {});
  assert.equal(reopen.status, 404);
  assert.equal(fixture.requests.length, count);
});

test('tanda tangan petugas dan bendahara hanya diteruskan untuk perannya sendiri', async () => {
  const petugas = await post('login', { identifier: 'petugas-uji', password: 'uji-saja' });
  const finance = await post('login', { identifier: 'keuangan-uji', password: 'uji-saja' });
  assert.equal(petugas.status, 200);
  assert.equal(finance.status, 200);
  const field = { Cookie: cookieHeader(petugas), 'X-PWA-Account': (await petugas.json()).data.id };
  const office = { Cookie: cookieHeader(finance), 'X-PWA-Account': (await finance.json()).data.id };
  const route = 'submissions/' + crypto.randomUUID();
  const input = { signature_png: 'data:image/png;base64,' + 'a'.repeat(100), consent: true, expected_version: 1 };
  const before = fixture.requests.length;
  assert.equal((await post(route + '/countersign', input, field)).status, 403);
  assert.equal((await post(route + '/sign', input, office)).status, 403);
  assert.equal((await post('collections/batch', { collections: [] }, office)).status, 403);
  assert.equal(fixture.requests.length, before);
  assert.equal((await (await post(route + '/sign', input, field)).json()).data.status, 'PPK_SIGNED');
  assert.equal((await (await post(route + '/countersign', { ...input, expected_version: 2 }, office)).json()).data.status, 'FINAL');
  assert.deepEqual(fixture.requests.at(-1).input, { ...input, expected_version: 2 });
});

test('persetujuan dan rekap punya izin terpisah; admin ranting tidak dapat membuka rekap MWC', async () => {
  async function login(identifier) {
    const response = await post('login', { identifier, password: 'uji-saja' });
    assert.equal(response.status, 200);
    return { Cookie: cookieHeader(response), 'X-PWA-Account': (await response.json()).data.id };
  }
  const staf = await login('pengumpulan-uji');
  const admin = await login('admin-uji');
  const district = await login('kecamatan-uji');
  const field = await login('petugas-uji');
  const route = 'admin/period-drafts/' + crypto.randomUUID() + '/approve';
  for (const forbidden of [admin, district, field]) assert.equal((await post(route, {}, forbidden)).status, 403);
  assert.equal((await post(route, { branch_id: 'tidak-diizinkan' }, staf)).status, 400);
  assert.equal((await post(route, {}, staf)).status, 200);
  assert.equal((await fetch(host + '/api/admin/branch-submissions', { headers: admin })).status, 200);
  assert.equal((await fetch(host + '/api/admin/laporan-mwc', { headers: admin })).status, 403);
  assert.equal((await fetch(host + '/api/admin/laporan-mwc', { headers: district })).status, 200);
  assert.equal((await fetch(host + '/api/admin/branch-submissions', { headers: staf })).status, 403);
  const edit = 'collections/' + crypto.randomUUID() + '/owner-whatsapp';
  assert.equal((await post(edit, { owner_whatsapp: '628000000001' }, staf)).status, 403);
});

test('profil menyembunyikan nomor penuh, alamat IP sesi, dan tidak meneruskan nomor OTP kiriman klien', async () => {
  const login = await post('login', { identifier: 'petugas-uji', password: 'uji-saja' });
  const headers = { Cookie: cookieHeader(login), 'X-PWA-Account': (await login.json()).data.id };
  const status = await fetch(host + '/api/account/password/status', { headers });
  assert.deepEqual((await status.json()).data, { password_set: true, password_set_at: null, masked_phone: '6280••••001' });
  const sessions = await fetch(host + '/api/account/sessions', { headers });
  assert.deepEqual((await sessions.json()).data, [{ id: 's1', device_label: 'Fixture', is_current: true }]);
  assert.equal((await post('account/password/otp', { phone: 'nomor-lain' }, headers)).status, 200);
  assert.deepEqual(fixture.requests.at(-1).input, { phone: '628000000001' });
});

test('OTP memakai kontrak petugas dan token tetap di cookie HttpOnly', async () => {
  const requested = await post('request-otp', { phone: '080000000001', irrelevant: 'discard' });
  assert.equal(requested.status, 200);
  assert.deepEqual(fixture.requests.at(-1).input, { phone: '080000000001' });
  const verified = await post('verify-otp', { phone: '080000000001', otp: '135790', device_id: 'pwa-otp' });
  assert.equal(verified.status, 200);
  assert.equal(verified.headers.getSetCookie().length, 2);
  const { data } = await verified.json();
  assert.deepEqual(Object.keys(data).sort(), ['branch_name', 'full_name', 'id', 'role']);
});

test('proxy tidak mengikuti atau meneruskan pengalihan dari backend', async (t) => {
  const requests = [];
  const backend = createServer((req, res) => {
    requests.push(req.url);
    res.writeHead(307, { Location: '/v1/auth/me' });
    res.end();
  });
  t.after(() => new Promise(resolve => backend.close(resolve)));
  const proxy = createPwaServer({ apiUrl: await listen(backend), origin });
  t.after(() => new Promise(resolve => proxy.close(resolve)));
  const address = await listen(proxy);
  const response = await fetch(address + '/api/login', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'petugas-uji', password: 'uji-saja' }),
    redirect: 'manual',
  });
  assert.equal(response.status, 502);
  assert.equal(response.headers.has('location'), false);
  assert.equal((await response.json()).error.code, 'BACKEND_UNAVAILABLE');
  assert.deepEqual(requests, ['/v1/auth/login']);
});
